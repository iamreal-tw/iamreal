package main

// The declaration summary (spec/declaration-summary.md): a file the back end
// computes from the proof log and publishes once a day on the data domain,
// beside the log directory, as summary/<date>.jsonl, the newest also as
// summary/latest.jsonl (worker/README.md). The command writes the summary
// of the first count records itself and compares the file of one date with
// it, line by line; and summary/latest.jsonl too, when the date is the
// newest and its summary is there.

import (
	"bytes"
	"errors"
	"fmt"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// summaryDir is the directory of the declaration summaries, at the top of
// the published files (beside proof-log/ and crl/).
const summaryDir = "summary"

// summaryLatest is the newest declaration summary, under a name that does
// not change: the bytes of summary/<date>.jsonl of the newest date that has
// one (worker/README.md).
const summaryLatest = summaryDir + "/latest.jsonl"

// maxSummary is the largest declaration summary the command reads. A row of
// a card with one span on Threads is at most 230 bytes (a username of 30
// characters, a span that has closed), and each span more adds at most 84:
// 4 GiB holds more than 18.6 million rows of one span, 6.6 million of six.
const maxSummary = 4 << 30

// maxShownLine is how much of a line that differs is printed.
const maxShownLine = 1000

func summaryName(d verifier.Date) string { return summaryDir + "/" + d.String() + ".jsonl" }

// ours names the summary the command writes, in what it prints.
const ours = "the summary of the proof log"

// checkSummary compares the declaration summary of a date, read from src
// (the top of the published files), with the one written from records, the
// records of a valid proof log, and rep, their re-verification. The date is
// asked, or else that of the fingerprint file's last line, from p. Without
// a date asked, summary/latest.jsonl is compared too when the summary of
// the date is there: the back end writes it with the same bytes, after.
// One that is not there, or still the summary of an earlier line
// (earlierSummary), is not written yet, and not a problem.
//
// It returns the problems, one line each for people: for a file that
// differs, the first line that does and the two lines; and the notes, one
// line each, that say what was compared, or why nothing was. Nothing to
// compare is not a problem: no date, not exactly one line of that date,
// fewer records re-verified than the line's count, or no summary of the
// date, which the back end may not have written
// (spec/declaration-summary.md, "The summary of a date"). An error means
// the check could not be made, including a summary of an asked date that
// is not there, which may be a date whose summary is no longer kept.
func checkSummary(src source, p *publishedProofLog, records []*verifier.Record, rep *prooflog.Report, asked *verifier.Date) (problems, notes []string, err error) {
	date, count, note := lineOfDate(p, asked, summaryName, "no declaration summary compared")
	if note != "" {
		return nil, []string{note}, nil
	}
	name := summaryName(date)
	if count > uint64(rep.Records) {
		return nil, []string{fmt.Sprintf("%s: count %d of %s, %d record(s) re-verified: not compared yet", name, count, fingerprintsFileName, rep.Records)}, nil
	}
	data, err := src.get(name, maxSummary)
	switch {
	case errors.Is(err, errNotFound) && asked == nil:
		return nil, []string{name + " is not there: no declaration summary compared"}, nil
	case errors.Is(err, errNotFound):
		return nil, nil, fmt.Errorf("%s is not there", name)
	case err != nil:
		return nil, nil, err
	}
	computed, err := prooflog.DeclarationSummary(records[:count], rep.State.Records[:count])
	if err != nil {
		return nil, nil, fmt.Errorf("the declaration summary of the proof log: %w", err)
	}
	same := func(name string) string {
		return fmt.Sprintf("%s: count %d of %s: %d line(s), every line is %s", name, count, fingerprintsFileName, bytes.Count(computed, []byte{'\n'}), ours)
	}
	if p := summaryDifference(name, data, computed); p != nil {
		return p, nil, nil
	}
	notes = append(notes, same(name))
	if asked != nil {
		return nil, notes, nil
	}
	latest, err := src.get(summaryLatest, maxSummary)
	switch {
	case errors.Is(err, errNotFound):
		return nil, append(notes, summaryLatest+" is not there: not compared"), nil
	case err != nil:
		return nil, nil, err
	case prooflog.CompareSummary(latest, computed) == 0:
		return nil, append(notes, same(summaryLatest)), nil
	}
	earlier, at, ok, err := earlierSummary(latest, p, date, records, rep)
	switch {
	case err != nil:
		return nil, nil, err
	case ok:
		return nil, append(notes, fmt.Sprintf("%s is the summary of %s (count %d of %s), not yet of %s: not compared", summaryLatest, earlier, at, fingerprintsFileName, date)), nil
	}
	return summaryDifference(summaryLatest, latest, computed), notes, nil
}

// earlierSummary reports whether latest is, byte for byte, the summary of
// the line of an earlier date than date in the fingerprint file of p: the
// newest such line, with its date and count. The back end writes
// summary/latest.jsonl after the summary of a date, and tries it again
// after a failure (worker/README.md), so until then it is still the summary
// of an earlier line, which is not a failure, as a summary not written is
// not (spec/declaration-summary.md, "The summary of a date"). Only a line
// that is the only one of its date and whose count the records reach is
// tried, and only if the summary of its count has as many lines as latest:
// one line a card with a valid record.
func earlierSummary(latest []byte, p *publishedProofLog, date verifier.Date, records []*verifier.Record, rep *prooflog.Report) (verifier.Date, uint64, bool, error) {
	lines := readableFingerprintLines(p.fingerprints.data)
	ofDate := map[verifier.Date]int{}
	for _, fl := range lines {
		ofDate[fl.Date]++
	}
	// cards[c] is the number of cards with a valid record among the first c.
	cards := make([]int, len(records)+1)
	seen := map[string]bool{}
	for i, res := range rep.State.Records {
		if res.Valid && !seen[records[i].ScopedID] {
			seen[records[i].ScopedID] = true
		}
		cards[i+1] = len(seen)
	}
	want := len(splitLines(latest))
	for i := len(lines) - 1; i >= 0; i-- {
		fl := lines[i]
		if fl.Date >= date || ofDate[fl.Date] != 1 || fl.Count > uint64(len(records)) || cards[fl.Count] != want {
			continue
		}
		b, err := prooflog.DeclarationSummary(records[:fl.Count], rep.State.Records[:fl.Count])
		if err != nil {
			return verifier.Date(0), 0, false, fmt.Errorf("the declaration summary of the proof log: %w", err)
		}
		if bytes.Equal(b, latest) {
			return fl.Date, fl.Count, true, nil
		}
	}
	return verifier.Date(0), 0, false, nil
}

// summaryDifference compares the published summary data, named name, with
// computed, the command's own (prooflog.CompareSummary). It returns nil if
// they are the same; otherwise the first line that differs, and the line of
// each that has one.
func summaryDifference(name string, data, computed []byte) []string {
	n := prooflog.CompareSummary(data, computed)
	if n == 0 {
		return nil
	}
	theirs, mine := splitLines(data), splitLines(computed)
	problem := fmt.Sprintf("%s: line %d differs from %s", name, n, ours)
	switch {
	case n > len(theirs):
		problem += fmt.Sprintf(": the file has no line %d", n)
	case n > len(mine):
		problem += fmt.Sprintf(": %s has no line %d", ours, n)
	}
	out := []string{problem}
	for _, l := range []struct {
		whose string
		lines [][]byte
	}{{name, theirs}, {ours, mine}} {
		if n <= len(l.lines) {
			out = append(out, fmt.Sprintf("%s line %d: %s", l.whose, n, shown(l.lines[n-1])))
		}
	}
	return out
}

// shown is a line as printed: without its LF, or said to have none; quoted
// as Go would if it is not printable ASCII; cut after maxShownLine bytes.
func shown(line []byte) string {
	end := " (no LF at its end)"
	if body, ok := bytes.CutSuffix(line, []byte{'\n'}); ok {
		line, end = body, ""
	}
	if len(line) > maxShownLine {
		line, end = line[:maxShownLine], " …"
	}
	for _, c := range line {
		if c < 0x20 || c > 0x7e {
			return fmt.Sprintf("%q", line) + end
		}
	}
	return string(line) + end
}
