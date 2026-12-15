package main

// The published proof log (spec/record.md, "The published proof log"): a proof log
// directory, cut every 100 lines, its record hash lists and its
// fingerprint file. A re-verifier checks the proof log up to the count of the
// fingerprint file's last line; records after it are not published yet.

import (
	"bytes"
	"errors"
	"fmt"
	"regexp"
	"strconv"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	fingerprintsFileName = "fingerprints.jsonl"
	// codeDirectory is the code of a log directory that breaks the
	// rules of the directory itself (spec/record.md, "The published
	// proof log").
	codeDirectory = "directory"
)

// fingerprintFile is the fingerprint file as read.
type fingerprintFile struct{ data []byte }

// publishedProofLog is a log directory as read by readPublished.
type publishedProofLog struct {
	rawHistory []byte
	history    *prooflog.Redactions
	pending    int
	// data is the log file: the log files concatenated in name
	// order, without the records after the published count.
	data []byte
	// broken is where the directory breaks the rules of the cut, if it
	// does; data is then nil.
	broken *prooflog.Broken
	// fingerprints is the fingerprint file; nil if there is none.
	fingerprints *fingerprintFile
	// published is how many records the fingerprint file says are
	// published (publishedCount); nil if it does not say.
	published *uint64
	// files is the number of log files read.
	files int
}

// withoutCount is what readPublished does when the fingerprint file does
// not say how many records are published.
type withoutCount int

const (
	// noneWithoutCount: none is published; no log file is read. For
	// the published files at -data: a server may answer any path.
	noneWithoutCount withoutCount = iota
	// everyFileWithoutCount: every log file there is, from the first
	// until one is missing. For a log directory given as the proof log.
	everyFileWithoutCount
)

// readPublished reads the log directory at src. The fingerprint file
// says how many records are published (its last line's count,
// publishedCount), and so which log files there are: the file that
// follows the first b records is named b in 16 digits, for every b below
// the count in steps of 100. Nothing is listed, so src can be a URL.
// Without a count (no fingerprint file, or no line of it as the spec
// writes it) it does as without says; checkFingerprints reports why.
//
// The cut: every file holds exactly 100 lines but the last, which holds
// 1 to 100; there is no empty file; with a count, every file below it is
// there. Lines are counted by LF, plus one for bytes after the last LF; a
// file whose lines are not well formed is then found by the checks of the
// log file. A last file with fewer records than the count is not a
// break of the cut: checkFingerprints reports the count.
func readPublished(src source, without withoutCount) (*publishedProofLog, error) {
	p := &publishedProofLog{}
	fp, err := src.get(fingerprintsFileName, maxFingerprintFile)
	switch {
	case errors.Is(err, errNotFound):
	case err != nil:
		return nil, err
	default:
		p.fingerprints = &fingerprintFile{fp}
		p.published = publishedCount(fp)
	}
	rawHistory, err := src.get(redactionsFile, maxRedactionHistory)
	if err != nil && !errors.Is(err, errNotFound) {
		return nil, err
	}
	p.rawHistory = rawHistory
	p.history, err = prooflog.ReadRedactions(rawHistory)
	failHistory := func(line int) (*publishedProofLog, error) {
		p.broken = &prooflog.Broken{Line: line, Code: prooflog.CodeRedactions, Err: errors.New("redaction history does not match the publication")}
		return p, nil
	}
	if err != nil {
		return failHistory(1)
	}
	var fixed uint64
	if p.fingerprints != nil {
		for i, fl := range readableFingerprintLines(fp) {
			if fl.Redactions < fixed {
				return failHistory(i + 1)
			}
			p.pending, err = p.history.Publication(fl.Count, fl.Redactions, fl.RedactionsHash)
			if err != nil {
				return failHistory(i + 1)
			}
			fixed = fl.Redactions
		}
	}
	if p.published == nil {
		p.pending, _ = p.history.Publication(0, 0, emptyRedactionsHash)
	}
	if p.published == nil && without == noneWithoutCount {
		return p, nil
	}
	broken := func(line uint64, format string, args ...any) (*publishedProofLog, error) {
		p.data, p.broken = nil, &prooflog.Broken{Line: int(line), Code: codeDirectory, Err: fmt.Errorf(format, args...)}
		return p, nil
	}
	// The files there are, from the first until one is missing. With a
	// count, a file below it that is missing breaks the directory where
	// it should start, unless a file before it already did.
	var files [][]byte
	missing := false
	for before := uint64(0); p.published == nil || before < *p.published; before += prooflog.LinesPerFile {
		b, err := src.get(prooflog.ProofLogFileName(before), maxProofLogFile)
		if errors.Is(err, errNotFound) {
			missing = p.published != nil
			break
		}
		if err != nil {
			return nil, err
		}
		files = append(files, b)
	}
	p.files = len(files)
	for i, b := range files {
		before := uint64(i) * prooflog.LinesPerFile
		name := prooflog.ProofLogFileName(before)
		lines := splitLines(b)
		switch last := i == len(files)-1 && !missing; {
		case len(lines) == 0:
			return broken(before+1, "%s is empty", name)
		case !last && len(lines) != prooflog.LinesPerFile:
			return broken(before+1, "%s has %d lines, not %d", name, len(lines), prooflog.LinesPerFile)
		case last && len(lines) > prooflog.LinesPerFile:
			return broken(before+1, "%s has %d lines, more than %d", name, len(lines), prooflog.LinesPerFile)
		}
		if p.published != nil && before+uint64(len(lines)) > *p.published {
			// The file that holds the last published record: its lines up to it.
			lines = lines[:*p.published-before]
		}
		for _, l := range lines {
			p.data = append(p.data, l...)
		}
	}
	if missing {
		before := uint64(len(files)) * prooflog.LinesPerFile
		return broken(before+1, "%s, the file that starts at line %d, is missing", prooflog.ProofLogFileName(before), before+1)
	}
	return p, nil
}

