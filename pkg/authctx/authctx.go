package authctx

import (
	"context"
	"net/http"

	"github.com/shareitup/pkg/httpx"
)

type Actor struct {
	UserID   string `json:"user_id"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Name     string `json:"name"`
}

type ctxKey struct{}

func WithActor(ctx context.Context, a Actor) context.Context {
	return context.WithValue(ctx, ctxKey{}, a)
}

func FromContext(ctx context.Context) (Actor, bool) {
	a, ok := ctx.Value(ctxKey{}).(Actor)
	return a, ok
}

// RequireGatewayAuth trusts headers injected by the API Gateway after verifying the session with auth-service.
func RequireGatewayAuth(internalSecret string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if internalSecret != "" && r.Header.Get("X-Internal-Secret") != internalSecret {
				httpx.Error(w, http.StatusUnauthorized, "unauthorized gateway request")
				return
			}
			uid := r.Header.Get("X-User-ID")
			if uid == "" {
				httpx.Error(w, http.StatusUnauthorized, "authentication required")
				return
			}
			a := Actor{
				UserID:   uid,
				Username: r.Header.Get("X-User-Username"),
				Email:    r.Header.Get("X-User-Email"),
				Name:     r.Header.Get("X-User-Name"),
			}
			next.ServeHTTP(w, r.WithContext(WithActor(r.Context(), a)))
		})
	}
}
