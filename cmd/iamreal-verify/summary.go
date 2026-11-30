package main

// The declaration summary (spec/declaration-summary.md): a file the back end
// computes from the proof log and publishes once a day on the data domain,
// beside the log directory, as summary/<date>.jsonl, the newest also as
// summary/latest.jsonl (worker/README.md). The command writes the summary
// of the first count records itself and compares the file of one date with
// it, line by line.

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

// maxSummary is the largest declaration summary the command reads. A row of
// a card with one span on Threads is at most 222 bytes (a username of 30
// characters), and each span more adds at most 84: 4 GiB holds more than
// 19 million rows of one span, 6.6 million of six.
const maxSummary = 4 << 30

// maxShownLine is how much of a line that differs is printed.
const maxShownLine = 1000

func summaryName(d verifier.Date) string { return summaryDir + "/" + d.String() + ".jsonl" }

// checkSummary compares the declaration summary of a date, read from src
// (the top of the published files), with the one written from records, the
// records of a valid proof log, and rep, their re-verification. The date is
// asked, or else that of the fingerprint file's last line, from p. It
// returns the problems, one line each for people: the first line that
// differs, and the two lines; and one line that says what was compared, or
// why nothing was. Nothing to compare is not a problem: no date, not
// exactly one line of that date, fewer records re-verified than the line's
// count, or no summary of the date, which the back end may not have written
// (spec/declaration-summary.md, "The summary of a date"). An error means the
// check could not be made, including a summary of an asked date that is not
// there, which may be a date whose summary is no longer kept.
func checkSummary(src source, p *publishedProofLog, records []*verifier.Record, rep *prooflog.Report, asked *verifier.Date) (problems []string, summary string, err error) {
	var lines []fingerprintLine
	if p.fingerprints != nil {
		lines = readableFingerprintLines(p.fingerprints.data)
	}
	var date verifier.Date
	switch {
	case asked != nil:
		date = *asked
	case len(lines) == 0:
		return nil, fingerprintsFileName + " has no line: no declaration summary compared", nil
	default:
		date = lines[len(lines)-1].Date
	}
	name := summaryName(date)
	var dated []fingerprintLine
	for _, fl := range lines {
		if fl.Date == date {
			dated = append(dated, fl)
		}
	}
	switch len(dated) {
	case 0:
		return nil, fmt.Sprintf("%s has no line dated %s: %s is not compared", fingerprintsFileName, date, name), nil
	case 1:
	default:
		// The fingerprint file is broken, and its check reports it.
		return nil, fmt.Sprintf("%s has %d lines dated %s: %s is not compared", fingerprintsFileName, len(dated), date, name), nil
	}
	count := dated[0].Count
	if count > uint64(rep.Records) {
		return nil, fmt.Sprintf("%s: count %d of %s, %d record(s) re-verified: not compared yet", name, count, fingerprintsFileName, rep.Records), nil
	}
	data, err := src.get(name, maxSummary)
	switch {
	case errors.Is(err, errNotFound) && asked == nil:
		return nil, name + " is not there: no declaration summary compared", nil
	case errors.Is(err, errNotFound):
		return nil, "", fmt.Errorf("%s is not there", name)
	case err != nil:
		return nil, "", err
	}
	computed, err := prooflog.DeclarationSummary(records[:count], rep.State.Records[:count])
	if err != nil {
		return nil, "", fmt.Errorf("the declaration summary of the proof log: %w", err)
	}
	const ours = "the summary of the proof log"
	n := prooflog.CompareSummary(data, computed)
	if n == 0 {
		return nil, fmt.Sprintf("%s: count %d of %s: %d line(s), every line is %s", name, count, fingerprintsFileName, bytes.Count(computed, []byte{'\n'}), ours), nil
	}
	fileLine, oursLine := nthLine(data, n), nthLine(computed, n)
	problem := fmt.Sprintf("%s: line %d differs from %s", name, n, ours)
	switch {
	case fileLine == nil:
		problem += fmt.Sprintf(": the file has no line %d", n)
	case oursLine == nil:
		problem += fmt.Sprintf(": %s has no line %d", ours, n)
	}
	problems = append(problems, problem)
	for _, l := range []struct {
		whose string
		line  []byte
	}{{name, fileLine}, {ours, oursLine}} {
		if l.line != nil {
			problems = append(problems, fmt.Sprintf("%s line %d: %s", l.whose, n, shown(l.line)))
		}
	}
	return problems, "", nil
}

// nthLine returns line n of b, counting from 1, without its LF, as
// prooflog.CompareSummary counts lines; nil if b has no line n.
func nthLine(b []byte, n int) []byte {
	for i := 1; len(b) > 0; i++ {
		line, rest, _ := bytes.Cut(b, []byte{'\n'})
		if i == n {
			return line
		}
		b = rest
	}
	return nil
}

// shown is a line as printed: quoted as Go would if it is not printable
// ASCII, and cut after maxShownLine bytes.
func shown(line []byte) string {
	cut := ""
	if len(line) > maxShownLine {
		line, cut = line[:maxShownLine], " …"
	}
	for _, c := range line {
		if c < 0x20 || c > 0x7e {
			return fmt.Sprintf("%q", line) + cut
		}
	}
	return string(line) + cut
}