// splitLines splits data into its lines, each with its LF; the bytes after
// the last LF, if any, are a line too.
func splitLines(data []byte) [][]byte {
	var lines [][]byte
	for len(data) > 0 {
		end := bytes.IndexByte(data, '\n') + 1
		if end == 0 {
			end = len(data)
		}
		lines = append(lines, data[:end])
		data = data[end:]
	}
	return lines
}

// publishedCount returns how many records a fingerprint file says are
// published: the largest count of its lines that are as the spec writes
// them; nil if none is. In a fingerprint file without problems that is the
// count of its last line. In one with problems, every line that can be
// read is then checked against the records it names, and each problem is
// reported on its own line: a count that decreases on line 2, not a count
// beyond the proof log on line 1.
func publishedCount(fp []byte) *uint64 {
	var count *uint64
	for _, fl := range readableFingerprintLines(fp) {
		if count == nil || fl.Count > *count {
			count = &fl.Count
		}
	}
	return count
}

// lineOfDate gives the line of the fingerprint file of p that a daily file
// of a date (a card state file, a declaration summary) is compared at: the
// date asked, or else that of the last line, and the count of the one line
// of that date. When there is nothing to compare it gives instead a note
// saying why: the fingerprint file has no line (the note ends with
// nothing), or it has not exactly one line of the date (the note names the
// file with name). Two lines of
// a date make the fingerprint file broken, which its own check reports: no
// one count says which records the file covers.
func lineOfDate(p *publishedProofLog, asked *verifier.Date, name func(verifier.Date) string, nothing string) (date verifier.Date, count uint64, note string) {
	var lines []fingerprintLine
	if p.fingerprints != nil {
		lines = readableFingerprintLines(p.fingerprints.data)
	}
	switch {
	case asked != nil:
		date = *asked
	case len(lines) == 0:
		return date, 0, fingerprintsFileName + " has no line: " + nothing
	default:
		date = lines[len(lines)-1].Date
	}
	var dated []fingerprintLine
	for _, fl := range lines {
		if fl.Date == date {
			dated = append(dated, fl)
		}
	}
	switch len(dated) {
	case 0:
		return date, 0, fmt.Sprintf("%s has no line dated %s: %s is not compared", fingerprintsFileName, date, name(date))
	case 1:
		return date, dated[0].Count, ""
	default:
		return date, 0, fmt.Sprintf("%s has %d lines dated %s: %s is not compared", fingerprintsFileName, len(dated), date, name(date))
	}
}

