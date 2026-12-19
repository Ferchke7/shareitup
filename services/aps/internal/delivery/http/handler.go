package httpdelivery

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/shareitup/pkg/authctx"
	"github.com/shareitup/pkg/httpx"
	"github.com/shareitup/services/aps/internal/domain"
	"github.com/shareitup/services/aps/internal/repo/postgres"
)

type Handler struct {
	repo           *postgres.Repo
	trackSvcURL    string
	internalSecret string
	client         *http.Client
}

func NewHandler(repo *postgres.Repo, trackSvcURL, internalSecret string) *Handler {
	tr := &http.Transport{
		MaxIdleConns:        100,
		MaxIdleConnsPerHost: 64,
		IdleConnTimeout:     90 * time.Second,
		ForceAttemptHTTP2:   true,
	}
	return &Handler{
		repo:           repo,
		trackSvcURL:    trackSvcURL,
		internalSecret: internalSecret,
		client:         &http.Client{Timeout: 8 * time.Second, Transport: tr},
	}
}

func (h *Handler) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(httpx.Logger)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "aps"})
	})
	r.Route("/api/v1/aps", func(r chi.Router) {
		r.Use(authctx.RequireGatewayAuth(h.internalSecret))
		r.Get("/templates", h.listTemplates)
		r.Get("/tracks/{trackId}/schedule", h.trackSchedule)
		r.Get("/calendar", h.getCalendar)
		r.Put("/calendar", h.saveCalendar)
		r.Get("/profile", h.getProfile)
	})
	return r
}

func (h *Handler) listTemplates(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, http.StatusOK, domain.BuiltinTemplates())
}

func (h *Handler) fetchSnapshot(trackID, userID string) (*domain.TrackSnapshotInput, error) {
	url := fmt.Sprintf("%s/internal/tracks/%s/snapshot?user_id=%s", h.trackSvcURL, trackID, userID)
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Internal-Secret", h.internalSecret)
	resp, err := h.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("track-service returned %d", resp.StatusCode)
	}
	var snap domain.TrackSnapshotInput
	if err := json.NewDecoder(resp.Body).Decode(&snap); err != nil {
		return nil, err
	}
	return &snap, nil
}

func (h *Handler) trackSchedule(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	snap, err := h.fetchSnapshot(chi.URLParam(r, "trackId"), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusBadGateway, err.Error())
		return
	}
	cal, err := h.repo.GetCalendar(r.Context(), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	res := domain.ComputeSchedule(*snap, cal, time.Now().UTC())
	httpx.JSON(w, http.StatusOK, res)
}

func (h *Handler) getCalendar(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	cal, err := h.repo.GetCalendar(r.Context(), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, cal)
}

func (h *Handler) saveCalendar(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	var cal domain.CalendarSettings
	if err := httpx.Decode(r, &cal); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	cal.UserID = a.UserID
	if err := h.repo.SaveCalendar(r.Context(), cal); err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	httpx.JSON(w, http.StatusOK, cal)
}

func (h *Handler) getProfile(w http.ResponseWriter, r *http.Request) {
	a, _ := authctx.FromContext(r.Context())
	cal, err := h.repo.GetCalendar(r.Context(), a.UserID)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	prof := domain.ComputeProfile(cal, nil, time.Now().UTC())
	httpx.JSON(w, http.StatusOK, prof)
}
