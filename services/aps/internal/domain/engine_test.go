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
	if byID["i1"].BookStartUnit != 1 || byID["i1"].BookEndUnit != 60 {
		t.Fatalf("expected i1 book pages 1..60, got %v..%v", byID["i1"].BookStartUnit, byID["i1"].BookEndUnit)
	}
	if byID["i2"].BookStartUnit != 61 || byID["i2"].BookEndUnit != 140 {
		t.Fatalf("expected i2 book pages 61..140, got %v..%v", byID["i2"].BookStartUnit, byID["i2"].BookEndUnit)
	}
	if len(byID["i1"].DaySlices) == 0 {
		t.Fatalf("expected non-empty DaySlices on scheduled uncompleted item")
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

func TestComputeSchedule_EmptyAndPartialBookSlices(t *testing.T) {
	monday := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	sunday := time.Date(2026, 12, 20, 9, 0, 0, 0, time.UTC)
	cal := DefaultCalendar("u1")
	cal.SafetyBufferPct = 0

	// Edge case 1: empty items should not panic or report overload
	var emptySnap TrackSnapshotInput
	emptySnap.Track.ID = "empty"
	emptySnap.Track.PlanningUnit = "pages"
	emptyRes := ComputeSchedule(emptySnap, cal, monday)
	if emptyRes.IsOverloaded || len(emptyRes.Items) != 0 || len(emptyRes.TodaysFocus) != 0 {
		t.Fatalf("expected calm empty schedule, got %+v", emptyRes)
	}

	// Edge case 2: Ch 1 & Ch 2 done (68p), Ch 3 (42p -> 69..110) active on Monday vs Sunday rest day
	var ddiaSnap TrackSnapshotInput
	ddiaSnap.Track.ID = "ddia"
	ddiaSnap.Track.PlanningUnit = "pages"
	ddiaSnap.Items = []TrackItemInput{
		{ID: "c1", Title: "Ch 1", UnitSize: 26, NormHours: 2.0, MyPercent: 100, Priority: 1},
		{ID: "c2", Title: "Ch 2", UnitSize: 42, NormHours: 3.0, MyPercent: 100, Priority: 1, DependsOn: []string{"c1"}},
		{ID: "c3", Title: "Ch 3", UnitSize: 42, NormHours: 3.0, MyPercent: 0, Priority: 1, DependsOn: []string{"c2"}},
	}

	sunRes := ComputeSchedule(ddiaSnap, cal, sunday)
	if len(sunRes.TodaysFocus) != 0 {
		t.Fatalf("expected 0 focus items on Sunday rest day, got %+v", sunRes.TodaysFocus)
	}

	ddiaRes := ComputeSchedule(ddiaSnap, cal, monday)
	if ddiaRes.CompletedUnits != 68 || ddiaRes.TotalUnits != 110 {
		t.Fatalf("expected 68/110 completed units, got %v/%v", ddiaRes.CompletedUnits, ddiaRes.TotalUnits)
	}
	if len(ddiaRes.TodaysFocus) != 1 {
		t.Fatalf("expected Ch 3 in today's focus, got %+v", ddiaRes.TodaysFocus)
	}
	f := ddiaRes.TodaysFocus[0]
	if f.BookFromUnit != 69 || f.BookEndUnit != 110 || f.BookTargetUnit < 69 || f.BookTargetUnit > 110 {
		t.Fatalf("expected book slice inside 69..110, got from=%v target=%v end=%v", f.BookFromUnit, f.BookTargetUnit, f.BookEndUnit)
	}

	// Edge case 3: Quantized MyPercent (45% of 42p = 18.9 -> 19p read -> page 87 reached -> next unread page is 88, NOT 87)
	ddiaSnap.Items[2].MyPercent = 45
	quantRes := ComputeSchedule(ddiaSnap, cal, monday)
	if len(quantRes.TodaysFocus) != 1 || quantRes.TodaysFocus[0].BookFromUnit != 88 {
		t.Fatalf("expected BookFromUnit=88 after reading page 87 (45%% of 42p), got %+v", quantRes.TodaysFocus)
	}
}

func TestComputeSchedule_DisjointDaySlicesSameDayChainAndDeferRelief(t *testing.T) {
	monday := time.Date(2026, 12, 21, 9, 0, 0, 0, time.UTC)
	cal := DefaultCalendar("u1")
	cal.SafetyBufferPct = 0
	cal.WeeklyHours = map[string]float64{
		"mon": 1.05, "tue": 1.05, "wed": 0.90, "thu": 2.0, "fri": 2.0, "sat": 0, "sun": 0,
	}

	var snap TrackSnapshotInput
	snap.Track.ID = "disjoint"
	snap.Track.PlanningUnit = "pages"
	snap.Track.DueDate = "2026-12-23" // 3.0h total capacity Mon..Wed
	snap.Items = []TrackItemInput{
		{ID: "c1", Title: "Ch 1", UnitSize: 30, NormHours: 3.0, MyPercent: 0, Priority: 1},
	}

	res := ComputeSchedule(snap, cal, monday)
	slices := res.Items[0].DaySlices
	if len(slices) != 3 {
		t.Fatalf("expected 3 daily slices, got %+v", slices)
	}
	if slices[0].FromUnit != 1 || slices[0].ToUnit != 11 {
		t.Fatalf("expected day 0 p. 1..11, got %+v", slices[0])
	}
	if slices[1].FromUnit != 12 || slices[1].ToUnit != 21 {
		t.Fatalf("expected day 1 p. 12..21 (no overlap on p. 11!), got %+v", slices[1])
	}
	if slices[2].FromUnit != 22 || slices[2].ToUnit != 30 {
		t.Fatalf("expected day 2 p. 22..30, got %+v", slices[2])
	}

	// Same-day sequential chain: c1 (0.75h) + c2 (1.0h, depends on c1) on a 2.0h Thursday
	thursday := time.Date(2026, 12, 24, 9, 0, 0, 0, time.UTC)
	var chainSnap TrackSnapshotInput
	chainSnap.Track.ID = "chain"
	chainSnap.Track.PlanningUnit = "pages"
	chainSnap.Track.DueDate = "2026-12-24" // 2.0h capacity on Thu
	chainSnap.Items = []TrackItemInput{
		{ID: "s1", Title: "Step 1", UnitSize: 15, NormHours: 0.75, MyPercent: 0, Priority: 1},
		{ID: "s2", Title: "Step 2", UnitSize: 20, NormHours: 1.0, MyPercent: 0, Priority: 1, DependsOn: []string{"s1"}},
		{ID: "s3", Title: "Optional Ch 3", UnitSize: 30, NormHours: 1.5, MyPercent: 0, Priority: 3, DependsOn: []string{"s2"}},
	}
	overRes := ComputeSchedule(chainSnap, cal, thursday)
	if !overRes.IsOverloaded {
		t.Fatalf("expected overloaded before deferring optional s3")
	}
	if len(overRes.TodaysFocus) < 2 || overRes.TodaysFocus[0].ItemID != "s1" || overRes.TodaysFocus[1].ItemID != "s2" {
		t.Fatalf("expected both s1 and dependent s2 in Thursday TodaysFocus, got %+v", overRes.TodaysFocus)
	}

	// Deferring s3 past DueDate relieves pre-deadline overload
	chainSnap.Items[2].PlannedStart = "2026-12-25"
	relievedRes := ComputeSchedule(chainSnap, cal, thursday)
	if relievedRes.IsOverloaded || relievedRes.DeficitHours != 0 {
		t.Fatalf("expected overload relieved after deferring s3 past due date, got overloaded=%v deficit=%v", relievedRes.IsOverloaded, relievedRes.DeficitHours)
	}
}
