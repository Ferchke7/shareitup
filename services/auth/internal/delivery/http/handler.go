package httpdelivery

import (
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/shareitup/pkg/httpx"
	"github.com/shareitup/services/auth/internal/domain"
	"github.com/shareitup/services/auth/internal/usecase"
)

const sessionCookieName = "shareitup_session"

type Handler struct {
	uc           *usecase.AuthUsecase
	secureCookie bool
}

func NewHandler(uc *usecase.AuthUsecase, secureCookie bool) *Handler {
	return &Handler{uc: uc, secureCookie: secureCookie}
}

func (h *Handler) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(httpx.Logger)

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "auth"})
	})
	// Internal endpoint called by API Gateway
	r.Get("/internal/verify", h.verify)

	r.Route("/api/v1", func(r chi.Router) {
		r.Post("/auth/signup", h.signup)
		r.Post("/auth/login", h.login)
		r.Post("/auth/login/2fa", h.login2FA)
		r.Post("/auth/logout", h.logout)
		r.Get("/auth/me", h.me)
		r.Patch("/auth/locale", h.updateLocale)
		r.Patch("/auth/profile", h.updateProfile)
		r.Post("/auth/avatar", h.uploadAvatar)
		r.Delete("/auth/avatar", h.deleteAvatar)
		r.Get("/auth/avatars/{userId}", h.serveAvatar)
		r.Post("/auth/password", h.changePassword)
		r.Delete("/auth/account", h.deleteAccount)

		r.Get("/auth/sessions", h.listSessions)
		r.Delete("/auth/sessions", h.revokeOtherSessions)
		r.Delete("/auth/sessions/{id}", h.revokeSession)

		// Google Authenticator (RFC 6238 TOTP)
		r.Post("/auth/2fa/setup", h.setup2FA)
		r.Post("/auth/2fa/confirm", h.confirm2FA)
		r.Post("/auth/2fa/disable", h.disable2FA)

		// Teams & Team Admin Panel
		r.Get("/teams", h.listTeams)
		r.Post("/teams", h.createTeam)
		r.Post("/teams/join/{code}", h.joinTeamByCode)
		r.Get("/teams/{teamId}/admin", h.teamAdminSnapshot)
		r.Patch("/teams/{teamId}", h.updateTeam)
		r.Delete("/teams/{teamId}", h.deleteTeam)
		r.Post("/teams/{teamId}/invite-link/reset", h.resetInviteLink)
		r.Post("/teams/{teamId}/transfer", h.transferOwnership)
		r.Get("/teams/{teamId}/members", h.listMembers)
		r.Post("/teams/{teamId}/members", h.addMember)
		r.Patch("/teams/{teamId}/members/{userId}", h.updateMemberRole)
		r.Delete("/teams/{teamId}/members/{userId}", h.removeMember)
	})
	return r
}

func (h *Handler) setCookie(w http.ResponseWriter, raw string) {
	w.Header().Set("X-Session-Token", raw)
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookieName,
		Value:    raw,
		Path:     "/",
		HttpOnly: true,
		Secure:   h.secureCookie,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   30 * 24 * 3600,
	})
}

func (h *Handler) readToken(r *http.Request) string {
	if c, err := r.Cookie(sessionCookieName); err == nil && c.Value != "" {
		return c.Value
	}
	if authz := strings.TrimSpace(r.Header.Get("Authorization")); strings.HasPrefix(strings.ToLower(authz), "bearer ") {
		if tok := strings.TrimSpace(authz[7:]); tok != "" {
			return tok
		}
	}
	return strings.TrimSpace(r.Header.Get("X-Session-Token"))
}

func (h *Handler) currentUser(r *http.Request) (*domain.User, error) {
	return h.uc.VerifySession(r.Context(), h.readToken(r))
}

func (h *Handler) verify(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	httpx.JSON(w, http.StatusOK, u)
}

