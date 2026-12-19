package domain

import (
	"testing"
	"time"
)

func TestComputeSchedule_CriticalPathAndOverload(t *testing.T) {
	now := time.Date(2026, 11, 26, 10, 0, 0, 0, time.UTC)
	cal := DefaultCalendar("u1")
	cal.PaceFactor = 1.0
	cal.SafetyBufferPct = 15

	var snap TrackSnapshotInput
	snap.Track.ID = "t1"
	snap.Track.Title = "Go Concurrency"
	snap.Track.PlanningUnit = "pages"
	snap.Track.DueDate = "2026-12-03" // 7 days (~11.9 eff hours)
	snap.Track.CreatedAt = now.AddDate(0, 0, -5)
	snap.Participants = []ParticipantInput{
		{UserID: "u1", UserName: "Ferdavs", Role: "owner", Overall: 50},
		{UserID: "u2", UserName: "Aziza", Role: "participant", Overall: 90},
		{UserID: "u3", UserName: "Dilnoza", Role: "participant", Overall: 10},
	}
	snap.Items = []TrackItemInput{
		{ID: "i1", Title: "Channels", UnitSize: 60, NormHours: 6, MyPercent: 0, Priority: 1, TeamPercents: map[string]int{"u1": 0, "u2": 100, "u3": 10}},
		{ID: "i2", Title: "Select", UnitSize: 80, NormHours: 8, MyPercent: 0, Priority: 1, DependsOn: []string{"i1"}, TeamPercents: map[string]int{"u1": 0, "u2": 80, "u3": 10}},
		{ID: "i3", Title: "Optional reading", UnitSize: 40, NormHours: 4, MyPercent: 0, Priority: 3, TeamPercents: map[string]int{"u1": 0, "u2": 90, "u3": 10}},
	}

	res := ComputeSchedule(snap, cal, now)

	if !res.IsOverloaded {
		t.Fatalf("expected schedule to be overloaded (18h > ~12h), got load=%d%%", res.LoadPercent)
	}
	if len(res.QuickFixes) < 2 {
		t.Fatalf("expected quick fixes for overload, got %d", len(res.QuickFixes))
	}
	if len(res.Items) != 3 {
		t.Fatalf("expected 3 scheduled items, got %d", len(res.Items))
	}
	// i1 and i2 form the critical path (14h), i3 has buffer
	byID := map[string]ScheduledItem{}
	for _, it := range res.Items {
		byID[it.ItemID] = it
	}
	if !byID["i1"].IsCritical || !byID["i2"].IsCritical {
		t.Fatalf("expected i1 and i2 on critical path: i1=%+v i2=%+v", byID["i1"], byID["i2"])
	}
	if byID["i3"].BufferDays <= 0 {
		t.Fatalf("expected i3 to have positive buffer, got %v", byID["i3"].BufferDays)
	}
	if len(res.TodaysFocus) == 0 {
		t.Fatalf("expected today's focus items")
	}
	if res.TodaysFocus[0].TargetUnit <= 0 || res.TotalUnits != 180 {
		t.Fatalf("expected concrete unit slicing in focus & total_units=180, got focus=%+v total=%v", res.TodaysFocus[0], res.TotalUnits)
	}
	if len(BuiltinTemplates()) < 5 {
		t.Fatalf("expected builtin book/goal templates")
	}
	if len(res.PaceBoard) != 3 {
		t.Fatalf("expected 3 pace board entries, got %d", len(res.PaceBoard))
	}
	if res.Bottleneck == nil {
		t.Fatalf("expected team bottleneck alert when 2+ teammates are <40%%")
	}
}

func TestComputeProfile_SteadyPaceAntiCramming(t *testing.T) {
	now := time.Date(2026, 11, 26, 10, 0, 0, 0, time.UTC)
	cal := DefaultCalendar("u1")
	// Cramming: 10h on a single day, 0h on all other days
	hist := []HistoryInput{
		{ItemID: "i1", UserID: "u1", FromPercent: 0, ToPercent: 100, ActualHours: 10, CreatedAt: now},
	}
	prof := ComputeProfile(cal, hist, now)
	// Anti-cramming K_rit caps today at planned 2h out of 28h over 14 days -> ~7%
	if prof.SteadyPacePct > 20 {
		t.Fatalf("expected low steady pace for cramming pattern, got %d%%", prof.SteadyPacePct)
	}
}
