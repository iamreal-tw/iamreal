package main

// Comparing the declaration summary of a date with the one written from the
// proof log (spec/declaration-summary.md, "Comparing"), with the fake
// verifier and archive of main_test.go: every record of longProofLog is a
// valid first declaration of its own card, so the summary has one line a
// record.

import (
	"bytes"
	"slices"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// summaryOf is the declaration summary of the first n records of
// longProofLog, as the server writes it.
func summaryOf(t *testing.T, n int) []byte {
	t.Helper()
	records := longProofLog()[:n]
	st, err := prooflog.Apply(records, verifier.Production, allVerify{}, everyRoot{})
	if err != nil {
		t.Fatal(err)
	}
	b, err := prooflog.DeclarationSummary(records, st.Records)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Count(b, []byte("\n")) != n {
		t.Fatalf("the summary of %d records has %d lines", n, bytes.Count(b, []byte("\n")))
	}
	return b
}

// summaryData is a data domain of the first 5 records, published on
// 2026-11-19 up to 3 and on 2026-11-20 up to 5, with the declaration
// summaries summaries (by date, or "latest" for summary/latest.jsonl).
func summaryData(summaries map[string][]byte) map[string][]byte {
	files := dataFiles(5, cardStateFingerprints)
	for date, b := range summaries {
		files["summary/"+date+".jsonl"] = b
	}
	return files
}

// lineOf returns line n of b, counting from 1, with its LF.
func lineOf(b []byte, n int) []byte {
	for ; n > 1; n-- {
		b = b[bytes.IndexByte(b, '\n')+1:]
	}
	return b[:bytes.IndexByte(b, '\n')+1]
}

func TestSummary(t *testing.T) {
	same := summaryOf(t, 5)
	code, out, errOut := runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same, "latest": same}), "-"))
	if code != exitAllValid || !strings.Contains(errOut, "iamreal-verify: summary/2026-11-20.jsonl: count 5 of fingerprints.jsonl: 5 line(s), every line is the summary of the proof log\n") ||
		!strings.Contains(errOut, "iamreal-verify: summary/latest.jsonl: count 5 of fingerprints.jsonl: 5 line(s), every line is the summary of the proof log\n") {
		t.Errorf("the same: exit %d\n%s", code, errOut)
	}
	// The standard output is that of the proof log alone.
	if _, outNone, _ := runData(t, writeDir(t, summaryData(nil), "-")); outNone != out {
		t.Errorf("the summary changed the output")
	}

	line3 := lineOf(same, 3)
	for _, c := range []struct {
		name string
		file []byte
		want string
	}{
		{
			name: "a changed switch count",
			file: bytes.Replace(same, line3, bytes.Replace(line3, []byte(`"switch_count":{"threads":0}`), []byte(`"switch_count":{"threads":1}`), 1), 1),
			want: "summary/2026-11-20.jsonl: line 3 differs from the summary of the proof log",
		},
		{
			name: "a missing switch count",
			file: bytes.Replace(same, line3, bytes.Replace(line3, []byte(`,"switch_count":{"threads":0}`), nil, 1), 1),
			want: "summary/2026-11-20.jsonl: line 3 differs from the summary of the proof log",
		},
		{
			// The last character of the username of line 3.
			name: "one character changed",
			file: bytes.Replace(same, line3, bytes.Replace(line3, []byte(`","from"`), []byte(`x","from"`), 1), 1),
			want: "summary/2026-11-20.jsonl: line 3 differs from the summary of the proof log",
		},
		{
			name: "a line left out",
			file: bytes.Replace(same, line3, nil, 1),
			want: "summary/2026-11-20.jsonl: line 3 differs from the summary of the proof log",
		},
		{
			name: "the last line left out",
			file: same[:len(same)-len(lineOf(same, 5))],
			want: "summary/2026-11-20.jsonl: line 5 differs from the summary of the proof log: the file has no line 5\n",
		},
		{
			name: "a line more",
			file: append(append([]byte(nil), same...), lineOf(same, 1)...),
			want: "summary/2026-11-20.jsonl: line 6 differs from the summary of the proof log: the summary of the proof log has no line 6\n",
		},
		{
			name: "no LF at the end",
			file: same[:len(same)-1],
			want: "summary/2026-11-20.jsonl: line 5 differs from the summary of the proof log",
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			code, _, errOut := runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": c.file, "latest": same}), "-"))
			if code != exitInvalid || !strings.Contains(errOut, c.want) || strings.Contains(errOut, "summary/2026-11-20.jsonl: count") {
				t.Errorf("exit %d\n%s", code, errOut)
			}
		})
	}
	// The line that differs is shown, both ways.
	_, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": bytes.Replace(same, line3, lineOf(same, 4), 1), "latest": same}), "-"))
	if !strings.Contains(errOut, "summary/2026-11-20.jsonl line 3: "+strings.TrimSuffix(string(lineOf(same, 4)), "\n")+"\n") ||
		!strings.Contains(errOut, "summary of the proof log line 3: "+strings.TrimSuffix(string(line3), "\n")+"\n") {
		t.Errorf("the lines are not shown\n%s", errOut)
	}
	// A last line without its LF is told from the one with it.
	_, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same[:len(same)-1], "latest": same}), "-"))
	if !strings.Contains(errOut, "summary/2026-11-20.jsonl line 5: "+strings.TrimSuffix(string(lineOf(same, 5)), "\n")+" (no LF at its end)\n") {
		t.Errorf("the LF is not told\n%s", errOut)
	}
}

