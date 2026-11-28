package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shareitup/services/track/internal/domain"
)

var Migrations = []string{
	`CREATE TABLE IF NOT EXISTS tracks (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL,
		owner_id uuid NOT NULL,
		title text NOT NULL,
		description text NOT NULL DEFAULT '',
		kind text NOT NULL DEFAULT 'together',
		planning_unit text NOT NULL DEFAULT 'hours',
		item_policy text NOT NULL DEFAULT 'participants',
		due_date text NOT NULL DEFAULT '',
		status text NOT NULL DEFAULT 'active',
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS tracks_team_idx ON tracks(team_id);

	CREATE TABLE IF NOT EXISTS track_participants (
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		user_id uuid NOT NULL,
		user_name text NOT NULL,
		user_email text NOT NULL DEFAULT '',
		role text NOT NULL DEFAULT 'participant',
		joined_at timestamptz NOT NULL DEFAULT now(),
		PRIMARY KEY (track_id, user_id)
	);

	CREATE TABLE IF NOT EXISTS track_invites (
		id uuid PRIMARY KEY,
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		inviter_id uuid NOT NULL,
		inviter_name text NOT NULL,
		invitee_email text NOT NULL,
		message text NOT NULL DEFAULT '',
		status text NOT NULL DEFAULT 'pending',
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS track_invites_email_idx ON track_invites(invitee_email);

	CREATE TABLE IF NOT EXISTS track_items (
		id uuid PRIMARY KEY,
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		group_name text NOT NULL DEFAULT 'General',
		title text NOT NULL,
		unit_size double precision NOT NULL DEFAULT 2.0,
		norm_hours double precision NOT NULL DEFAULT 2.0,
		priority int NOT NULL DEFAULT 2,
		difficulty text NOT NULL DEFAULT '',
		task_status text NOT NULL DEFAULT 'open',
		claimed_by text NOT NULL DEFAULT '',
		added_by_name text NOT NULL DEFAULT '',
		order_index int NOT NULL DEFAULT 0,
		depends_on jsonb NOT NULL DEFAULT '[]'::jsonb,
		study_bundle jsonb NOT NULL DEFAULT '[]'::jsonb,
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS track_items_track_idx ON track_items(track_id);

	CREATE TABLE IF NOT EXISTS item_progress (
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		item_id uuid NOT NULL REFERENCES track_items(id) ON DELETE CASCADE,
		user_id uuid NOT NULL,
		percent int NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
		bundle_state jsonb NOT NULL DEFAULT '[]'::jsonb,
		updated_at timestamptz NOT NULL DEFAULT now(),
		PRIMARY KEY (item_id, user_id)
	);

	CREATE TABLE IF NOT EXISTS progress_changes (
		id uuid PRIMARY KEY,
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		item_id uuid NOT NULL REFERENCES track_items(id) ON DELETE CASCADE,
		user_id uuid NOT NULL,
		user_name text NOT NULL,
		from_percent int NOT NULL,
		to_percent int NOT NULL,
		actual_hours double precision NOT NULL DEFAULT 0,
		comment text NOT NULL DEFAULT '',
		note_id text NOT NULL DEFAULT '',
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS progress_changes_track_idx ON progress_changes(track_id, created_at DESC);`,

	// Migration 2: Per-item mode (shared_progress vs Jira-style assigned_task) + doc revision metadata on progress changes
	`ALTER TABLE track_items ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
	ALTER TABLE track_items ADD COLUMN IF NOT EXISTS item_mode text NOT NULL DEFAULT 'shared_progress';
	ALTER TABLE track_items ADD COLUMN IF NOT EXISTS assignee_name text NOT NULL DEFAULT '';
	ALTER TABLE progress_changes ADD COLUMN IF NOT EXISTS note_title text NOT NULL DEFAULT '';
	ALTER TABLE progress_changes ADD COLUMN IF NOT EXISTS revision_num int NOT NULL DEFAULT 0;`,

	// Migration 3: Persistent real-time notifications table (cross-service via Postgres LISTEN/NOTIFY)
	`CREATE TABLE IF NOT EXISTS notifications (
		id uuid PRIMARY KEY,
		user_id text NOT NULL DEFAULT '',
		user_email text NOT NULL DEFAULT '',
		kind text NOT NULL,
		title text NOT NULL,
		body text NOT NULL DEFAULT '',
		actor_name text NOT NULL DEFAULT '',
		track_id text NOT NULL DEFAULT '',
		item_id text NOT NULL DEFAULT '',
		note_id text NOT NULL DEFAULT '',
		invite_id text NOT NULL DEFAULT '',
		is_read boolean NOT NULL DEFAULT false,
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, created_at DESC);
	CREATE INDEX IF NOT EXISTS notifications_email_idx ON notifications(user_email, created_at DESC);`,

	// Migration 4: Flexible item plan dates, 3-role invite support (admin/editor/guest), and full track_events audit trail
	`ALTER TABLE track_items ADD COLUMN IF NOT EXISTS planned_start text NOT NULL DEFAULT '';
	ALTER TABLE track_items ADD COLUMN IF NOT EXISTS due_date text NOT NULL DEFAULT '';
	ALTER TABLE track_invites ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'editor';

	CREATE TABLE IF NOT EXISTS track_events (
		id uuid PRIMARY KEY,
		track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
		actor_id text NOT NULL DEFAULT '',
		actor_name text NOT NULL DEFAULT '',
		category text NOT NULL DEFAULT 'track',
		action text NOT NULL,
		target_id text NOT NULL DEFAULT '',
		target_title text NOT NULL DEFAULT '',
		details text NOT NULL DEFAULT '',
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS track_events_track_idx ON track_events(track_id, created_at DESC);`,
}

