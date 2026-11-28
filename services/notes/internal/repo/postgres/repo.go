package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shareitup/services/notes/internal/domain"
)

var Migrations = []string{
	`CREATE TABLE IF NOT EXISTS notes (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL,
		author_id uuid NOT NULL,
		author_name text NOT NULL,
		collection text NOT NULL DEFAULT 'Engineering',
		track_id text NOT NULL DEFAULT '',
		item_id text NOT NULL DEFAULT '',
		title text NOT NULL,
		markdown text NOT NULL DEFAULT '',
		visibility text NOT NULL DEFAULT 'team',
		links jsonb NOT NULL DEFAULT '[]'::jsonb,
		updated_at timestamptz NOT NULL DEFAULT now(),
		created_at timestamptz NOT NULL DEFAULT now()
	);
	CREATE INDEX IF NOT EXISTS notes_team_idx ON notes(team_id, updated_at DESC);`,

	// Migration 2: Git-like revisions + item_title metadata
	`ALTER TABLE notes ADD COLUMN IF NOT EXISTS item_title text NOT NULL DEFAULT '';
	CREATE INDEX IF NOT EXISTS notes_track_idx ON notes(track_id);
	CREATE INDEX IF NOT EXISTS notes_item_idx ON notes(item_id);

	CREATE TABLE IF NOT EXISTS note_revisions (
		id uuid PRIMARY KEY,
		note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
		rev_num int NOT NULL,
		author_id uuid NOT NULL,
		author_name text NOT NULL,
		commit_message text NOT NULL DEFAULT '',
		title text NOT NULL,
		markdown text NOT NULL,
		added_lines int NOT NULL DEFAULT 0,
		removed_lines int NOT NULL DEFAULT 0,
		progress_label text NOT NULL DEFAULT '',
		created_at timestamptz NOT NULL DEFAULT now(),
		UNIQUE (note_id, rev_num)
	);
	CREATE INDEX IF NOT EXISTS note_revisions_note_idx ON note_revisions(note_id, rev_num DESC);`,

	// Migration 3: Custom Library categories per team (shared knowledge base folders)
	`CREATE TABLE IF NOT EXISTS note_categories (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL,
		name text NOT NULL,
		color text NOT NULL DEFAULT '#0b6bde',
		description text NOT NULL DEFAULT '',
		created_by text NOT NULL DEFAULT '',
		created_at timestamptz NOT NULL DEFAULT now(),
		UNIQUE (team_id, name)
	);
	CREATE INDEX IF NOT EXISTS note_categories_team_idx ON note_categories(team_id, created_at ASC);`,
}

type Repo struct{ pool *pgxpool.Pool }

func NewRepo(pool *pgxpool.Pool) *Repo { return &Repo{pool: pool} }

