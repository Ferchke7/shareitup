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

	// Migration 4: Project-scoped folders + Knowledge Base publications
	`CREATE TABLE IF NOT EXISTS project_folders (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL,
		track_id text NOT NULL,
		name text NOT NULL,
		normalized_name text NOT NULL,
		created_at timestamptz NOT NULL DEFAULT now(),
		UNIQUE (track_id, normalized_name)
	);
	CREATE INDEX IF NOT EXISTS project_folders_track_idx ON project_folders(team_id, track_id, created_at ASC);

	ALTER TABLE notes ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES project_folders(id) ON DELETE SET NULL;
	CREATE INDEX IF NOT EXISTS notes_folder_idx ON notes(folder_id);

	CREATE TABLE IF NOT EXISTS note_publications (
		id uuid PRIMARY KEY,
		team_id uuid NOT NULL,
		note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
		revision_id uuid NOT NULL,
		rev_num int NOT NULL,
		topic text NOT NULL DEFAULT 'General',
		title text NOT NULL,
		markdown text NOT NULL,
		published_by uuid NOT NULL,
		published_by_name text NOT NULL,
		status text NOT NULL DEFAULT 'active',
		published_at timestamptz NOT NULL DEFAULT now(),
		updated_at timestamptz NOT NULL DEFAULT now(),
		UNIQUE (team_id, note_id)
	);
	CREATE INDEX IF NOT EXISTS note_publications_team_idx ON note_publications(team_id, status, published_at DESC);`,
}

var ErrFolderExists = errors.New("folder already exists")

