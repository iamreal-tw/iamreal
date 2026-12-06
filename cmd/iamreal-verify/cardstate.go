package main

// The card state file (spec/record-rules.md, "The card state file"): the
// states the server keeps, published once a day in the log directory as
// card-state/<date>.jsonl (spec/record.md, "Data domain layout"). The command compares the file of one
// date with the states it computes from the proof log, and reports every card
// that differs (ADR-0025).

import (
	"errors"
	"fmt"
	"strings"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// maxCardStateFile is the largest card state file the command reads. In the
// production log, a row is at most 188 bytes plus 120 for each slot it
// lists when its numbers are ones the rules leave, 188 plus 135 at the
// format's limits: 323 for a card that has used Threads. 4 GiB holds more
// than 13.2 million such rows.
const maxCardStateFile = 4 << 30

// checkCardState compares the card state file of a date with rep, the
// proof log's own computation, for a valid log directory p of proof log r read
// from src. The date is asked, or else that of the fingerprint file's last
// line. It returns the problems, one line each for people: a broken file,
// and every card that is different; and one line that says what was
// compared, or why nothing was. Nothing to compare (no date, not exactly
// one line of that date) is not a problem. No file of the date the last
// line gives is one: the file is written before its line, on every date a
// line is written. An error means the check could not be made, including a
// file of an asked date that is not there, which may be a date whose file
// is no longer kept.
func checkCardState(src source, p *publishedProofLog, r verifier.ProofLog, rep *prooflog.Report, asked *verifier.Date) (problems []string, note string, err error) {
	date, count, note := lineOfDate(p, asked, prooflog.CardStateName, "no card state compared")
	if note != "" {
		return nil, note, nil
	}
	name := prooflog.CardStateName(date)
	data, err := src.get(name, maxCardStateFile)
	switch {
	case errors.Is(err, errNotFound) && asked == nil:
		// The server writes the file of a date before the line of that
		// date (ADR-0027), so a line without its file is a problem: the
		// states the server kept at that count cannot be compared.
		return []string{name + " is missing"}, "", nil
	case errors.Is(err, errNotFound):
		return nil, "", fmt.Errorf("%s is not there", name)
	case err != nil:
		return nil, "", err
	}
	rows, broken := prooflog.ReadCardStateFile(data, r)
	if broken != nil {
		return []string{fmt.Sprintf("%s: broken at line %d: %s (%v)", name, broken.Line, broken.Code, broken.Err)}, "", nil
	}
	n := map[string]int{}
	for _, o := range prooflog.CompareCardStates(rows, count, uint64(rep.Records), rep.Cards).Outcomes {
		n[o.Outcome]++
		if o.Outcome == prooflog.OutcomeDifferent {
			problems = append(problems, fmt.Sprintf("%s: card %s %s is different: %s", name, o.ScopeString, o.ScopedID, strings.Join(o.Differences, "; ")))
		}
	}
	note = fmt.Sprintf("%s: count %d of %s, %d record(s) re-verified: %d card(s) the same, %d skipped",
		name, count, fingerprintsFileName, rep.Records, n[prooflog.OutcomeSame], n[prooflog.OutcomeSkipped])
	if len(problems) > 0 {
		note += fmt.Sprintf(", %d different", len(problems))
	}
	return problems, note, nil
}