// summary/latest.jsonl, which the back end writes with the bytes of the
// newest dated summary, is compared with the summary of the date whenever
// that date's summary is there: it is the one developers download. One the
// back end has not written yet, still the summary of an earlier line, is
// not a failure, as a summary not written is not.
func TestSummaryLatest(t *testing.T) {
	same, older := summaryOf(t, 5), summaryOf(t, 3)
	// latest.jsonl still the summary of the line before.
	code, _, errOut := runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same, "latest": older}), "-"))
	if code != exitAllValid || !strings.Contains(errOut, "summary/2026-11-20.jsonl: count 5 of fingerprints.jsonl: 5 line(s), every line is") ||
		!strings.Contains(errOut, "iamreal-verify: summary/latest.jsonl is the summary of 2026-11-19 (count 3 of fingerprints.jsonl), not yet of 2026-11-20: not compared\n") {
		t.Errorf("an older latest.jsonl: exit %d\n%s", code, errOut)
	}
	// latest.jsonl that is no line's summary: a wrong one.
	wrong := bytes.Replace(same, []byte(`","from"`), []byte(`x","from"`), 1)
	code, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same, "latest": wrong}), "-"))
	if code != exitInvalid || !strings.Contains(errOut, "iamreal-verify: summary/latest.jsonl: line 1 differs from the summary of the proof log\n") {
		t.Errorf("a wrong latest.jsonl: exit %d\n%s", code, errOut)
	}
	// The first 3 lines of the summary of 5 records are those of 3 records,
	// but the summary of 3 records with one line changed is no line's.
	wrongOlder := bytes.Replace(older, []byte(`","from"`), []byte(`x","from"`), 1)
	code, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same, "latest": wrongOlder}), "-"))
	if code != exitInvalid || !strings.Contains(errOut, "iamreal-verify: summary/latest.jsonl: line 1 differs from the summary of the proof log\n") {
		t.Errorf("a wrong older latest.jsonl: exit %d\n%s", code, errOut)
	}
	// No latest.jsonl beside the summary of the date: not written yet.
	code, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-20": same}), "-"))
	if code != exitAllValid || !strings.Contains(errOut, "iamreal-verify: summary/latest.jsonl is not there: not compared\n") {
		t.Errorf("no latest.jsonl: exit %d\n%s", code, errOut)
	}
	// No summary of the date: latest.jsonl is of an earlier date, which
	// nothing says; it is not read.
	files := summaryData(map[string][]byte{"latest": []byte("not read")})
	code, _, errOut = runData(t, writeDir(t, files, "-"))
	if code != exitAllValid || strings.Contains(errOut, "latest.jsonl") {
		t.Errorf("no summary of the date: exit %d\n%s", code, errOut)
	}
	// An earlier date asked for: latest.jsonl is not its summary; not read.
	code, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-19": older, "latest": []byte("not read")}), "-"), "-summary", "2026-11-19")
	if code != exitAllValid || strings.Contains(errOut, "latest.jsonl") {
		t.Errorf("an earlier date: exit %d\n%s", code, errOut)
	}
}

// The summary of an earlier date, given by -summary: that of its count.
func TestSummaryAsked(t *testing.T) {
	files := summaryData(map[string][]byte{"2026-11-19": summaryOf(t, 3), "2026-11-20": summaryOf(t, 5), "latest": summaryOf(t, 5)})
	code, _, errOut := runData(t, writeDir(t, files, "-"), "-summary", "2026-11-19")
	if code != exitAllValid || !strings.Contains(errOut, "summary/2026-11-19.jsonl: count 3 of fingerprints.jsonl: 3 line(s), every line is the summary of the proof log\n") ||
		strings.Contains(errOut, "summary/2026-11-20.jsonl") {
		t.Errorf("exit %d\n%s", code, errOut)
	}
	// The summary of 5 records as that of 3: line 4 is one the proof log
	// does not give up to the count.
	files["summary/2026-11-19.jsonl"] = summaryOf(t, 5)
	if code, _, errOut = runData(t, writeDir(t, files, "-"), "-summary", "2026-11-19"); code != exitInvalid ||
		!strings.Contains(errOut, "summary/2026-11-19.jsonl: line 4 differs from the summary of the proof log: the summary of the proof log has no line 4\n") {
		t.Errorf("beyond the count: exit %d\n%s", code, errOut)
	}
}

