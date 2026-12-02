package main

// The ballot log mode, -ballots: count the published ballot log of one vote
// scope again (spec/ballot.md) and compare the result file with the count.
// Verifying a ballot's proof is verifier/'s, the ballot log's rules and the
// count are prooflog/'s; this file reads the files and reports.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"regexp"
	"slices"
	"sort"
	"strings"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// maxResultFile is the largest result file read. A face takes under 60
// bytes and a file of the ballot log under 100 (one per 1,000 ballots).
const maxResultFile = 16 << 20

// ballotArgs are the flags of the ballot log mode.
type ballotArgs struct {
	input      string // -ballots
	month      string // -month
	result     string // -result
	ballotLog  verifier.ProofLog
	cfg        verifier.Config
	archiveDir string
	trustIndex bool
	data       string
	dataGiven  bool // -data is on the command line
	asJSON     bool
}

// comparison is the result file compared with the count.
type comparison struct {
	name        string // how the output names the result file
	compared    bool
	same        bool
	differences []string
	note        string // why nothing was compared
	problem     bool   // a result file that should be there is missing
}

func runBallots(a ballotArgs, stdout, stderr io.Writer, d deps) int {
	fail := func(format string, args ...any) int {
		fmt.Fprintf(stderr, "iamreal-verify: "+format+"\n", args...)
		return exitError
	}
	vs, err := verifier.ParseVoteMonth(a.ballotLog, a.month)
	if err != nil {
		return fail("-month: %v", err)
	}
	fmt.Fprintf(stderr, "iamreal-verify: counting the %s ballot log of %s (%s)\n", a.ballotLog, vs.Month(), vs.String)

	// The ballot log: a directory (local or at a URL) with its result.json,
	// or one file. The result file to compare is -result, or else the
	// directory's result.json.
	var data []byte
	var broken *prooflog.Broken
	cmp := comparison{name: "result file"}
	var published []byte
	isDir := a.input != "-" && isDirOrURL(a.input)
	if a.result != "" {
		if published, err = os.ReadFile(a.result); err != nil {
			return fail("-result: %v", err)
		}
	}
	if isDir {
		src, err := openSource(a.input)
		if err != nil {
			return fail("-ballots: %v", err)
		}
		fmt.Fprintf(stderr, "iamreal-verify: reading the ballot log directory at %s\n", src)
		if a.result == "" {
			cmp.name = prooflog.BallotResultFileName
			published, err = src.get(prooflog.BallotResultFileName, maxResultFile)
			switch {
			case errors.Is(err, errNotFound):
				cmp.note, cmp.problem = "missing", true
			case err != nil:
				return fail("%v", err)
			}
		}
		if data, broken, err = readBallotDir(src, resultFileNames(published)); err != nil {
			return fail("%v", err)
		}
	} else {
		if data, err = readInput(a.input); err != nil {
			return fail("%v", err)
		}
		if a.result == "" {
			cmp.note = "none given, nothing compared"
		}
	}

	// The CRL archive: the directory given, or else the one of -data.
	if a.archiveDir != "" && a.dataGiven {
		return fail("-crl-archive and -data each give the CRL archive: give one, not both")
	}
	files := crlFiles{dir: a.archiveDir}
	if a.archiveDir == "" {
		src, err := openSource(a.data)
		if err != nil {
			return fail("-data: %v", err)
		}
		fmt.Fprintf(stderr, "iamreal-verify: reading the CRL archive of the published files at %s\n", src)
		made, cleanup, err := src.sub("crl").crlArchive(a.trustIndex, stderr)
		if err != nil {
			return fail("CRL archive: %v", err)
		}
		defer cleanup()
		files = made
	}
	v, err := d.verifier(a.cfg)
	if err != nil {
		return fail("%v", err)
	}
	crls, archiveProblems, err := openCRLs(d, files, a.trustIndex, stderr)
	if err != nil {
		return fail("CRL archive: %v", err)
	}

	rep := &prooflog.BallotReport{Broken: broken}
	if broken == nil {
		if rep, err = prooflog.CheckBallotLog(data, vs, v, crls); err != nil {
			return fail("%v", err)
		}
	}
	switch {
	case rep.Broken != nil && cmp.note == "":
		cmp.note = "not compared: the ballot log is broken"
	case rep.Broken == nil && published != nil:
		cmp.compared = true
		cmp.same = bytes.Equal(published, rep.ResultFile)
		if !cmp.same {
			cmp.differences = resultDifferences(published, rep, vs, cmp.name)
		}
	}

	if a.asJSON {
		err = writeBallotsJSON(stdout, rep, vs, cmp)
	} else {
		err = writeBallotsText(stdout, rep, vs, cmp)
	}
	if err != nil {
		return fail("%v", err)
	}
	if rep.Broken != nil || archiveProblems > 0 || cmp.problem || cmp.compared && !cmp.same {
		return exitInvalid
	}
	return exitAllValid
}

