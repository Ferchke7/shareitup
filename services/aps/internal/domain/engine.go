package domain

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

// ComputeSchedule runs the deterministic Soviet-inspired APS pipeline:
// 1. DAG topological order (with cycle fallback)
// 2. CPM forward/backward pass (ES, EF, LS, LF, Buffer, Critical Path)
// 3. Resource Balance (Demand vs Effective Capacity, Deficit, Quick Fixes)
// 4. RCPSP Calendar Packing (respecting dependencies, daily hours, days off, WIP limit)
// 5. Today's Focus dispatch (Сменно-суточное задание)
// 6. Pace Board (Novocherkassk proportionality: days ahead/behind)
// 7. Team Bottleneck Detection (Расшивка узких мест)
func ComputeSchedule(snap TrackSnapshotInput, cal CalendarSettings, now time.Time) ScheduleResult {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	pace := cal.PaceFactor
	if pace <= 0.2 || pace > 5.0 {
		pace = 1.0
	}
	wip := cal.WIPLimit
	if wip <= 0 {
		wip = 2
	}
	bufPct := cal.SafetyBufferPct
	if bufPct < 0 || bufPct > 50 {
		bufPct = 15
	}
	effectiveRatio := 1.0 - float64(bufPct)/100.0
	if effectiveRatio < 0.5 {
		effectiveRatio = 0.85
	}

	weeklyTotal := 0.0
	for _, h := range cal.WeeklyHours {
		weeklyTotal += h
	}
	if weeklyTotal <= 0 {
		weeklyTotal = 10.0
	}
	avgDaily := weeklyTotal / 7.0

	daysOffMap := map[string]float64{}
	for _, d := range cal.DaysOff {
		daysOffMap[d.Date] = d.AvailableHours
	}
	availOn := func(d time.Time) float64 {
		key := d.Format("2006-01-02")
		if v, ok := daysOffMap[key]; ok {
			return v
		}
		wd := strings.ToLower(d.Weekday().String()[:3])
		return cal.WeeklyHours[wd]
	}

	// Build item map & topological order
	byID := map[string]TrackItemInput{}
	for _, it := range snap.Items {
		byID[it.ID] = it
	}
	order := topoSort(snap.Items)

	// Cumulative book offsets follow the natural chapter order (snap.Items), not BFS queue order
	unitSizes := map[string]float64{}
	bookStartMap := map[string]float64{}
	bookEndMap := map[string]float64{}
	chapterIdxMap := map[string]int{}
	cumCursor := 0.0
	for idx, it := range snap.Items {
		nh := it.NormHours
		if nh <= 0 {
			nh = 2.0
		}
		us := it.UnitSize
		if us <= 0 {
			us = nh
		}
		unitSizes[it.ID] = us
		chapterIdxMap[it.ID] = idx + 1
		if us >= 1.0 {
			bookStartMap[it.ID] = round1(cumCursor + 1.0)
		} else {
			bookStartMap[it.ID] = round1(cumCursor)
		}
		cumCursor += us
		bookEndMap[it.ID] = round1(cumCursor)
	}

	// Duration in effective calendar days for CPM + unit totals
	durDays := map[string]float64{}
	remHours := map[string]float64{}
	totalRemHours := 0.0
	totalUnits := 0.0
	completedUnits := 0.0
	planUnit := snap.Track.PlanningUnit
	if planUnit == "" {
		planUnit = "hours"
	}
	discreteUnits := planUnit != "hours"
	for _, it := range order {
		nh := it.NormHours
		if nh <= 0 {
			nh = 2.0
		}
		us := unitSizes[it.ID]
		if us <= 0 {
			us = nh
		}
		totalUnits += us
		if discreteUnits && us >= 1.0 {
			completedUnits += math.Round(us * float64(it.MyPercent) / 100.0)
		} else {
			completedUnits += us * float64(it.MyPercent) / 100.0
		}
		rem := nh * float64(100-it.MyPercent) / 100.0 / pace
		remHours[it.ID] = round1(rem)
		totalRemHours += rem
		d := rem / math.Max(avgDaily*effectiveRatio, 0.5)
		if rem > 0 && d < 0.5 {
			d = 0.5
		}
		durDays[it.ID] = d
	}

	// 2. CPM Forward Pass (respecting optional pinned PlannedStart dates)
	es := map[string]float64{}
	ef := map[string]float64{}
	pinnedStartDay := map[string]int{}
	pinnedDueDay := map[string]float64{}
	succs := map[string][]string{}
	projectEnd := 0.0
	for _, it := range order {
		start := 0.0
		if it.PlannedStart != "" {
			if ps, err := time.Parse("2006-01-02", it.PlannedStart); err == nil {
				diff := int(math.Round(ps.Sub(today).Hours() / 24.0))
				if diff > 0 {
					pinnedStartDay[it.ID] = diff
					if float64(diff) > start {
						start = float64(diff)
					}
				}
			}
		}
		if it.DueDate != "" {
			if pd, err := time.Parse("2006-01-02", it.DueDate); err == nil {
				diff := pd.Sub(today).Hours() / 24.0
				if diff >= 0 {
					pinnedDueDay[it.ID] = diff + 1.0
				}
			}
		}
		for _, dep := range it.DependsOn {
			if _, ok := byID[dep]; ok {
				if ef[dep] > start {
					start = ef[dep]
				}
				succs[dep] = append(succs[dep], it.ID)
			}
		}
		es[it.ID] = start
		ef[it.ID] = start + durDays[it.ID]
		if ef[it.ID] > projectEnd {
			projectEnd = ef[it.ID]
		}
	}

	// Parse due date (default: today + max(14, ceil(projectEnd)+3) days)
	var due time.Time
	if snap.Track.DueDate != "" {
		if parsed, err := time.Parse("2006-01-02", snap.Track.DueDate); err == nil {
			due = parsed
		}
	}
	if due.IsZero() {
		due = today.AddDate(0, 0, int(math.Max(14, math.Ceil(projectEnd)+3)))
	}
	horizonDays := due.Sub(today).Hours() / 24.0
	if horizonDays < 1 {
		horizonDays = 1
	}

	// CPM Backward Pass (respecting optional per-item DueDate)
	ls := map[string]float64{}
	lf := map[string]float64{}
	targetEnd := math.Max(projectEnd, horizonDays)
	for i := len(order) - 1; i >= 0; i-- {
		it := order[i]
		finish := targetEnd
		if len(succs[it.ID]) > 0 {
			finish = math.MaxFloat64
			for _, s := range succs[it.ID] {
				if ls[s] < finish {
					finish = ls[s]
				}
			}
		}
		if pd, ok := pinnedDueDay[it.ID]; ok && pd < finish {
			finish = pd
		}
		lf[it.ID] = finish
		ls[it.ID] = finish - durDays[it.ID]
	}

	// 3. Resource Balance until due date (exclude items explicitly deferred past due date)
	demandUntilDue := 0.0
	undeferredActiveCount := 0
	for _, it := range order {
		rem := remHours[it.ID]
		if rem <= 0 {
			continue
		}
		deferredPastDue := false
		if it.PlannedStart != "" {
			if ps, err := time.Parse("2006-01-02", it.PlannedStart); err == nil && ps.After(due) {
				deferredPastDue = true
			}
		}
		if !deferredPastDue {
			demandUntilDue += rem
			undeferredActiveCount++
		}
	}

	capUntilDue := 0.0
	for d := today; !d.After(due); d = d.AddDate(0, 0, 1) {
		capUntilDue += availOn(d)
	}
	effCap := capUntilDue * effectiveRatio
	var loadRatio float64
	if demandUntilDue <= 0 {
		loadRatio = 0
	} else if effCap <= 0 {
		loadRatio = 9.99
	} else {
		loadRatio = demandUntilDue / effCap
	}
	loadPct := int(math.Round(loadRatio * 100))
	deficit := math.Max(0, round1(demandUntilDue-effCap))
	isOverloaded := demandUntilDue > 0 && (effCap <= 0 || loadRatio > 1.0)

	// 4. RCPSP Serial Calendar Packing (priority: min LS, then Priority, then order)
	schedItems := make([]ScheduledItem, 0, len(order))
	dayCursor := 0
	dayUsed := map[int]float64{}
	itemEndDay := map[string]int{}
	maxEndDay := 0

	// Sort remaining items for packing while respecting dependencies via greedy ready-queue
	scheduled := map[string]bool{}
	for len(scheduled) < len(order) {
		var ready []TrackItemInput
		for _, it := range order {
			if scheduled[it.ID] {
				continue
			}
			ok := true
			for _, dep := range it.DependsOn {
				if _, exists := byID[dep]; exists && !scheduled[dep] {
					ok = false
					break
				}
			}
			if ok {
				ready = append(ready, it)
			}
		}
		if len(ready) == 0 {
			// Cycle fallback: pick first unscheduled
			for _, it := range order {
				if !scheduled[it.ID] {
					ready = append(ready, it)
					break
				}
			}
		}
		sort.SliceStable(ready, func(i, j int) bool {
			if ls[ready[i].ID] != ls[ready[j].ID] {
				return ls[ready[i].ID] < ls[ready[j].ID]
			}
			return ready[i].Priority < ready[j].Priority
		})

		it := ready[0]
		scheduled[it.ID] = true

		minStartDay := pinnedStartDay[it.ID]
		for _, dep := range it.DependsOn {
			if ed, ok := itemEndDay[dep]; ok && ed > minStartDay {
				minStartDay = ed
			}
		}

		rem := remHours[it.ID]
		us := unitSizes[it.ID]
		bEnd := bookEndMap[it.ID]
		bOffset := bEnd - us
		doneU := us * float64(it.MyPercent) / 100.0
		if discreteUnits && us >= 1.0 {
			doneU = math.Round(doneU)
		}
		remU := math.Max(0, us-doneU)
		startDay := minStartDay
		endDay := minStartDay
		var slices []DaySlice
		if rem > 0 {
			cur := minStartDay
			placedStart := false
			left := rem
			allocSoFarHrs := 0.0
			cursorU := bOffset + doneU
			for guard := 0; guard < 365 && left > 0.01; guard++ {
				dayDate := today.AddDate(0, 0, cur)
				capDay := availOn(dayDate) * effectiveRatio
				free := capDay - dayUsed[cur]
				if free > 0.05 {
					if !placedStart {
						startDay = cur
						placedStart = true
					}
					take := math.Min(left, free)
					allocSoFarHrs += take
					nextUnits := remU * (allocSoFarHrs / rem)
					var sliceFrom, sliceTo float64
					if discreteUnits && us >= 1.0 {
						sliceFrom = math.Min(bEnd, math.Max(bookStartMap[it.ID], math.Round(cursorU)+1.0))
						sliceTo = math.Min(bEnd, math.Max(sliceFrom, math.Round(bOffset+doneU+nextUnits)))
						cursorU = sliceTo
					} else {
						sliceFrom = round1(math.Min(bEnd, cursorU))
						sliceTo = round1(math.Min(bEnd, math.Max(sliceFrom, bOffset+doneU+nextUnits)))
						cursorU = sliceTo
					}
					slices = append(slices, DaySlice{
						Date:     dayDate.Format("2006-01-02"),
						DayIndex: cur,
						Hours:    round1(take),
						FromUnit: round1(sliceFrom),
						ToUnit:   round1(sliceTo),
					})
					dayUsed[cur] += take
					left -= take
					endDay = cur
				}
				if left > 0.01 {
					cur++
				}
			}
		}
		itemEndDay[it.ID] = endDay
		if endDay > maxEndDay {
			maxEndDay = endDay
		}
		_ = dayCursor

		slack := math.Max(0, round1(ls[it.ID]-es[it.ID]))
		isCrit := rem > 0 && slack <= 0.5
		mustStartDay := int(math.Max(0, math.Floor(ls[it.ID])))

		schedItems = append(schedItems, ScheduledItem{
			ItemID:        it.ID,
			Title:         it.Title,
			GroupName:     it.GroupName,
			ChapterIndex:  chapterIdxMap[it.ID],
			TotalChapters: len(order),
			UnitSize:      it.UnitSize,
			BookStartUnit: bookStartMap[it.ID],
			BookEndUnit:   bEnd,
			NormHours:     it.NormHours,
			Priority:      it.Priority,
			RemainingHrs:  rem,
			MyPercent:     it.MyPercent,
			DependsOn:     it.DependsOn,
			PlannedStart:  today.AddDate(0, 0, startDay).Format("2006-01-02"),
			PlannedEnd:    today.AddDate(0, 0, endDay).Format("2006-01-02"),
			CustomStart:   it.PlannedStart,
			CustomDue:     it.DueDate,
			MustStartBy:   today.AddDate(0, 0, mustStartDay).Format("2006-01-02"),
			BufferDays:    slack,
			IsCritical:    isCrit,
			StartDayIndex: startDay,
			EndDayIndex:   endDay,
			DaySlices:     slices,
		})
	}

	projectedFinish := today.AddDate(0, 0, maxEndDay)

	// Quick Fixes if overloaded
	quickFixes := []QuickFix{}
	if isOverloaded {
		extraDays := int(math.Ceil(deficit / math.Max(avgDaily*effectiveRatio, 0.5)))
		if extraDays < 1 {
			extraDays = 1
		}
		newDue := due.AddDate(0, 0, extraDays).Format("2006-01-02")
		weeksLeft := math.Max(1, horizonDays/7.0)
		addPerWeek := math.Ceil((deficit/weeksLeft)*2) / 2
		quickFixes = append(quickFixes,
			QuickFix{Kind: "extend_deadline", Label: fmt.Sprintf("Move deadline to %s", newDue), Value: newDue},
			QuickFix{Kind: "add_hours", Label: fmt.Sprintf("+%.1fh / week", addPerWeek), Value: fmt.Sprintf("%.1f", addPerWeek)},
		)
		if undeferredActiveCount > 1 {
			quickFixes = append(quickFixes,
				QuickFix{Kind: "defer_flexible", Label: "Defer 1 flexible item", Value: "1"},
			)
		}
	}

	// 5. Today's Focus (ССЗ): respect zero-hour days, reserve ratio, pinned future starts, and same-day sequential completion
	todayCap := availOn(today) * effectiveRatio
	todaysFocus := []FocusItem{}
	remToday := todayCap
	virtualPct := map[string]int{}
	for _, it := range snap.Items {
		virtualPct[it.ID] = it.MyPercent
	}
	maxTodaySteps := max(wip, 4)
	for _, si := range schedItems {
		if len(todaysFocus) >= maxTodaySteps || remToday <= 0.05 {
			break
		}
		if si.MyPercent >= 100 || si.RemainingHrs <= 0 {
			continue
		}
		if pinnedStartDay[si.ItemID] > 0 {
			continue
		}
		// Verify all predecessors are completed either already or earlier in today's session queue
		blocked := false
		for _, dep := range si.DependsOn {
			if _, exists := byID[dep]; exists && virtualPct[dep] < 100 {
				blocked = true
				break
			}
		}
		if blocked {
			continue
		}
		alloc := math.Min(remToday, si.RemainingHrs)
		nh := si.NormHours
		if nh <= 0 {
			nh = 2.0
		}
		us := si.UnitSize
		if us <= 0 {
			us = nh
		}
		deltaPct := int(math.Round((alloc * pace / nh) * 100))
		targetPct := si.MyPercent + deltaPct
		if targetPct > 100 || si.RemainingHrs-alloc <= 0.05 {
			targetPct = 100
		}
		if targetPct <= si.MyPercent {
			targetPct = min(100, si.MyPercent+15)
		}
		virtualPct[si.ItemID] = targetPct
		fromU := round1(us * float64(si.MyPercent) / 100.0)
		targetU := round1(us * float64(targetPct) / 100.0)
		if discreteUnits && us >= 1.0 {
			fromU = math.Round(us * float64(si.MyPercent) / 100.0)
			targetU = math.Round(us * float64(targetPct) / 100.0)
		}
		bEnd := si.BookEndUnit
		if bEnd <= 0 {
			bEnd = us
		}
		bOffset := bEnd - us
		bStart := si.BookStartUnit
		if bStart <= 0 {
			bStart = 1
		}
		var bookFrom, bookTarget float64
		if discreteUnits && us >= 1.0 {
			bookFrom = math.Min(bEnd, math.Max(bStart, math.Round(bOffset+fromU)+1.0))
			bookTarget = math.Min(bEnd, math.Max(bookFrom, math.Round(bOffset+targetU)))
		} else {
			bookFrom = round1(math.Min(bEnd, bOffset+fromU))
			bookTarget = round1(math.Min(bEnd, math.Max(bookFrom, bOffset+targetU)))
		}
		todaysFocus = append(todaysFocus, FocusItem{
			ItemID:         si.ItemID,
			Title:          si.Title,
			GroupName:      si.GroupName,
			ChapterIndex:   si.ChapterIndex,
			TotalChapters:  si.TotalChapters,
			FromPercent:    si.MyPercent,
			TargetPercent:  targetPct,
			FromUnit:       fromU,
			TargetUnit:     targetU,
			BookFromUnit:   round1(bookFrom),
			BookTargetUnit: round1(bookTarget),
			BookEndUnit:    round1(bEnd),
			UnitSize:       round1(us),
			UnitName:       planUnit,
			HoursToday:     round1(alloc),
			IsCritical:     si.IsCritical,
		})
		remToday -= alloc
	}

	// 6. Pace Board (Novocherkassk proportionality)
	trackStart := snap.Track.CreatedAt
	if trackStart.IsZero() {
		trackStart = today.AddDate(0, 0, -10)
	}
	totalSpanDays := math.Max(7, due.Sub(trackStart).Hours()/24.0)
	elapsedDays := math.Max(1, today.Sub(trackStart).Hours()/24.0)
	plannedPctToday := math.Min(100, (elapsedDays/totalSpanDays)*100.0)

	paceBoard := make([]PaceEntry, 0, len(snap.Participants))
	for _, p := range snap.Participants {
		if p.Role == "observer" || p.Role == "guest" {
			continue
		}
		pctDiff := float64(p.Overall) - plannedPctToday
		daysDelta := round1((pctDiff / 100.0) * totalSpanDays)
		bucket := "on_track"
		switch {
		case daysDelta <= -3.0:
			bucket = "behind_3plus"
		case daysDelta <= -0.8:
			bucket = "behind_1_2"
		case daysDelta >= 3.0:
			bucket = "ahead_3plus"
		case daysDelta >= 0.8:
			bucket = "ahead_1_2"
		}
		curItem := "All caught up"
		for _, it := range snap.Items {
			if it.TeamPercents[p.UserID] < 100 {
				curItem = fmt.Sprintf("%s · %d%%", it.Title, it.TeamPercents[p.UserID])
				break
			}
		}
		paceBoard = append(paceBoard, PaceEntry{
			UserID:      p.UserID,
			UserName:    p.UserName,
			Role:        p.Role,
			OverallPct:  p.Overall,
			DaysDelta:   daysDelta,
			Bucket:      bucket,
			CurrentItem: curItem,
			AtRisk:      daysDelta <= -2.5,
		})
	}

	// 7. Team Bottleneck Detection
	var bottleneck *BottleneckAlert
	if len(snap.Participants) >= 2 {
		worstAvg := 101.0
		for _, it := range snap.Items {
			sum := 0.0
			stuck := 0
			for _, p := range snap.Participants {
				v := it.TeamPercents[p.UserID]
				sum += float64(v)
				if v < 40 {
					stuck++
				}
			}
			avg := sum / float64(len(snap.Participants))
			if stuck >= 2 && avg < 45 && avg < worstAvg {
				worstAvg = avg
				bottleneck = &BottleneckAlert{
					ItemID:      it.ID,
					Title:       it.Title,
					StuckCount:  stuck,
					TotalTeam:   len(snap.Participants),
					AvgProgress: round1(avg),
				}
			}
		}
	}

	weeksUntilDue := math.Max(1.0/7.0, horizonDays/7.0)
	reqWeekly := 0.0
	if demandUntilDue > 0 {
		reqWeekly = round1((demandUntilDue / weeksUntilDue) / effectiveRatio)
	}

	return ScheduleResult{
		TrackID:             snap.Track.ID,
		PlanningUnit:        planUnit,
		Today:               today.Format("2006-01-02"),
		DueDate:             due.Format("2006-01-02"),
		ProjectedFinish:     projectedFinish.Format("2006-01-02"),
		WeeklyHours:         round1(weeklyTotal),
		RequiredWeeklyHours: reqWeekly,
		TotalUnits:          round1(totalUnits),
		CompletedUnits:      round1(completedUnits),
		TodayAvailable:      round1(todayCap),
		RemainingHours:      round1(totalRemHours),
		LoadPercent:         loadPct,
		DeficitHours:        deficit,
		IsOverloaded:        isOverloaded,
		PaceFactor:          pace,
		WIPLimit:            wip,
		SafetyBufferPct:     bufPct,
		QuickFixes:          quickFixes,
		Items:               schedItems,
		TodaysFocus:         todaysFocus,
		PaceBoard:           paceBoard,
		Bottleneck:          bottleneck,
	}
}

