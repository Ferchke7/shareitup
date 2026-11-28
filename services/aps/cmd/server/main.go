package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/shareitup/pkg/config"
	"github.com/shareitup/pkg/db"
	httpdelivery "github.com/shareitup/services/aps/internal/delivery/http"
	"github.com/shareitup/services/aps/internal/repo/postgres"
)

func main() {
	ctx := context.Background()
	dsn := config.Env("DATABASE_URL", "postgres://shareitup:shareitup@localhost:5432/shareitup?sslmode=disable")
	port := config.Env("PORT", "8083")
	trackURL := config.Env("TRACK_SERVICE_URL", "http://localhost:8082")
	secret := config.Env("INTERNAL_SECRET", "")

	pool, err := db.Connect(ctx, dsn)
	if err != nil {
		slog.Error("db connect failed", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := db.RunMigrations(ctx, pool, "aps-service", postgres.Migrations); err != nil {
		slog.Error("migrations failed", "err", err)
		os.Exit(1)
	}

	repo := postgres.NewRepo(pool)
	h := httpdelivery.NewHandler(repo, trackURL, secret)

	slog.Info("aps-service listening", "port", port)
	if err := http.ListenAndServe(":"+port, h.Routes()); err != nil {
		slog.Error("server error", "err", err)
		os.Exit(1)
	}
}