// isDirOrURL reports whether -ballots names a directory or a URL rather than
// a file.
func isDirOrURL(s string) bool {
	if strings.Contains(s, "://") {
		return true
	}
	info, err := os.Stat(s)
	return err == nil && info.IsDir()
}

// readBallotDir reads the files of a published ballot log directory and
// returns them concatenated in name order (spec/ballot.md, "The published
// ballot log"). The file that follows the first b ballots is named b in 16
// digits, for b in steps of 1,000, from the first until one is missing.
// Every file holds exactly 1,000 lines but the last, which holds 1 to
// 1,000; lines are counted by LF, plus one for bytes after the last LF. A
// directory that breaks this is broken with the code `directory`. Where the
// source can list its files, a .jsonl file not read that way (after a
// missing file, or named otherwise) breaks it too. Over HTTP nothing is
// listed: there, each name in listed (the files of the result file) that was
// not read is asked for, and one that is there breaks the directory.
func readBallotDir(src source, listed []string) ([]byte, *prooflog.Broken, error) {
	broken := func(line uint64, format string, args ...any) ([]byte, *prooflog.Broken, error) {
		return nil, &prooflog.Broken{Line: int(line), Code: codeDirectory, Err: fmt.Errorf(format, args...)}, nil
	}
	var files [][]byte
	read := map[string]bool{}
	for before := uint64(0); ; before += prooflog.LinesPerFile {
		name := prooflog.ProofLogFileName(before)
		b, err := src.get(name, maxProofLogFile)
		if errors.Is(err, errNotFound) {
			break
		}
		if err != nil {
			return nil, nil, err
		}
		files = append(files, b)
		read[name] = true
	}
	var data []byte
	for i, b := range files {
		before := uint64(i) * prooflog.LinesPerFile
		name := prooflog.ProofLogFileName(before)
		lines := splitLines(b)
		switch last := i == len(files)-1; {
		case len(lines) == 0:
			return broken(before+1, "%s is empty", name)
		case !last && len(lines) != prooflog.LinesPerFile:
			return broken(before+1, "%s has %d lines, not %d", name, len(lines), prooflog.LinesPerFile)
		case last && len(lines) > prooflog.LinesPerFile:
			return broken(before+1, "%s has %d lines, more than %d", name, len(lines), prooflog.LinesPerFile)
		}
		data = append(data, b...)
	}
	names, canList, err := src.list(".")
	if err != nil {
		return nil, nil, err
	}
	if !canList {
		names = nil
		for _, n := range listed {
			if read[n] {
				continue
			}
			_, err := src.get(n, maxProofLogFile)
			switch {
			case err == nil:
				names = append(names, n)
			case !errors.Is(err, errNotFound):
				return nil, nil, err
			}
		}
	}
	sort.Strings(names)
	for _, n := range names {
		if strings.HasSuffix(n, ".jsonl") && !read[n] {
			return broken(0, "%s is not named by the number of ballots before it", n)
		}
	}
	return data, nil, nil
}

// ballotFileName is the name of a file of a published ballot log.
var ballotFileName = regexp.MustCompile(`^[0-9]{16}\.jsonl$`)

