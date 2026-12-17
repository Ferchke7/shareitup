package httpdelivery

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/shareitup/pkg/authctx"
	"github.com/shareitup/pkg/httpx"
	"github.com/shareitup/services/notes/internal/collab"
	"github.com/shareitup/services/notes/internal/domain"
	"github.com/shareitup/services/notes/internal/repo/postgres"
)

type Handler struct {
	repo           *postgres.Repo
	hub            *collab.Hub
	internalSecret string
}

func NewHandler(repo *postgres.Repo, hub *collab.Hub, internalSecret string) *Handler {
	return &Handler{repo: repo, hub: hub, internalSecret: internalSecret}
}

func (h *Handler) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(httpx.Logger)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "notes"})
	})
	r.Route("/api/v1", func(r chi.Router) {
		r.Use(authctx.RequireGatewayAuth(h.internalSecret))
		r.Get("/notes", h.list)
		r.Post("/notes", h.create)
		r.Get("/notes/{id}", h.get)
		r.Get("/notes/{id}/ws", h.collabWS)
		r.Put("/notes/{id}", h.update)
		r.Delete("/notes/{id}", h.del)
		r.Get("/notes/{id}/revisions", h.revisions)
		r.Get("/notes/{id}/diff", h.diff)
		r.Post("/notes/{id}/restore", h.restore)
		r.Get("/categories", h.listCategories)
		r.Post("/categories", h.createCategory)
		r.Patch("/categories/{id}", h.updateCategory)
		r.Delete("/categories/{id}", h.deleteCategory)
		r.Get("/folders", h.listFolders)
		r.Post("/folders", h.createFolder)
		r.Patch("/folders/{id}", h.renameFolder)
		r.Delete("/folders/{id}", h.deleteFolder)
		r.Get("/publications", h.listPublications)
		r.Post("/notes/{id}/publish", h.publishNote)
		r.Delete("/notes/{id}/publish", h.revokePublication)
		r.Get("/search", h.searchNotes)
		r.Get("/graph", h.graph)
		r.Get("/vault/export", h.exportVault)
	})
	return r
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	q := r.URL.Query()
	notes, err := h.repo.List(r.Context(), q.Get("team_id"), a.UserID, q.Get("collection"), q.Get("track_id"), q.Get("item_id"), q.Get("q"))
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, notes)
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		TeamID        string `json:"team_id"`
		Collection    string `json:"collection"`
		TrackID       string `json:"track_id"`
		FolderID      string `json:"folder_id"`
		ItemID        string `json:"item_id"`
		ItemTitle     string `json:"item_title"`
		Title         string `json:"title"`
		Markdown      string `json:"markdown"`
		Visibility    string `json:"visibility"`
		CommitMessage string `json:"commit_message"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if strings.TrimSpace(req.Title) == "" {
		httpx.Error(w, http.StatusBadRequest, "title required")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), req.TeamID, req.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	if req.Collection == "" {
		req.Collection = "General"
	}
	if req.Visibility == "" {
		req.Visibility = "private"
	} else {
		req.Visibility = domain.NormalizeVisibility(req.Visibility)
	}
	now := time.Now().UTC()
	n := &domain.Note{
		ID:         uuid.NewString(),
		TeamID:     req.TeamID,
		AuthorID:   a.UserID,
		AuthorName: a.Name,
		Collection: req.Collection,
		TrackID:    req.TrackID,
		FolderID:   req.FolderID,
		ItemID:     req.ItemID,
		ItemTitle:  req.ItemTitle,
		Title:      strings.TrimSpace(req.Title),
		Markdown:   req.Markdown,
		Visibility: req.Visibility,
		Links:      domain.ExtractWikilinks(req.Markdown),
		UpdatedAt:  now,
		CreatedAt:  now,
	}
	if _, err := h.repo.Create(r.Context(), n, strings.TrimSpace(req.CommitMessage)); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	if n.TrackID != "" && n.Visibility != "private" {
		body := n.Title
		if n.ItemTitle != "" {
			body = fmt.Sprintf("%s · %s", n.ItemTitle, n.Title)
		}
		go func(trackID, uid, uname, body, itemID, noteID, noteTitle string) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			h.repo.NotifyTrackDocEvent(ctx, trackID, uid, uname, "doc_created", fmt.Sprintf("%s created a document", uname), body, itemID, noteID)
			h.repo.RecordTrackDocEvent(ctx, trackID, uid, uname, "doc_created", noteID, noteTitle, body)
		}(n.TrackID, a.UserID, a.Name, body, n.ItemID, n.ID, n.Title)
	}
	httpx.JSON(w, http.StatusCreated, n)
}

func (h *Handler) collabWS(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	n, err := h.repo.Get(r.Context(), id, a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	h.hub.ServeWS(w, r, n.ID, n.Title, n.Visibility, a.UserID, a.Name)
}

func (h *Handler) get(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	n, err := h.repo.Get(r.Context(), chi.URLParam(r, "id"), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	httpx.JSON(w, http.StatusOK, n)
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	existing, err := h.repo.Get(r.Context(), chi.URLParam(r, "id"), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), existing.TeamID, existing.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	prevMd := existing.Markdown
	var req struct {
		Title         string  `json:"title"`
		Markdown      string  `json:"markdown"`
		Collection    string  `json:"collection"`
		Visibility    string  `json:"visibility"`
		TrackID       string  `json:"track_id"`
		FolderID      *string `json:"folder_id"`
		ItemID        string  `json:"item_id"`
		ItemTitle     string  `json:"item_title"`
		CommitMessage string  `json:"commit_message"`
		ProgressLabel string  `json:"progress_label"`
		Autosave      bool    `json:"autosave"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if req.Title != "" {
		existing.Title = strings.TrimSpace(req.Title)
	}
	existing.Markdown = req.Markdown
	if req.Collection != "" {
		existing.Collection = req.Collection
	}
	if req.Visibility != "" {
		existing.Visibility = domain.NormalizeVisibility(req.Visibility)
	}
	if req.TrackID != "" {
		existing.TrackID = req.TrackID
	}
	if req.FolderID != nil {
		existing.FolderID = strings.TrimSpace(*req.FolderID)
	}
	if req.ItemID != "" {
		existing.ItemID = req.ItemID
	}
	if req.ItemTitle != "" {
		existing.ItemTitle = req.ItemTitle
	}
	existing.Links = domain.ExtractWikilinks(existing.Markdown)
	existing.UpdatedAt = time.Now().UTC()

	opts := postgres.RevisionOpts{
		Autosave:             req.Autosave,
		AllowPromoteAutosave: !req.Autosave,
	}
	if _, err := h.repo.UpdateWithRevision(r.Context(), existing, prevMd, a.UserID, a.Name, strings.TrimSpace(req.CommitMessage), strings.TrimSpace(req.ProgressLabel), opts); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	if h.hub != nil {
		h.hub.BroadcastSaved(existing.ID, existing.LatestRevNum, existing.LastAdded, existing.LastRemoved, existing.LastCommitMsg, a.Name)
	}
	if !req.Autosave && existing.TrackID != "" && existing.Visibility != "private" {
		body := fmt.Sprintf("«%s» · rev #%d (+%d/-%d)", existing.Title, existing.LatestRevNum, existing.LastAdded, existing.LastRemoved)
		if existing.LastCommitMsg != "" && existing.LastCommitMsg != "Updated document" {
			body = fmt.Sprintf("«%s» — %s (+%d/-%d)", existing.Title, existing.LastCommitMsg, existing.LastAdded, existing.LastRemoved)
		}
		go func(trackID, uid, uname, body, itemID, noteID, noteTitle string) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			h.repo.NotifyTrackDocEvent(ctx, trackID, uid, uname, "doc_updated", fmt.Sprintf("%s saved a revision", uname), body, itemID, noteID)
			h.repo.RecordTrackDocEvent(ctx, trackID, uid, uname, "doc_updated", noteID, noteTitle, body)
		}(existing.TrackID, a.UserID, a.Name, body, existing.ItemID, existing.ID, existing.Title)
	}
	httpx.JSON(w, http.StatusOK, existing)
}