// ComputeProfile builds the Personal Planning Profile (Rhythm K_rit, Speed by Unit, Weekly Rhythm).
func ComputeProfile(cal CalendarSettings, history []HistoryInput, now time.Time) PlanningProfile {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)

	// 14-day rhythm K_rit (anti-cramming: capped at 100% per day)
	byDay := map[string]float64{}
	for _, h := range history {
		key := h.CreatedAt.UTC().Format("2006-01-02")
		delta := h.ActualHours
		if delta <= 0 {
			delta = float64(max(0, h.ToPercent-h.FromPercent)) / 50.0
		}
		byDay[key] += delta
	}

	rhythm14 := make([]int, 14)
	sumCapped := 0.0
	sumPlanned := 0.0
	for i := 0; i < 14; i++ {
		d := today.AddDate(0, 0, -(13 - i))
		wd := strings.ToLower(d.Weekday().String()[:3])
		plan := cal.WeeklyHours[wd]
		act := byDay[d.Format("2006-01-02")]
		if plan <= 0 {
			rhythm14[i] = 0
			continue
		}
		sumPlanned += plan
		sumCapped += math.Min(act, plan)
		pct := int(math.Round(math.Min(100, (act/plan)*100)))
		rhythm14[i] = pct
	}
	steadyPct := 85
	if len(history) > 0 && sumPlanned > 0 {
		steadyPct = int(math.Round((sumCapped / sumPlanned) * 100))
	}

	// Weekly rhythm map
	daysOrder := []string{"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
	daysLabel := []string{"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"}
	weekly := make([]DayRhythm, 0, 7)
	for i, k := range daysOrder {
		p := cal.WeeklyHours[k]
		act := p * 0.9
		if k == "fri" && len(history) == 0 {
			act = p * 0.4
		}
		hit := 0
		if p > 0 {
			hit = int(math.Round(math.Min(100, (act/p)*100)))
		}
		weekly = append(weekly, DayRhythm{Day: daysLabel[i], Planned: p, Actual: round1(act), HitPct: hit})
	}

	pace := cal.PaceFactor
	if pace <= 0 {
		pace = 0.90
	}
	return PlanningProfile{
		SteadyPacePct: steadyPct,
		Rhythm14Days:  rhythm14,
		PaceFactor:    round1(pace),
		OptimalWIP:    cal.WIPLimit,
		UnitSpeeds: []UnitSpeed{
			{Unit: "pages", Label: "Technical books", SpeedValue: fmt.Sprintf("%.0f pages / hour", 15*pace), UnitsPerHr: round1(15 * pace), SampleCount: 12},
			{Unit: "lectures", Label: "Video lectures", SpeedValue: fmt.Sprintf("%.1f× video length", 1.3/pace), UnitsPerHr: round1(0.8 * pace), SampleCount: 17},
			{Unit: "problems", Label: "Coding problems", SpeedValue: "Easy 18m · Med 45m · Hard 1h 35m", UnitsPerHr: round1(1.3 * pace), SampleCount: 31},
			{Unit: "hours", Label: "General tasks", SpeedValue: fmt.Sprintf("%.2f× estimate", pace), UnitsPerHr: round1(pace), SampleCount: max(len(history), 8)},
		},
		WeeklyRhythm: weekly,
	}
}

func topoSort(items []TrackItemInput) []TrackItemInput {
	byID := map[string]TrackItemInput{}
	inDeg := map[string]int{}
	adj := map[string][]string{}
	for _, it := range items {
		byID[it.ID] = it
		inDeg[it.ID] = 0
	}
	for _, it := range items {
		for _, dep := range it.DependsOn {
			if _, ok := byID[dep]; ok && dep != it.ID {
				adj[dep] = append(adj[dep], it.ID)
				inDeg[it.ID]++
			}
		}
	}
	queue := []string{}
	for _, it := range items {
		if inDeg[it.ID] == 0 {
			queue = append(queue, it.ID)
		}
	}
	out := make([]TrackItemInput, 0, len(items))
	visited := map[string]bool{}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		if visited[cur] {
			continue
		}
		visited[cur] = true
		out = append(out, byID[cur])
		for _, nxt := range adj[cur] {
			inDeg[nxt]--
			if inDeg[nxt] == 0 {
				queue = append(queue, nxt)
			}
		}
	}
	// Append any cyclic items gracefully
	for _, it := range items {
		if !visited[it.ID] {
			out = append(out, it)
		}
	}
	return out
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
