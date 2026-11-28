package domain

import (
	"context"
	"errors"
	"time"
)

var (
	ErrNotFound      = errors.New("not found")
	ErrAlreadyExists = errors.New("already exists")
	ErrUnauthorized  = errors.New("invalid credentials")
	ErrForbidden     = errors.New("forbidden")
	ErrInvalidInput  = errors.New("invalid input")
)

type TeamRole string

const (
	RoleOwner  TeamRole = "owner"
	RoleAdmin  TeamRole = "admin"
	RoleEditor TeamRole = "editor"
	RoleMember TeamRole = "member"
	RoleGuest  TeamRole = "guest"
)

func NormalizeRole(r TeamRole) TeamRole {
	switch r {
	case RoleOwner:
		return RoleOwner
	case RoleAdmin:
		return RoleAdmin
	case RoleEditor, RoleMember:
		return RoleEditor
	case RoleGuest:
		return RoleGuest
	default:
		return RoleEditor
	}
}

func (r TeamRole) Rank() int {
	switch r {
	case RoleOwner:
		return 4
	case RoleAdmin:
		return 3
	case RoleEditor, RoleMember:
		return 2
	case RoleGuest:
		return 1
	default:
		return 0
	}
}

type NotifPrefs struct {
	Invites  bool `json:"invites"`
	Tasks    bool `json:"tasks"`
	Progress bool `json:"progress"`
	Docs     bool `json:"docs"`
	Sound    bool `json:"sound"`
}

func DefaultNotifPrefs() NotifPrefs {
	return NotifPrefs{Invites: true, Tasks: true, Progress: true, Docs: true, Sound: true}
}

type User struct {
	ID                 string     `json:"id"`
	Username           string     `json:"username"`
	Email              string     `json:"email"`
	Name               string     `json:"name"`
	Bio                string     `json:"bio"`
	Timezone           string     `json:"timezone"`
	AvatarColor        string     `json:"avatar_color"`
	AvatarURL          string     `json:"avatar_url"`
	NotifPrefs         NotifPrefs `json:"notif_prefs"`
	PasswordHash       string     `json:"-"`
	Locale             string     `json:"locale"`
	TOTPEnabled        bool       `json:"totp_enabled"`
	TOTPSecret         string     `json:"-"`
	TOTPPendingSecret  string     `json:"-"`
	TOTPRecoveryHashes []string   `json:"-"`
	CreatedAt          time.Time  `json:"created_at"`
}

type ProfilePatch struct {
	Username    *string     `json:"username,omitempty"`
	Name        *string     `json:"name,omitempty"`
	Bio         *string     `json:"bio,omitempty"`
	Timezone    *string     `json:"timezone,omitempty"`
	AvatarColor *string     `json:"avatar_color,omitempty"`
	Locale      *string     `json:"locale,omitempty"`
	NotifPrefs  *NotifPrefs `json:"notif_prefs,omitempty"`
}

type Session struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	TokenHash string    `json:"-"`
	UserAgent string    `json:"user_agent"`
	IP        string    `json:"ip"`
	IsCurrent bool      `json:"is_current"`
	ExpiresAt time.Time `json:"expires_at"`
	CreatedAt time.Time `json:"created_at"`
}

type Team struct {
	ID                     string    `json:"id"`
	Slug                   string    `json:"slug"`
	Name                   string    `json:"name"`
	InviteCode             string    `json:"invite_code,omitempty"`
	AllowLinkJoin          bool      `json:"allow_link_join"`
	RequireAdmin2FA        bool      `json:"require_admin_2fa"`
	MembersCanCreateTracks bool      `json:"members_can_create_tracks"`
	MemberCount            int       `json:"member_count"`
	MyRole                 TeamRole  `json:"my_role,omitempty"`
	CreatedAt              time.Time `json:"created_at"`
}

type TeamPatch struct {
	Name                   *string `json:"name,omitempty"`
	AllowLinkJoin          *bool   `json:"allow_link_join,omitempty"`
	RequireAdmin2FA        *bool   `json:"require_admin_2fa,omitempty"`
	MembersCanCreateTracks *bool   `json:"members_can_create_tracks,omitempty"`
}

