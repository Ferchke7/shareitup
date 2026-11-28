package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shareitup/services/auth/internal/domain"
)

var Migrations = []string{
	`CREATE TABLE IF NOT EXISTS users (
		id uuid PRIMARY KEY,
		email text UNIQUE NOT NULL,
		name text NOT NULL,
		password_hash text NOT NULL,
		locale text NOT NULL DEFAULT 'en',
		totp_enabled boolean NOT NULL DEFAULT false,
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE TABLE IF NOT EXISTS sessions (
		id uuid PRIMARY KEY,
		user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		token_hash text UNIQUE NOT NULL,
		user_agent text NOT NULL DEFAULT '',
		ip text NOT NULL DEFAULT '',
		expires_at timestamptz NOT NULL,
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
	CREATE TABLE IF NOT EXISTS teams (
		id uuid PRIMARY KEY,
		slug text UNIQUE NOT NULL,
		name text NOT NULL,
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE TABLE IF NOT EXISTS memberships (
		team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
		user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		role text NOT NULL DEFAULT 'member',
		joined_at timestamptz NOT NULL DEFAULT now(),
		PRIMARY KEY (team_id, user_id)
	);`,

	// Migration 2: Profile fields, real Google Authenticator TOTP + recovery codes + 2FA login challenges, Team Admin policies, invite links & audit log
	`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Seoul';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_color text NOT NULL DEFAULT '#0b6bde';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS notif_prefs jsonb NOT NULL DEFAULT '{"invites":true,"tasks":true,"progress":true,"docs":true,"sound":true}'::jsonb;
	ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret text NOT NULL DEFAULT '';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret text NOT NULL DEFAULT '';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_hashes jsonb NOT NULL DEFAULT '[]'::jsonb;

	CREATE TABLE IF NOT EXISTS totp_challenges (
		token_hash text PRIMARY KEY,
		user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		expires_at timestamptz NOT NULL
	);

	ALTER TABLE teams ADD COLUMN IF NOT EXISTS invite_code text NOT NULL DEFAULT '';
	UPDATE teams SET invite_code = SUBSTRING(md5(id::text || slug), 1, 10) WHERE invite_code = '';
	CREATE UNIQUE INDEX IF NOT EXISTS teams_invite_code_idx ON teams(invite_code) WHERE invite_code <> '';
	ALTER TABLE teams ADD COLUMN IF NOT EXISTS allow_link_join boolean NOT NULL DEFAULT true;
	ALTER TABLE teams ADD COLUMN IF NOT EXISTS require_admin_2fa boolean NOT NULL DEFAULT false;
	ALTER TABLE teams ADD COLUMN IF NOT EXISTS members_can_create_tracks boolean NOT NULL DEFAULT true;

	CREATE TABLE IF NOT EXISTS team_audit_logs (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
		actor_id uuid NOT NULL,
		actor_name text NOT NULL,
		action text NOT NULL,
		target text NOT NULL DEFAULT '',
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS team_audit_team_idx ON team_audit_logs(team_id, created_at DESC);`,

	// Migration 3: Unique @username login + uploaded photo avatars (stored cleanly in Postgres)
	`ALTER TABLE users ADD COLUMN IF NOT EXISTS username text NOT NULL DEFAULT '';
	UPDATE users
	SET username = COALESCE(NULLIF(LOWER(REGEXP_REPLACE(SPLIT_PART(email, '@', 1), '[^a-z0-9_.-]+', '', 'g')), ''), 'user') || '_' || SUBSTRING(id::text, 1, 4)
	WHERE username = '';
	CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users(LOWER(username)) WHERE username <> '';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT '';
	ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data bytea;
	ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime text NOT NULL DEFAULT '';`,
}

type Repo struct {
	pool *pgxpool.Pool
}

func NewRepo(pool *pgxpool.Pool) *Repo { return &Repo{pool: pool} }

