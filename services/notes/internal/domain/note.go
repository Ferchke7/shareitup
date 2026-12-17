package domain

import (
	"regexp"
	"strings"
	"time"
)

type Note struct {
	ID              string    `json:"id"`
	TeamID          string    `json:"team_id"`
	AuthorID        string    `json:"author_id"`
	AuthorName      string    `json:"author_name"`
	AuthorAvatarURL string    `json:"author_avatar_url,omitempty"`
	Collection      string    `json:"collection"`
	TrackID         string    `json:"track_id,omitempty"`
	FolderID        string    `json:"folder_id,omitempty"`
	FolderName      string    `json:"folder_name,omitempty"`
	ItemID          string    `json:"item_id,omitempty"`
	ItemTitle       string    `json:"item_title,omitempty"`
	Title           string    `json:"title"`
	Markdown        string    `json:"markdown"`
	Visibility      string    `json:"visibility"` // private | project | team
	Links           []string  `json:"links"`
	Backlinks       []NoteRef `json:"backlinks,omitempty"`
	RevisionCount   int       `json:"revision_count"`
	LatestRevID     string    `json:"latest_rev_id,omitempty"`
	LatestRevNum    int       `json:"latest_rev_num"`
	LastCommitMsg   string    `json:"last_commit_msg,omitempty"`
	LastAdded       int       `json:"last_added"`
	LastRemoved     int       `json:"last_removed"`
	PublishedRevNum int       `json:"published_rev_num,omitempty"`
	PublishedTopic  string    `json:"published_topic,omitempty"`
	UpdatedAt       time.Time `json:"updated_at"`
	CreatedAt       time.Time `json:"created_at"`
}

type ProjectFolder struct {
	ID             string    `json:"id"`
	TeamID         string    `json:"team_id"`
	TrackID        string    `json:"track_id"`
	Name           string    `json:"name"`
	NormalizedName string    `json:"normalized_name"`
	NoteCount      int       `json:"note_count"`
	CreatedAt      time.Time `json:"created_at"`
}

type NotePublication struct {
	ID              string    `json:"id"`
	TeamID          string    `json:"team_id"`
	NoteID          string    `json:"note_id"`
	RevisionID      string    `json:"revision_id"`
	RevNum          int       `json:"rev_num"`
	Topic           string    `json:"topic"`
	Title           string    `json:"title"`
	Markdown        string    `json:"markdown"`
	PublishedBy     string    `json:"published_by"`
	PublishedByName string    `json:"published_by_name"`
	TrackID         string    `json:"track_id,omitempty"`
	Status          string    `json:"status"` // active | revoked
	PublishedAt     time.Time `json:"published_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type SearchResult struct {
	Type      string    `json:"type"` // note | publication | folder
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	Path      string    `json:"path"`
	Snippet   string    `json:"snippet"`
	TrackID   string    `json:"track_id,omitempty"`
	ItemID    string    `json:"item_id,omitempty"`
	RevNum    int       `json:"rev_num,omitempty"`
	UpdatedAt time.Time `json:"updated_at"`
}

func NormalizeVisibility(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "private":
		return "private"
	case "project", "track":
		return "project"
	case "team":
		return "team"
	default:
		return "private"
	}
}

type NoteRevision struct {
	ID            string    `json:"id"`
	NoteID        string    `json:"note_id"`
	RevNum        int       `json:"rev_num"`
	AuthorID      string    `json:"author_id"`
	AuthorName    string    `json:"author_name"`
	CommitMessage string    `json:"commit_message"`
	Title         string    `json:"title"`
	Markdown      string    `json:"markdown"`
	AddedLines    int       `json:"added_lines"`
	RemovedLines  int       `json:"removed_lines"`
	ProgressLabel string    `json:"progress_label,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
}

type DiffLine struct {
	Type   string `json:"type"` // ctx | add | del
	OldNum int    `json:"old_num,omitempty"`
	NewNum int    `json:"new_num,omitempty"`
	Text   string `json:"text"`
}