func (r *Repo) Create(ctx context.Context, n *domain.Note, commitMsg string) (*domain.NoteRevision, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	linksRaw, _ := json.Marshal(n.Links)
	_, err = tx.Exec(ctx, `
		INSERT INTO notes(id,team_id,author_id,author_name,collection,track_id,item_id,item_title,title,markdown,visibility,links,updated_at,created_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
		n.ID, n.TeamID, n.AuthorID, n.AuthorName, n.Collection, n.TrackID, n.ItemID, n.ItemTitle, n.Title, n.Markdown, n.Visibility, linksRaw, n.UpdatedAt, n.CreatedAt)
	if err != nil {
		return nil, err
	}

	if commitMsg == "" {
		commitMsg = "Initial document"
	}
	_, added, removed := domain.ComputeLineDiff("", n.Markdown)
	rev := &domain.NoteRevision{
		ID:            uuid.NewString(),
		NoteID:        n.ID,
		RevNum:        1,
		AuthorID:      n.AuthorID,
		AuthorName:    n.AuthorName,
		CommitMessage: commitMsg,
		Title:         n.Title,
		Markdown:      n.Markdown,
		AddedLines:    added,
		RemovedLines:  removed,
		CreatedAt:     n.CreatedAt,
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO note_revisions(id,note_id,rev_num,author_id,author_name,commit_message,title,markdown,added_lines,removed_lines,created_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
		rev.ID, rev.NoteID, rev.RevNum, rev.AuthorID, rev.AuthorName, rev.CommitMessage, rev.Title, rev.Markdown, rev.AddedLines, rev.RemovedLines, rev.CreatedAt)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	n.RevisionCount = 1
	n.LatestRevID = rev.ID
	n.LatestRevNum = 1
	n.LastCommitMsg = rev.CommitMessage
	n.LastAdded = added
	n.LastRemoved = removed
	return rev, nil
}

type RevisionOpts struct {
	Autosave             bool
	AllowPromoteAutosave bool
}

const autoSavedCommitMessage = "Auto-saved"

func (r *Repo) UpdateWithRevision(ctx context.Context, n *domain.Note, prevMarkdown, editorID, editorName, commitMsg, progressLabel string, opts RevisionOpts) (*domain.NoteRevision, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	linksRaw, _ := json.Marshal(n.Links)
	_, err = tx.Exec(ctx, `
		UPDATE notes SET title=$2, markdown=$3, collection=$4, visibility=$5, links=$6, track_id=$7, item_id=$8, item_title=$9, updated_at=now()
		WHERE id=$1`,
		n.ID, n.Title, n.Markdown, n.Collection, n.Visibility, linksRaw, n.TrackID, n.ItemID, n.ItemTitle)
	if err != nil {
		return nil, err
	}

	var latest domain.NoteRevision
	hasLatest := false
	err = tx.QueryRow(ctx, `
		SELECT id, note_id, rev_num, author_id, author_name, commit_message, title, markdown, added_lines, removed_lines, progress_label, created_at
		FROM note_revisions WHERE note_id=$1 ORDER BY rev_num DESC LIMIT 1`, n.ID).
		Scan(&latest.ID, &latest.NoteID, &latest.RevNum, &latest.AuthorID, &latest.AuthorName, &latest.CommitMessage, &latest.Title, &latest.Markdown, &latest.AddedLines, &latest.RemovedLines, &latest.ProgressLabel, &latest.CreatedAt)
	if err == nil {
		hasLatest = true
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}

	// Ensure legacy notes (created before Migration 2) capture baseline rev 1 before rev 2
	if !hasLatest && prevMarkdown != "" && prevMarkdown != n.Markdown {
		_, bAdd, _ := domain.ComputeLineDiff("", prevMarkdown)
		baseID := uuid.NewString()
		_, _ = tx.Exec(ctx, `
			INSERT INTO note_revisions(id,note_id,rev_num,author_id,author_name,commit_message,title,markdown,added_lines,removed_lines)
			VALUES($1,$2,1,$3,$4,'Initial document',$5,$6,$7,0)`,
			baseID, n.ID, n.AuthorID, n.AuthorName, n.Title, prevMarkdown, bAdd)
		latest = domain.NoteRevision{
			ID:            baseID,
			NoteID:        n.ID,
			RevNum:        1,
			AuthorID:      n.AuthorID,
			AuthorName:    n.AuthorName,
			CommitMessage: "Initial document",
			Title:         n.Title,
			Markdown:      prevMarkdown,
			AddedLines:    bAdd,
			CreatedAt:     time.Now().UTC(),
		}
		hasLatest = true
	}

	// For autosave with no content/title change (e.g. only visibility changed), keep existing latest revision intact
	if opts.Autosave && hasLatest && latest.Markdown == n.Markdown && latest.Title == n.Title {
		if err := tx.Commit(ctx); err != nil {
			return nil, err
		}
		n.RevisionCount = latest.RevNum
		n.LatestRevID = latest.ID
		n.LatestRevNum = latest.RevNum
		n.LastCommitMsg = latest.CommitMessage
		n.LastAdded = latest.AddedLines
		n.LastRemoved = latest.RemovedLines
		return &latest, nil
	}

	// Coalesce/squash into the latest auto-saved revision if same author within 5 minutes
	recentSameAuthorAutosave := hasLatest &&
		latest.CommitMessage == autoSavedCommitMessage &&
		latest.ProgressLabel == "" &&
		latest.AuthorID == editorID &&
		time.Since(latest.CreatedAt) < 5*time.Minute

	if (opts.Autosave && recentSameAuthorAutosave) || (opts.AllowPromoteAutosave && recentSameAuthorAutosave) {
		baseMd := ""
		if latest.RevNum > 1 {
			_ = tx.QueryRow(ctx, `SELECT markdown FROM note_revisions WHERE note_id=$1 AND rev_num=$2`, n.ID, latest.RevNum-1).Scan(&baseMd)
		}
		_, added, removed := domain.ComputeLineDiff(baseMd, n.Markdown)
		finalMsg := autoSavedCommitMessage
		if !opts.Autosave {
			finalMsg = commitMsg
			if finalMsg == "" {
				finalMsg = "Updated document"
			}
		}
		err = tx.QueryRow(ctx, `
			UPDATE note_revisions
			SET commit_message=$2, title=$3, markdown=$4, added_lines=$5, removed_lines=$6, progress_label=$7, created_at=now()
			WHERE id=$1
			RETURNING created_at`,
			latest.ID, finalMsg, n.Title, n.Markdown, added, removed, progressLabel).
			Scan(&latest.CreatedAt)
		if err != nil {
			return nil, err
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, err
		}
		latest.CommitMessage = finalMsg
		latest.Title = n.Title
		latest.Markdown = n.Markdown
		latest.AddedLines = added
		latest.RemovedLines = removed
		latest.ProgressLabel = progressLabel
		n.RevisionCount = latest.RevNum
		n.LatestRevID = latest.ID
		n.LatestRevNum = latest.RevNum
		n.LastCommitMsg = latest.CommitMessage
		n.LastAdded = added
		n.LastRemoved = removed
		return &latest, nil
	}

	maxRev := 0
	if hasLatest {
		maxRev = latest.RevNum
	}
	_, added, removed := domain.ComputeLineDiff(prevMarkdown, n.Markdown)
	if opts.Autosave {
		commitMsg = autoSavedCommitMessage
	} else if commitMsg == "" {
		commitMsg = "Updated document"
	}
	rev := &domain.NoteRevision{
		ID:            uuid.NewString(),
		NoteID:        n.ID,
		RevNum:        maxRev + 1,
		AuthorID:      editorID,
		AuthorName:    editorName,
		CommitMessage: commitMsg,
		Title:         n.Title,
		Markdown:      n.Markdown,
		AddedLines:    added,
		RemovedLines:  removed,
		ProgressLabel: progressLabel,
	}
	err = tx.QueryRow(ctx, `
		INSERT INTO note_revisions(id,note_id,rev_num,author_id,author_name,commit_message,title,markdown,added_lines,removed_lines,progress_label)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		RETURNING created_at`,
		rev.ID, rev.NoteID, rev.RevNum, rev.AuthorID, rev.AuthorName, rev.CommitMessage, rev.Title, rev.Markdown, rev.AddedLines, rev.RemovedLines, rev.ProgressLabel).
		Scan(&rev.CreatedAt)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	n.RevisionCount = rev.RevNum
	n.LatestRevID = rev.ID
	n.LatestRevNum = rev.RevNum
	n.LastCommitMsg = rev.CommitMessage
	n.LastAdded = added
	n.LastRemoved = removed
	return rev, nil
}

func (r *Repo) Delete(ctx context.Context, id, userID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM notes WHERE id=$1 AND author_id=$2`, id, userID)
	return err
}