func scanUser(row pgx.Row) (*domain.User, error) {
	u := &domain.User{}
	var prefsRaw, recRaw []byte
	err := row.Scan(
		&u.ID, &u.Username, &u.Email, &u.Name, &u.Bio, &u.Timezone, &u.AvatarColor, &u.AvatarURL, &prefsRaw,
		&u.PasswordHash, &u.Locale, &u.TOTPEnabled, &u.TOTPSecret, &u.TOTPPendingSecret, &recRaw, &u.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.NotifPrefs = domain.DefaultNotifPrefs()
	if len(prefsRaw) > 0 {
		_ = json.Unmarshal(prefsRaw, &u.NotifPrefs)
	}
	if len(recRaw) > 0 {
		_ = json.Unmarshal(recRaw, &u.TOTPRecoveryHashes)
	}
	if u.AvatarColor == "" {
		u.AvatarColor = "#0b6bde"
	}
	return u, nil
}

const userSelectCols = `id, username, email, name, bio, timezone, avatar_color, avatar_url, notif_prefs, password_hash, locale, totp_enabled, totp_secret, totp_pending_secret, totp_recovery_hashes, created_at`

func (r *Repo) Create(ctx context.Context, u *domain.User) error {
	if u.AvatarColor == "" {
		u.AvatarColor = "#0b6bde"
	}
	if u.Timezone == "" {
		u.Timezone = "Asia/Seoul"
	}
	prefsRaw, _ := json.Marshal(u.NotifPrefs)
	_, err := r.pool.Exec(ctx,
		`INSERT INTO users(id, username, email, name, bio, timezone, avatar_color, avatar_url, notif_prefs, password_hash, locale, totp_enabled, created_at)
		 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
		u.ID, u.Username, u.Email, u.Name, u.Bio, u.Timezone, u.AvatarColor, u.AvatarURL, prefsRaw, u.PasswordHash, u.Locale, u.TOTPEnabled, u.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return domain.ErrAlreadyExists
		}
	}
	return err
}

func (r *Repo) GetByEmail(ctx context.Context, email string) (*domain.User, error) {
	return scanUser(r.pool.QueryRow(ctx, `SELECT `+userSelectCols+` FROM users WHERE LOWER(email)=LOWER($1)`, email))
}

func (r *Repo) GetByLogin(ctx context.Context, identifier string) (*domain.User, error) {
	id := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(identifier), "@"))
	if id == "" {
		return nil, domain.ErrNotFound
	}
	return scanUser(r.pool.QueryRow(ctx, `SELECT `+userSelectCols+` FROM users WHERE LOWER(username)=$1 OR LOWER(email)=$1 LIMIT 1`, id))
}

func (r *Repo) GetByID(ctx context.Context, id string) (*domain.User, error) {
	return scanUser(r.pool.QueryRow(ctx, `SELECT `+userSelectCols+` FROM users WHERE id=$1`, id))
}

func (r *Repo) UpdateLocale(ctx context.Context, id, locale string) error {
	_, err := r.pool.Exec(ctx, `UPDATE users SET locale=$2 WHERE id=$1`, id, locale)
	return err
}

func (r *Repo) UpdateProfile(ctx context.Context, id string, patch domain.ProfilePatch) (*domain.User, error) {
	var prefsRaw []byte
	if patch.NotifPrefs != nil {
		prefsRaw, _ = json.Marshal(patch.NotifPrefs)
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE users SET
			username = COALESCE($2, username),
			name = COALESCE($3, name),
			bio = COALESCE($4, bio),
			timezone = COALESCE($5, timezone),
			avatar_color = COALESCE($6, avatar_color),
			locale = COALESCE($7, locale),
			notif_prefs = COALESCE($8::jsonb, notif_prefs)
		WHERE id = $1`,
		id, patch.Username, patch.Name, patch.Bio, patch.Timezone, patch.AvatarColor, patch.Locale,
		func() *string {
			if len(prefsRaw) == 0 {
				return nil
			}
			s := string(prefsRaw)
			return &s
		}(),
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return nil, domain.ErrAlreadyExists
		}
		return nil, err
	}
	return r.GetByID(ctx, id)
}