type Repo struct{ pool *pgxpool.Pool }

func NewRepo(pool *pgxpool.Pool) *Repo { return &Repo{pool: pool} }

func (r *Repo) CreateTrack(ctx context.Context, t *domain.Track, ownerName, ownerEmail string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx,
		`INSERT INTO tracks(id,team_id,owner_id,title,description,kind,planning_unit,item_policy,due_date,status,created_at)
		 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		t.ID, t.TeamID, t.OwnerID, t.Title, t.Description, string(t.Kind), string(t.PlanningUnit), t.ItemPolicy, t.DueDate, t.Status, t.CreatedAt)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx,
		`INSERT INTO track_participants(track_id,user_id,user_name,user_email,role) VALUES($1,$2,$3,$4,'owner')`,
		t.ID, t.OwnerID, ownerName, ownerEmail)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repo) UpdateTrack(ctx context.Context, trackID string, patch domain.TrackPatch) (*domain.Track, error) {
	var kindPtr, unitPtr *string
	if patch.Kind != nil {
		s := string(*patch.Kind)
		kindPtr = &s
	}
	if patch.PlanningUnit != nil {
		s := string(*patch.PlanningUnit)
		unitPtr = &s
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE tracks SET
			title = COALESCE($2, title),
			description = COALESCE($3, description),
			kind = COALESCE($4, kind),
			planning_unit = COALESCE($5, planning_unit),
			due_date = COALESCE($6, due_date),
			status = COALESCE($7, status)
		WHERE id = $1`,
		trackID, patch.Title, patch.Description, kindPtr, unitPtr, patch.DueDate, patch.Status)
	if err != nil {
		return nil, err
	}
	return r.GetTrack(ctx, trackID, "")
}

func (r *Repo) GetParticipantRole(ctx context.Context, trackID, userID string) (string, error) {
	if userID == "" {
		return "editor", nil
	}
	var role string
	err := r.pool.QueryRow(ctx, `SELECT role FROM track_participants WHERE track_id=$1 AND user_id=$2`, trackID, userID).Scan(&role)
	if err == nil {
		return domain.NormalizeTrackRole(role), nil
	}
	// Check if user is the track owner
	var ownerID, teamID string
	err = r.pool.QueryRow(ctx, `SELECT owner_id::text, team_id::text FROM tracks WHERE id=$1`, trackID).Scan(&ownerID, &teamID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", domain.ErrNotFound
	}
	if err != nil {
		return "", err
	}
	if ownerID == userID {
		return "owner", nil
	}
	// Fallback to team membership role (if memberships table exists in shared DB)
	var teamRole string
	if err := r.pool.QueryRow(ctx, `SELECT role FROM memberships WHERE team_id::text=$1 AND user_id::text=$2`, teamID, userID).Scan(&teamRole); err == nil {
		return domain.NormalizeTrackRole(teamRole), nil
	}
	return "guest", nil
}

