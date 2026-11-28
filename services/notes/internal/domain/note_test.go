package domain

import "testing"

func TestComputeLineDiff(t *testing.T) {
	oldMd := "# Axioms\nSend to nil blocks\nClosed blocks\n"
	newMd := "# Axioms\nSend to nil blocks\nClosed returns zero\nAdded select loop\n"

	lines, added, removed := ComputeLineDiff(oldMd, newMd)
	if added != 2 || removed != 1 {
		t.Fatalf("expected added=2 removed=1, got added=%d removed=%d", added, removed)
	}
	if len(lines) == 0 {
		t.Fatalf("expected non-empty diff lines")
	}
}

func TestExtractWikilinks(t *testing.T) {
	links := ExtractWikilinks("See [[Memory model]] and [[Context|ctx]] and [[memory model]]")
	if len(links) != 2 || links[0] != "Memory model" || links[1] != "Context" {
		t.Fatalf("unexpected links: %#v", links)
	}
}