func (r *Repo) UpdateAvatar(ctx context.Context, id, avatarURL, mime string, data []byte) (*domain.User, error) {
	_, err := r.pool.Exec(ctx, `UPDATE users SET avatar_url=$2, avatar_mime=$3, avatar_data=$4 WHERE id=$1`, id, avatarURL, mime, data)
	if err != nil {
		return nil, err
	}
	return r.GetByID(ctx, id)
}

func (r *Repo) GetAvatar(ctx context.Context, id string) ([]byte, string, error) {
	var data []byte
	var mime string
	err := r.pool.QueryRow(ctx, `SELECT avatar_data, avatar_mime FROM users WHERE id=$1`, id).Scan(&data, &mime)
	if errors.Is(err, pgx.ErrNoRows) || len(data) == 0 {
		return nil, "", domain.ErrNotFound
	}
	if err != nil {
		return nil, "", err
	}
	if mime == "" {
		mime = "image/jpeg"
	}
	return data, mime, nil
}

func (r *Repo) UpdatePassword(ctx context.Context, id, newHash string) error {
	_, err := r.pool.Exec(ctx, `UPDATE users SET password_hash=$2 WHERE id=$1`, id, newHash)
	return err
}

func (r *Repo) DeleteUser(ctx context.Context, id string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM users WHERE id=$1`, id)
	return err
}

func (r *Repo) SetPendingTOTPSecret(ctx context.Context, id, secret string) error {
	_, err := r.pool.Exec(ctx, `UPDATE users SET totp_pending_secret=$2 WHERE id=$1`, id, secret)
	return err
}

func (r *Repo) ActivateTOTP(ctx context.Context, id, secret string, recoveryHashes []string) error {
	raw, _ := json.Marshal(recoveryHashes)
	_, err := r.pool.Exec(ctx, `
		UPDATE users SET totp_enabled=true, totp_secret=$2, totp_pending_secret='', totp_recovery_hashes=$3
		WHERE id=$1`, id, secret, raw)
	return err
}

func (r *Repo) DisableTOTP(ctx context.Context, id string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE users SET totp_enabled=false, totp_secret='', totp_pending_secret='', totp_recovery_hashes='[]'::jsonb
		WHERE id=$1`, id)
	return err
}

func (r *Repo) UpdateRecoveryHashes(ctx context.Context, id string, hashes []string) error {
	raw, _ := json.Marshal(hashes)
	_, err := r.pool.Exec(ctx, `UPDATE users SET totp_recovery_hashes=$2 WHERE id=$1`, id, raw)
	return err
}

func (r *Repo) CreateTOTPChallenge(ctx context.Context, tokenHash, userID string, expiresAt time.Time) error {
	_, _ = r.pool.Exec(ctx, `DELETE FROM totp_challenges WHERE expires_at < now()`)
	_, err := r.pool.Exec(ctx, `INSERT INTO totp_challenges(token_hash, user_id, expires_at) VALUES($1,$2,$3)`, tokenHash, userID, expiresAt)
	return err
}

func (r *Repo) ConsumeTOTPChallenge(ctx context.Context, tokenHash string) (string, error) {
	var userID string
	err := r.pool.QueryRow(ctx, `
		SELECT user_id FROM totp_challenges WHERE token_hash=$1 AND expires_at > now()`, tokenHash).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", domain.ErrUnauthorized
	}
	if err != nil {
		return "", err
	}
	return userID, nil
}

func (r *Repo) DeleteTOTPChallenge(ctx context.Context, tokenHash string) {
	_, _ = r.pool.Exec(ctx, `DELETE FROM totp_challenges WHERE token_hash=$1`, tokenHash)
}