func (h *Handler) revisions(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	if _, err := h.repo.Get(r.Context(), id, a.UserID); err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	list, err := h.repo.ListRevisions(r.Context(), id)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) diff(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	if _, err := h.repo.Get(r.Context(), id, a.UserID); err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	toNum, _ := strconv.Atoi(r.URL.Query().Get("to"))
	fromNum, _ := strconv.Atoi(r.URL.Query().Get("from"))
	if toNum <= 0 {
		revs, _ := h.repo.ListRevisions(r.Context(), id)
		if len(revs) == 0 {
			httpx.JSON(w, http.StatusOK, domain.DiffResult{Lines: []domain.DiffLine{}})
			return
		}
		toNum = revs[0].RevNum
	}
	if fromNum == 0 && toNum > 1 {
		fromNum = toNum - 1
	}
	toRev, err := h.repo.GetRevisionByNum(r.Context(), id, toNum)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "target revision not found")
		return
	}
	oldMd := ""
	if fromNum > 0 {
		if fromRev, err := h.repo.GetRevisionByNum(r.Context(), id, fromNum); err == nil {
			oldMd = fromRev.Markdown
		}
	}
	lines, added, removed := domain.ComputeLineDiff(oldMd, toRev.Markdown)
	httpx.JSON(w, http.StatusOK, domain.DiffResult{
		FromRev: fromNum,
		ToRev:   toNum,
		Added:   added,
		Removed: removed,
		Lines:   lines,
	})
}