func (r *Repo) List(ctx context.Context, teamID, userID, collection, trackID, itemID, query string) ([]domain.Note, error) {
	// Strict multi-tenant isolation:
	// User can ONLY view notes in teams they belong to, tracks they participate in / own, or notes they authored.
	rows, err := r.pool.Query(ctx, `
		SELECT n.id, n.team_id, n.author_id, n.author_name, COALESCE(u.avatar_url, ''), n.collection, n.track_id, n.item_id, n.item_title,
		       n.title, n.markdown, n.visibility, n.links, n.updated_at, n.created_at,
		       COALESCE((SELECT COUNT(*) FROM note_revisions r WHERE r.note_id = n.id), 0) AS rev_cnt,
		       COALESCE((SELECT r.id::text FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), '') AS latest_id,
		       COALESCE((SELECT r.rev_num FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS latest_num,
		       COALESCE((SELECT r.commit_message FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), '') AS last_msg,
		       COALESCE((SELECT r.added_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS last_add,
		       COALESCE((SELECT r.removed_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS last_rem
		FROM notes n
		LEFT JOIN users u ON u.id = n.author_id
		WHERE (
		        n.author_id::text = $2
		        OR (
		            ($1 = '' OR n.team_id::text = $1)
		            AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		        )
		        OR (
		            n.track_id <> ''
		            AND EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2)
		        )
		      )
		  AND (n.visibility <> 'private' OR n.author_id::text = $2)
		  AND ($3 = '' OR n.collection = $3)
		  AND ($4 = '' OR n.track_id = $4)
		  AND ($5 = '' OR n.item_id = $5)
		  AND ($6 = '' OR n.title ILIKE '%'||$6||'%' OR n.markdown ILIKE '%'||$6||'%')
		ORDER BY n.updated_at DESC LIMIT 200`,
		teamID, userID, collection, trackID, itemID, strings.TrimSpace(query))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Note{}
	for rows.Next() {
		var n domain.Note
		var lRaw []byte
		if err := rows.Scan(
			&n.ID, &n.TeamID, &n.AuthorID, &n.AuthorName, &n.AuthorAvatarURL, &n.Collection, &n.TrackID, &n.ItemID, &n.ItemTitle,
			&n.Title, &n.Markdown, &n.Visibility, &lRaw, &n.UpdatedAt, &n.CreatedAt,
			&n.RevisionCount, &n.LatestRevID, &n.LatestRevNum, &n.LastCommitMsg, &n.LastAdded, &n.LastRemoved,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(lRaw, &n.Links)
		if n.Links == nil {
			n.Links = []string{}
		}
		out = append(out, n)
	}
	return out, nil
}

func (r *Repo) Get(ctx context.Context, id, userID string) (*domain.Note, error) {
	var n domain.Note
	var lRaw []byte
	err := r.pool.QueryRow(ctx, `
		SELECT n.id, n.team_id, n.author_id, n.author_name, COALESCE(u.avatar_url, ''), n.collection, n.track_id, n.item_id, n.item_title,
		       n.title, n.markdown, n.visibility, n.links, n.updated_at, n.created_at,
		       COALESCE((SELECT COUNT(*) FROM note_revisions r WHERE r.note_id = n.id), 0),
		       COALESCE((SELECT r.id::text FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), ''),
		       COALESCE((SELECT r.rev_num FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0),
		       COALESCE((SELECT r.commit_message FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), ''),
		       COALESCE((SELECT r.added_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0),
		       COALESCE((SELECT r.removed_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0)
		FROM notes n
		LEFT JOIN users u ON u.id = n.author_id
		WHERE n.id=$1
		  AND (n.visibility <> 'private' OR n.author_id::text=$2)
		  AND (
		        n.author_id::text = $2
		        OR EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		        OR (n.track_id <> '' AND EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2))
		      )`, id, userID).
		Scan(
			&n.ID, &n.TeamID, &n.AuthorID, &n.AuthorName, &n.AuthorAvatarURL, &n.Collection, &n.TrackID, &n.ItemID, &n.ItemTitle,
			&n.Title, &n.Markdown, &n.Visibility, &lRaw, &n.UpdatedAt, &n.CreatedAt,
			&n.RevisionCount, &n.LatestRevID, &n.LatestRevNum, &n.LastCommitMsg, &n.LastAdded, &n.LastRemoved,
		)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, pgx.ErrNoRows
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(lRaw, &n.Links)

	all, err := r.List(ctx, n.TeamID, userID, "", "", "", "")
	if err == nil {
		target := strings.ToLower(strings.TrimSuffix(n.Title, ".md"))
		for _, other := range all {
			if other.ID == n.ID {
				continue
			}
			for _, lnk := range other.Links {
				if strings.ToLower(strings.TrimSuffix(lnk, ".md")) == target {
					snip := other.Markdown
					if len(snip) > 90 {
						snip = snip[:90] + "…"
					}
					n.Backlinks = append(n.Backlinks, domain.NoteRef{ID: other.ID, Title: other.Title, Snippet: snip})
					break
				}
			}
		}
	}
	return &n, nil
}

func (r *Repo) ListRevisions(ctx context.Context, noteID string) ([]domain.NoteRevision, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, note_id, rev_num, author_id, author_name, commit_message, title, markdown, added_lines, removed_lines, progress_label, created_at
		FROM note_revisions WHERE note_id=$1 ORDER BY rev_num DESC LIMIT 100`, noteID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.NoteRevision{}
	for rows.Next() {
		var rev domain.NoteRevision
		if err := rows.Scan(&rev.ID, &rev.NoteID, &rev.RevNum, &rev.AuthorID, &rev.AuthorName, &rev.CommitMessage, &rev.Title, &rev.Markdown, &rev.AddedLines, &rev.RemovedLines, &rev.ProgressLabel, &rev.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, rev)
	}
	return out, nil
}

func (r *Repo) GetRevisionByNum(ctx context.Context, noteID string, revNum int) (*domain.NoteRevision, error) {
	var rev domain.NoteRevision
	err := r.pool.QueryRow(ctx, `
		SELECT id, note_id, rev_num, author_id, author_name, commit_message, title, markdown, added_lines, removed_lines, progress_label, created_at
		FROM note_revisions WHERE note_id=$1 AND rev_num=$2`, noteID, revNum).
		Scan(&rev.ID, &rev.NoteID, &rev.RevNum, &rev.AuthorID, &rev.AuthorName, &rev.CommitMessage, &rev.Title, &rev.Markdown, &rev.AddedLines, &rev.RemovedLines, &rev.ProgressLabel, &rev.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &rev, nil
}

// NotifyTrackDocEvent inserts notifications for other track participants and emits a Postgres LISTEN/NOTIFY event for instant SSE delivery.
func (r *Repo) NotifyTrackDocEvent(ctx context.Context, trackID, actorID, actorName, kind, title, body, itemID, noteID string) {
	if trackID == "" {
		return
	}
	rows, err := r.pool.Query(ctx, `SELECT user_id::text, user_email FROM track_participants WHERE track_id::text=$1`, trackID)
	if err != nil {
		return
	}
	defer rows.Close()
	type target struct {
		uid   string
		email string
	}
	var targets []target
	for rows.Next() {
		var t target
		if rows.Scan(&t.uid, &t.email) == nil && t.uid != actorID {
			targets = append(targets, t)
		}
	}
	for _, t := range targets {
		nid := uuid.NewString()
		var createdAt time.Time
		err := r.pool.QueryRow(ctx, `
			INSERT INTO notifications(id,user_id,user_email,kind,title,body,actor_name,track_id,item_id,note_id,invite_id)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'')
			RETURNING created_at`,
			nid, t.uid, strings.ToLower(t.email), kind, title, body, actorName, trackID, itemID, noteID).
			Scan(&createdAt)
		if err != nil {
			continue
		}
		ev, _ := json.Marshal(map[string]any{
			"event":          "notification",
			"target_user_id": t.uid,
			"target_email":   strings.ToLower(t.email),
			"track_id":       trackID,
			"notification": map[string]any{
				"id":         nid,
				"user_id":    t.uid,
				"user_email": strings.ToLower(t.email),
				"kind":       kind,
				"title":      title,
				"body":       body,
				"actor_name": actorName,
				"track_id":   trackID,
				"item_id":    itemID,
				"note_id":    noteID,
				"is_read":    false,
				"created_at": createdAt,
			},
		})
		_, _ = r.pool.Exec(ctx, `SELECT pg_notify('shareitup_events', $1)`, string(ev))
	}
}

func (r *Repo) RecordTrackDocEvent(ctx context.Context, trackID, actorID, actorName, action, noteID, noteTitle, details string) {
	if trackID == "" {
		return
	}
	_, _ = r.pool.Exec(ctx, `
		INSERT INTO track_events(id, track_id, actor_id, actor_name, category, action, target_id, target_title, details)
		VALUES($1, $2::uuid, $3, $4, 'doc', $5, $6, $7, $8)`,
		uuid.NewString(), trackID, actorID, actorName, action, noteID, noteTitle, details)
}

func (r *Repo) CanUserEdit(ctx context.Context, teamID, trackID, userID string) bool {
	if userID == "" {
		return false
	}
	if trackID != "" {
		var role string
		if err := r.pool.QueryRow(ctx, `SELECT role FROM track_participants WHERE track_id::text=$1 AND user_id::text=$2`, trackID, userID).Scan(&role); err == nil {
			return role != "guest" && role != "observer"
		}
	}
	if teamID != "" {
		var role string
		if err := r.pool.QueryRow(ctx, `SELECT role FROM memberships WHERE team_id::text=$1 AND user_id::text=$2`, teamID, userID).Scan(&role); err == nil {
			return role != "guest" && role != "observer"
		}
	}
	return true
}

func (r *Repo) ListCategories(ctx context.Context, teamID, userID string) ([]domain.NoteCategory, error) {
	if teamID == "" {
		return []domain.NoteCategory{}, nil
	}
	var isMember bool
	if err := r.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM memberships WHERE team_id::text=$1 AND user_id::text=$2)`, teamID, userID).Scan(&isMember); err != nil || !isMember {
		return []domain.NoteCategory{}, nil
	}
	var cnt int
	if err := r.pool.QueryRow(ctx, `SELECT COUNT(*) FROM note_categories WHERE team_id=$1`, teamID).Scan(&cnt); err == nil && cnt == 0 {
		defaults := []struct {
			name, color, desc string
		}{
			{"Engineering", "#0b6bde", "Architecture, setup & engineering notes"},
			{"Algorithms", "#7c4ddb", "Problem solving & computer science"},
			{"Reading notes", "#14a44d", "Books, papers & study summaries"},
			{"My drafts", "#64748b", "Personal scratchpad & drafts"},
		}
		for _, d := range defaults {
			_, _ = r.pool.Exec(ctx, `
				INSERT INTO note_categories(id, team_id, name, color, description, created_by)
				VALUES($1, $2, $3, $4, $5, 'system')
				ON CONFLICT (team_id, name) DO NOTHING`,
				uuid.NewString(), teamID, d.name, d.color, d.desc)
		}
	}

	rows, err := r.pool.Query(ctx, `
		SELECT c.id, c.team_id, c.name, c.color, c.description, c.created_by, c.created_at,
		       (SELECT COUNT(*) FROM notes n
		        WHERE n.team_id = c.team_id AND n.collection = c.name
		          AND (n.visibility <> 'private' OR n.author_id::text = $2)) AS note_count
		FROM note_categories c
		WHERE c.team_id = $1
		ORDER BY c.created_at ASC, c.name ASC`, teamID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.NoteCategory{}
	for rows.Next() {
		var c domain.NoteCategory
		if err := rows.Scan(&c.ID, &c.TeamID, &c.Name, &c.Color, &c.Description, &c.CreatedBy, &c.CreatedAt, &c.NoteCount); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, nil
}

func (r *Repo) CreateCategory(ctx context.Context, cat *domain.NoteCategory) error {
	if cat.ID == "" {
		cat.ID = uuid.NewString()
	}
	if cat.Color == "" {
		cat.Color = "#0b6bde"
	}
	return r.pool.QueryRow(ctx, `
		INSERT INTO note_categories(id, team_id, name, color, description, created_by)
		VALUES($1, $2, $3, $4, $5, $6)
		RETURNING created_at`,
		cat.ID, cat.TeamID, cat.Name, cat.Color, cat.Description, cat.CreatedBy).
		Scan(&cat.CreatedAt)
}

func (r *Repo) GetCategory(ctx context.Context, id string) (*domain.NoteCategory, error) {
	var c domain.NoteCategory
	err := r.pool.QueryRow(ctx, `SELECT id, team_id, name, color, description, created_by, created_at FROM note_categories WHERE id=$1`, id).
		Scan(&c.ID, &c.TeamID, &c.Name, &c.Color, &c.Description, &c.CreatedBy, &c.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *Repo) UpdateCategory(ctx context.Context, id string, name, color, description *string) (*domain.NoteCategory, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var prev domain.NoteCategory
	err = tx.QueryRow(ctx, `SELECT id, team_id, name, color, description, created_by, created_at FROM note_categories WHERE id=$1`, id).
		Scan(&prev.ID, &prev.TeamID, &prev.Name, &prev.Color, &prev.Description, &prev.CreatedBy, &prev.CreatedAt)
	if err != nil {
		return nil, err
	}
	newName := prev.Name
	if name != nil && strings.TrimSpace(*name) != "" {
		newName = strings.TrimSpace(*name)
	}
	newColor := prev.Color
	if color != nil && strings.TrimSpace(*color) != "" {
		newColor = strings.TrimSpace(*color)
	}
	newDesc := prev.Description
	if description != nil {
		newDesc = strings.TrimSpace(*description)
	}
	_, err = tx.Exec(ctx, `UPDATE note_categories SET name=$2, color=$3, description=$4 WHERE id=$1`, id, newName, newColor, newDesc)
	if err != nil {
		return nil, err
	}
	if newName != prev.Name {
		_, err = tx.Exec(ctx, `UPDATE notes SET collection=$3 WHERE team_id=$1 AND collection=$2`, prev.TeamID, prev.Name, newName)
		if err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	prev.Name = newName
	prev.Color = newColor
	prev.Description = newDesc
	return &prev, nil
}

func (r *Repo) DeleteCategory(ctx context.Context, id string) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var teamID, name string
	if err := tx.QueryRow(ctx, `SELECT team_id, name FROM note_categories WHERE id=$1`, id).Scan(&teamID, &name); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `DELETE FROM note_categories WHERE id=$1`, id)
	if err != nil {
		return err
	}
	_, _ = tx.Exec(ctx, `UPDATE notes SET collection='General' WHERE team_id=$1 AND collection=$2`, teamID, name)
	return tx.Commit(ctx)
}