func (r *Repo) Create_Session(ctx context.Context, s *domain.Session) error {
	_, err := r.pool.Exec(ctx,
		`INSERT INTO sessions(id, user_id, token_hash, user_agent, ip, expires_at, created_at)
		 VALUES($1,$2,$3,$4,$5,$6,$7)`,
		s.ID, s.UserID, s.TokenHash, s.UserAgent, s.IP, s.ExpiresAt, s.CreatedAt)
	return err
}

type SessionRepoAdapter struct{ *Repo }

func (a SessionRepoAdapter) Create(ctx context.Context, s *domain.Session) error {
	return a.Create_Session(ctx, s)
}

func (r *Repo) GetByTokenHash(ctx context.Context, hash string) (*domain.Session, error) {
	s := &domain.Session{}
	err := r.pool.QueryRow(ctx,
		`SELECT id, user_id, token_hash, user_agent, ip, expires_at, created_at FROM sessions WHERE token_hash=$1`, hash).
		Scan(&s.ID, &s.UserID, &s.TokenHash, &s.UserAgent, &s.IP, &s.ExpiresAt, &s.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	return s, err
}

func (r *Repo) ListByUser(ctx context.Context, userID string) ([]domain.Session, error) {
	rows, err := r.pool.Query(ctx,
		`SELECT id, user_id, token_hash, user_agent, ip, expires_at, created_at
		 FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Session{}
	for rows.Next() {
		var s domain.Session
		if err := rows.Scan(&s.ID, &s.UserID, &s.TokenHash, &s.UserAgent, &s.IP, &s.ExpiresAt, &s.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, nil
}

func (r *Repo) DeleteByID(ctx context.Context, userID, sessionID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM sessions WHERE id=$1 AND user_id=$2`, sessionID, userID)
	return err
}

func (r *Repo) DeleteOtherSessions(ctx context.Context, userID, keepTokenHash string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM sessions WHERE user_id=$1 AND token_hash <> $2`, userID, keepTokenHash)
	return err
}

func (r *Repo) DeleteByTokenHash(ctx context.Context, hash string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash=$1`, hash)
	return err
}

// Teams & Team Admin