func (h *Handler) restore(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	existing, err := h.repo.Get(r.Context(), id, a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), existing.TeamID, existing.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	var req struct {
		RevNum int `json:"rev_num"`
	}
	if err := httpx.Decode(r, &req); err != nil || req.RevNum <= 0 {
		httpx.Error(w, http.StatusBadRequest, "rev_num required")
		return
	}
	target, err := h.repo.GetRevisionByNum(r.Context(), id, req.RevNum)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "revision not found")
		return
	}
	prevMd := existing.Markdown
	existing.Title = target.Title
	existing.Markdown = target.Markdown
	existing.Links = domain.ExtractWikilinks(target.Markdown)
	msg := fmt.Sprintf("Restored rev #%d", req.RevNum)
	if _, err := h.repo.UpdateWithRevision(r.Context(), existing, prevMd, a.UserID, a.Name, msg, "", postgres.RevisionOpts{}); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, existing)
}

func (h *Handler) del(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	if existing, err := h.repo.Get(r.Context(), chi.URLParam(r, "id"), a.UserID); err == nil {
		if !h.repo.CanUserEdit(r.Context(), existing.TeamID, existing.TrackID, a.UserID) {
			httpx.Error(w, http.StatusForbidden, "guests have read-only access")
			return
		}
	}
	_ = h.repo.Delete(r.Context(), chi.URLParam(r, "id"), a.UserID)
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) listCategories(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	list, err := h.repo.ListCategories(r.Context(), r.URL.Query().Get("team_id"), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) createCategory(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		TeamID      string `json:"team_id"`
		Name        string `json:"name"`
		Color       string `json:"color"`
		Description string `json:"description"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.TeamID == "" || req.Name == "" {
		httpx.Error(w, http.StatusBadRequest, "team_id and name required")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), req.TeamID, "", a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	cat := &domain.NoteCategory{
		ID:          uuid.NewString(),
		TeamID:      req.TeamID,
		Name:        req.Name,
		Color:       strings.TrimSpace(req.Color),
		Description: strings.TrimSpace(req.Description),
		CreatedBy:   a.Name,
	}
	if err := h.repo.CreateCategory(r.Context(), cat); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "duplicate") || strings.Contains(strings.ToLower(err.Error()), "unique") {
			httpx.Error(w, http.StatusConflict, "category already exists")
			return
		}
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, cat)
}

func (h *Handler) updateCategory(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	prev, err := h.repo.GetCategory(r.Context(), id)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "category not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), prev.TeamID, "", a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	var req struct {
		Name        *string `json:"name"`
		Color       *string `json:"color"`
		Description *string `json:"description"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	updated, err := h.repo.UpdateCategory(r.Context(), id, req.Name, req.Color, req.Description)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

func (h *Handler) deleteCategory(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	id := chi.URLParam(r, "id")
	prev, err := h.repo.GetCategory(r.Context(), id)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "category not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), prev.TeamID, "", a.UserID) {
		httpx.Error(w, http.StatusForbidden, "guests have read-only access")
		return
	}
	if err := h.repo.DeleteCategory(r.Context(), id); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) graph(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	notes, err := h.repo.List(r.Context(), r.URL.Query().Get("team_id"), a.UserID, "", "", "", "")
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	g := domain.GraphData{Nodes: []domain.GraphNode{}, Edges: []domain.GraphEdge{}}
	byTitle := map[string]string{}
	for _, n := range notes {
		g.Nodes = append(g.Nodes, domain.GraphNode{ID: n.ID, Label: n.Title, Collection: n.Collection, Kind: "note"})
		byTitle[strings.ToLower(strings.TrimSuffix(n.Title, ".md"))] = n.ID
	}
	for _, n := range notes {
		for _, lnk := range n.Links {
			if targetID, ok := byTitle[strings.ToLower(strings.TrimSuffix(lnk, ".md"))]; ok && targetID != n.ID {
				g.Edges = append(g.Edges, domain.GraphEdge{Source: n.ID, Target: targetID})
			}
		}
	}
	httpx.JSON(w, http.StatusOK, g)
}

func (h *Handler) exportVault(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	q := r.URL.Query()
	notes, err := h.repo.List(r.Context(), q.Get("team_id"), a.UserID, "", q.Get("track_id"), "", "")
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, n := range notes {
		folder := sanitize(n.Collection)
		if n.ItemTitle != "" {
			folder = sanitize(n.ItemTitle)
		}
		fname := fmt.Sprintf("%s/%s.md", folder, sanitize(strings.TrimSuffix(n.Title, ".md")))
		f, err := zw.Create(fname)
		if err != nil {
			continue
		}
		header := fmt.Sprintf("---\ntitle: %q\nauthor: %q\ncollection: %q\nvisibility: %q\nrevisions: %d\n---\n\n", n.Title, n.AuthorName, n.Collection, n.Visibility, n.RevisionCount)
		_, _ = f.Write([]byte(header + n.Markdown))
	}
	_ = zw.Close()
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="shareitup-vault.zip"`)
	_, _ = w.Write(buf.Bytes())
}

func sanitize(s string) string {
	s = strings.TrimSpace(s)
	for _, bad := range []string{"/", "\\", ":", "*", "?", "\"", "<", ">", "|"} {
		s = strings.ReplaceAll(s, bad, "-")
	}
	if s == "" {
		return "Untitled"
	}
	return s
}

func (h *Handler) listFolders(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	folders, err := h.repo.ListFolders(r.Context(), q.Get("team_id"), q.Get("track_id"))
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, folders)
}

func (h *Handler) createFolder(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		TeamID  string `json:"team_id"`
		TrackID string `json:"track_id"`
		Name    string `json:"name"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if strings.TrimSpace(req.Name) == "" || strings.TrimSpace(req.TrackID) == "" {
		httpx.Error(w, http.StatusBadRequest, "track_id and name required")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), req.TeamID, req.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "read-only access")
		return
	}
	folder, existing, err := h.repo.CreateFolder(r.Context(), req.TeamID, req.TrackID, req.Name)
	if errors.Is(err, postgres.ErrFolderExists) {
		httpx.JSON(w, http.StatusConflict, map[string]any{
			"error":    "folder already exists",
			"existing": existing,
		})
		return
	}
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusCreated, folder)
}