func (h *Handler) signup(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username string `json:"username"`
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
		Locale   string `json:"locale"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	res, err := h.uc.SignUp(r.Context(), req.Username, req.Name, req.Email, req.Password, req.Locale, r.UserAgent(), r.RemoteAddr)
	if err != nil {
		writeErr(w, err)
		return
	}
	h.setCookie(w, res.RawToken)
	httpx.JSON(w, http.StatusCreated, res.User)
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Login    string `json:"login"`
		Username string `json:"username"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	ident := req.Login
	if ident == "" {
		ident = req.Username
	}
	if ident == "" {
		ident = req.Email
	}
	res, err := h.uc.SignIn(r.Context(), ident, req.Password, r.UserAgent(), r.RemoteAddr)
	if err != nil {
		writeErr(w, err)
		return
	}
	if res.Requires2FA {
		httpx.JSON(w, http.StatusOK, map[string]any{
			"requires_2fa":    true,
			"challenge_token": res.ChallengeToken,
			"email":           res.Email,
		})
		return
	}
	h.setCookie(w, res.RawToken)
	httpx.JSON(w, http.StatusOK, res.User)
}

func (h *Handler) login2FA(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ChallengeToken string `json:"challenge_token"`
		Code           string `json:"code"`
		TrustDevice    bool   `json:"trust_device"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	res, err := h.uc.VerifyLogin2FA(r.Context(), req.ChallengeToken, req.Code, req.TrustDevice, r.UserAgent(), r.RemoteAddr)
	if err != nil {
		writeErr(w, err)
		return
	}
	h.setCookie(w, res.RawToken)
	httpx.JSON(w, http.StatusOK, res.User)
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	_ = h.uc.SignOut(r.Context(), h.readToken(r))
	http.SetCookie(w, &http.Cookie{Name: sessionCookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true})
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	httpx.JSON(w, http.StatusOK, u)
}

func (h *Handler) updateLocale(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Locale string `json:"locale"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.UpdateLocale(r.Context(), u.ID, req.Locale); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"locale": req.Locale})
}

func (h *Handler) updateProfile(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var patch domain.ProfilePatch
	if err := httpx.Decode(r, &patch); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	updated, err := h.uc.UpdateProfile(r.Context(), u.ID, patch)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

func (h *Handler) uploadAvatar(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var data []byte
	var mime string

	ct := r.Header.Get("Content-Type")
	if strings.HasPrefix(ct, "multipart/form-data") {
		if err := r.ParseMultipartForm(3 << 20); err != nil {
			httpx.Error(w, http.StatusBadRequest, "image too large (max 2MB)")
			return
		}
		file, _, err := r.FormFile("avatar")
		if err != nil {
			httpx.Error(w, http.StatusBadRequest, "avatar file required")
			return
		}
		defer file.Close()
		data, err = io.ReadAll(io.LimitReader(file, 2*1024*1024+1))
		if err != nil || len(data) == 0 || len(data) > 2*1024*1024 {
			httpx.Error(w, http.StatusBadRequest, "invalid image size")
			return
		}
		mime = http.DetectContentType(data)
	} else {
		var req struct {
			DataURL string `json:"data_url"`
		}
		if err := httpx.Decode(r, &req); err != nil {
			httpx.Error(w, http.StatusBadRequest, "invalid json")
			return
		}
		idx := strings.Index(req.DataURL, ",")
		if idx < 0 {
			httpx.Error(w, http.StatusBadRequest, "invalid data_url")
			return
		}
		decoded, err := base64.StdEncoding.DecodeString(req.DataURL[idx+1:])
		if err != nil || len(decoded) == 0 || len(decoded) > 2*1024*1024 {
			httpx.Error(w, http.StatusBadRequest, "invalid image payload")
			return
		}
		data = decoded
		mime = http.DetectContentType(data)
	}

	if !strings.HasPrefix(mime, "image/") {
		httpx.Error(w, http.StatusBadRequest, "only image files are allowed")
		return
	}
	updated, err := h.uc.UpdateAvatar(r.Context(), u.ID, mime, data)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

func (h *Handler) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	updated, err := h.uc.UpdateAvatar(r.Context(), u.ID, "", nil)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, updated)
}

