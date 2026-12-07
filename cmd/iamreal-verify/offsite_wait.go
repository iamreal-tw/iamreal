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
	Date     string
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

// The first unfixed restore stops the whole prefix, even if a later action
// supersedes it. Keep the original JSONL bytes, including their line endings.
func acceptedHistory(raw []byte, fixed uint64) ([]byte, []historyChange) {
	lines := splitLines(raw)
	var tail []historyChange
	end := len(raw)
	for i, line := range lines[fixed:] {
		var change historyChange
		_ = json.Unmarshal(line, &change) // readPartRedactions already validated every line.
		if len(tail) == 0 && change.Action != "restore" {
			continue
		}
		change.line = int(fixed) + i + 1
		tail = append(tail, change)
		end -= len(line)
	}
	return raw[:end], tail
}
