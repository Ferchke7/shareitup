package httpdelivery

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/shareitup/pkg/authctx"
	"github.com/shareitup/pkg/httpx"
	"github.com/shareitup/services/track/internal/domain"
	"github.com/shareitup/services/track/internal/realtime"
	"github.com/shareitup/services/track/internal/usecase"
)

type Handler struct {
	uc             *usecase.TrackUsecase
	broker         *realtime.Broker
	internalSecret string
}

func NewHandler(uc *usecase.TrackUsecase, broker *realtime.Broker, internalSecret string) *Handler {
	return &Handler{uc: uc, broker: broker, internalSecret: internalSecret}
}

func (h *Handler) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(httpx.Logger)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "track"})
	})

	r.Get("/internal/tracks/{trackId}/snapshot", func(w http.ResponseWriter, r *http.Request) {
		if h.internalSecret != "" && r.Header.Get("X-Internal-Secret") != h.internalSecret {
			httpx.Error(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		uid := r.URL.Query().Get("user_id")
		snap, err := h.uc.GetSnapshot(r.Context(), chi.URLParam(r, "trackId"), uid)
		if err != nil {
			writeErr(w, err)
			return
		}
		httpx.JSON(w, http.StatusOK, snap)
	})

	r.Route("/api/v1", func(r chi.Router) {
		r.Use(authctx.RequireGatewayAuth(h.internalSecret))
		r.Get("/tracks", h.listTracks)
		r.Post("/tracks", h.createTrack)
		r.Get("/tracks/{trackId}", h.getSnapshot)
		r.Patch("/tracks/{trackId}", h.updateTrack)
		r.Get("/tracks/{trackId}/events", h.listTrackEvents)
		r.Post("/tracks/{trackId}/items", h.createItem)
		r.Post("/tracks/{trackId}/import", h.importBlueprint)
		r.Patch("/tracks/{trackId}/items/{itemId}", h.updateItem)
		r.Delete("/tracks/{trackId}/items/{itemId}", h.deleteItem)
		r.Post("/tracks/{trackId}/items/{itemId}/progress", h.updateProgress)
		r.Post("/tracks/{trackId}/items/{itemId}/claim", h.claimTask)
		r.Post("/tracks/{trackId}/invites", h.inviteToTrack)
		r.Patch("/tracks/{trackId}/participants/{userId}", h.updateParticipantRole)
		r.Delete("/tracks/{trackId}/participants/{userId}", h.removeParticipant)

		r.Get("/invites", h.listInvites)
		r.Post("/invites/{inviteId}/respond", h.respondInvite)
		r.Get("/activity", h.recentActivity)

		r.Get("/notifications", h.listNotifications)
		r.Post("/notifications/{id}/read", h.markNotificationRead)
		r.Post("/notifications/read-all", h.markAllNotificationsRead)
		r.Get("/events", h.eventsSSE)
	})
	return r
}

func (h *Handler) listTracks(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	list, err := h.uc.ListTracks(r.Context(), r.URL.Query().Get("team_id"), a.UserID)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) createTrack(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		TeamID       string              `json:"team_id"`
		Title        string              `json:"title"`
		Description  string              `json:"description"`
		Kind         domain.TrackKind    `json:"kind"`
		PlanningUnit domain.PlanningUnit `json:"planning_unit"`
		ItemPolicy   string              `json:"item_policy"`
		DueDate      string              `json:"due_date"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	t, err := h.uc.CreateTrack(r.Context(), req.TeamID, a.UserID, a.Name, a.Email, req.Title, req.Description, req.Kind, req.PlanningUnit, req.ItemPolicy, req.DueDate)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, t)
}

func (h *Handler) getSnapshot(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	snap, err := h.uc.GetSnapshot(r.Context(), chi.URLParam(r, "trackId"), a.UserID)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, snap)
}

func (h *Handler) updateTrack(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var patch domain.TrackPatch
	if err := httpx.Decode(r, &patch); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	updated, err := h.uc.UpdateTrack(r.Context(), chi.URLParam(r, "trackId"), a.UserID, a.Name, patch)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

func (h *Handler) listTrackEvents(w http.ResponseWriter, r *http.Request) {
	list, err := h.uc.ListTrackEvents(r.Context(), chi.URLParam(r, "trackId"), r.URL.Query().Get("category"))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) createItem(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		GroupName    string              `json:"group_name"`
		Title        string              `json:"title"`
		Description  string              `json:"description"`
		ItemMode     domain.ItemMode     `json:"item_mode"`
		AssigneeID   string              `json:"assignee_id"`
		AssigneeName string              `json:"assignee_name"`
		UnitSize     float64             `json:"unit_size"`
		NormHours    float64             `json:"norm_hours"`
		Priority     int                 `json:"priority"`
		Difficulty   string              `json:"difficulty"`
		PlannedStart string              `json:"planned_start"`
		DueDate      string              `json:"due_date"`
		DependsOn    []string            `json:"depends_on"`
		StudyBundle  []domain.BundleStep `json:"study_bundle"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	it, err := h.uc.CreateItem(r.Context(), chi.URLParam(r, "trackId"), a.UserID, req.GroupName, req.Title, req.Description, req.ItemMode, req.AssigneeID, req.AssigneeName, a.Name, req.UnitSize, req.NormHours, req.Priority, req.Difficulty, req.PlannedStart, req.DueDate, req.DependsOn, req.StudyBundle)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, it)
}