func nullUUID(s string) any {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return s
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
		INSERT INTO notes(id,team_id,author_id,author_name,collection,track_id,folder_id,item_id,item_title,title,markdown,visibility,links,updated_at,created_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
		n.ID, n.TeamID, n.AuthorID, n.AuthorName, n.Collection, n.TrackID, nullUUID(n.FolderID), n.ItemID, n.ItemTitle, n.Title, n.Markdown, n.Visibility, linksRaw, n.UpdatedAt, n.CreatedAt)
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
		UPDATE notes SET title=$2, markdown=$3, collection=$4, visibility=$5, links=$6, track_id=$7, folder_id=$8, item_id=$9, item_title=$10, updated_at=now()
		WHERE id=$1`,
		n.ID, n.Title, n.Markdown, n.Collection, n.Visibility, linksRaw, n.TrackID, nullUUID(n.FolderID), n.ItemID, n.ItemTitle)
	if err != nil {
		return nil, err
	}
	if n.Visibility == "private" {
		_, _ = tx.Exec(ctx, `UPDATE note_publications SET status='revoked', updated_at=now() WHERE note_id=$1 AND status='active'`, n.ID)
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
	// Strict multi-tenant isolation & unified visibility predicate:
	// 1. Always enforce team scope when teamID is provided.
	// 2. private -> author only
	// 3. project/track -> author OR track participant OR team member
	// 4. team -> author OR team member
	rows, err := r.pool.Query(ctx, `
		SELECT n.id, n.team_id, n.author_id, n.author_name, COALESCE(u.avatar_url, ''), n.collection, n.track_id,
		       COALESCE(n.folder_id::text, ''), COALESCE(pf.name, ''),
		       n.item_id, n.item_title,
		       n.title, n.markdown, n.visibility, n.links, n.updated_at, n.created_at,
		       COALESCE((SELECT COUNT(*) FROM note_revisions r WHERE r.note_id = n.id), 0) AS rev_cnt,
		       COALESCE((SELECT r.id::text FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), '') AS latest_id,
		       COALESCE((SELECT r.rev_num FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS latest_num,
		       COALESCE((SELECT r.commit_message FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), '') AS last_msg,
		       COALESCE((SELECT r.added_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS last_add,
		       COALESCE((SELECT r.removed_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS last_rem,
		       COALESCE(pub.rev_num, 0) AS pub_rev_num,
		       COALESCE(pub.topic, '') AS pub_topic
		FROM notes n
		LEFT JOIN users u ON u.id = n.author_id
		LEFT JOIN project_folders pf ON pf.id = n.folder_id
		LEFT JOIN note_publications pub ON pub.note_id = n.id AND pub.team_id = n.team_id AND pub.status = 'active'
		WHERE ($1 = '' OR n.team_id::text = $1)
		  AND (
		        n.author_id::text = $2
		        OR (
		            n.visibility IN ('project', 'track')
		            AND (
		                (n.track_id <> '' AND EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2))
		                OR EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		            )
		        )
		        OR (
		            n.visibility = 'team'
		            AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		        )
		      )
		  AND ($3 = '' OR n.collection = $3)
		  AND ($4 = '' OR n.track_id = $4)
		  AND ($5 = '' OR n.item_id = $5)
		  AND ($6 = '' OR n.title ILIKE '%'||$6||'%' OR n.markdown ILIKE '%'||$6||'%')
		ORDER BY n.updated_at DESC LIMIT 500`,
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
			&n.ID, &n.TeamID, &n.AuthorID, &n.AuthorName, &n.AuthorAvatarURL, &n.Collection, &n.TrackID,
			&n.FolderID, &n.FolderName,
			&n.ItemID, &n.ItemTitle,
			&n.Title, &n.Markdown, &n.Visibility, &lRaw, &n.UpdatedAt, &n.CreatedAt,
			&n.RevisionCount, &n.LatestRevID, &n.LatestRevNum, &n.LastCommitMsg, &n.LastAdded, &n.LastRemoved,
			&n.PublishedRevNum, &n.PublishedTopic,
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
		SELECT n.id, n.team_id, n.author_id, n.author_name, COALESCE(u.avatar_url, ''), n.collection, n.track_id,
		       COALESCE(n.folder_id::text, ''), COALESCE(pf.name, ''),
		       n.item_id, n.item_title,
		       n.title, n.markdown, n.visibility, n.links, n.updated_at, n.created_at,
		       COALESCE((SELECT COUNT(*) FROM note_revisions r WHERE r.note_id = n.id), 0),
		       COALESCE((SELECT r.id::text FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), ''),
		       COALESCE((SELECT r.rev_num FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0),
		       COALESCE((SELECT r.commit_message FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), ''),
		       COALESCE((SELECT r.added_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0),
		       COALESCE((SELECT r.removed_lines FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0),
		       COALESCE(pub.rev_num, 0),
		       COALESCE(pub.topic, '')
		FROM notes n
		LEFT JOIN users u ON u.id = n.author_id
		LEFT JOIN project_folders pf ON pf.id = n.folder_id
		LEFT JOIN note_publications pub ON pub.note_id = n.id AND pub.team_id = n.team_id AND pub.status = 'active'
		WHERE n.id=$1
		  AND (
		        n.author_id::text = $2
		        OR (
		            n.visibility IN ('project', 'track')
		            AND (
		                (n.track_id <> '' AND EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2))
		                OR EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		            )
		        )
		        OR (
		            n.visibility = 'team'
		            AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		        )
		      )`, id, userID).
		Scan(
			&n.ID, &n.TeamID, &n.AuthorID, &n.AuthorName, &n.AuthorAvatarURL, &n.Collection, &n.TrackID,
			&n.FolderID, &n.FolderName,
			&n.ItemID, &n.ItemTitle,
			&n.Title, &n.Markdown, &n.Visibility, &lRaw, &n.UpdatedAt, &n.CreatedAt,
			&n.RevisionCount, &n.LatestRevID, &n.LatestRevNum, &n.LastCommitMsg, &n.LastAdded, &n.LastRemoved,
			&n.PublishedRevNum, &n.PublishedTopic,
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

// ---------- Project-scoped Folders (P0/P1) ----------

func normalizeFolderName(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}

func (r *Repo) ListFolders(ctx context.Context, teamID, trackID string) ([]domain.ProjectFolder, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT pf.id, pf.team_id, pf.track_id, pf.name, pf.normalized_name,
		       COALESCE((SELECT COUNT(*) FROM notes n WHERE n.folder_id = pf.id), 0) AS note_cnt,
		       pf.created_at
		FROM project_folders pf
		WHERE ($1 = '' OR pf.team_id::text = $1)
		  AND ($2 = '' OR pf.track_id = $2)
		ORDER BY pf.created_at ASC, pf.name ASC`, teamID, trackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.ProjectFolder{}
	for rows.Next() {
		var f domain.ProjectFolder
		if err := rows.Scan(&f.ID, &f.TeamID, &f.TrackID, &f.Name, &f.NormalizedName, &f.NoteCount, &f.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, nil
}

func (r *Repo) CreateFolder(ctx context.Context, teamID, trackID, name string) (*domain.ProjectFolder, *domain.ProjectFolder, error) {
	trimmed := strings.TrimSpace(name)
	norm := normalizeFolderName(trimmed)
	if norm == "" {
		return nil, nil, errors.New("folder name required")
	}
	// Check for existing duplicate in the same project (track_id)
	var existing domain.ProjectFolder
	err := r.pool.QueryRow(ctx, `
		SELECT id, team_id, track_id, name, normalized_name, created_at
		FROM project_folders
		WHERE track_id = $1 AND normalized_name = $2`, trackID, norm).
		Scan(&existing.ID, &existing.TeamID, &existing.TrackID, &existing.Name, &existing.NormalizedName, &existing.CreatedAt)
	if err == nil {
		return nil, &existing, ErrFolderExists
	}

	f := &domain.ProjectFolder{
		ID:             uuid.NewString(),
		TeamID:         teamID,
		TrackID:        trackID,
		Name:           trimmed,
		NormalizedName: norm,
		CreatedAt:      time.Now().UTC(),
	}
	_, err = r.pool.Exec(ctx, `
		INSERT INTO project_folders(id, team_id, track_id, name, normalized_name, created_at)
		VALUES($1, $2, $3, $4, $5, $6)`,
		f.ID, f.TeamID, f.TrackID, f.Name, f.NormalizedName, f.CreatedAt)
	if err != nil {
		return nil, nil, err
	}
	return f, nil, nil
}

func (r *Repo) RenameFolder(ctx context.Context, id, newName string) (*domain.ProjectFolder, error) {
	trimmed := strings.TrimSpace(newName)
	norm := normalizeFolderName(trimmed)
	if norm == "" {
		return nil, errors.New("folder name required")
	}
	var f domain.ProjectFolder
	err := r.pool.QueryRow(ctx, `
		UPDATE project_folders SET name=$2, normalized_name=$3
		WHERE id=$1
		RETURNING id, team_id, track_id, name, normalized_name, created_at`, id, trimmed, norm).
		Scan(&f.ID, &f.TeamID, &f.TrackID, &f.Name, &f.NormalizedName, &f.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &f, nil
}

func (r *Repo) DeleteFolder(ctx context.Context, id string) (int64, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tag, err := tx.Exec(ctx, `UPDATE notes SET folder_id = NULL WHERE folder_id = $1`, id)
	if err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM project_folders WHERE id = $1`, id); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

// ---------- Knowledge Base Publications (P1) ----------

func (r *Repo) PublishNote(ctx context.Context, teamID, noteID, revID, topic, userID, userName string) (*domain.NotePublication, error) {
	var rID, title, md string
	var revNum int
	if revID != "" {
		err := r.pool.QueryRow(ctx, `SELECT id, rev_num, title, markdown FROM note_revisions WHERE id=$1 AND note_id=$2`, revID, noteID).
			Scan(&rID, &revNum, &title, &md)
		if err != nil {
			return nil, err
		}
	} else {
		err := r.pool.QueryRow(ctx, `SELECT id, rev_num, title, markdown FROM note_revisions WHERE note_id=$1 ORDER BY rev_num DESC LIMIT 1`, noteID).
			Scan(&rID, &revNum, &title, &md)
		if err != nil {
			return nil, err
		}
	}
	if strings.TrimSpace(topic) == "" {
		topic = "General"
	}
	now := time.Now().UTC()
	pub := &domain.NotePublication{
		ID:              uuid.NewString(),
		TeamID:          teamID,
		NoteID:          noteID,
		RevisionID:      rID,
		RevNum:          revNum,
		Topic:           strings.TrimSpace(topic),
		Title:           title,
		Markdown:        md,
		PublishedBy:     userID,
		PublishedByName: userName,
		Status:          "active",
		PublishedAt:     now,
		UpdatedAt:       now,
	}
	err := r.pool.QueryRow(ctx, `
		INSERT INTO note_publications(id, team_id, note_id, revision_id, rev_num, topic, title, markdown, published_by, published_by_name, status, published_at, updated_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active',$11,$11)
		ON CONFLICT (team_id, note_id) DO UPDATE
		SET revision_id = EXCLUDED.revision_id,
		    rev_num = EXCLUDED.rev_num,
		    topic = EXCLUDED.topic,
		    title = EXCLUDED.title,
		    markdown = EXCLUDED.markdown,
		    published_by = EXCLUDED.published_by,
		    published_by_name = EXCLUDED.published_by_name,
		    status = 'active',
		    updated_at = EXCLUDED.updated_at
		RETURNING id, published_at, updated_at`,
		pub.ID, pub.TeamID, pub.NoteID, pub.RevisionID, pub.RevNum, pub.Topic, pub.Title, pub.Markdown, pub.PublishedBy, pub.PublishedByName, now).
		Scan(&pub.ID, &pub.PublishedAt, &pub.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return pub, nil
}

func (r *Repo) RevokePublication(ctx context.Context, teamID, noteID string) error {
	_, err := r.pool.Exec(ctx, `UPDATE note_publications SET status='revoked', updated_at=now() WHERE team_id=$1 AND note_id=$2`, teamID, noteID)
	return err
}

func (r *Repo) ListPublications(ctx context.Context, teamID, userID, topic, query string) ([]domain.NotePublication, error) {
	// Only team members can read team knowledge base publications
	rows, err := r.pool.Query(ctx, `
		SELECT p.id, p.team_id, p.note_id, p.revision_id, p.rev_num, p.topic, p.title, p.markdown,
		       p.published_by, p.published_by_name,
		       CASE WHEN EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2)
		                 OR n.author_id::text = $2
		            THEN n.track_id ELSE '' END AS visible_track_id,
		       p.status, p.published_at, p.updated_at
		FROM note_publications p
		JOIN notes n ON n.id = p.note_id
		WHERE p.team_id::text = $1
		  AND p.status = 'active'
		  AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = p.team_id AND m.user_id::text = $2)
		  AND ($3 = '' OR p.topic = $3)
		  AND ($4 = '' OR p.title ILIKE '%'||$4||'%' OR p.markdown ILIKE '%'||$4||'%')
		ORDER BY p.updated_at DESC LIMIT 200`,
		teamID, userID, strings.TrimSpace(topic), strings.TrimSpace(query))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.NotePublication{}
	for rows.Next() {
		var p domain.NotePublication
		if err := rows.Scan(
			&p.ID, &p.TeamID, &p.NoteID, &p.RevisionID, &p.RevNum, &p.Topic, &p.Title, &p.Markdown,
			&p.PublishedBy, &p.PublishedByName, &p.TrackID, &p.Status, &p.PublishedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, nil
}

// ---------- Unified Ranked Search (SEARCH-APS) ----------

func (r *Repo) SearchNotes(ctx context.Context, teamID, userID, trackID, query string, limit, offset int) ([]domain.SearchResult, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	q := strings.TrimSpace(query)
	rows, err := r.pool.Query(ctx, `
		SELECT 'note' AS kind, n.id::text, n.title,
		       COALESCE(pf.name, n.collection, '') AS path,
		       LEFT(REGEXP_REPLACE(n.markdown, E'[\\r\\n]+', ' ', 'g'), 180) AS snippet,
		       n.track_id, n.item_id,
		       COALESCE((SELECT r.rev_num FROM note_revisions r WHERE r.note_id = n.id ORDER BY r.rev_num DESC LIMIT 1), 0) AS rev_num,
		       n.updated_at
		FROM notes n
		LEFT JOIN project_folders pf ON pf.id = n.folder_id
		WHERE ($1 = '' OR n.team_id::text = $1)
		  AND ($3 = '' OR n.track_id = $3)
		  AND (
		        n.author_id::text = $2
		        OR (
		            n.visibility IN ('project', 'track')
		            AND (
		                (n.track_id <> '' AND EXISTS (SELECT 1 FROM track_participants tp WHERE tp.track_id::text = n.track_id AND tp.user_id::text = $2))
		                OR EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		            )
		        )
		        OR (
		            n.visibility = 'team'
		            AND EXISTS (SELECT 1 FROM memberships m WHERE m.team_id = n.team_id AND m.user_id::text = $2)
		        )
		      )
		  AND ($4 = '' OR n.title ILIKE '%'||$4||'%' OR n.markdown ILIKE '%'||$4||'%')
		ORDER BY
		  CASE
		    WHEN $4 <> '' AND LOWER(n.title) = LOWER($4) THEN 1
		    WHEN $4 <> '' AND LOWER(n.title) LIKE LOWER($4)||'%' THEN 2
		    WHEN $4 <> '' AND n.title ILIKE '%'||$4||'%' THEN 3
		    ELSE 4
		  END ASC,
		  CASE WHEN $3 <> '' AND n.track_id = $3 THEN 0 ELSE 1 END ASC,
		  n.updated_at DESC
		LIMIT $5 OFFSET $6`,
		teamID, userID, trackID, q, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.SearchResult{}
	for rows.Next() {
		var sr domain.SearchResult
		if err := rows.Scan(&sr.Type, &sr.ID, &sr.Title, &sr.Path, &sr.Snippet, &sr.TrackID, &sr.ItemID, &sr.RevNum, &sr.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, sr)
	}
	return out, nil
}
