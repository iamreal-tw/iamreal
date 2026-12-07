package main

import (
	"encoding/json"

	"github.com/iamreal-tw/iamreal/prooflog"
)

type historyChange struct {
	Action   string
	Seq      uint64
	Platform string
	line     int
}

// The history has already passed ReadRedactions and Publication. Only the
// final change to a slot determines the representation of today's record.
func pendingRestores(data []byte, fixed, published uint64) map[uint64][]historyChange {
	lines := splitLines(data)
	last := map[uint64]map[string]int{}
	var changes []historyChange
	for i, line := range lines[fixed:] {
		var change historyChange
		_ = json.Unmarshal(line, &change)
		if change.Seq > published {
			continue
		}
		change.line = int(fixed) + i + 1
		if last[change.Seq] == nil {
			last[change.Seq] = map[string]int{}
		}
		last[change.Seq][change.Platform] = change.line
		changes = append(changes, change)
	}
	parts := map[uint64][]historyChange{}
	for _, c := range changes {
		if c.Action == "restore" && last[c.Seq][c.Platform] == c.line {
			before := (c.Seq - 1) / prooflog.LinesPerFile * prooflog.LinesPerFile
			parts[before] = append(parts[before], c)
		}
	}
	return parts
}

func firstUnfixedRestore(raw []byte, fixed uint64) int {
	for i, line := range splitLines(raw)[fixed:] {
		var change historyChange
		_ = json.Unmarshal(line, &change)
		if change.Action == "restore" {
			return int(fixed) + i + 1
		}
	}
	return 0
}
