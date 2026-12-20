package domain

import "time"

type DayOff struct {
	Date           string  `json:"date"` // YYYY-MM-DD
	AvailableHours float64 `json:"available_hours"`
	Reason         string  `json:"reason"`
}

type CalendarSettings struct {
	UserID          string             `json:"user_id"`
	WeeklyHours     map[string]float64 `json:"weekly_hours"` // mon,tue,wed,thu,fri,sat,sun
	WIPLimit        int                `json:"wip_limit"`
	SafetyBufferPct int                `json:"safety_buffer_pct"` // e.g. 15
	PaceFactor      float64            `json:"pace_factor"`       // e.g. 0.90 (K_vn)
	AutoReplan      bool               `json:"auto_replan"`
	DaysOff         []DayOff           `json:"days_off"`
}

func DefaultCalendar(userID string) CalendarSettings {
	return CalendarSettings{
		UserID: userID,
		WeeklyHours: map[string]float64{
			"mon": 2, "tue": 2, "wed": 2, "thu": 2, "fri": 2, "sat": 4, "sun": 0,
		},
		WIPLimit:        2,
		SafetyBufferPct: 15,
		PaceFactor:      1.0,
		AutoReplan:      true,
		DaysOff:         []DayOff{},
	}
}

// Input structures fetched from track-service
type TrackItemInput struct {
	ID           string         `json:"id"`
	GroupName    string         `json:"group_name"`
	Title        string         `json:"title"`
	UnitSize     float64        `json:"unit_size"`
	NormHours    float64        `json:"norm_hours"`
	Priority     int            `json:"priority"`
	DependsOn    []string       `json:"depends_on"`
	PlannedStart string         `json:"planned_start"`
	DueDate      string         `json:"due_date"`
	MyPercent    int            `json:"my_percent"`
	TeamPercents map[string]int `json:"team_percents"`
}

type ParticipantInput struct {
	UserID   string `json:"user_id"`
	UserName string `json:"user_name"`
	Role     string `json:"role"`
	Overall  int    `json:"overall"`
}

type HistoryInput struct {
	ItemID      string    `json:"item_id"`
	UserID      string    `json:"user_id"`
	FromPercent int       `json:"from_percent"`
	ToPercent   int       `json:"to_percent"`
	ActualHours float64   `json:"actual_hours"`
	CreatedAt   time.Time `json:"created_at"`
}

type TrackSnapshotInput struct {
	Track struct {
		ID           string    `json:"id"`
		Title        string    `json:"title"`
		Kind         string    `json:"kind"`
		PlanningUnit string    `json:"planning_unit"`
		DueDate      string    `json:"due_date"`
		CreatedAt    time.Time `json:"created_at"`
	} `json:"track"`
	Participants []ParticipantInput `json:"participants"`
	Items        []TrackItemInput   `json:"items"`
	History      []HistoryInput     `json:"history"`
}

// Outputs

type DaySlice struct {
	Date     string  `json:"date"`      // YYYY-MM-DD
	DayIndex int     `json:"day_index"` // 0 = today
	Hours    float64 `json:"hours"`
	FromUnit float64 `json:"from_unit"`
	ToUnit   float64 `json:"to_unit"`
}

type ScheduledItem struct {
	ItemID        string     `json:"item_id"`
	Title         string     `json:"title"`
	GroupName     string     `json:"group_name"`
	ChapterIndex  int        `json:"chapter_index,omitempty"`
	TotalChapters int        `json:"total_chapters,omitempty"`
	UnitSize      float64    `json:"unit_size"`
	BookStartUnit float64    `json:"book_start_unit,omitempty"`
	BookEndUnit   float64    `json:"book_end_unit,omitempty"`
	NormHours     float64    `json:"norm_hours"`
	Priority      int        `json:"priority"`
	RemainingHrs  float64    `json:"remaining_hours"`
	MyPercent     int        `json:"my_percent"`
	DependsOn     []string   `json:"depends_on"`
	PlannedStart  string     `json:"planned_start"` // YYYY-MM-DD
	PlannedEnd    string     `json:"planned_end"`
	CustomStart   string     `json:"custom_start,omitempty"`
	CustomDue     string     `json:"custom_due,omitempty"`
	MustStartBy   string     `json:"must_start_by"`
	BufferDays    float64    `json:"buffer_days"`
	IsCritical    bool       `json:"is_critical"`
	StartDayIndex int        `json:"start_day_index"`
	EndDayIndex   int        `json:"end_day_index"`
	DaySlices     []DaySlice `json:"day_slices,omitempty"`
}