func (r *Repo) HasTrackAccess(ctx context.Context, trackID, userID string) (bool, error) {
	if userID == "" {
		return true, nil
	}
	var ok bool
	err := r.pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM tracks t
			WHERE t.id = $1 AND (
				t.owner_id::text = $2
				OR EXISTS (SELECT 1 FROM track_participants p WHERE p.track_id = t.id AND p.user_id::text = $2)
				OR EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = t.team_id AND m.user_id::text = $2)
			)
		)`, trackID, userID).Scan(&ok)
	return ok, err
}

func (r *Repo) ResolveUserByLogin(ctx context.Context, identifier string) (userID, email, username string, ok bool) {
	ident := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(identifier), "@"))
	if ident == "" {
		return "", "", "", false
	}
	err := r.pool.QueryRow(ctx, `
		SELECT id::text, email, COALESCE(username, '')
		FROM users
		WHERE LOWER(username) = $1 OR LOWER(email) = $1
		LIMIT 1`, ident).Scan(&userID, &email, &username)
	if err != nil {
		return "", "", "", false
	}
	return userID, email, username, true
}

func (r *Repo) ListTracks(ctx context.Context, teamID, userID string) ([]domain.Track, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT t.id, t.team_id, t.owner_id, t.title, t.description, t.kind, t.planning_unit, t.item_policy, t.due_date, t.status, t.created_at,
		       (SELECT count(*) FROM track_participants p WHERE p.track_id = t.id) AS pcnt,
		       (SELECT count(*) FROM track_items i WHERE i.track_id = t.id) AS icnt,
		       COALESCE((
		         SELECT ROUND(AVG(COALESCE(ip.percent,0)))::int
		         FROM track_items i
		         LEFT JOIN item_progress ip ON ip.item_id = i.id AND ip.user_id::text = $2
		         WHERE i.track_id = t.id
		       ), 0) AS my_pct
		FROM tracks t
		WHERE (
		        t.team_id::text = $1
		        AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = t.team_id AND m.user_id::text = $2)
		      )
		   OR EXISTS (SELECT 1 FROM track_participants p WHERE p.track_id = t.id AND p.user_id::text = $2)
		   OR t.owner_id::text = $2
		ORDER BY t.created_at DESC`, teamID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Track{}
	for rows.Next() {
		var t domain.Track
		var kind, unit string
		if err := rows.Scan(&t.ID, &t.TeamID, &t.OwnerID, &t.Title, &t.Description, &kind, &unit, &t.ItemPolicy, &t.DueDate, &t.Status, &t.CreatedAt, &t.ParticipantCount, &t.ItemCount, &t.MyProgress); err != nil {
			return nil, err
		}
		t.Kind = domain.TrackKind(kind)
		t.PlanningUnit = domain.PlanningUnit(unit)
		out = append(out, t)
	}
	return out, nil
}

func (r *Repo) GetTrack(ctx context.Context, trackID, userID string) (*domain.Track, error) {
	var t domain.Track
	var kind, unit string
	err := r.pool.QueryRow(ctx, `
		SELECT t.id, t.team_id, t.owner_id, t.title, t.description, t.kind, t.planning_unit, t.item_policy, t.due_date, t.status, t.created_at,
		       (SELECT count(*) FROM track_participants p WHERE p.track_id = t.id) AS pcnt,
		       (SELECT count(*) FROM track_items i WHERE i.track_id = t.id) AS icnt,
		       COALESCE((
		         SELECT ROUND(AVG(COALESCE(ip.percent,0)))::int
		         FROM track_items i
		         LEFT JOIN item_progress ip ON ip.item_id = i.id AND ip.user_id::text = $2
		         WHERE i.track_id = t.id
		       ), 0) AS my_pct
		FROM tracks t WHERE t.id = $1`, trackID, userID).
		Scan(&t.ID, &t.TeamID, &t.OwnerID, &t.Title, &t.Description, &kind, &unit, &t.ItemPolicy, &t.DueDate, &t.Status, &t.CreatedAt, &t.ParticipantCount, &t.ItemCount, &t.MyProgress)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	t.Kind = domain.TrackKind(kind)
	t.PlanningUnit = domain.PlanningUnit(unit)
	return &t, nil
}

