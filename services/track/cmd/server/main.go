package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"

	"github.com/shareitup/pkg/config"
	"github.com/shareitup/pkg/db"
	httpdelivery "github.com/shareitup/services/track/internal/delivery/http"
	"github.com/shareitup/services/track/internal/realtime"
	"github.com/shareitup/services/track/internal/repo/postgres"
	"github.com/shareitup/services/track/internal/usecase"
)

func main() {
	ctx := context.Background()
	dsn := config.Env("DATABASE_URL", "postgres://shareitup:shareitup@localhost:5432/shareitup?sslmode=disable")
	port := config.Env("PORT", "8082")
	secret := config.Env("INTERNAL_SECRET", "")

	pool, err := db.Connect(ctx, dsn)
	if err != nil {
		slog.Error("db connect failed", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	if err := db.RunMigrations(ctx, pool, "track-service", postgres.Migrations); err != nil {
		slog.Error("migrations failed", "err", err)
		os.Exit(1)
	}

	repo := postgres.NewRepo(pool)
	uc := usecase.NewTrackUsecase(repo)
	broker := realtime.NewBroker()
	broker.StartPGListener(ctx, pool)
	h := httpdelivery.NewHandler(uc, broker, secret)

	slog.Info("track-service listening", "port", port)
	if err := http.ListenAndServe(":"+port, h.Routes()); err != nil {
		slog.Error("server error", "err", err)
		os.Exit(1)
	}
}