// resultFileNames returns the names of the ballot log files a result file
// lists, read loosely; only names a file of a ballot log can have.
func resultFileNames(published []byte) []string {
	var p publishedResult
	if json.Unmarshal(published, &p) != nil {
		return nil
	}
	var out []string
	for _, f := range p.Files {
		if ballotFileName.MatchString(f.Name) {
			out = append(out, f.Name)
		}
	}
	return out
}

// publishedResult is a result file read loosely, to say how it differs
// from the count. Whether it is the same is decided by comparing bytes.
type publishedResult struct {
	ScopeString *string `json:"scope_string"`
	Ballots     *uint64 `json:"ballots"`
	Cards       *uint64 `json:"cards"`
	Faces       []struct {
		Face  string `json:"face"`
		Votes uint64 `json:"votes"`
	} `json:"faces"`
	Files []struct {
		Name   string `json:"name"`
		SHA256 string `json:"sha256"`
	} `json:"files"`
}

// resultDifferences says how the published result file differs from the
// one written from the count, one line per difference.
func resultDifferences(published []byte, rep *prooflog.BallotReport, vs verifier.VoteScope, name string) []string {
	var p publishedResult
	if err := json.Unmarshal(published, &p); err != nil {
		return []string{"not a result file: " + err.Error()}
	}
	var out []string
	diff := func(what string, theirs, ours any) {
		if fmt.Sprint(theirs) != fmt.Sprint(ours) {
			out = append(out, fmt.Sprintf("%s: %v in %s, %v counted", what, theirs, name, ours))
		}
	}
	orNone := func(s *string) any {
		if s == nil {
			return "none"
		}
		return *s
	}
	orNoNumber := func(n *uint64) any {
		if n == nil {
			return "none"
		}
		return *n
	}
	diff("scope_string", orNone(p.ScopeString), vs.String)
	diff("ballots", orNoNumber(p.Ballots), len(rep.Ballots))
	diff("cards", orNoNumber(p.Cards), rep.Count.Cards)
	theirs, ours := map[string]uint64{}, map[string]uint64{}
	var faces []string
	for _, f := range p.Faces {
		if _, ok := theirs[f.Face]; !ok {
			faces = append(faces, f.Face)
		}
		theirs[f.Face] += f.Votes
	}
	for _, f := range rep.Count.Faces {
		if _, ok := theirs[f.Face]; !ok {
			faces = append(faces, f.Face)
		}
		ours[f.Face] = f.Votes
	}
	sort.Strings(faces)
	for _, f := range slices.Compact(faces) {
		diff("votes of "+f, theirs[f], ours[f])
	}
	theirFiles := map[string]string{}
	var names []string
	for _, f := range p.Files {
		theirFiles[f.Name] = f.SHA256
		names = append(names, f.Name)
	}
	ourFiles := map[string]string{}
	for _, f := range rep.Files {
		sum := sha256.Sum256(f.Data)
		ourFiles[f.Name] = hex.EncodeToString(sum[:])
		if _, ok := theirFiles[f.Name]; !ok {
			names = append(names, f.Name)
		}
	}
	sort.Strings(names)
	for _, n := range slices.Compact(names) {
		t, inTheirs := theirFiles[n]
		o, inOurs := ourFiles[n]
		switch {
		case !inOurs:
			out = append(out, fmt.Sprintf("%s: in %s, not a file of the ballot log", n, name))
		case !inTheirs:
			out = append(out, fmt.Sprintf("%s: a file of the ballot log, not in %s", n, name))
		default:
			diff("sha256 of "+n, t, o)
		}
	}
	if len(out) == 0 {
		out = append(out, "the same values, not written exactly as the template")
	}
	return out
}

