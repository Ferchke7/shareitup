package domain

import (
	"context"
	"errors"
	"time"
)

var (
	ErrNotFound     = errors.New("not found")
	ErrForbidden    = errors.New("forbidden")
	ErrInvalidInput = errors.New("invalid input")
)

type TrackKind string

const (
	KindTogether   TrackKind = "together"
	KindIndividual TrackKind = "individual"
	KindTasks      TrackKind = "tasks"
)

type PlanningUnit string

const (
	UnitHours    PlanningUnit = "hours"
	UnitPages    PlanningUnit = "pages"
	UnitLectures PlanningUnit = "lectures"
	UnitProblems PlanningUnit = "problems"
)

type ItemMode string

const (
	ItemModeSharedProgress ItemMode = "shared_progress" // everyone tracks 0..100%
	ItemModeAssignedTask   ItemMode = "assigned_task"   // Jira-style: claim / assign + status
)

// Three main user roles (+ owner alias for creator): admin | editor | guest
func NormalizeTrackRole(r string) string {
	switch r {
	case "owner":
		return "owner"
	case "admin":
		return "admin"
	case "guest", "observer":
		return "guest"
	default:
		return "editor"
	}
}

func IsAdminTrackRole(r string) bool {
	nr := NormalizeTrackRole(r)
	return nr == "owner" || nr == "admin"
}

func CanEditTrackRole(r string) bool {
	return NormalizeTrackRole(r) != "guest"
}

type BundleStep struct {
	Label  string `json:"label"`
	Weight int    `json:"weight"`
	Done   bool   `json:"done"`
}

type Track struct {
	ID               string       `json:"id"`
	TeamID           string       `json:"team_id"`
	OwnerID          string       `json:"owner_id"`
	Title            string       `json:"title"`
	Description      string       `json:"description"`
	Kind             TrackKind    `json:"kind"`
	PlanningUnit     PlanningUnit `json:"planning_unit"`
	ItemPolicy       string       `json:"item_policy"`
	DueDate          string       `json:"due_date"`
	Status           string       `json:"status"`
	ParticipantCount int          `json:"participant_count"`
	ItemCount        int          `json:"item_count"`
	MyProgress       int          `json:"my_progress"`
	CreatedAt        time.Time    `json:"created_at"`
}

type Participant struct {
	TrackID   string    `json:"track_id"`
	UserID    string    `json:"user_id"`
	Username  string    `json:"username"`
	UserName  string    `json:"user_name"`
	UserEmail string    `json:"user_email"`
	AvatarURL string    `json:"avatar_url"`
	Role      string    `json:"role"`
	Overall   int       `json:"overall"`
	JoinedAt  time.Time `json:"joined_at"`
}

type TrackInvite struct {
	ID           string    `json:"id"`
	TrackID      string    `json:"track_id"`
	TrackTitle   string    `json:"track_title"`
	TrackKind    TrackKind `json:"track_kind"`
	InviterID    string    `json:"inviter_id"`
	InviterName  string    `json:"inviter_name"`
	InviteeEmail string    `json:"invitee_email"`
	Role         string    `json:"role"`
	Message      string    `json:"message"`
	Status       string    `json:"status"`
	CreatedAt    time.Time `json:"created_at"`
}

type TrackPatch struct {
	Title        *string       `json:"title,omitempty"`
	Description  *string       `json:"description,omitempty"`
	Kind         *TrackKind    `json:"kind,omitempty"`
	PlanningUnit *PlanningUnit `json:"planning_unit,omitempty"`
	DueDate      *string       `json:"due_date,omitempty"`
	Status       *string       `json:"status,omitempty"`
}

type ImportChapterInput struct {
	GroupName      string       `json:"group_name"`
	Title          string       `json:"title"`
	Description    string       `json:"description,omitempty"`
	UnitSize       float64      `json:"unit_size"`
	NormHours      float64      `json:"norm_hours"`
	Priority       int          `json:"priority"`
	SequentialPrev bool         `json:"sequential_prev"`
	StudyBundle    []BundleStep `json:"study_bundle,omitempty"`
}

type Item struct {
	ID           string         `json:"id"`
	TrackID      string         `json:"track_id"`
	GroupName    string         `json:"group_name"`
	Title        string         `json:"title"`
	Description  string         `json:"description"`
	ItemMode     ItemMode       `json:"item_mode"` // shared_progress | assigned_task
	UnitSize     float64        `json:"unit_size"`
	NormHours    float64        `json:"norm_hours"`
	Priority     int            `json:"priority"` // 1=high, 2=normal, 3=low
	Difficulty   string         `json:"difficulty"`
	TaskStatus   string         `json:"task_status"` // todo | in_progress | in_review | done
	AssigneeID   string         `json:"assignee_id"`
	AssigneeName string         `json:"assignee_name"`
	AddedByName  string         `json:"added_by_name"`
	OrderIndex   int            `json:"order_index"`
	DependsOn    []string       `json:"depends_on"`
	PlannedStart string         `json:"planned_start"` // optional custom YYYY-MM-DD
	DueDate      string         `json:"due_date"`      // optional custom YYYY-MM-DD
	StudyBundle  []BundleStep   `json:"study_bundle"`
	MyPercent    int            `json:"my_percent"`
	TeamPercents map[string]int `json:"team_percents"`
	CreatedAt    time.Time      `json:"created_at"`
}