type TeamMember struct {
	UserID      string    `json:"user_id"`
	Username    string    `json:"username"`
	Email       string    `json:"email"`
	Name        string    `json:"name"`
	AvatarColor string    `json:"avatar_color"`
	AvatarURL   string    `json:"avatar_url"`
	Role        TeamRole  `json:"role"`
	TOTPEnabled bool      `json:"totp_enabled"`
	JoinedAt    time.Time `json:"joined_at"`
}

type TeamAuditLog struct {
	ID        string    `json:"id"`
	TeamID    string    `json:"team_id"`
	ActorID   string    `json:"actor_id"`
	ActorName string    `json:"actor_name"`
	Action    string    `json:"action"`
	Target    string    `json:"target"`
	CreatedAt time.Time `json:"created_at"`
}

type TeamAdminSnapshot struct {
	Team      Team           `json:"team"`
	Members   []TeamMember   `json:"members"`
	AuditLogs []TeamAuditLog `json:"audit_logs"`
	Stats     TeamAdminStats `json:"stats"`
}

type TeamAdminStats struct {
	MemberCount int `json:"member_count"`
	AdminCount  int `json:"admin_count"`
	TOTPCount   int `json:"totp_count"`
	TrackCount  int `json:"track_count"`
	DocCount    int `json:"doc_count"`
}

type UserRepo interface {
	Create(ctx context.Context, u *User) error
	GetByEmail(ctx context.Context, email string) (*User, error)
	GetByLogin(ctx context.Context, identifier string) (*User, error)
	GetByID(ctx context.Context, id string) (*User, error)
	UpdateLocale(ctx context.Context, id, locale string) error
	UpdateProfile(ctx context.Context, id string, patch ProfilePatch) (*User, error)
	UpdateAvatar(ctx context.Context, id, avatarURL, mime string, data []byte) (*User, error)
	GetAvatar(ctx context.Context, id string) (data []byte, mime string, err error)
	UpdatePassword(ctx context.Context, id, newHash string) error
	DeleteUser(ctx context.Context, id string) error

	SetPendingTOTPSecret(ctx context.Context, id, secret string) error
	ActivateTOTP(ctx context.Context, id, secret string, recoveryHashes []string) error
	DisableTOTP(ctx context.Context, id string) error
	UpdateRecoveryHashes(ctx context.Context, id string, hashes []string) error

	CreateTOTPChallenge(ctx context.Context, tokenHash, userID string, expiresAt time.Time) error
	ConsumeTOTPChallenge(ctx context.Context, tokenHash string) (string, error)
	DeleteTOTPChallenge(ctx context.Context, tokenHash string)
}

type SessionRepo interface {
	Create(ctx context.Context, s *Session) error
	GetByTokenHash(ctx context.Context, hash string) (*Session, error)
	ListByUser(ctx context.Context, userID string) ([]Session, error)
	DeleteByID(ctx context.Context, userID, sessionID string) error
	DeleteOtherSessions(ctx context.Context, userID, keepTokenHash string) error
	DeleteByTokenHash(ctx context.Context, hash string) error
}

type TeamRepo interface {
	CreateTeam(ctx context.Context, t *Team, ownerID string) error
	GetTeam(ctx context.Context, teamID, userID string) (*Team, error)
	ListByUser(ctx context.Context, userID string) ([]Team, error)
	UpdateTeam(ctx context.Context, teamID string, patch TeamPatch) (*Team, error)
	ResetInviteCode(ctx context.Context, teamID, newCode string) (string, error)
	JoinByInviteCode(ctx context.Context, code, userID string) (*Team, error)
	DeleteTeam(ctx context.Context, teamID string) error

	GetMemberRole(ctx context.Context, teamID, userID string) (TeamRole, error)
	ListMembers(ctx context.Context, teamID string) ([]TeamMember, error)
	AddMemberByEmail(ctx context.Context, teamID, email string, role TeamRole) (*TeamMember, error)
	UpdateMemberRole(ctx context.Context, teamID, userID string, role TeamRole) error
	RemoveMember(ctx context.Context, teamID, userID string) error
	TransferOwnership(ctx context.Context, teamID, fromUserID, toUserID string) error

	RecordAudit(ctx context.Context, teamID, actorID, actorName, action, target string)
	ListAuditLogs(ctx context.Context, teamID string, limit int) ([]TeamAuditLog, error)
	GetTeamContentCounts(ctx context.Context, teamID string) (tracks int, docs int)
}

type PasswordHasher interface {
	Hash(password string) (string, error)
	Verify(password, encoded string) bool
}