func (r *Repo) CreateTeam(ctx context.Context, t *domain.Team, ownerID string) error {
	if t.InviteCode == "" {
		t.InviteCode = strings.ReplaceAll(uuid.NewString(), "-", "")[:10]
	}
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx,
		`INSERT INTO teams(id, slug, name, invite_code, allow_link_join, require_admin_2fa, members_can_create_tracks, created_at)
		 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
		t.ID, t.Slug, t.Name, t.InviteCode, t.AllowLinkJoin, t.RequireAdmin2FA, t.MembersCanCreateTracks, t.CreatedAt); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO memberships(team_id, user_id, role) VALUES($1,$2,'owner')`, t.ID, ownerID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type TeamRepoAdapter struct{ *Repo }

func (a TeamRepoAdapter) ListByUser(ctx context.Context, userID string) ([]domain.Team, error) {
	rows, err := a.pool.Query(ctx, `
		SELECT t.id, t.slug, t.name, t.invite_code, t.allow_link_join, t.require_admin_2fa, t.members_can_create_tracks, m.role,
		       (SELECT count(*) FROM memberships m2 WHERE m2.team_id = t.id) AS cnt,
		       t.created_at
		FROM teams t
		JOIN memberships m ON m.team_id = t.id
		WHERE m.user_id = $1
		ORDER BY t.created_at ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Team{}
	for rows.Next() {
		var t domain.Team
		var role string
		if err := rows.Scan(&t.ID, &t.Slug, &t.Name, &t.InviteCode, &t.AllowLinkJoin, &t.RequireAdmin2FA, &t.MembersCanCreateTracks, &role, &t.MemberCount, &t.CreatedAt); err != nil {
			return nil, err
		}
		t.MyRole = domain.TeamRole(role)
		out = append(out, t)
	}
	return out, nil
}

func (r *Repo) GetTeam(ctx context.Context, teamID, userID string) (*domain.Team, error) {
	var t domain.Team
	var role string
	err := r.pool.QueryRow(ctx, `
		SELECT t.id, t.slug, t.name, t.invite_code, t.allow_link_join, t.require_admin_2fa, t.members_can_create_tracks, m.role,
		       (SELECT count(*) FROM memberships m2 WHERE m2.team_id = t.id) AS cnt,
		       t.created_at
		FROM teams t
		JOIN memberships m ON m.team_id = t.id AND m.user_id = $2
		WHERE t.id = $1`, teamID, userID).
		Scan(&t.ID, &t.Slug, &t.Name, &t.InviteCode, &t.AllowLinkJoin, &t.RequireAdmin2FA, &t.MembersCanCreateTracks, &role, &t.MemberCount, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	t.MyRole = domain.TeamRole(role)
	return &t, nil
}

func (r *Repo) UpdateTeam(ctx context.Context, teamID string, patch domain.TeamPatch) (*domain.Team, error) {
	var t domain.Team
	err := r.pool.QueryRow(ctx, `
		UPDATE teams SET
			name = COALESCE($2, name),
			allow_link_join = COALESCE($3, allow_link_join),
			require_admin_2fa = COALESCE($4, require_admin_2fa),
			members_can_create_tracks = COALESCE($5, members_can_create_tracks)
		WHERE id = $1
		RETURNING id, slug, name, invite_code, allow_link_join, require_admin_2fa, members_can_create_tracks, created_at`,
		teamID, patch.Name, patch.AllowLinkJoin, patch.RequireAdmin2FA, patch.MembersCanCreateTracks).
		Scan(&t.ID, &t.Slug, &t.Name, &t.InviteCode, &t.AllowLinkJoin, &t.RequireAdmin2FA, &t.MembersCanCreateTracks, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	return &t, err
}

func (r *Repo) ResetInviteCode(ctx context.Context, teamID, newCode string) (string, error) {
	_, err := r.pool.Exec(ctx, `UPDATE teams SET invite_code=$2 WHERE id=$1`, teamID, newCode)
	return newCode, err
}

func (r *Repo) JoinByInviteCode(ctx context.Context, code, userID string) (*domain.Team, error) {
	var t domain.Team
	err := r.pool.QueryRow(ctx, `
		SELECT id, slug, name, invite_code, allow_link_join, require_admin_2fa, members_can_create_tracks, created_at
		FROM teams WHERE invite_code=$1`, strings.TrimSpace(code)).
		Scan(&t.ID, &t.Slug, &t.Name, &t.InviteCode, &t.AllowLinkJoin, &t.RequireAdmin2FA, &t.MembersCanCreateTracks, &t.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if !t.AllowLinkJoin {
		return nil, domain.ErrForbidden
	}
	_, err = r.pool.Exec(ctx, `
		INSERT INTO memberships(team_id, user_id, role) VALUES($1,$2,'member')
		ON CONFLICT (team_id, user_id) DO NOTHING`, t.ID, userID)
	if err != nil {
		return nil, err
	}
	t.MyRole = domain.RoleMember
	return &t, nil
}

func (r *Repo) DeleteTeam(ctx context.Context, teamID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM teams WHERE id=$1`, teamID)
	return err
}

func (r *Repo) GetMemberRole(ctx context.Context, teamID, userID string) (domain.TeamRole, error) {
	var role string
	err := r.pool.QueryRow(ctx, `SELECT role FROM memberships WHERE team_id=$1 AND user_id=$2`, teamID, userID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", domain.ErrNotFound
	}
	return domain.TeamRole(role), err
}

func (r *Repo) ListMembers(ctx context.Context, teamID string) ([]domain.TeamMember, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT u.id, u.username, u.email, u.name, u.avatar_color, u.avatar_url, m.role, u.totp_enabled, m.joined_at
		FROM memberships m JOIN users u ON u.id = m.user_id
		WHERE m.team_id = $1
		ORDER BY CASE m.role WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 WHEN 'editor' THEN 3 WHEN 'member' THEN 3 ELSE 4 END, m.joined_at ASC`, teamID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.TeamMember{}
	for rows.Next() {
		var m domain.TeamMember
		var role string
		if err := rows.Scan(&m.UserID, &m.Username, &m.Email, &m.Name, &m.AvatarColor, &m.AvatarURL, &role, &m.TOTPEnabled, &m.JoinedAt); err != nil {
			return nil, err
		}
		m.Role = domain.TeamRole(role)
		out = append(out, m)
	}
	return out, nil
}

func (r *Repo) AddMemberByEmail(ctx context.Context, teamID, identifier string, role domain.TeamRole) (*domain.TeamMember, error) {
	u, err := r.GetByLogin(ctx, identifier)
	if err != nil {
		return nil, err
	}
	_, err = r.pool.Exec(ctx,
		`INSERT INTO memberships(team_id, user_id, role) VALUES($1,$2,$3)
		 ON CONFLICT (team_id, user_id) DO UPDATE SET role=EXCLUDED.role`,
		teamID, u.ID, string(role))
	if err != nil {
		return nil, err
	}
	return &domain.TeamMember{
		UserID:      u.ID,
		Username:    u.Username,
		Email:       u.Email,
		Name:        u.Name,
		AvatarColor: u.AvatarColor,
		AvatarURL:   u.AvatarURL,
		Role:        role,
		TOTPEnabled: u.TOTPEnabled,
		JoinedAt:    time.Now().UTC(),
	}, nil
}

func (r *Repo) UpdateMemberRole(ctx context.Context, teamID, userID string, role domain.TeamRole) error {
	_, err := r.pool.Exec(ctx, `UPDATE memberships SET role=$3 WHERE team_id=$1 AND user_id=$2`, teamID, userID, string(role))
	return err
}

func (r *Repo) RemoveMember(ctx context.Context, teamID, userID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM memberships WHERE team_id=$1 AND user_id=$2 AND role <> 'owner'`, teamID, userID)
	return err
}