func (h *Handler) importBlueprint(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Chapters []domain.ImportChapterInput `json:"chapters"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	created, err := h.uc.ImportBlueprintItems(r.Context(), chi.URLParam(r, "trackId"), a.UserID, a.Name, req.Chapters)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, created)
}

func (h *Handler) updateItem(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var patch domain.ItemPatch
	if err := httpx.Decode(r, &patch); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.UpdateItem(r.Context(), chi.URLParam(r, "trackId"), chi.URLParam(r, "itemId"), a.UserID, a.Name, patch); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) deleteItem(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	if err := h.uc.DeleteItem(r.Context(), chi.URLParam(r, "trackId"), chi.URLParam(r, "itemId"), a.UserID, a.Name); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) updateProgress(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Percent     int                 `json:"percent"`
		ActualHours float64             `json:"actual_hours"`
		Comment     string              `json:"comment"`
		NoteID      string              `json:"note_id"`
		NoteTitle   string              `json:"note_title"`
		RevisionNum int                 `json:"revision_num"`
		StudyBundle []domain.BundleStep `json:"study_bundle"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	ch, err := h.uc.UpdateProgress(r.Context(), chi.URLParam(r, "trackId"), chi.URLParam(r, "itemId"), a.UserID, a.Name, req.Percent, req.ActualHours, req.Comment, req.NoteID, req.NoteTitle, req.RevisionNum, req.StudyBundle)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, ch)
}

func (h *Handler) claimTask(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Status string `json:"status"`
	}
	_ = httpx.Decode(r, &req)
	if err := h.uc.ClaimTask(r.Context(), chi.URLParam(r, "trackId"), chi.URLParam(r, "itemId"), a.UserID, a.Name, req.Status); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) inviteToTrack(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Identifier string `json:"identifier"`
		Username   string `json:"username"`
		Email      string `json:"email"`
		Role       string `json:"role"`
		Message    string `json:"message"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	ident := req.Identifier
	if ident == "" {
		ident = req.Username
	}
	if ident == "" {
		ident = req.Email
	}
	inv, err := h.uc.InviteToTrack(r.Context(), chi.URLParam(r, "trackId"), a.UserID, a.Name, ident, req.Role, req.Message)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, inv)
}

func (h *Handler) updateParticipantRole(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Role string `json:"role"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.UpdateParticipantRole(r.Context(), chi.URLParam(r, "trackId"), a.UserID, a.Name, chi.URLParam(r, "userId"), req.Role); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) removeParticipant(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	if err := h.uc.RemoveParticipant(r.Context(), chi.URLParam(r, "trackId"), a.UserID, a.Name, chi.URLParam(r, "userId")); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) listInvites(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	list, err := h.uc.ListMyInvites(r.Context(), a.Email, a.Username)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) respondInvite(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var req struct {
		Status string `json:"status"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	inv, err := h.uc.RespondInvite(r.Context(), chi.URLParam(r, "inviteId"), a.Email, a.Username, a.UserID, a.Name, req.Status)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, inv)
}

func (h *Handler) recentActivity(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	list, err := h.uc.RecentTeamHistory(r.Context(), r.URL.Query().Get("team_id"), a.UserID)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) listNotifications(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	list, err := h.uc.ListNotifications(r.Context(), a.UserID, a.Email)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) markNotificationRead(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	_ = h.uc.MarkNotificationRead(r.Context(), chi.URLParam(r, "id"), a.UserID, a.Email)
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) markAllNotificationsRead(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	_ = h.uc.MarkAllNotificationsRead(r.Context(), a.UserID, a.Email)
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) eventsSSE(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	h.broker.ServeSSE(w, r, a.UserID, a.Email)
}

func writeErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, domain.ErrInvalidInput):
		httpx.Error(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, domain.ErrForbidden):
		httpx.Error(w, http.StatusForbidden, err.Error())
	case errors.Is(err, domain.ErrNotFound):
		httpx.Error(w, http.StatusNotFound, err.Error())
	default:
		httpx.Error(w, http.StatusInternalServerError, "internal server error")
	}
}