func (r *Repo) ListParticipants(ctx context.Context, trackID string) ([]domain.Participant, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT p.track_id, p.user_id, COALESCE(u.username, ''), p.user_name, p.user_email, COALESCE(u.avatar_url, ''), p.role, p.joined_at,
		       COALESCE((
		         SELECT ROUND(AVG(COALESCE(ip.percent,0)))::int
		         FROM track_items i
		         LEFT JOIN item_progress ip ON ip.item_id = i.id AND ip.user_id = p.user_id
		         WHERE i.track_id = p.track_id
		       ), 0) AS overall
		FROM track_participants p
		LEFT JOIN users u ON u.id = p.user_id
		WHERE p.track_id = $1 ORDER BY p.joined_at ASC`, trackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Participant{}
	for rows.Next() {
		var p domain.Participant
		if err := rows.Scan(&p.TrackID, &p.UserID, &p.Username, &p.UserName, &p.UserEmail, &p.AvatarURL, &p.Role, &p.JoinedAt, &p.Overall); err != nil {
			return nil, err
		}
		p.Role = domain.NormalizeTrackRole(p.Role)
		out = append(out, p)
	}
	return out, nil
}

func (r *Repo) AddParticipant(ctx context.Context, p domain.Participant) error {
	_, err := r.pool.Exec(ctx,
		`INSERT INTO track_participants(track_id,user_id,user_name,user_email,role) VALUES($1,$2,$3,$4,$5)
		 ON CONFLICT (track_id,user_id) DO NOTHING`,
		p.TrackID, p.UserID, p.UserName, p.UserEmail, domain.NormalizeTrackRole(p.Role))
	return err
}

func (r *Repo) UpdateParticipantRole(ctx context.Context, trackID, userID, role string) error {
	_, err := r.pool.Exec(ctx, `UPDATE track_participants SET role=$3 WHERE track_id=$1 AND user_id=$2`, trackID, userID, domain.NormalizeTrackRole(role))
	return err
}

func (r *Repo) RemoveParticipant(ctx context.Context, trackID, userID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM track_participants WHERE track_id=$1 AND user_id=$2`, trackID, userID)
	return err
}

func (r *Repo) CreateInvite(ctx context.Context, inv *domain.TrackInvite) error {
	if inv.Role == "" {
		inv.Role = "editor"
	}
	inv.Role = domain.NormalizeTrackRole(inv.Role)
	_, err := r.pool.Exec(ctx,
		`INSERT INTO track_invites(id,track_id,inviter_id,inviter_name,invitee_email,role,message,status,created_at)
		 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		inv.ID, inv.TrackID, inv.InviterID, inv.InviterName, inv.InviteeEmail, inv.Role, inv.Message, inv.Status, inv.CreatedAt)
	if err != nil {
		return err
	}
	_ = r.pool.QueryRow(ctx, `SELECT title FROM tracks WHERE id=$1`, inv.TrackID).Scan(&inv.TrackTitle)
	return nil
}

func (r *Repo) ListInvitesByEmail(ctx context.Context, email, username string) ([]domain.TrackInvite, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT i.id, i.track_id, t.title, t.kind, i.inviter_id, i.inviter_name, i.invitee_email, COALESCE(NULLIF(i.role,''), 'editor'), i.message, i.status, i.created_at
		FROM track_invites i JOIN tracks t ON t.id = i.track_id
		WHERE LOWER(i.invitee_email) = LOWER($1)
		   OR ($2 <> '' AND LOWER(i.invitee_email) = LOWER($2))
		ORDER BY i.created_at DESC`, email, username)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.TrackInvite{}
	for rows.Next() {
		var inv domain.TrackInvite
		var k string
		if err := rows.Scan(&inv.ID, &inv.TrackID, &inv.TrackTitle, &k, &inv.InviterID, &inv.InviterName, &inv.InviteeEmail, &inv.Role, &inv.Message, &inv.Status, &inv.CreatedAt); err != nil {
			return nil, err
		}
		inv.TrackKind = domain.TrackKind(k)
		inv.Role = domain.NormalizeTrackRole(inv.Role)
		out = append(out, inv)
	}
	return out, nil
}

