package usecase

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shareitup/services/auth/internal/domain"
)

type AuthUsecase struct {
	users    domain.UserRepo
	sessions domain.SessionRepo
	teams    domain.TeamRepo
	hasher   domain.PasswordHasher
}

func NewAuthUsecase(u domain.UserRepo, s domain.SessionRepo, t domain.TeamRepo, h domain.PasswordHasher) *AuthUsecase {
	return &AuthUsecase{users: u, sessions: s, teams: t, hasher: h}
}

type AuthResult struct {
	User           *domain.User `json:"user,omitempty"`
	RawToken       string       `json:"-"`
	Requires2FA    bool         `json:"requires_2fa,omitempty"`
	ChallengeToken string       `json:"challenge_token,omitempty"`
	Email          string       `json:"email,omitempty"`
}

type TOTPSetupResponse struct {
	Secret          string `json:"secret"`
	FormattedSecret string `json:"formatted_secret"`
	OTPAuthURL      string `json:"otpauth_url"`
	Issuer          string `json:"issuer"`
	Account         string `json:"account"`
}

var usernameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_.-]{2,31}$`)

func normalizeUsername(raw string) string {
	return strings.ToLower(strings.TrimPrefix(strings.TrimSpace(raw), "@"))
}

func (uc *AuthUsecase) SignUp(ctx context.Context, username, name, email, password, locale, ua, ip string) (*AuthResult, error) {
	username = normalizeUsername(username)
	email = strings.ToLower(strings.TrimSpace(email))
	name = strings.TrimSpace(name)

	// Backward compatibility: if only email was supplied, derive clean username from email prefix
	if username == "" && strings.Contains(email, "@") {
		base := nonAlnum.ReplaceAllString(strings.SplitN(email, "@", 2)[0], "")
		if len(base) < 3 {
			base = "user" + base
		}
		if len(base) > 24 {
			base = base[:24]
		}
		username = base
	}
	if !usernameRe.MatchString(username) || len(password) < 8 {
		return nil, domain.ErrInvalidInput
	}
	if name == "" {
		name = username
	}
	if email == "" {
		email = username + "@shareitup.local"
	}
	if locale == "" {
		locale = "en"
	}
	hash, err := uc.hasher.Hash(password)
	if err != nil {
		return nil, err
	}
	u := &domain.User{
		ID:           uuid.NewString(),
		Username:     username,
		Email:        email,
		Name:         name,
		Timezone:     "Asia/Seoul",
		AvatarColor:  "#0b6bde",
		NotifPrefs:   domain.DefaultNotifPrefs(),
		PasswordHash: hash,
		Locale:       locale,
		CreatedAt:    time.Now().UTC(),
	}
	if err := uc.users.Create(ctx, u); err != nil {
		return nil, err
	}
	defaultTeam := &domain.Team{
		ID:                     uuid.NewString(),
		Slug:                   slugify(username) + "-" + u.ID[:6],
		Name:                   name + "'s Team",
		InviteCode:             strings.ReplaceAll(uuid.NewString(), "-", "")[:10],
		AllowLinkJoin:          true,
		MembersCanCreateTracks: true,
		CreatedAt:              time.Now().UTC(),
	}
	_ = uc.teams.CreateTeam(ctx, defaultTeam, u.ID)

	raw, err := uc.createSession(ctx, u.ID, ua, ip, 30*24*time.Hour)
	if err != nil {
		return nil, err
	}
	return &AuthResult{User: u, RawToken: raw}, nil
}

func (uc *AuthUsecase) SignIn(ctx context.Context, identifier, password, ua, ip string) (*AuthResult, error) {
	identifier = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(identifier), "@"))
	if identifier == "" {
		return nil, domain.ErrUnauthorized
	}
	u, err := uc.users.GetByLogin(ctx, identifier)
	if err != nil {
		return nil, domain.ErrUnauthorized
	}
	if !uc.hasher.Verify(password, u.PasswordHash) {
		return nil, domain.ErrUnauthorized
	}

	// If real Google Authenticator TOTP is bound, issue a short-lived 2FA challenge instead of a session!
	if u.TOTPEnabled && u.TOTPSecret != "" {
		rawCh, hashCh, err := GenerateToken()
		if err != nil {
			return nil, err
		}
		if err := uc.users.CreateTOTPChallenge(ctx, hashCh, u.ID, time.Now().UTC().Add(5*time.Minute)); err != nil {
			return nil, err
		}
		label := "@" + u.Username
		if u.Username == "" {
			label = u.Email
		}
		return &AuthResult{
			Requires2FA:    true,
			ChallengeToken: rawCh,
			Email:          label,
		}, nil
	}

	raw, err := uc.createSession(ctx, u.ID, ua, ip, 30*24*time.Hour)
	if err != nil {
		return nil, err
	}
	return &AuthResult{User: u, RawToken: raw}, nil
}

func (uc *AuthUsecase) VerifyLogin2FA(ctx context.Context, challengeToken, code string, trustDevice bool, ua, ip string) (*AuthResult, error) {
	if strings.TrimSpace(challengeToken) == "" || strings.TrimSpace(code) == "" {
		return nil, domain.ErrInvalidInput
	}
	chHash := HashToken(challengeToken)
	userID, err := uc.users.ConsumeTOTPChallenge(ctx, chHash)
	if err != nil {
		return nil, domain.ErrUnauthorized
	}
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil || !u.TOTPEnabled || u.TOTPSecret == "" {
		return nil, domain.ErrUnauthorized
	}

	valid := VerifyTOTP(u.TOTPSecret, code, time.Now().UTC())
	if !valid {
		// Check one-time backup recovery codes
		candHash := HashRecoveryCode(code)
		remaining := make([]string, 0, len(u.TOTPRecoveryHashes))
		matched := false
		for _, h := range u.TOTPRecoveryHashes {
			if !matched && h == candHash {
				matched = true
				continue
			}
			remaining = append(remaining, h)
		}
		if !matched {
			return nil, domain.ErrUnauthorized
		}
		_ = uc.users.UpdateRecoveryHashes(ctx, u.ID, remaining)
	}
	uc.users.DeleteTOTPChallenge(ctx, chHash)

	ttl := 7 * 24 * time.Hour
	if trustDevice {
		ttl = 30 * 24 * time.Hour
	}
	raw, err := uc.createSession(ctx, u.ID, ua, ip, ttl)
	if err != nil {
		return nil, err
	}
	return &AuthResult{User: u, RawToken: raw}, nil
}

func (uc *AuthUsecase) VerifySession(ctx context.Context, rawToken string) (*domain.User, error) {
	if rawToken == "" {
		return nil, domain.ErrUnauthorized
	}
	s, err := uc.sessions.GetByTokenHash(ctx, HashToken(rawToken))
	if err != nil || s.ExpiresAt.Before(time.Now().UTC()) {
		return nil, domain.ErrUnauthorized
	}
	return uc.users.GetByID(ctx, s.UserID)
}

func (uc *AuthUsecase) SignOut(ctx context.Context, rawToken string) error {
	if rawToken == "" {
		return nil
	}
	return uc.sessions.DeleteByTokenHash(ctx, HashToken(rawToken))
}

func (uc *AuthUsecase) ListSessions(ctx context.Context, userID, currentRawToken string) ([]domain.Session, error) {
	list, err := uc.sessions.ListByUser(ctx, userID)
	if err != nil {
		return nil, err
	}
	curHash := ""
	if currentRawToken != "" {
		curHash = HashToken(currentRawToken)
	}
	for i := range list {
		if curHash != "" && list[i].TokenHash == curHash {
			list[i].IsCurrent = true
		}
	}
	return list, nil
}

func (uc *AuthUsecase) RevokeSession(ctx context.Context, userID, sessionID string) error {
	return uc.sessions.DeleteByID(ctx, userID, sessionID)
}

func (uc *AuthUsecase) RevokeOtherSessions(ctx context.Context, userID, currentRawToken string) error {
	if currentRawToken == "" {
		return domain.ErrUnauthorized
	}
	return uc.sessions.DeleteOtherSessions(ctx, userID, HashToken(currentRawToken))
}

func (uc *AuthUsecase) UpdateLocale(ctx context.Context, userID, locale string) error {
	if locale != "en" && locale != "ru" && locale != "ko" {
		return domain.ErrInvalidInput
	}
	return uc.users.UpdateLocale(ctx, userID, locale)
}

func (uc *AuthUsecase) UpdateProfile(ctx context.Context, userID string, patch domain.ProfilePatch) (*domain.User, error) {
	if patch.Username != nil {
		un := normalizeUsername(*patch.Username)
		if !usernameRe.MatchString(un) {
			return nil, domain.ErrInvalidInput
		}
		patch.Username = &un
	}
	if patch.Name != nil {
		trimmed := strings.TrimSpace(*patch.Name)
		if trimmed == "" {
			return nil, domain.ErrInvalidInput
		}
		patch.Name = &trimmed
	}
	if patch.Locale != nil && *patch.Locale != "en" && *patch.Locale != "ru" && *patch.Locale != "ko" {
		return nil, domain.ErrInvalidInput
	}
	return uc.users.UpdateProfile(ctx, userID, patch)
}

func (uc *AuthUsecase) UpdateAvatar(ctx context.Context, userID, mime string, data []byte) (*domain.User, error) {
	if len(data) == 0 {
		return uc.users.UpdateAvatar(ctx, userID, "", "", nil)
	}
	if len(data) > 2*1024*1024 {
		return nil, domain.ErrInvalidInput
	}
	avatarURL := fmt.Sprintf("/api/v1/auth/avatars/%s?v=%d", userID, time.Now().Unix())
	return uc.users.UpdateAvatar(ctx, userID, avatarURL, mime, data)
}

func (uc *AuthUsecase) GetAvatar(ctx context.Context, userID string) ([]byte, string, error) {
	return uc.users.GetAvatar(ctx, userID)
}

func (uc *AuthUsecase) ChangePassword(ctx context.Context, userID, currentPassword, newPassword string) error {
	if len(newPassword) < 8 {
		return domain.ErrInvalidInput
	}
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if !uc.hasher.Verify(currentPassword, u.PasswordHash) {
		return domain.ErrUnauthorized
	}
	hash, err := uc.hasher.Hash(newPassword)
	if err != nil {
		return err
	}
	return uc.users.UpdatePassword(ctx, userID, hash)
}

func (uc *AuthUsecase) DeleteAccount(ctx context.Context, userID, password string) error {
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if !uc.hasher.Verify(password, u.PasswordHash) {
		return domain.ErrUnauthorized
	}
	return uc.users.DeleteUser(ctx, userID)
}

// Real Google Authenticator TOTP Setup, Confirmation & Disable

func (uc *AuthUsecase) StartTOTPSetup(ctx context.Context, userID string) (*TOTPSetupResponse, error) {
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	secret, err := GenerateTOTPSecret()
	if err != nil {
		return nil, err
	}
	if err := uc.users.SetPendingTOTPSecret(ctx, userID, secret); err != nil {
		return nil, err
	}
	return &TOTPSetupResponse{
		Secret:          secret,
		FormattedSecret: FormatTOTPSecret(secret),
		OTPAuthURL:      BuildOTPAuthURI(u.Email, secret),
		Issuer:          totpIssuer,
		Account:         u.Email,
	}, nil
}

func (uc *AuthUsecase) ConfirmTOTPSetup(ctx context.Context, userID, code string) ([]string, error) {
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if u.TOTPPendingSecret == "" {
		return nil, domain.ErrInvalidInput
	}
	if !VerifyTOTP(u.TOTPPendingSecret, code, time.Now().UTC()) {
		return nil, domain.ErrUnauthorized
	}
	plainCodes, hashes, err := GenerateRecoveryCodes(8)
	if err != nil {
		return nil, err
	}
	if err := uc.users.ActivateTOTP(ctx, userID, u.TOTPPendingSecret, hashes); err != nil {
		return nil, err
	}
	return plainCodes, nil
}

func (uc *AuthUsecase) DisableTOTP(ctx context.Context, userID, password, code string) error {
	u, err := uc.users.GetByID(ctx, userID)
	if err != nil {
		return err
	}
	if !uc.hasher.Verify(password, u.PasswordHash) {
		return domain.ErrUnauthorized
	}
	if u.TOTPEnabled && u.TOTPSecret != "" {
		ok := VerifyTOTP(u.TOTPSecret, code, time.Now().UTC())
		if !ok {
			cand := HashRecoveryCode(code)
			for _, h := range u.TOTPRecoveryHashes {
				if h == cand {
					ok = true
					break
				}
			}
		}
		if !ok {
			return domain.ErrUnauthorized
		}
	}
	return uc.users.DisableTOTP(ctx, userID)
}

func (uc *AuthUsecase) createSession(ctx context.Context, userID, ua, ip string, ttl time.Duration) (string, error) {
	raw, hash, err := GenerateToken()
	if err != nil {
		return "", err
	}
	s := &domain.Session{
		ID:        uuid.NewString(),
		UserID:    userID,
		TokenHash: hash,
		UserAgent: ua,
		IP:        ip,
		ExpiresAt: time.Now().UTC().Add(ttl),
		CreatedAt: time.Now().UTC(),
	}
	if err := uc.sessions.Create(ctx, s); err != nil {
		return "", err
	}
	return raw, nil
}

// Team & Team Admin use cases

func (uc *AuthUsecase) CreateTeam(ctx context.Context, userID, name string) (*domain.Team, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, domain.ErrInvalidInput
	}
	t := &domain.Team{
		ID:                     uuid.NewString(),
		Slug:                   slugify(name) + "-" + uuid.NewString()[:6],
		Name:                   name,
		InviteCode:             strings.ReplaceAll(uuid.NewString(), "-", "")[:10],
		AllowLinkJoin:          true,
		MembersCanCreateTracks: true,
		MemberCount:            1,
		MyRole:                 domain.RoleOwner,
		CreatedAt:              time.Now().UTC(),
	}
	if err := uc.teams.CreateTeam(ctx, t, userID); err != nil {
		return nil, err
	}
	return t, nil
}

func (uc *AuthUsecase) ListTeams(ctx context.Context, userID string) ([]domain.Team, error) {
	return uc.teams.ListByUser(ctx, userID)
}

func (uc *AuthUsecase) GetTeamAdminSnapshot(ctx context.Context, actorID, teamID string) (*domain.TeamAdminSnapshot, error) {
	team, err := uc.teams.GetTeam(ctx, teamID, actorID)
	if err != nil {
		return nil, domain.ErrForbidden
	}
	members, err := uc.teams.ListMembers(ctx, teamID)
	if err != nil {
		return nil, err
	}
	logs, err := uc.teams.ListAuditLogs(ctx, teamID, 25)
	if err != nil {
		logs = []domain.TeamAuditLog{}
	}
	tracks, docs := uc.teams.GetTeamContentCounts(ctx, teamID)
	adminCount, totpCount := 0, 0
	for _, m := range members {
		if m.Role.Rank() >= domain.RoleAdmin.Rank() {
			adminCount++
		}
		if m.TOTPEnabled {
			totpCount++
		}
	}
	return &domain.TeamAdminSnapshot{
		Team:      *team,
		Members:   members,
		AuditLogs: logs,
		Stats: domain.TeamAdminStats{
			MemberCount: len(members),
			AdminCount:  adminCount,
			TOTPCount:   totpCount,
			TrackCount:  tracks,
			DocCount:    docs,
		},
	}, nil
}

func (uc *AuthUsecase) UpdateTeam(ctx context.Context, actor *domain.User, teamID string, patch domain.TeamPatch) (*domain.Team, error) {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole.Rank() < domain.RoleAdmin.Rank() {
		return nil, domain.ErrForbidden
	}
	if patch.Name != nil {
		n := strings.TrimSpace(*patch.Name)
		if n == "" {
			return nil, domain.ErrInvalidInput
		}
		patch.Name = &n
	}
	updated, err := uc.teams.UpdateTeam(ctx, teamID, patch)
	if err != nil {
		return nil, err
	}
	if patch.Name != nil {
		uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, fmt.Sprintf("renamed team to «%s»", *patch.Name), *patch.Name)
	} else {
		uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, "updated team workspace policies", updated.Name)
	}
	updated.MyRole = myRole
	return updated, nil
}

func (uc *AuthUsecase) ResetTeamInviteCode(ctx context.Context, actor *domain.User, teamID string) (string, error) {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole.Rank() < domain.RoleAdmin.Rank() {
		return "", domain.ErrForbidden
	}
	newCode := strings.ReplaceAll(uuid.NewString(), "-", "")[:10]
	code, err := uc.teams.ResetInviteCode(ctx, teamID, newCode)
	if err != nil {
		return "", err
	}
	uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, "rotated team invite link", code)
	return code, nil
}

func (uc *AuthUsecase) JoinTeamByCode(ctx context.Context, actor *domain.User, code string) (*domain.Team, error) {
	t, err := uc.teams.JoinByInviteCode(ctx, code, actor.ID)
	if err != nil {
		return nil, err
	}
	uc.teams.RecordAudit(ctx, t.ID, actor.ID, actor.Name, "joined via invite link", actor.Email)
	return t, nil
}

func (uc *AuthUsecase) ListMembers(ctx context.Context, actorID, teamID string) ([]domain.TeamMember, error) {
	if _, err := uc.teams.GetMemberRole(ctx, teamID, actorID); err != nil {
		return nil, domain.ErrForbidden
	}
	return uc.teams.ListMembers(ctx, teamID)
}

func (uc *AuthUsecase) AddMember(ctx context.Context, actor *domain.User, teamID, email string, role domain.TeamRole) (*domain.TeamMember, error) {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole.Rank() < domain.RoleAdmin.Rank() {
		return nil, domain.ErrForbidden
	}
	if role == "" || role == domain.RoleOwner {
		role = domain.RoleEditor
	} else {
		role = domain.NormalizeRole(role)
	}
	m, err := uc.teams.AddMemberByEmail(ctx, teamID, strings.ToLower(strings.TrimSpace(email)), role)
	if err != nil {
		return nil, err
	}
	uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, fmt.Sprintf("added %s as %s", m.Name, role), m.Email)
	return m, nil
}

func (uc *AuthUsecase) UpdateMemberRole(ctx context.Context, actor *domain.User, teamID, targetID string, role domain.TeamRole) error {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole.Rank() < domain.RoleAdmin.Rank() {
		return domain.ErrForbidden
	}
	targetRole, err := uc.teams.GetMemberRole(ctx, teamID, targetID)
	if err != nil {
		return domain.ErrNotFound
	}
	if targetRole == domain.RoleOwner || role == domain.RoleOwner {
		return domain.ErrForbidden
	}
	role = domain.NormalizeRole(role)
	if err := uc.teams.UpdateMemberRole(ctx, teamID, targetID, role); err != nil {
		return err
	}
	targetUser, _ := uc.users.GetByID(ctx, targetID)
	tName := targetID
	if targetUser != nil {
		tName = targetUser.Name
	}
	uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, fmt.Sprintf("changed %s role → %s", tName, role), tName)
	return nil
}

func (uc *AuthUsecase) RemoveMember(ctx context.Context, actor *domain.User, teamID, targetID string) error {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole.Rank() < domain.RoleAdmin.Rank() {
		return domain.ErrForbidden
	}
	targetRole, err := uc.teams.GetMemberRole(ctx, teamID, targetID)
	if err != nil {
		return domain.ErrNotFound
	}
	if targetRole == domain.RoleOwner || targetID == actor.ID {
		return domain.ErrForbidden
	}
	targetUser, _ := uc.users.GetByID(ctx, targetID)
	if err := uc.teams.RemoveMember(ctx, teamID, targetID); err != nil {
		return err
	}
	tName := targetID
	if targetUser != nil {
		tName = targetUser.Name
	}
	uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, fmt.Sprintf("removed %s from team", tName), tName)
	return nil
}

func (uc *AuthUsecase) TransferOwnership(ctx context.Context, actor *domain.User, teamID, toUserID string) error {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole != domain.RoleOwner {
		return domain.ErrForbidden
	}
	if actor.ID == toUserID {
		return domain.ErrInvalidInput
	}
	if err := uc.teams.TransferOwnership(ctx, teamID, actor.ID, toUserID); err != nil {
		return err
	}
	targetUser, _ := uc.users.GetByID(ctx, toUserID)
	tName := toUserID
	if targetUser != nil {
		tName = targetUser.Name
	}
	uc.teams.RecordAudit(ctx, teamID, actor.ID, actor.Name, fmt.Sprintf("transferred team ownership to %s", tName), tName)
	return nil
}

func (uc *AuthUsecase) DeleteTeam(ctx context.Context, actor *domain.User, teamID string) error {
	myRole, err := uc.teams.GetMemberRole(ctx, teamID, actor.ID)
	if err != nil || myRole != domain.RoleOwner {
		return domain.ErrForbidden
	}
	return uc.teams.DeleteTeam(ctx, teamID)
}

var nonAlnum = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = nonAlnum.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if s == "" {
		return "team"
	}
	return s
}