// readableFingerprintLines returns the lines of a fingerprint file that are
// as the spec writes them, in order; the others are left out.
func readableFingerprintLines(fp []byte) []fingerprintLine {
	var out []fingerprintLine
	for _, l := range splitLines(fp) {
		if fl, err := parseFingerprintLine(l); err == nil {
			out = append(out, fl)
		}
	}
	return out
}

// checkHashLists checks the record hash list of every log file read
// against the proof log's records: it is in prooflog.HashListDir with the bytes
// written from the records. When the fingerprint file says how many
// records are published, the list of the last file is checked only up to
// that count: the file and its list keep growing during the day, and may
// have grown between the two downloads. Where src can list a directory, a
// list without a log file is a problem too. It returns every problem,
// one per list, in name order, and the number of lists checked.
func checkHashLists(src source, p *publishedProofLog, records []*verifier.Record) ([]string, int, error) {
	var problems []string
	parts := prooflog.DirectoryFiles(records)
	for i, part := range parts {
		want := part.HashList
		got, err := src.get(want.Name, maxHashList)
		switch {
		case errors.Is(err, errNotFound):
			problems = append(problems, want.Name+" is missing")
			continue
		case err != nil:
			return nil, 0, err
		}
		ok := bytes.Equal(got, want.Data)
		if p.published != nil && i == len(parts)-1 {
			ok = bytes.HasPrefix(got, want.Data)
		}
		if !ok {
			problems = append(problems, want.Name+" is not the record hash list of the proof log")
		}
	}
	orphans, err := listsWithoutProofLogFile(src)
	if err != nil {
		return nil, 0, err
	}
	return append(problems, orphans...), len(parts), nil
}

// hashListPattern matches the names of the record hash lists.
var hashListPattern = regexp.MustCompile(`^([0-9]{16})\.txt$`)

// listsWithoutProofLogFile returns a problem for each record hash list whose
// log file is not in the directory, if src can list it. A list after
// the published count whose log file is there (a full file not
// published yet) is not one.
func listsWithoutProofLogFile(src source) ([]string, error) {
	lists, ok, err := src.list(prooflog.HashListDir)
	if !ok || err != nil {
		return nil, err
	}
	files, _, err := src.list(".")
	if err != nil {
		return nil, err
	}
	have := map[string]bool{}
	for _, f := range files {
		have[f] = true
	}
	var problems []string
	for _, l := range lists {
		if m := hashListPattern.FindStringSubmatch(l); m != nil && !have[m[1]+".jsonl"] {
			problems = append(problems, prooflog.HashListDir+"/"+l+" has no log file")
		}
	}
	return problems, nil
}

// fingerprintLine is one line of the fingerprint file.
type fingerprintLine struct {
	Redactions     uint64
	RedactionsHash string
	Date           verifier.Date
	Count          uint64
	Fingerprint    string
}

const emptyRedactionsHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
const redactionsFile = "redactions.jsonl"

const emptyRedactionsFields = `,"redactions":0,"redactions_hash":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"`

func (fl fingerprintLine) line() []byte {
	return fmt.Appendf(nil, `{"date":"%s","count":%d,"fingerprint":"%s","redactions":%d,"redactions_hash":"%s"}`+"\n", fl.Date, fl.Count, fl.Fingerprint, fl.Redactions, fl.RedactionsHash)
}

