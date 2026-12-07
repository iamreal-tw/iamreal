package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

type historyChange struct {
	Action   string
	Seq      uint64
	Platform string
	line     int
	digest   string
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
		change.digest = fmt.Sprintf("%d-%x", change.line, sha256.Sum256(line))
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

func waitingPart(key string, before uint64, kind verifier.ProofLog, source, prior []byte, pending []historyChange) ([]string, error) {
	var report []string
	for _, c := range pending {
		report = append(report, fmt.Sprintf("waiting: %s restore line %d seq %d platform %s", key, c.line, c.Seq, c.Platform))
	}
	// A held part may have fewer published records. Compare every existing
	// record's commitment hash to the source bytes that just passed verification.
	fresh := splitLines(source)
	for i, old := range splitLines(prior) {
		seq := int(before) + i + 1
		if i >= len(fresh) {
			return nil, invalidCopyf("copy extends beyond publication")
		}
		saved, broken := prooflog.ReadLine(old, kind, seq)
		if broken != nil {
			return nil, invalidCopyf("%v", broken)
		}
		next, _ := prooflog.ReadLine(fresh[i], kind, seq)
		if saved.Hash() != next.Hash() {
			return nil, invalidCopyf("current record %d differs from verified source", seq)
		}
		for j, account := range next.Accounts {
			if account.HiddenCommitment != "" && saved.Accounts[j].HiddenCommitment == "" {
				report = append(report, fmt.Sprintf("waiting: %s redact seq %d platform %s has not started expiry", key, seq, account.Platform))
			}
		}
	}
	return report, nil
}

type restoreWait struct {
	Day  string
	Runs int
}

const waitKey = "proof-log/offsite-restore-waits.json"

func recordRestoreWaits(store copyStore, dir string, current map[string]int64, parts map[uint64][]historyChange, now time.Time, scheduled bool) (deadline, errorDuringCheck error) {
	previous := map[string]restoreWait{}
	var old []byte
	if _, ok := current[waitKey]; ok {
		var err error
		old, err = readCopy(store, dir, waitKey)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", waitKey, err)
		}
		if err := json.Unmarshal(old, &previous); err != nil || previous == nil {
			return nil, invalidCopyf("%s: invalid wait counters", waitKey)
		}
	}
	next := map[string]restoreWait{}
	day := now.In(offsiteTaiwan).Format(time.DateOnly)
	var expired error
	for _, changes := range parts {
		for _, change := range changes {
			w := previous[change.digest]
			if scheduled && day != w.Day {
				w.Day = day
				w.Runs++
			}
			next[change.digest] = w
			if w.Runs >= 3 {
				expired = invalidCopyf("restore line %d seq %d platform %s still unfixed after %d scheduled runs", change.line, change.Seq, change.Platform, w.Runs)
			}
		}
	}
	data, err := json.Marshal(next)
	if err != nil {
		return nil, err
	}
	if !bytes.Equal(data, old) {
		path := filepath.Join(dir, "waits.json")
		if err := os.WriteFile(path, data, 0600); err != nil {
			return nil, err
		}
		if err := store.put(stagedCopy{key: waitKey, path: path, size: int64(len(data)), sum: sha256.Sum256(data)}); err != nil {
			return nil, fmt.Errorf("%s: %w", waitKey, err)
		}
	}
	return expired, nil
}
