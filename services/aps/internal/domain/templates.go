package domain

// PlanTemplate represents a curated 1-click book, course, or goal blueprint
// that seeds a realistic DAG of chapters/milestones for the APS engine.
type PlanTemplateChapter struct {
	GroupName      string  `json:"group_name"`
	Title          string  `json:"title"`
	Description    string  `json:"description,omitempty"`
	UnitSize       float64 `json:"unit_size"`
	NormHours      float64 `json:"norm_hours"`
	Priority       int     `json:"priority"`
	SequentialPrev bool    `json:"sequential_prev"`
}

type PlanTemplate struct {
	ID           string                `json:"id"`
	Category     string                `json:"category"` // book | course | exam | goal
	Title        string                `json:"title"`
	AuthorOrMeta string                `json:"author_or_meta"`
	Description  string                `json:"description"`
	PlanningUnit string                `json:"planning_unit"` // pages | lectures | problems | hours
	TotalUnits   float64               `json:"total_units"`
	TotalHours   float64               `json:"total_hours"`
	SuggestedDays int                  `json:"suggested_days"`
	Chapters     []PlanTemplateChapter `json:"chapters"`
}

func BuiltinTemplates() []PlanTemplate {
	return []PlanTemplate{
		{
			ID:           "book-ddia",
			Category:     "book",
			Title:        "Designing Data-Intensive Applications",
			AuthorOrMeta: "Martin Kleppmann · 560p · 12 Chapters",
			Description:  "Foundations of reliable, scalable, and maintainable distributed data systems.",
			PlanningUnit: "pages",
			TotalUnits:   560,
			TotalHours:   40,
			SuggestedDays: 28,
			Chapters: []PlanTemplateChapter{
				{GroupName: "Part I · Foundations", Title: "1. Reliable, Scalable & Maintainable Apps", UnitSize: 26, NormHours: 2.0, Priority: 1},
				{GroupName: "Part I · Foundations", Title: "2. Data Models and Query Languages", UnitSize: 42, NormHours: 3.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Part I · Foundations", Title: "3. Storage and Retrieval (LSM & B-Trees)", UnitSize: 42, NormHours: 3.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Part I · Foundations", Title: "4. Encoding and Evolution", UnitSize: 40, NormHours: 2.5, Priority: 2, SequentialPrev: true},
				{GroupName: "Part II · Distributed Data", Title: "5. Replication", UnitSize: 48, NormHours: 3.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Part II · Distributed Data", Title: "6. Partitioning", UnitSize: 26, NormHours: 2.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Part II · Distributed Data", Title: "7. Transactions & Isolation Levels", UnitSize: 52, NormHours: 4.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Part II · Distributed Data", Title: "8. The Trouble with Distributed Systems", UnitSize: 46, NormHours: 3.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Part II · Distributed Data", Title: "9. Consistency and Consensus (Raft/Paxos)", UnitSize: 66, NormHours: 5.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Part III · Derived Data", Title: "10. Batch Processing", UnitSize: 50, NormHours: 3.5, Priority: 2, SequentialPrev: true},
				{GroupName: "Part III · Derived Data", Title: "11. Stream Processing", UnitSize: 54, NormHours: 3.5, Priority: 2, SequentialPrev: true},
				{GroupName: "Part III · Derived Data", Title: "12. The Future of Data Systems", UnitSize: 68, NormHours: 4.0, Priority: 3, SequentialPrev: true},
			},
		},
		{
			ID:           "book-ostep",
			Category:     "book",
			Title:        "Operating Systems: Three Easy Pieces (OSTEP)",
			AuthorOrMeta: "Arpaci-Dusseau · 480p · Core Systems",
			Description:  "Virtualization, concurrency, and persistence broken into clear daily readings.",
			PlanningUnit: "pages",
			TotalUnits:   480,
			TotalHours:   32,
			SuggestedDays: 24,
			Chapters: []PlanTemplateChapter{
				{GroupName: "1 · Virtualization", Title: "Processes, CPU API & Direct Execution", UnitSize: 65, NormHours: 4.5, Priority: 1},
				{GroupName: "1 · Virtualization", Title: "CPU Scheduling & MLFQ", UnitSize: 55, NormHours: 4.0, Priority: 1, SequentialPrev: true},
				{GroupName: "1 · Virtualization", Title: "Address Spaces, Paging & TLBs", UnitSize: 95, NormHours: 6.5, Priority: 1, SequentialPrev: true},
				{GroupName: "2 · Concurrency", Title: "Threads, Locks & Condition Variables", UnitSize: 80, NormHours: 5.5, Priority: 1, SequentialPrev: true},
				{GroupName: "2 · Concurrency", Title: "Semaphores & Common Concurrency Bugs", UnitSize: 65, NormHours: 4.5, Priority: 2, SequentialPrev: true},
				{GroupName: "3 · Persistence", Title: "I/O Devices, Filesystems & Crash Consistency", UnitSize: 120, NormHours: 7.0, Priority: 1, SequentialPrev: true},
			},
		},
		{
			ID:           "book-gopl",
			Category:     "book",
			Title:        "Concurrency & Systems in Go",
			AuthorOrMeta: "Donovan & Kernighan · 360p · 8 Modules",
			Description:  "Idiomatic Go architecture, goroutines, channels, sync primitives, and profiling.",
			PlanningUnit: "pages",
			TotalUnits:   360,
			TotalHours:   24,
			SuggestedDays: 18,
			Chapters: []PlanTemplateChapter{
				{GroupName: "Core Language", Title: "1. Program Structure, Types & Slices", UnitSize: 55, NormHours: 3.5, Priority: 1},
				{GroupName: "Core Language", Title: "2. Functions, Methods & Interfaces", UnitSize: 65, NormHours: 4.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Concurrency", Title: "3. Goroutines & Unbuffered/Buffered Channels", UnitSize: 50, NormHours: 3.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Concurrency", Title: "4. Multiplexing with select & Cancellation", UnitSize: 40, NormHours: 3.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Concurrency", Title: "5. Shared-Variable Concurrency & Race Detector", UnitSize: 45, NormHours: 3.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Production", Title: "6. Packages, Modules & Clean Architecture", UnitSize: 35, NormHours: 2.0, Priority: 2, SequentialPrev: true},
				{GroupName: "Production", Title: "7. Testing, Benchmarks & pprof Profiling", UnitSize: 40, NormHours: 2.5, Priority: 2, SequentialPrev: true},
				{GroupName: "Production", Title: "8. HTTP/2, Context & Graceful Shutdown", UnitSize: 30, NormHours: 2.0, Priority: 2, SequentialPrev: true},
			},
		},
		{
			ID:           "exam-blind75",
			Category:     "exam",
			Title:        "Algorithms & Coding Patterns (75 Problems)",
			AuthorOrMeta: "75 Curated Problems · 9 Core Patterns",
			Description:  "Structured problem-solving roadmap from Arrays & Two Pointers to Graphs & DP.",
			PlanningUnit: "problems",
			TotalUnits:   75,
			TotalHours:   50,
			SuggestedDays: 30,
			Chapters: []PlanTemplateChapter{
				{GroupName: "Foundations", Title: "Arrays, Hashing & Prefix Sums", UnitSize: 9, NormHours: 5.0, Priority: 1},
				{GroupName: "Foundations", Title: "Two Pointers & Sliding Window", UnitSize: 9, NormHours: 5.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Data Structures", Title: "Stack, Monotonic Queue & Binary Search", UnitSize: 8, NormHours: 5.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Data Structures", Title: "Linked Lists & Trees (DFS / BFS)", UnitSize: 14, NormHours: 9.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Data Structures", Title: "Tries & Priority Queues (Heaps)", UnitSize: 6, NormHours: 4.5, Priority: 2, SequentialPrev: true},
				{GroupName: "Advanced", Title: "Backtracking & Combinatorics", UnitSize: 5, NormHours: 4.0, Priority: 2, SequentialPrev: true},
				{GroupName: "Advanced", Title: "Graphs, Topological Sort & Shortest Path", UnitSize: 9, NormHours: 6.5, Priority: 1, SequentialPrev: true},
				{GroupName: "Advanced", Title: "1D & 2D Dynamic Programming", UnitSize: 11, NormHours: 8.0, Priority: 1, SequentialPrev: true},
				{GroupName: "Advanced", Title: "Intervals & Greedy Optimization", UnitSize: 4, NormHours: 2.5, Priority: 2, SequentialPrev: true},
			},
		},
		{
			ID:           "exam-topik",
			Category:     "exam",
			Title:        "TOPIK II (한국어능력시험) 4주 완성 플랜",
			AuthorOrMeta: "읽기 · 듣기 · 쓰기 54번 · 실전 모의고사",
			Description:  "기출 유형 분석부터 쓰기 53·54번 논술, 실전 시간 배분까지 4주 완성 계획표.",
			PlanningUnit: "lectures",
			TotalUnits:   24,
			TotalHours:   30,
			SuggestedDays: 28,
			Chapters: []PlanTemplateChapter{
				{GroupName: "1주차 · 어휘·문법", Title: "중·고급 핵심 문법 및 연결어미 정리", UnitSize: 4, NormHours: 4.5, Priority: 1},
				{GroupName: "1주차 · 읽기", Title: "읽기 유형별 풀이 전략 (중심 생각·빈칸 추론)", UnitSize: 5, NormHours: 6.0, Priority: 1, SequentialPrev: true},
				{GroupName: "2주차 · 듣기", Title: "듣기 담화 유형 및 뉴스·대담 집중 훈련", UnitSize: 5, NormHours: 5.5, Priority: 1, SequentialPrev: true},
				{GroupName: "3주차 · 쓰기", Title: "쓰기 51·52번 빈칸 완성 및 53번 도표 분석", UnitSize: 4, NormHours: 5.0, Priority: 1, SequentialPrev: true},
				{GroupName: "3주차 · 쓰기", Title: "쓰기 54번 장문 논술 구조화 및 첨삭 연습", UnitSize: 3, NormHours: 5.0, Priority: 1, SequentialPrev: true},
				{GroupName: "4주차 · 실전", Title: "기출 실전 모의고사 3회분 & 오답 복습", UnitSize: 3, NormHours: 4.0, Priority: 1, SequentialPrev: true},
			},
		},
		{
			ID:           "goal-mvp-ship",
			Category:     "goal",
			Title:        "Ship Open-Source Product / Capstone MVP",
			AuthorOrMeta: "6 Milestones · End-to-End Delivery",
			Description:  "Minimalist milestone execution plan: schema, core engine, clean UI, tests, CI/CD, and docs.",
			PlanningUnit: "hours",
			TotalUnits:   28,
			TotalHours:   28,
			SuggestedDays: 14,
			Chapters: []PlanTemplateChapter{
				{GroupName: "1 · Architecture", Title: "Problem scope, PostgreSQL schema & API contract", UnitSize: 4, NormHours: 4.0, Priority: 1},
				{GroupName: "2 · Core Engine", Title: "Domain logic, algorithms & unit tests", UnitSize: 7, NormHours: 7.0, Priority: 1, SequentialPrev: true},
				{GroupName: "3 · Interface", Title: "Minimalist frontend / native UI flows", UnitSize: 7, NormHours: 7.0, Priority: 1, SequentialPrev: true},
				{GroupName: "4 · Integration", Title: "Auth, real-time sync & edge-case polish", UnitSize: 4, NormHours: 4.0, Priority: 1, SequentialPrev: true},
				{GroupName: "5 · Release", Title: "Docker / CI-CD pipeline & live deployment", UnitSize: 3, NormHours: 3.0, Priority: 2, SequentialPrev: true},
				{GroupName: "6 · Documentation", Title: "README, architecture diagrams & final demo", UnitSize: 3, NormHours: 3.0, Priority: 2, SequentialPrev: true},
			},
		},
	}
}