func (h *Handler) renameFolder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &req); err != nil || strings.TrimSpace(req.Name) == "" {
		httpx.Error(w, http.StatusBadRequest, "name required")
		return
	}
	f, err := h.repo.RenameFolder(r.Context(), chi.URLParam(r, "id"), req.Name)
	if err != nil {
		httpx.Error(w, http.StatusConflict, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, f)
}

func (h *Handler) deleteFolder(w http.ResponseWriter, r *http.Request) {
	affected, err := h.repo.DeleteFolder(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"deleted":        true,
		"affected_notes": affected,
	})
}

func (h *Handler) listPublications(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	q := r.URL.Query()
	pubs, err := h.repo.ListPublications(r.Context(), q.Get("team_id"), a.UserID, q.Get("topic"), q.Get("q"))
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, pubs)
}

func (h *Handler) publishNote(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	noteID := chi.URLParam(r, "id")
	n, err := h.repo.Get(r.Context(), noteID, a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), n.TeamID, n.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "no permission to publish")
		return
	}
	var req struct {
		RevisionID string `json:"revision_id"`
		Topic      string `json:"topic"`
	}
	_ = httpx.Decode(r, &req)
	topic := strings.TrimSpace(req.Topic)
	if topic == "" {
		if n.FolderName != "" {
			topic = n.FolderName
		} else if n.Collection != "" {
			topic = n.Collection
		} else {
			topic = "General"
		}
	}
	pub, err := h.repo.PublishNote(r.Context(), n.TeamID, n.ID, req.RevisionID, topic, a.UserID, a.Name)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, pub)
}

func (h *Handler) revokePublication(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	noteID := chi.URLParam(r, "id")
	n, err := h.repo.Get(r.Context(), noteID, a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "note not found")
		return
	}
	if !h.repo.CanUserEdit(r.Context(), n.TeamID, n.TrackID, a.UserID) {
		httpx.Error(w, http.StatusForbidden, "no permission to revoke")
		return
	}
	if err := h.repo.RevokePublication(r.Context(), n.TeamID, n.ID); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"revoked": true})
}

func (h *Handler) searchNotes(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))
	results, err := h.repo.SearchNotes(r.Context(), q.Get("team_id"), a.UserID, q.Get("track_id"), q.Get("q"), limit, offset)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"results": results,
		"offset":  offset,
		"limit":   limit,
	})
}