type DiffResult struct {
	FromRev int        `json:"from_rev"`
	ToRev   int        `json:"to_rev"`
	Added   int        `json:"added"`
	Removed int        `json:"removed"`
	Lines   []DiffLine `json:"lines"`
}

type NoteRef struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Snippet string `json:"snippet"`
}

type NoteCategory struct {
	ID          string    `json:"id"`
	TeamID      string    `json:"team_id"`
	Name        string    `json:"name"`
	Color       string    `json:"color"`
	Description string    `json:"description"`
	CreatedBy   string    `json:"created_by"`
	NoteCount   int       `json:"note_count"`
	CreatedAt   time.Time `json:"created_at"`
}

type GraphNode struct {
	ID         string `json:"id"`
	Label      string `json:"label"`
	Collection string `json:"collection"`
	Kind       string `json:"kind"`
}

type GraphEdge struct {
	Source string `json:"source"`
	Target string `json:"target"`
}

type GraphData struct {
	Nodes []GraphNode `json:"nodes"`
	Edges []GraphEdge `json:"edges"`
}

var wikiRe = regexp.MustCompile(`\[\[([^\[\]]+)\]\]`)

func ExtractWikilinks(md string) []string {
	matches := wikiRe.FindAllStringSubmatch(md, -1)
	seen := map[string]bool{}
	out := []string{}
	for _, m := range matches {
		t := strings.TrimSpace(m[1])
		if idx := strings.Index(t, "|"); idx >= 0 {
			t = strings.TrimSpace(t[:idx])
		}
		if t != "" && !seen[strings.ToLower(t)] {
			seen[strings.ToLower(t)] = true
			out = append(out, t)
		}
	}
	return out
}

// ComputeLineDiff computes a deterministic LCS-based unified line diff between oldText and newText.
func ComputeLineDiff(oldText, newText string) (lines []DiffLine, added, removed int) {
	a := splitLines(oldText)
	b := splitLines(newText)
	n, m := len(a), len(b)

	// Guard against pathological huge docs: fall back to simple prefix/suffix diff if n*m > 2_000_000
	if n*m > 2_000_000 {
		out := make([]DiffLine, 0, n+m)
		for i, l := range a {
			out = append(out, DiffLine{Type: "del", OldNum: i + 1, Text: l})
		}
		for j, l := range b {
			out = append(out, DiffLine{Type: "add", NewNum: j + 1, Text: l})
		}
		return out, m, n
	}

	// Standard LCS DP table
	dp := make([][]int, n+1)
	for i := range dp {
		dp[i] = make([]int, m+1)
	}
	for i := n - 1; i >= 0; i-- {
		for j := m - 1; j >= 0; j-- {
			if a[i] == b[j] {
				dp[i][j] = dp[i+1][j+1] + 1
			} else if dp[i+1][j] >= dp[i][j+1] {
				dp[i][j] = dp[i+1][j]
			} else {
				dp[i][j] = dp[i][j+1]
			}
		}
	}

	out := make([]DiffLine, 0, n+m)
	i, j := 0, 0
	for i < n && j < m {
		if a[i] == b[j] {
			out = append(out, DiffLine{Type: "ctx", OldNum: i + 1, NewNum: j + 1, Text: a[i]})
			i++
			j++
		} else if dp[i+1][j] >= dp[i][j+1] {
			out = append(out, DiffLine{Type: "del", OldNum: i + 1, Text: a[i]})
			removed++
			i++
		} else {
			out = append(out, DiffLine{Type: "add", NewNum: j + 1, Text: b[j]})
			added++
			j++
		}
	}
	for i < n {
		out = append(out, DiffLine{Type: "del", OldNum: i + 1, Text: a[i]})
		removed++
		i++
	}
	for j < m {
		out = append(out, DiffLine{Type: "add", NewNum: j + 1, Text: b[j]})
		added++
		j++
	}
	return out, added, removed
}

func splitLines(s string) []string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	if s == "" {
		return nil
	}
	return strings.Split(s, "\n")
}