type FocusItem struct {
	ItemID         string  `json:"item_id"`
	Title          string  `json:"title"`
	GroupName      string  `json:"group_name,omitempty"`
	ChapterIndex   int     `json:"chapter_index,omitempty"`
	TotalChapters  int     `json:"total_chapters,omitempty"`
	FromPercent    int     `json:"from_percent"`
	TargetPercent  int     `json:"target_percent"`
	FromUnit       float64 `json:"from_unit,omitempty"`
	TargetUnit     float64 `json:"target_unit,omitempty"`
	BookFromUnit   float64 `json:"book_from_unit,omitempty"`
	BookTargetUnit float64 `json:"book_target_unit,omitempty"`
	BookEndUnit    float64 `json:"book_end_unit,omitempty"`
	UnitSize       float64 `json:"unit_size,omitempty"`
	UnitName       string  `json:"unit_name,omitempty"`
	HoursToday     float64 `json:"hours_today"`
	IsCritical     bool    `json:"is_critical"`
}

type PaceEntry struct {
	UserID      string  `json:"user_id"`
	UserName    string  `json:"user_name"`
	Role        string  `json:"role"`
	OverallPct  int     `json:"overall_percent"`
	DaysDelta   float64 `json:"days_delta"` // + ahead, - behind
	Bucket      string  `json:"bucket"`     // behind_3plus | behind_1_2 | on_track | ahead_1_2 | ahead_3plus
	CurrentItem string  `json:"current_item"`
	AtRisk      bool    `json:"at_risk"`
}

type BottleneckAlert struct {
	ItemID      string  `json:"item_id"`
	Title       string  `json:"title"`
	StuckCount  int     `json:"stuck_count"`
	TotalTeam   int     `json:"total_team"`
	AvgProgress float64 `json:"avg_progress"`
}

type QuickFix struct {
	Kind  string `json:"kind"` // extend_deadline | add_hours | defer_flexible
	Label string `json:"label"`
	Value string `json:"value"`
}

type ScheduleResult struct {
	TrackID             string           `json:"track_id"`
	PlanningUnit        string           `json:"planning_unit,omitempty"`
	Today               string           `json:"today"`
	DueDate             string           `json:"due_date"`
	ProjectedFinish     string           `json:"projected_finish"`
	WeeklyHours         float64          `json:"weekly_hours"`
	RequiredWeeklyHours float64          `json:"required_weekly_hours"`
	TotalUnits          float64          `json:"total_units"`
	CompletedUnits      float64          `json:"completed_units"`
	TodayAvailable      float64          `json:"today_available"`
	RemainingHours      float64          `json:"remaining_hours"`
	LoadPercent         int              `json:"load_percent"`
	DeficitHours        float64          `json:"deficit_hours"`
	IsOverloaded        bool             `json:"is_overloaded"`
	PaceFactor          float64          `json:"pace_factor"`
	WIPLimit            int              `json:"wip_limit"`
	SafetyBufferPct     int              `json:"safety_buffer_pct"`
	QuickFixes          []QuickFix       `json:"quick_fixes"`
	Items               []ScheduledItem  `json:"items"`
	TodaysFocus         []FocusItem      `json:"todays_focus"`
	PaceBoard           []PaceEntry      `json:"pace_board"`
	Bottleneck          *BottleneckAlert `json:"bottleneck,omitempty"`
}

type UnitSpeed struct {
	Unit        string  `json:"unit"`
	Label       string  `json:"label"`
	SpeedValue  string  `json:"speed_value"`
	UnitsPerHr  float64 `json:"units_per_hour"`
	SampleCount int     `json:"sample_count"`
}

type DayRhythm struct {
	Day     string  `json:"day"`
	Planned float64 `json:"planned"`
	Actual  float64 `json:"actual"`
	HitPct  int     `json:"hit_pct"`
}

type PlanningProfile struct {
	SteadyPacePct int         `json:"steady_pace_pct"`
	Rhythm14Days  []int       `json:"rhythm_14_days"`
	PaceFactor    float64     `json:"pace_factor"`
	OptimalWIP    int         `json:"optimal_wip"`
	UnitSpeeds    []UnitSpeed `json:"unit_speeds"`
	WeeklyRhythm  []DayRhythm `json:"weekly_rhythm"`
}