func (r *Repo) RespondInvite(ctx context.Context, inviteID, email, username, userID, userName, status string) (*domain.TrackInvite, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var inv domain.TrackInvite
	err = tx.QueryRow(ctx,
		`UPDATE track_invites SET status=$4
		 WHERE id=$1 AND (LOWER(invitee_email)=LOWER($2) OR ($3 <> '' AND LOWER(invitee_email)=LOWER($3)))
		 RETURNING id, track_id, inviter_id, inviter_name, invitee_email, COALESCE(NULLIF(role,''), 'editor'), message, status, created_at`,
		inviteID, email, username, status).
		Scan(&inv.ID, &inv.TrackID, &inv.InviterID, &inv.InviterName, &inv.InviteeEmail, &inv.Role, &inv.Message, &inv.Status, &inv.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	inv.Role = domain.NormalizeTrackRole(inv.Role)
	if status == "accepted" {
		_, err = tx.Exec(ctx,
			`INSERT INTO track_participants(track_id,user_id,user_name,user_email,role) VALUES($1,$2,$3,$4,$5)
			 ON CONFLICT (track_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
			inv.TrackID, userID, userName, email, inv.Role)
		if err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	_ = r.pool.QueryRow(ctx, `SELECT title FROM tracks WHERE id=$1`, inv.TrackID).Scan(&inv.TrackTitle)
	return &inv, nil
}

func (r *Repo) CreateItem(ctx context.Context, it *domain.Item) error {
	depsJSON, _ := json.Marshal(it.DependsOn)
	bundleJSON, _ := json.Marshal(it.StudyBundle)
	_, err := r.pool.Exec(ctx, `
		INSERT INTO track_items(id,track_id,group_name,title,description,item_mode,unit_size,norm_hours,priority,difficulty,task_status,claimed_by,assignee_name,added_by_name,order_index,depends_on,planned_start,due_date,study_bundle,created_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
		       COALESCE((SELECT MAX(order_index)+1 FROM track_items WHERE track_id=$2),0),
		       $15,$16,$17,$18,$19)`,
		it.ID, it.TrackID, it.GroupName, it.Title, it.Description, string(it.ItemMode), it.UnitSize, it.NormHours, it.Priority, it.Difficulty, it.TaskStatus, it.AssigneeID, it.AssigneeName, it.AddedByName, depsJSON, it.PlannedStart, it.DueDate, bundleJSON, it.CreatedAt)
	return err
}

func (r *Repo) GetItem(ctx context.Context, trackID, itemID string) (*domain.Item, error) {
	var it domain.Item
	var mode string
	var depsRaw, bundleRaw []byte
	err := r.pool.QueryRow(ctx, `
		SELECT id, track_id, group_name, title, description, item_mode, unit_size, norm_hours, priority, difficulty, task_status, claimed_by, assignee_name, added_by_name, order_index, depends_on, planned_start, due_date, study_bundle, created_at
		FROM track_items WHERE id=$1 AND track_id=$2`, itemID, trackID).
		Scan(&it.ID, &it.TrackID, &it.GroupName, &it.Title, &it.Description, &mode, &it.UnitSize, &it.NormHours, &it.Priority, &it.Difficulty, &it.TaskStatus, &it.AssigneeID, &it.AssigneeName, &it.AddedByName, &it.OrderIndex, &depsRaw, &it.PlannedStart, &it.DueDate, &bundleRaw, &it.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	it.ItemMode = domain.ItemMode(mode)
	_ = json.Unmarshal(depsRaw, &it.DependsOn)
	_ = json.Unmarshal(bundleRaw, &it.StudyBundle)
	if it.DependsOn == nil {
		it.DependsOn = []string{}
	}
	it.TeamPercents = map[string]int{}
	return &it, nil
}

func (r *Repo) UpdateItem(ctx context.Context, trackID, itemID string, patch domain.ItemPatch) error {
	var depsStr *string
	if patch.DependsOn != nil {
		b, _ := json.Marshal(*patch.DependsOn)
		s := string(b)
		depsStr = &s
	}
	var modeStr *string
	if patch.ItemMode != nil {
		s := string(*patch.ItemMode)
		modeStr = &s
	}
	_, err := r.pool.Exec(ctx, `
		UPDATE track_items SET
			title = COALESCE($3, title),
			description = COALESCE($4, description),
			group_name = COALESCE($5, group_name),
			item_mode = COALESCE($6, item_mode),
			task_status = COALESCE($7, task_status),
			claimed_by = COALESCE($8, claimed_by),
			assignee_name = COALESCE($9, assignee_name),
			priority = COALESCE($10, priority),
			unit_size = COALESCE($11, unit_size),
			norm_hours = COALESCE($12, norm_hours),
			depends_on = COALESCE($13::jsonb, depends_on),
			planned_start = COALESCE($14, planned_start),
			due_date = COALESCE($15, due_date),
			order_index = COALESCE($16, order_index)
		WHERE id = $1 AND track_id = $2`,
		itemID, trackID, patch.Title, patch.Description, patch.GroupName, modeStr, patch.TaskStatus,
		patch.AssigneeID, patch.AssigneeName, patch.Priority, patch.UnitSize, patch.NormHours,
		depsStr, patch.PlannedStart, patch.DueDate, patch.OrderIndex)
	return err
}

func (r *Repo) DeleteItem(ctx context.Context, trackID, itemID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM track_items WHERE id=$1 AND track_id=$2`, itemID, trackID)
	return err
}

func (r *Repo) ListItems(ctx context.Context, trackID, userID string) ([]domain.Item, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, track_id, group_name, title, description, item_mode, unit_size, norm_hours, priority, difficulty, task_status, claimed_by, assignee_name, added_by_name, order_index, depends_on, planned_start, due_date, study_bundle, created_at
		FROM track_items WHERE track_id=$1 ORDER BY order_index ASC, created_at ASC`, trackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []domain.Item{}
	idxByID := map[string]int{}
	for rows.Next() {
		var it domain.Item
		var mode string
		var depsRaw, bundleRaw []byte
		if err := rows.Scan(&it.ID, &it.TrackID, &it.GroupName, &it.Title, &it.Description, &mode, &it.UnitSize, &it.NormHours, &it.Priority, &it.Difficulty, &it.TaskStatus, &it.AssigneeID, &it.AssigneeName, &it.AddedByName, &it.OrderIndex, &depsRaw, &it.PlannedStart, &it.DueDate, &bundleRaw, &it.CreatedAt); err != nil {
			return nil, err
		}
		it.ItemMode = domain.ItemMode(mode)
		if it.ItemMode == "" {
			it.ItemMode = domain.ItemModeSharedProgress
		}
		_ = json.Unmarshal(depsRaw, &it.DependsOn)
		_ = json.Unmarshal(bundleRaw, &it.StudyBundle)
		if it.DependsOn == nil {
			it.DependsOn = []string{}
		}
		it.TeamPercents = map[string]int{}
		idxByID[it.ID] = len(items)
		items = append(items, it)
	}

	pRows, err := r.pool.Query(ctx, `SELECT item_id, user_id, percent, bundle_state FROM item_progress WHERE track_id=$1`, trackID)
	if err != nil {
		return nil, err
	}
	defer pRows.Close()
	for pRows.Next() {
		var itemID, uid string
		var pct int
		var bRaw []byte
		if err := pRows.Scan(&itemID, &uid, &pct, &bRaw); err != nil {
			return nil, err
		}
		if idx, ok := idxByID[itemID]; ok {
			items[idx].TeamPercents[uid] = pct
			if uid == userID {
				items[idx].MyPercent = pct
				var customBundle []domain.BundleStep
				if json.Unmarshal(bRaw, &customBundle) == nil && len(customBundle) > 0 {
					items[idx].StudyBundle = customBundle
				}
			}
		}
	}
	return items, nil
}

func (r *Repo) UpdateProgress(ctx context.Context, ch *domain.ProgressChange, bundle []domain.BundleStep) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var prev int
	_ = tx.QueryRow(ctx, `SELECT percent FROM item_progress WHERE item_id=$1 AND user_id=$2`, ch.ItemID, ch.UserID).Scan(&prev)
	ch.FromPercent = prev

	_ = tx.QueryRow(ctx, `SELECT title FROM track_items WHERE id=$1`, ch.ItemID).Scan(&ch.ItemTitle)

	bJSON, _ := json.Marshal(bundle)
	_, err = tx.Exec(ctx, `
		INSERT INTO item_progress(track_id, item_id, user_id, percent, bundle_state, updated_at)
		VALUES($1,$2,$3,$4,$5,now())
		ON CONFLICT (item_id, user_id) DO UPDATE SET percent=EXCLUDED.percent, bundle_state=CASE WHEN jsonb_array_length(EXCLUDED.bundle_state)>0 THEN EXCLUDED.bundle_state ELSE item_progress.bundle_state END, updated_at=now()`,
		ch.TrackID, ch.ItemID, ch.UserID, ch.ToPercent, bJSON)
	if err != nil {
		return err
	}

	// Sync Jira task status automatically when progress hits 100% or starts >0%
	if ch.ToPercent == 100 {
		_, _ = tx.Exec(ctx, `UPDATE track_items SET task_status='done' WHERE id=$1 AND item_mode='assigned_task'`, ch.ItemID)
	} else if ch.ToPercent > 0 {
		_, _ = tx.Exec(ctx, `UPDATE track_items SET task_status='in_progress' WHERE id=$1 AND item_mode='assigned_task' AND task_status IN ('open','todo')`, ch.ItemID)
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO progress_changes(id,track_id,item_id,user_id,user_name,from_percent,to_percent,actual_hours,comment,note_id,note_title,revision_num,created_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
		ch.ID, ch.TrackID, ch.ItemID, ch.UserID, ch.UserName, ch.FromPercent, ch.ToPercent, ch.ActualHours, ch.Comment, ch.NoteID, ch.NoteTitle, ch.RevisionNum, ch.CreatedAt)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repo) ClaimTask(ctx context.Context, itemID, userID, userName, status string) error {
	_, err := r.pool.Exec(ctx, `UPDATE track_items SET claimed_by=$2, assignee_name=$3, task_status=$4 WHERE id=$1`, itemID, userID, userName, status)
	return err
}

func (r *Repo) ListHistory(ctx context.Context, trackID string, limit int) ([]domain.ProgressChange, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT pc.id, pc.track_id, pc.item_id, COALESCE(ti.title,''), pc.user_id, pc.user_name, pc.from_percent, pc.to_percent, pc.actual_hours, pc.comment, pc.note_id, pc.note_title, pc.revision_num, pc.created_at
		FROM progress_changes pc LEFT JOIN track_items ti ON ti.id = pc.item_id
		WHERE pc.track_id = $1 ORDER BY pc.created_at DESC LIMIT $2`, trackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ProgressChange{}
	for rows.Next() {
		var c domain.ProgressChange
		if err := rows.Scan(&c.ID, &c.TrackID, &c.ItemID, &c.ItemTitle, &c.UserID, &c.UserName, &c.FromPercent, &c.ToPercent, &c.ActualHours, &c.Comment, &c.NoteID, &c.NoteTitle, &c.RevisionNum, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (r *Repo) ListRecentTeamHistory(ctx context.Context, teamID, userID string, limit int) ([]domain.ProgressChange, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT pc.id, pc.track_id, pc.item_id, COALESCE(ti.title,''), pc.user_id, pc.user_name, pc.from_percent, pc.to_percent, pc.actual_hours, pc.comment, pc.note_id, pc.note_title, pc.revision_num, pc.created_at
		FROM progress_changes pc
		JOIN tracks t ON t.id = pc.track_id
		LEFT JOIN track_items ti ON ti.id = pc.item_id
		WHERE (
		        t.team_id::text = $1
		        AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = t.team_id AND m.user_id::text = $2)
		      )
		   OR EXISTS (SELECT 1 FROM track_participants p WHERE p.track_id = t.id AND p.user_id::text = $2)
		   OR t.owner_id::text = $2
		ORDER BY pc.created_at DESC LIMIT $3`, teamID, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ProgressChange{}
	for rows.Next() {
		var c domain.ProgressChange
		if err := rows.Scan(&c.ID, &c.TrackID, &c.ItemID, &c.ItemTitle, &c.UserID, &c.UserName, &c.FromPercent, &c.ToPercent, &c.ActualHours, &c.Comment, &c.NoteID, &c.NoteTitle, &c.RevisionNum, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (r *Repo) CreateNotification(ctx context.Context, n *domain.Notification) error {
	if n.ID == "" {
		n.ID = uuid.NewString()
	}
	n.UserEmail = strings.ToLower(strings.TrimSpace(n.UserEmail))
	err := r.pool.QueryRow(ctx, `
		INSERT INTO notifications(id,user_id,user_email,kind,title,body,actor_name,track_id,item_id,note_id,invite_id,is_read)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false)
		RETURNING created_at`,
		n.ID, n.UserID, n.UserEmail, n.Kind, n.Title, n.Body, n.ActorName, n.TrackID, n.ItemID, n.NoteID, n.InviteID).
		Scan(&n.CreatedAt)
	if err != nil {
		return err
	}
	r.EmitEvent(ctx, map[string]any{
		"event":          "notification",
		"target_user_id": n.UserID,
		"target_email":   n.UserEmail,
		"track_id":       n.TrackID,
		"notification":   n,
	})
	return nil
}

func (r *Repo) ListNotifications(ctx context.Context, userID, email string, limit int) ([]domain.Notification, error) {
	if limit <= 0 || limit > 100 {
		limit = 40
	}
	rows, err := r.pool.Query(ctx, `
		SELECT id, user_id, user_email, kind, title, body, actor_name, track_id, item_id, note_id, invite_id, is_read, created_at
		FROM notifications
		WHERE (user_id <> '' AND user_id = $1)
		   OR (user_email <> '' AND LOWER(user_email) = LOWER($2))
		ORDER BY created_at DESC LIMIT $3`, userID, strings.ToLower(strings.TrimSpace(email)), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Notification{}
	for rows.Next() {
		var n domain.Notification
		if err := rows.Scan(&n.ID, &n.UserID, &n.UserEmail, &n.Kind, &n.Title, &n.Body, &n.ActorName, &n.TrackID, &n.ItemID, &n.NoteID, &n.InviteID, &n.IsRead, &n.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, nil
}

func (r *Repo) MarkNotificationRead(ctx context.Context, id, userID, email string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE notifications SET is_read = true
		WHERE id = $1 AND ((user_id <> '' AND user_id = $2) OR (user_email <> '' AND LOWER(user_email) = LOWER($3)))`,
		id, userID, strings.ToLower(strings.TrimSpace(email)))
	return err
}

func (r *Repo) MarkAllNotificationsRead(ctx context.Context, userID, email string) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE notifications SET is_read = true
		WHERE is_read = false AND ((user_id <> '' AND user_id = $1) OR (user_email <> '' AND LOWER(user_email) = LOWER($2)))`,
		userID, strings.ToLower(strings.TrimSpace(email)))
	return err
}

func (r *Repo) EmitEvent(ctx context.Context, payload map[string]any) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	_, _ = r.pool.Exec(ctx, `SELECT pg_notify('shareitup_events', $1)`, string(raw))
}

func (r *Repo) RecordTrackEvent(ctx context.Context, ev *domain.TrackEvent) error {
	if ev.ID == "" {
		ev.ID = uuid.NewString()
	}
	return r.pool.QueryRow(ctx, `
		INSERT INTO track_events(id, track_id, actor_id, actor_name, category, action, target_id, target_title, details)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
		RETURNING created_at`,
		ev.ID, ev.TrackID, ev.ActorID, ev.ActorName, ev.Category, ev.Action, ev.TargetID, ev.TargetTitle, ev.Details).
		Scan(&ev.CreatedAt)
}

func (r *Repo) ListTrackEvents(ctx context.Context, trackID, category string, limit int) ([]domain.TrackEvent, error) {
	if limit <= 0 || limit > 300 {
		limit = 200
	}
	rows, err := r.pool.Query(ctx, `
		SELECT e.id, e.track_id, e.actor_id, e.actor_name, COALESCE(u.avatar_url, ''), e.category, e.action, e.target_id, e.target_title, e.details, e.created_at
		FROM track_events e
		LEFT JOIN users u ON u.id::text = e.actor_id
		WHERE e.track_id = $1 AND ($2 = '' OR e.category = $2)
		ORDER BY e.created_at DESC
		LIMIT $3`, trackID, strings.TrimSpace(category), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.TrackEvent{}
	for rows.Next() {
		var ev domain.TrackEvent
		if err := rows.Scan(&ev.ID, &ev.TrackID, &ev.ActorID, &ev.ActorName, &ev.ActorAvatar, &ev.Category, &ev.Action, &ev.TargetID, &ev.TargetTitle, &ev.Details, &ev.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, nil
}