type ItemPatch struct {
	Title        *string   `json:"title,omitempty"`
	Description  *string   `json:"description,omitempty"`
	GroupName    *string   `json:"group_name,omitempty"`
	ItemMode     *ItemMode `json:"item_mode,omitempty"`
	TaskStatus   *string   `json:"task_status,omitempty"`
	AssigneeID   *string   `json:"assignee_id,omitempty"`
	AssigneeName *string   `json:"assignee_name,omitempty"`
	Priority     *int      `json:"priority,omitempty"`
	UnitSize     *float64  `json:"unit_size,omitempty"`
	NormHours    *float64  `json:"norm_hours,omitempty"`
	DependsOn    *[]string `json:"depends_on,omitempty"`
	PlannedStart *string   `json:"planned_start,omitempty"`
	DueDate      *string   `json:"due_date,omitempty"`
	OrderIndex   *int      `json:"order_index,omitempty"`
}

type TrackEvent struct {
	ID          string    `json:"id"`
	TrackID     string    `json:"track_id"`
	ActorID     string    `json:"actor_id"`
	ActorName   string    `json:"actor_name"`
	ActorAvatar string    `json:"actor_avatar_url,omitempty"`
	Category    string    `json:"category"` // track | plan | item | progress | member | doc
	Action      string    `json:"action"`
	TargetID    string    `json:"target_id,omitempty"`
	TargetTitle string    `json:"target_title,omitempty"`
	Details     string    `json:"details,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type ProgressChange struct {
	ID          string    `json:"id"`
	TrackID     string    `json:"track_id"`
	ItemID      string    `json:"item_id"`
	ItemTitle   string    `json:"item_title"`
	UserID      string    `json:"user_id"`
	UserName    string    `json:"user_name"`
	FromPercent int       `json:"from_percent"`
	ToPercent   int       `json:"to_percent"`
	ActualHours float64   `json:"actual_hours"`
	Comment     string    `json:"comment"`
	NoteID      string    `json:"note_id,omitempty"`
	NoteTitle   string    `json:"note_title,omitempty"`
	RevisionNum int       `json:"revision_num,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type TrackSnapshot struct {
	Track        Track            `json:"track"`
	MyRole       string           `json:"my_role"`
	Participants []Participant    `json:"participants"`
	Items        []Item           `json:"items"`
	History      []ProgressChange `json:"history"`
	Events       []TrackEvent     `json:"events"`
}

type Notification struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	UserEmail string    `json:"user_email"`
	Kind      string    `json:"kind"` // invite | invite_accepted | invite_declined | item_added | task_assigned | task_updated | progress | doc_created | doc_updated
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	ActorName string    `json:"actor_name"`
	TrackID   string    `json:"track_id,omitempty"`
	ItemID    string    `json:"item_id,omitempty"`
	NoteID    string    `json:"note_id,omitempty"`
	InviteID  string    `json:"invite_id,omitempty"`
	IsRead    bool      `json:"is_read"`
	CreatedAt time.Time `json:"created_at"`
}

type TrackRepo interface {
	CreateTrack(ctx context.Context, t *Track, ownerName, ownerEmail string) error
	UpdateTrack(ctx context.Context, trackID string, patch TrackPatch) (*Track, error)
	ListTracks(ctx context.Context, teamID, userID string) ([]Track, error)
	GetTrack(ctx context.Context, trackID, userID string) (*Track, error)
	HasTrackAccess(ctx context.Context, trackID, userID string) (bool, error)
	ResolveUserByLogin(ctx context.Context, identifier string) (userID, email, username string, ok bool)
	GetParticipantRole(ctx context.Context, trackID, userID string) (string, error)
	ListParticipants(ctx context.Context, trackID string) ([]Participant, error)
	AddParticipant(ctx context.Context, p Participant) error
	UpdateParticipantRole(ctx context.Context, trackID, userID, role string) error
	RemoveParticipant(ctx context.Context, trackID, userID string) error

	CreateInvite(ctx context.Context, inv *TrackInvite) error
	ListInvitesByEmail(ctx context.Context, email, username string) ([]TrackInvite, error)
	RespondInvite(ctx context.Context, inviteID, email, username, userID, userName, status string) (*TrackInvite, error)

	CreateItem(ctx context.Context, it *Item) error
	GetItem(ctx context.Context, trackID, itemID string) (*Item, error)
	UpdateItem(ctx context.Context, trackID, itemID string, patch ItemPatch) error
	DeleteItem(ctx context.Context, trackID, itemID string) error
	ListItems(ctx context.Context, trackID, userID string) ([]Item, error)
	UpdateProgress(ctx context.Context, ch *ProgressChange, bundle []BundleStep) error
	ClaimTask(ctx context.Context, itemID, userID, userName, status string) error
	ListHistory(ctx context.Context, trackID string, limit int) ([]ProgressChange, error)
	ListRecentTeamHistory(ctx context.Context, teamID, userID string, limit int) ([]ProgressChange, error)

	RecordTrackEvent(ctx context.Context, ev *TrackEvent) error
	ListTrackEvents(ctx context.Context, trackID, category string, limit int) ([]TrackEvent, error)

	CreateNotification(ctx context.Context, n *Notification) error
	ListNotifications(ctx context.Context, userID, email string, limit int) ([]Notification, error)
	MarkNotificationRead(ctx context.Context, id, userID, email string) error
	MarkAllNotificationsRead(ctx context.Context, userID, email string) error
	EmitEvent(ctx context.Context, payload map[string]any)
}