func (h *Handler) serveAvatar(w http.ResponseWriter, r *http.Request) {
	data, mime, err := h.uc.GetAvatar(r.Context(), chi.URLParam(r, "userId"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.ChangePassword(r.Context(), u.ID, req.CurrentPassword, req.NewPassword); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) deleteAccount(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.DeleteAccount(r.Context(), u.ID, req.Password); err != nil {
		writeErr(w, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: sessionCookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true})
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) listSessions(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	list, err := h.uc.ListSessions(r.Context(), u.ID, h.readToken(r))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, list)
}

func (h *Handler) revokeSession(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if err := h.uc.RevokeSession(r.Context(), u.ID, chi.URLParam(r, "id")); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) revokeOtherSessions(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if err := h.uc.RevokeOtherSessions(r.Context(), u.ID, h.readToken(r)); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) setup2FA(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	res, err := h.uc.StartTOTPSetup(r.Context(), u.ID)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, res)
}

func (h *Handler) confirm2FA(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	codes, err := h.uc.ConfirmTOTPSetup(r.Context(), u.ID, req.Code)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"totp_enabled": true, "recovery_codes": codes})
}

func (h *Handler) disable2FA(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.DisableTOTP(r.Context(), u.ID, req.Password, req.Code); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"totp_enabled": false})
}

func (h *Handler) listTeams(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	teams, err := h.uc.ListTeams(r.Context(), u.ID)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, teams)
}

func (h *Handler) createTeam(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	t, err := h.uc.CreateTeam(r.Context(), u.ID, req.Name)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, t)
}

func (h *Handler) teamAdminSnapshot(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	snap, err := h.uc.GetTeamAdminSnapshot(r.Context(), u.ID, chi.URLParam(r, "teamId"))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, snap)
}

func (h *Handler) updateTeam(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var patch domain.TeamPatch
	if err := httpx.Decode(r, &patch); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	t, err := h.uc.UpdateTeam(r.Context(), u, chi.URLParam(r, "teamId"), patch)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, t)
}

func (h *Handler) resetInviteLink(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	code, err := h.uc.ResetTeamInviteCode(r.Context(), u, chi.URLParam(r, "teamId"))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]string{"invite_code": code})
}

func (h *Handler) joinTeamByCode(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	t, err := h.uc.JoinTeamByCode(r.Context(), u, chi.URLParam(r, "code"))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, t)
}

func (h *Handler) deleteTeam(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if err := h.uc.DeleteTeam(r.Context(), u, chi.URLParam(r, "teamId")); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) transferOwnership(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		ToUserID string `json:"to_user_id"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.TransferOwnership(r.Context(), u, chi.URLParam(r, "teamId"), req.ToUserID); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) listMembers(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	members, err := h.uc.ListMembers(r.Context(), u.ID, chi.URLParam(r, "teamId"))
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, members)
}

func (h *Handler) addMember(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Identifier string          `json:"identifier"`
		Username   string          `json:"username"`
		Email      string          `json:"email"`
		Role       domain.TeamRole `json:"role"`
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
	m, err := h.uc.AddMember(r.Context(), u, chi.URLParam(r, "teamId"), ident, req.Role)
	if err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, m)
}

func (h *Handler) updateMemberRole(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var req struct {
		Role domain.TeamRole `json:"role"`
	}
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, http.StatusBadRequest, "invalid json")
		return
	}
	if err := h.uc.UpdateMemberRole(r.Context(), u, chi.URLParam(r, "teamId"), chi.URLParam(r, "userId"), req.Role); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) removeMember(w http.ResponseWriter, r *http.Request) {
	u, err := h.currentUser(r)
	if err != nil {
		httpx.Error(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if err := h.uc.RemoveMember(r.Context(), u, chi.URLParam(r, "teamId"), chi.URLParam(r, "userId")); err != nil {
		writeErr(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func writeErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, domain.ErrInvalidInput):
		httpx.Error(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, domain.ErrUnauthorized):
		httpx.Error(w, http.StatusUnauthorized, err.Error())
	case errors.Is(err, domain.ErrForbidden):
		httpx.Error(w, http.StatusForbidden, err.Error())
	case errors.Is(err, domain.ErrNotFound):
		httpx.Error(w, http.StatusNotFound, err.Error())
	case errors.Is(err, domain.ErrAlreadyExists):
		httpx.Error(w, http.StatusConflict, err.Error())
	default:
		httpx.Error(w, http.StatusInternalServerError, "internal server error")
	}
}