func writeBallotsText(w io.Writer, rep *prooflog.BallotReport, vs verifier.VoteScope, cmp comparison) error {
	p := &printer{w: w}
	switch {
	case rep.Broken != nil && rep.Broken.Line > 0:
		p.f("ballot log: broken at line %d: %s (%v)\n", rep.Broken.Line, rep.Broken.Code, rep.Broken.Err)
	case rep.Broken != nil:
		p.f("ballot log: broken: %s (%v)\n", rep.Broken.Code, rep.Broken.Err)
	default:
		p.f("ballot log: valid\nvote scope: %s\nballots: %d\n", vs.String, len(rep.Ballots))
		if len(rep.Ballots) > 0 {
			p.f("\nballots:\n")
		}
		for i, b := range rep.Ballots {
			res := rep.Results[i]
			switch {
			case res.Valid:
				p.f("  %d %s  %s  valid\n", i+1, b.ScopedID, b.Face)
			case res.Detail != "":
				p.f("  %d %s  %s  invalid %s (%s)\n", i+1, b.ScopedID, b.Face, res.Reason, res.Detail)
			default:
				p.f("  %d %s  %s  invalid %s\n", i+1, b.ScopedID, b.Face, res.Reason)
			}
		}
		p.f("\nfaces:\n")
		for _, f := range rep.Count.Faces {
			p.f("  %s  %d\n", f.Face, f.Votes)
		}
		p.f("cards: %d\n", rep.Count.Cards)
	}
	p.f("\n")
	switch {
	case cmp.compared && cmp.same:
		p.f("%s: the same as the count\n", cmp.name)
	case cmp.compared:
		p.f("%s: differs from the count\n", cmp.name)
		for _, d := range cmp.differences {
			p.f("  %s\n", d)
		}
	default:
		p.f("%s: %s\n", cmp.name, cmp.note)
	}
	return p.err
}

// The JSON output has the shape of spec/vectors/ballot.json: "files" for a
// broken ballot log (line, code), "count" and "result_file" for a valid one,
// and the result of each ballot by its line.
type jsonBallotReport struct {
	Valid       bool                `json:"valid"`
	Line        int                 `json:"line,omitempty"`
	Code        string              `json:"code,omitempty"`
	ScopeString string              `json:"scope_string"`
	Results     *[]jsonBallotResult `json:"results,omitempty"`
	Count       *jsonBallotCount    `json:"count,omitempty"`
	ResultFile  string              `json:"result_file,omitempty"`
	Compared    *jsonComparison     `json:"compared,omitempty"`
}

type jsonBallotResult struct {
	Line     int    `json:"line"`
	ScopedID string `json:"scoped_id"`
	Face     string `json:"face"`
	Valid    bool   `json:"valid"`
	Reason   string `json:"reason,omitempty"`
}

type jsonFaceVotes struct {
	Face  string `json:"face"`
	Votes uint64 `json:"votes"`
}

type jsonBallotCount struct {
	Cards uint64          `json:"cards"`
	Faces []jsonFaceVotes `json:"faces"`
}

type jsonComparison struct {
	Name        string   `json:"name"`
	Same        bool     `json:"same"`
	Differences []string `json:"differences,omitempty"`
}

func writeBallotsJSON(w io.Writer, rep *prooflog.BallotReport, vs verifier.VoteScope, cmp comparison) error {
	out := jsonBallotReport{ScopeString: vs.String}
	if rep.Broken != nil {
		out.Line, out.Code = rep.Broken.Line, rep.Broken.Code
	} else {
		out.Valid = true
		results := []jsonBallotResult{}
		for i, b := range rep.Ballots {
			results = append(results, jsonBallotResult{i + 1, b.ScopedID, b.Face, rep.Results[i].Valid, rep.Results[i].Reason})
		}
		out.Results = &results
		out.Count = &jsonBallotCount{Cards: rep.Count.Cards, Faces: []jsonFaceVotes{}}
		for _, f := range rep.Count.Faces {
			out.Count.Faces = append(out.Count.Faces, jsonFaceVotes{f.Face, f.Votes})
		}
		out.ResultFile = string(rep.ResultFile)
	}
	if cmp.compared {
		out.Compared = &jsonComparison{cmp.name, cmp.same, cmp.differences}
	}
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		return errors.New("writing JSON: " + err.Error())
	}
	return nil
}
