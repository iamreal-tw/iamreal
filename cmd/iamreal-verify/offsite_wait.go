package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"slices"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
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

// Both endpoints supply whole JSONL rows. The caller verifies the source
// before selection and the assembled bytes before any upload.
func assemblePart(key string, before uint64, data, prior []byte, kind verifier.ProofLog, snapshotHistory *prooflog.Redactions, seqs map[uint64][]historyChange, firstRestore int, log io.Writer) ([]byte, bool, error) {
	lines, old := splitLines(data), splitLines(prior)
	held := false
	for i, line := range lines {
		seq := before + uint64(i) + 1
		changes := seqs[seq]
		if len(changes) == 0 {
			continue
		}
		rec, _ := prooflog.ReadLine(line, kind, int(seq))
		restore := slices.ContainsFunc(changes, func(change historyChange) bool { return change.Action == "restore" })
		if restore || snapshotHistory.CheckRecord(rec) != nil {
			if i >= len(old) {
				return nil, false, invalidCopyf("%s: missing previously verified row %d for restore line %d", key, seq, firstRestore)
			}
			lines[i] = old[i]
			var broken *prooflog.Broken
			rec, broken = prooflog.ReadLine(old[i], kind, int(seq))
			if broken != nil {
				return nil, false, invalidCopyf("%s: %v", key, broken)
			}
			held = true
			fmt.Fprintf(log, "waiting: assembled %s using copy row %d for restore line %d\n", key, seq, firstRestore)
		}
		for _, change := range changes {
			if change.Action != "redact" {
				continue
			}
			for _, account := range rec.Accounts {
				if account.Platform == change.Platform && account.HiddenCommitment == "" {
					fmt.Fprintf(log, "waiting: %s redact line %d seq %d platform %s: expiry not started\n", key, change.line, seq, change.Platform)
				}
			}
		}
	}

	return bytes.Join(lines, nil), held, nil
}
