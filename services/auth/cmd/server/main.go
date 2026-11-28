package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/shareitup/pkg/config"
	"github.com/shareitup/pkg/db"
	httpdelivery "github.com/shareitup/services/auth/internal/delivery/http"
	"github.com/shareitup/services/auth/internal/repo/postgres"
	"github.com/shareitup/services/auth/internal/usecase"
)

func main() {
	ctx := context.Background()
	dsn := config.Env("DATABASE_URL", "postgres://shareitup:shareitup@localhost:5432/shareitup?sslmode=disable")
	port := config.Env("PORT", "8081")
	secureCookie := config.EnvBool("SESSION_COOKIE_SECURE", false)

	pool, err := db.Connect(ctx, dsn)
	if err != nil {
		slog.Error("db connect failed", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := db.RunMigrations(ctx, pool, "auth-service", postgres.Migrations); err != nil {
		slog.Error("migrations failed", "err", err)
		os.Exit(1)
	}

	repo := postgres.NewRepo(pool)
	uc := usecase.NewAuthUsecase(repo, postgres.SessionRepoAdapter{Repo: repo}, postgres.TeamRepoAdapter{Repo: repo}, usecase.Argon2Hasher{})
	h := httpdelivery.NewHandler(uc, secureCookie)

	slog.Info("auth-service listening", "port", port)
	if err := http.ListenAndServe(":"+port, h.Routes()); err != nil {
		slog.Error("server error", "err", err)
		os.Exit(1)
	}
}
