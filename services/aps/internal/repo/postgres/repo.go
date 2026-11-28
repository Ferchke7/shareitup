package postgres

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shareitup/services/aps/internal/domain"
)

var Migrations = []string{
	`CREATE TABLE IF NOT EXISTS user_calendars (
		user_id uuid PRIMARY KEY,
		weekly_hours jsonb NOT NULL,
		wip_limit int NOT NULL DEFAULT 2,
		safety_buffer_pct int NOT NULL DEFAULT 15,
		pace_factor double precision NOT NULL DEFAULT 1.0,
		auto_replan boolean NOT NULL DEFAULT true,
		days_off jsonb NOT NULL DEFAULT '[]'::jsonb,
		updated_at timestamptz NOT NULL DEFAULT now()
	);`,
}

type Repo struct{ pool *pgxpool.Pool }

func NewRepo(pool *pgxpool.Pool) *Repo { return &Repo{pool: pool} }

func (r *Repo) GetCalendar(ctx context.Context, userID string) (domain.CalendarSettings, error) {
	var whRaw, doRaw []byte
	cal := domain.DefaultCalendar(userID)
	err := r.pool.QueryRow(ctx,
		`SELECT weekly_hours, wip_limit, safety_buffer_pct, pace_factor, auto_replan, days_off FROM user_calendars WHERE user_id=$1`, userID).
		Scan(&whRaw, &cal.WIPLimit, &cal.SafetyBufferPct, &cal.PaceFactor, &cal.AutoReplan, &doRaw)
	if errors.Is(err, pgx.ErrNoRows) {
		return cal, nil
	}
	if err != nil {
		return cal, err
	}
	_ = json.Unmarshal(whRaw, &cal.WeeklyHours)
	_ = json.Unmarshal(doRaw, &cal.DaysOff)
	return cal, nil
}

func (r *Repo) SaveCalendar(ctx context.Context, cal domain.CalendarSettings) error {
	whRaw, _ := json.Marshal(cal.WeeklyHours)
	doRaw, _ := json.Marshal(cal.DaysOff)
	_, err := r.pool.Exec(ctx, `
		INSERT INTO user_calendars(user_id, weekly_hours, wip_limit, safety_buffer_pct, pace_factor, auto_replan, days_off, updated_at)
		VALUES($1,$2,$3,$4,$5,$6,$7,now())
		ON CONFLICT (user_id) DO UPDATE SET
			weekly_hours=EXCLUDED.weekly_hours,
			wip_limit=EXCLUDED.wip_limit,
			safety_buffer_pct=EXCLUDED.safety_buffer_pct,
			pace_factor=EXCLUDED.pace_factor,
			auto_replan=EXCLUDED.auto_replan,
			days_off=EXCLUDED.days_off,
			updated_at=now()`,
		cal.UserID, whRaw, cal.WIPLimit, cal.SafetyBufferPct, cal.PaceFactor, cal.AutoReplan, doRaw)
	return err
}