// When there is nothing to compare, the command says so; that is not a
// failure, unless a date was asked for and its summary is not there.
func TestSummaryNotCompared(t *testing.T) {
	// A date may have a line and no summary (spec/declaration-summary.md).
	code, _, errOut := runData(t, writeDir(t, summaryData(nil), "-"))
	if code != exitAllValid || !strings.Contains(errOut, "iamreal-verify: summary/2026-11-20.jsonl is not there: no declaration summary compared\n") {
		t.Errorf("no summary: exit %d\n%s", code, errOut)
	}
	// A date without a line in the fingerprint file: the file is not read.
	code, _, errOut = runData(t, writeDir(t, summaryData(map[string][]byte{"2026-11-18": []byte("not read")}), "-"), "-summary", "2026-11-18")
	if code != exitAllValid || !strings.Contains(errOut, "fingerprints.jsonl has no line dated 2026-11-18: summary/2026-11-18.jsonl is not compared\n") {
		t.Errorf("no line: exit %d\n%s", code, errOut)
	}
	// Two lines of the date: no one count; the file is not read.
	twoLines := fingerprints(fingerprintEntry("2026-11-19", 3), fingerprintEntry("2026-11-20", 5), fingerprintEntry("2026-11-20", 5))
	files := summaryData(map[string][]byte{"2026-11-20": []byte("not read")})
	files["proof-log/"+fingerprintsFileName] = []byte(twoLines)
	code, _, errOut = runData(t, writeDir(t, files, "-"))
	if code != exitInvalid || !strings.Contains(errOut, "fingerprints.jsonl has 2 lines dated 2026-11-20: summary/2026-11-20.jsonl is not compared\n") ||
		strings.Contains(errOut, "summary/2026-11-20.jsonl: line") {
		t.Errorf("two lines: exit %d\n%s", code, errOut)
	}
	// The re-verifier is behind the line: the line says 7, the proof log has 5.
	fps := fingerprints(fingerprintEntry("2026-11-19", 3), fingerprintEntry("2026-11-20", 7))
	files = summaryData(map[string][]byte{"2026-11-20": []byte("not read")})
	files["proof-log/"+fingerprintsFileName] = []byte(fps)
	files["proof-log/"+prooflog.CardStateName(date(t, "2026-11-20"))] = longCardStates(7)
	_, _, errOut = runData(t, writeDir(t, files, "-"))
	if !strings.Contains(errOut, "summary/2026-11-20.jsonl: count 7 of fingerprints.jsonl, 5 record(s) re-verified: not compared yet\n") ||
		strings.Contains(errOut, "summary/2026-11-20.jsonl: line") {
		t.Errorf("behind the line:\n%s", errOut)
	}
}

func TestSummaryOptionErrors(t *testing.T) {
	dir := writeDir(t, summaryData(nil), "-")
	// A date asked for whose summary is not there: the check cannot be made.
	if code, _, errOut := runData(t, dir, "-summary", "2026-11-19"); code != exitError || !strings.Contains(errOut, "summary/2026-11-19.jsonl is not there") {
		t.Errorf("asked, not there: exit %d\n%s", code, errOut)
	}
	if code, _, errOut := runData(t, dir, "-summary", "2026-11-31"); code != exitError || !strings.Contains(errOut, "-summary") {
		t.Errorf("not a date: exit %d\n%s", code, errOut)
	}
	// The summary is beside the log directory, not in it: only -data has it.
	logDir := writeDir(t, cardStateFiles(t, map[string][]byte{"2026-11-20": prooflog.CardStateFile(cardRows(t, 5))}), cardStateFingerprints)
	if code, _, errOut := runDir(t, logDir, "-summary", "2026-11-20"); code != exitError || !strings.Contains(errOut, "-summary") {
		t.Errorf("log directory: exit %d\n%s", code, errOut)
	}
	// Without -summary, a log directory has no summary to compare.
	if code, _, errOut := runDir(t, logDir); code != exitAllValid || strings.Contains(errOut, "summary/") {
		t.Errorf("log directory, no -summary: exit %d\n%s", code, errOut)
	}
}

// From a URL: the summary of the date is asked for by its name.
func TestSummaryURL(t *testing.T) {
	srv := serveData(t, summaryData(map[string][]byte{"2026-11-20": summaryOf(t, 5), "latest": summaryOf(t, 5)}))
	code, _, errOut := runData(t, srv.URL)
	if code != exitAllValid || strings.Count(errOut, "every line is the summary of the proof log\n") != 2 {
		t.Errorf("exit %d\n%s", code, errOut)
	}
	if paths := srv.paths(); !slices.Contains(paths, "GET summary/2026-11-20.jsonl") || !slices.Contains(paths, "GET summary/latest.jsonl") {
		t.Errorf("asked for %q", srv.paths())
	}
}

func date(t *testing.T, s string) verifier.Date {
	t.Helper()
	d, err := verifier.ParseDate(s)
	if err != nil {
		t.Fatal(err)
	}
	return d
}