func (r *Repo) TransferOwnership(ctx context.Context, teamID, fromUserID, toUserID string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx, `UPDATE memberships SET role='owner' WHERE team_id=$1 AND user_id=$2`, teamID, toUserID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	if _, err := tx.Exec(ctx, `UPDATE memberships SET role='admin' WHERE team_id=$1 AND user_id=$2`, teamID, fromUserID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repo) RecordAudit(ctx context.Context, teamID, actorID, actorName, action, target string) {
	_, _ = r.pool.Exec(ctx, `
		INSERT INTO team_audit_logs(id, team_id, actor_id, actor_name, action, target)
		VALUES($1,$2,$3,$4,$5,$6)`,
		uuid.NewString(), teamID, actorID, actorName, action, target)
}

func (r *Repo) ListAuditLogs(ctx context.Context, teamID string, limit int) ([]domain.TeamAuditLog, error) {
	if limit <= 0 || limit > 100 {
		limit = 25
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, team_id, actor_id, actor_name, action, target, created_at
		FROM team_audit_logs WHERE team_id=$1 ORDER BY created_at DESC LIMIT $2`, teamID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.TeamAuditLog{}
	for rows.Next() {
		var l domain.TeamAuditLog
		if err := rows.Scan(&l.ID, &l.TeamID, &l.ActorID, &l.ActorName, &l.Action, &l.Target, &l.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, nil
}

func (r *Repo) GetTeamContentCounts(ctx context.Context, teamID string) (tracks int, docs int) {
	_ = r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM tracks WHERE team_id::text=$1`, teamID).Scan(&tracks)
	_ = r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM notes WHERE team_id::text=$1`, teamID).Scan(&docs)
	return tracks, docs
}