var fingerprintLinePattern = regexp.MustCompile(`^\{"date":"([0-9-]{10})","count":([0-9]{1,16}),"fingerprint":"([0-9a-f]{64})","redactions":([0-9]{1,16}),"redactions_hash":"([0-9a-f]{64})"\}\n$`)

// checkFingerprints checks the fingerprint file of a log directory
// against the proof log's records: every line is the template filled in (one
// spelling), dates increase, counts do not decrease, and each line's
// fingerprint is the proof log fingerprint of the first count records. It
// returns every problem, one per line at most, in order. A missing
// fingerprint file is one problem.
func checkFingerprints(p *publishedProofLog, records []*verifier.Record) []string {
	if p.fingerprints == nil {
		return []string{fingerprintsFileName + " is missing"}
	}
	fingerprints := make([]string, 0, len(records)+1)
	fingerprints = append(fingerprints, prooflog.EmptyFingerprint)
	for _, r := range records {
		fingerprints = append(fingerprints, prooflog.NextFingerprint(fingerprints[len(fingerprints)-1], r.Hash()))
	}
	var problems []string
	var prev *fingerprintLine
	for i, raw := range splitLines(p.fingerprints.data) {
		fl, err := parseFingerprintLine(raw)
		if err == nil {
			err = fl.check(prev, fingerprints)
		}
		if err != nil {
			problems = append(problems, fmt.Sprintf("%s line %d: %v", fingerprintsFileName, i+1, err))
			continue
		}
		prev = &fl
	}
	return problems
}

// parseFingerprintLine reads a line of the fingerprint file, including its
// LF, in its one spelling.
func parseFingerprintLine(raw []byte) (fingerprintLine, error) {
	m := fingerprintLinePattern.FindSubmatch(raw)
	if m == nil {
		return fingerprintLine{}, errors.New("not the template of the spec")
	}
	d, err := verifier.ParseDate(string(m[1]))
	if err != nil {
		return fingerprintLine{}, fmt.Errorf("date: %v", err)
	}
	// The count is the seq of the last record, so it has the range of a seq.
	count, err := strconv.ParseUint(string(m[2]), 10, 64)
	if err != nil || count > verifier.MaxSeq {
		return fingerprintLine{}, errors.New("count outside its range")
	}
	fixed, err := strconv.ParseUint(string(m[4]), 10, 64)
	if err != nil || fixed > verifier.MaxSeq {
		return fingerprintLine{}, errors.New("redactions count outside its range")
	}
	fl := fingerprintLine{Date: d, Count: count, Fingerprint: string(m[3]), Redactions: fixed, RedactionsHash: string(m[5])}
	if !bytes.Equal(fl.line(), raw) {
		return fingerprintLine{}, errors.New("not in its one spelling")
	}
	return fl, nil
}

// check checks fl against the line before it (nil for the first) and the
// proof log fingerprints of the proof log: fingerprints[c] is that of the first c
// records.
func (fl fingerprintLine) check(prev *fingerprintLine, fingerprints []string) error {
	if prev != nil && fl.Date <= prev.Date {
		return fmt.Errorf("date %s is not after %s", fl.Date, prev.Date)
	}
	if prev != nil && fl.Count < prev.Count {
		return fmt.Errorf("count %d is less than %d", fl.Count, prev.Count)
	}
	if fl.Count >= uint64(len(fingerprints)) {
		return fmt.Errorf("count %d, but the proof log has %d records", fl.Count, len(fingerprints)-1)
	}
	if want := fingerprints[fl.Count]; fl.Fingerprint != want {
		return fmt.Errorf("fingerprint %s is not the proof log fingerprint of the first %d records, %s", fl.Fingerprint, fl.Count, want)
	}
	return nil
}
