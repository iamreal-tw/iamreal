package main

// The like log mode, -likes: count the published like logs again
// (spec/like.md) and compare the like counts file with the count. Verifying
// a like's proof is verifier/'s, the like log's rules and the count are
// prooflog/'s; this file reads the files and reports.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"sort"
	"strings"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// maxCountsFile is the largest like counts file read. A face takes under
// 250 bytes, plus under 100 for each file of its like log (one per 1,000
// likes).
const maxCountsFile = 16 << 20

// likeArgs are the flags of the like log mode.
type likeArgs struct {
	input      string // -likes
	face       string // -face
	date       string // -date
	counts     string // -like-counts
	likeLog    verifier.ProofLog
	cfg        verifier.Config
	archiveDir string
	trustIndex bool
	data       string
	dataGiven  bool // -data is on the command line
	asJSON     bool
}

// comparison is the like counts file compared with the count.
type comparison struct {
	name        string // how the output names the like counts file
	compared    bool
	same        bool
	differences []string
	note        string // why nothing was compared
	problem     bool   // a like counts file that should be there is missing
}

// faceReport is the count of the like log of one face.
type faceReport struct {
	scope verifier.LikeScope
	rep   *prooflog.LikeReport
}

func runLikes(a likeArgs, stdout, stderr io.Writer, d deps) int {
	fail := func(format string, args ...any) int {
		fmt.Fprintf(stderr, "iamreal-verify: "+format+"\n", args...)
		return exitError
	}
	var only *verifier.LikeScope // -face
	if a.face != "" {
		ls, err := verifier.NewLikeScope(a.likeLog, a.face)
		if err != nil {
			return fail("-face: %v", err)
		}
		only = &ls
	}
	src, err := openSource(a.input)
	if err != nil {
		return fail("-likes: %v", err)
	}
	fmt.Fprintf(stderr, "iamreal-verify: reading the %s like logs at %s\n", a.likeLog, src)

	// The like counts file to compare: -like-counts, or else the one
	// beside the like logs.
	cmp := comparison{name: prooflog.LikeCountsFileName}
	var published []byte
	if a.counts != "" {
		cmp.name = "like counts file"
		if published, err = os.ReadFile(a.counts); err != nil {
			return fail("-like-counts: %v", err)
		}
	} else {
		published, err = src.get(prooflog.LikeCountsFileName, maxCountsFile)
		switch {
		case errors.Is(err, errNotFound):
			cmp.note, cmp.problem = "missing", true
		case err != nil:
			return fail("%v", err)
		}
	}
	var listed *publishedCounts // the like counts file read loosely
	if published != nil {
		var p publishedCounts
		if json.Unmarshal(published, &p) == nil {
			listed = &p
		}
	}

	// The date of the count: -date, or else the like counts file's.
	var day verifier.Date
	switch {
	case a.date != "":
		if day, err = verifier.ParseDate(a.date); err != nil {
			return fail("-date: %v", err)
		}
	case listed != nil && listed.Date != nil:
		if day, err = verifier.ParseDate(*listed.Date); err != nil {
			return fail("the date of %s, %q: %v; give -date", cmp.name, *listed.Date, err)
		}
	default:
		return fail("no date to count on: give -date, or like logs with a like counts file %s", prooflog.LikeCountsFileName)
	}

	// The like logs to count: the one of -face, or else every directory
	// of a face and every face of the like counts file.
	var scopes []verifier.LikeScope
	if only != nil {
		scopes = []verifier.LikeScope{*only}
	} else {
		faces, err := faceDirectories(src, stderr)
		if err != nil {
			return fail("%v", err)
		}
		if listed != nil {
			for _, f := range listed.Faces {
				if ls, err := verifier.ParseLikeScope(a.likeLog, f.ScopeString); err == nil {
					faces = append(faces, ls.Face)
				}
			}
		}
		sort.Strings(faces)
		for _, f := range slices.Compact(faces) {
			ls, _ := verifier.NewLikeScope(a.likeLog, f)
			scopes = append(scopes, ls)
		}
		sort.Slice(scopes, func(i, j int) bool { return scopes[i].String < scopes[j].String })
	}

	// The CRL archive: the directory given, or else the one of -data.
	if a.archiveDir != "" && a.dataGiven {
		return fail("-crl-archive and -data each give the CRL archive: give one, not both")
	}
	files := crlFiles{dir: a.archiveDir}
	if a.archiveDir == "" {
		dataSrc, err := openSource(a.data)
		if err != nil {
			return fail("-data: %v", err)
		}
		fmt.Fprintf(stderr, "iamreal-verify: reading the CRL archive of the published files at %s\n", dataSrc)
		made, cleanup, err := dataSrc.sub("crl").crlArchive(a.trustIndex, stderr)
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

	var reports []faceReport
	anyBroken := false
	for _, ls := range scopes {
		data, broken, err := readLikeDir(src.sub(ls.Face), listed.fileNames(ls.String))
		if err != nil {
			return fail("%s: %v", ls.Face, err)
		}
		rep := &prooflog.LikeReport{Broken: broken}
		if broken == nil {
			if rep, err = prooflog.CheckLikeLog(data, ls, day, v, crls); err != nil {
				return fail("%s: %v", ls.Face, err)
			}
		}
		anyBroken = anyBroken || rep.Broken != nil
		reports = append(reports, faceReport{ls, rep})
	}

	var ours []byte // the like counts file written from the count, without -face
	switch {
	case anyBroken && cmp.note == "":
		cmp.note = "not compared: a like log is broken"
	case !anyBroken && published != nil:
		cmp.compared = true
		var counted []prooflog.FaceCount
		for _, r := range reports {
			counted = append(counted, r.rep.Face(r.scope))
		}
		if only == nil {
			ours = prooflog.LikeCountsFile(day, counted)
			cmp.same = bytes.Equal(published, ours)
		} else {
			cmp.same = hasEntry(published, day, counted[0])
		}
		if !cmp.same {
			cmp.differences = countsDifferences(published, day, counted, only, cmp.name)
		}
	}

	if a.asJSON {
		err = writeLikesJSON(stdout, day, reports, ours, cmp)
	} else {
		err = writeLikesText(stdout, day, reports, cmp)
	}
	if err != nil {
		return fail("%v", err)
	}
	if anyBroken || archiveProblems > 0 || cmp.problem || cmp.compared && !cmp.same {
		return exitInvalid
	}
	return exitAllValid
}

// faceDirectories returns the face IDs that name a directory of src, where
// src can list them. Over HTTP nothing is listed: the faces are those of
// the like counts file.
func faceDirectories(src source, stderr io.Writer) ([]string, error) {
	dir, ok := src.(dirSource)
	if !ok {
		return nil, nil
	}
	entries, err := os.ReadDir(string(dir))
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		switch {
		case !e.IsDir():
		case verifier.ValidFace(e.Name()):
			out = append(out, e.Name())
		default:
			fmt.Fprintf(stderr, "iamreal-verify: %s is not a face ID: not read as a like log\n", e.Name())
		}
	}
	return out, nil
}

// readLikeDir reads the files of the directory of one published like log
// and returns the like log (spec/like.md, "The published like logs"). The
// file that follows the first n likes is named n in 16 digits, for n in
// steps of 1,000, from the first until one is missing; where the source
// can list its files, every other .jsonl file is read too, and over HTTP
// every name in listed (the files of the like counts file) that was not
// read is asked for. prooflog.JoinLikeLogFiles checks the files found. A
// directory without any is a like log with no likes.
func readLikeDir(src source, listed []string) ([]byte, *prooflog.Broken, error) {
	var files []prooflog.File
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
		files = append(files, prooflog.File{Name: name, Data: b})
		read[name] = true
	}
	names, canList, err := src.list(".")
	if err != nil {
		return nil, nil, err
	}
	if !canList {
		names = listed
	}
	sort.Strings(names)
	for _, n := range names {
		if !strings.HasSuffix(n, ".jsonl") || read[n] {
			continue
		}
		b, err := src.get(n, maxProofLogFile)
		switch {
		case err == nil:
			files = append(files, prooflog.File{Name: n, Data: b})
			read[n] = true
		case !errors.Is(err, errNotFound):
			return nil, nil, err
		}
	}
	if len(files) == 0 {
		return nil, nil, nil
	}
	data, broken := prooflog.JoinLikeLogFiles(files)
	return data, broken, nil
}

// hasEntry reports whether published is a like counts file of date d whose
// entry for the like log of f is the one written from f, or that lists no
// entry for it if f has no likes. The file has one spelling, so an entry
// is its bytes.
func hasEntry(published []byte, d verifier.Date, f prooflog.FaceCount) bool {
	if !bytes.HasPrefix(published, prooflog.LikeCountsFilePrefix(d)) || !bytes.HasSuffix(published, []byte("]}\n")) {
		return false
	}
	if f.Likes == 0 {
		return !bytes.Contains(published, []byte(`{"scope_string":"`+f.Scope.String+`"`))
	}
	entry := prooflog.LikeCountsEntry(f)
	return bytes.Contains(published, append(append([]byte{}, entry...), ',')) ||
		bytes.Contains(published, append(append([]byte{}, entry...), ']'))
}

// publishedCounts is a like counts file read loosely, to find its date and
// its files and to say how it differs from the count. Whether it is the
// same is decided by comparing bytes.
type publishedCounts struct {
	Date  *string `json:"date"`
	Days  *int64  `json:"days"`
	Faces []struct {
		ScopeString string  `json:"scope_string"`
		Likes       *uint64 `json:"likes"`
		Cards       *uint64 `json:"cards"`
		Recent      *uint64 `json:"recent"`
		Files       []struct {
			Name   string `json:"name"`
			SHA256 string `json:"sha256"`
		} `json:"files"`
	} `json:"faces"`
}

// fileNames returns the names of the files that p lists for the like log
// of scope string s; none for a nil p.
func (p *publishedCounts) fileNames(s string) []string {
	if p == nil {
		return nil
	}
	var out []string
	for _, f := range p.Faces {
		if f.ScopeString != s {
			continue
		}
		for _, file := range f.Files {
			out = append(out, file.Name)
		}
	}
	return out
}

// countsDifferences says how the published like counts file differs from
// the count on date d, one line per difference: for every like log, or for
// the like log of only.
func countsDifferences(published []byte, d verifier.Date, counted []prooflog.FaceCount, only *verifier.LikeScope, name string) []string {
	var p publishedCounts
	if err := json.Unmarshal(published, &p); err != nil {
		return []string{"not a like counts file: " + err.Error()}
	}
	var out []string
	diff := func(what string, theirs, ours any) {
		if fmt.Sprint(theirs) != fmt.Sprint(ours) {
			out = append(out, fmt.Sprintf("%s: %v in %s, %v counted", what, theirs, name, ours))
		}
	}
	orNone := func(v any) any {
		switch v := v.(type) {
		case *string:
			if v != nil {
				return *v
			}
		case *int64:
			if v != nil {
				return *v
			}
		case *uint64:
			if v != nil {
				return *v
			}
		}
		return "none"
	}
	diff("date", orNone(p.Date), d.String())
	diff("days", orNone(p.Days), prooflog.RecentDays)

	label := func(s string) string { // a face ID where the scope string gives one
		if i, j := strings.Index(s, ":like-"), strings.LastIndexByte(s, ':'); i >= 0 && j > i+6 {
			return s[i+6 : j]
		}
		return s
	}
	ours := map[string]prooflog.FaceCount{}
	var scopes []string
	for _, f := range counted {
		if f.Likes > 0 {
			ours[f.Scope.String] = f
			scopes = append(scopes, f.Scope.String)
		}
	}
	theirs := map[int]bool{}
	for i, f := range p.Faces {
		if only == nil || f.ScopeString == only.String {
			theirs[i] = true
			scopes = append(scopes, f.ScopeString)
		}
	}
	sort.Strings(scopes)
	for _, s := range slices.Compact(scopes) {
		o, inOurs := ours[s]
		var entries []int
		for i := range p.Faces {
			if theirs[i] && p.Faces[i].ScopeString == s {
				entries = append(entries, i)
			}
		}
		face := label(s)
		switch {
		case len(entries) == 0:
			out = append(out, fmt.Sprintf("%s: a like log with likes, not in %s", face, name))
			continue
		case len(entries) > 1:
			out = append(out, fmt.Sprintf("%s: %d times in %s", face, len(entries), name))
			continue
		case !inOurs:
			out = append(out, fmt.Sprintf("%s: in %s, no like log with likes", face, name))
			continue
		}
		t := p.Faces[entries[0]]
		diff(face+": likes", orNone(t.Likes), o.Likes)
		diff(face+": cards", orNone(t.Cards), o.Count.Cards)
		diff(face+": recent", orNone(t.Recent), o.Count.Recent)
		theirFiles := map[string]string{}
		var names []string
		for _, f := range t.Files {
			theirFiles[f.Name] = f.SHA256
			names = append(names, f.Name)
		}
		ourFiles := map[string]string{}
		for _, f := range o.Files {
			sum := sha256.Sum256(f.Data)
			ourFiles[f.Name] = hex.EncodeToString(sum[:])
			names = append(names, f.Name)
		}
		sort.Strings(names)
		for _, n := range slices.Compact(names) {
			th, inTheirs := theirFiles[n]
			ou, inOurs := ourFiles[n]
			switch {
			case !inOurs:
				out = append(out, fmt.Sprintf("%s: %s: in %s, not a file of the like log", face, n, name))
			case !inTheirs:
				out = append(out, fmt.Sprintf("%s: %s: a file of the like log, not in %s", face, n, name))
			default:
				diff(face+": sha256 of "+n, th, ou)
			}
		}
	}
	if len(out) == 0 {
		out = append(out, "the same values, not written exactly as the template")
	}
	return out
}

func writeLikesText(w io.Writer, d verifier.Date, reports []faceReport, cmp comparison) error {
	p := &printer{w: w}
	p.f("date: %s\nrecent: dated %s or later\nlike logs: %d\n", d, d.AddDays(-(prooflog.RecentDays - 1)), len(reports))
	for _, r := range reports {
		p.f("\n")
		switch b := r.rep.Broken; {
		case b != nil && b.Line > 0:
			p.f("%s: broken at line %d: %s (%v)\n", r.scope.Face, b.Line, b.Code, b.Err)
		case b != nil:
			p.f("%s: broken: %s (%v)\n", r.scope.Face, b.Code, b.Err)
		default:
			p.f("%s: valid\nlike scope: %s\nlikes: %d\n", r.scope.Face, r.scope.String, len(r.rep.Likes))
			for i, l := range r.rep.Likes {
				res := r.rep.Results[i]
				day, _ := l.Date()
				switch {
				case res.Valid:
					p.f("  %d %s  %s  valid\n", i+1, l.ScopedID, day)
				case res.Detail != "":
					p.f("  %d %s  %s  invalid %s (%s)\n", i+1, l.ScopedID, day, res.Reason, res.Detail)
				default:
					p.f("  %d %s  %s  invalid %s\n", i+1, l.ScopedID, day, res.Reason)
				}
			}
			p.f("cards: %d\nrecent: %d\n", r.rep.Count.Cards, r.rep.Count.Recent)
		}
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

// The JSON output: the date of the count, and for each like log what
// spec/vectors/like.json gives: "files" (line, code) for a broken one, the
// result of each like and the two numbers for a valid one.
type jsonLikesReport struct {
	Date       string          `json:"date"`
	Days       int             `json:"days"`
	Faces      []jsonFace      `json:"faces"`
	CountsFile string          `json:"like_counts_file,omitempty"`
	Compared   *jsonComparison `json:"compared,omitempty"`
}

type jsonFace struct {
	Face        string            `json:"face"`
	ScopeString string            `json:"scope_string"`
	Valid       bool              `json:"valid"`
	Line        int               `json:"line,omitempty"`
	Code        string            `json:"code,omitempty"`
	Likes       *int              `json:"likes,omitempty"`
	Results     *[]jsonLikeResult `json:"results,omitempty"`
	Cards       *uint64           `json:"cards,omitempty"`
	Recent      *uint64           `json:"recent,omitempty"`
}

type jsonLikeResult struct {
	Line     int    `json:"line"`
	ScopedID string `json:"scoped_id"`
	Date     string `json:"date"`
	Valid    bool   `json:"valid"`
	Reason   string `json:"reason,omitempty"`
}

type jsonComparison struct {
	Name        string   `json:"name"`
	Same        bool     `json:"same"`
	Differences []string `json:"differences,omitempty"`
}

func writeLikesJSON(w io.Writer, d verifier.Date, reports []faceReport, ours []byte, cmp comparison) error {
	out := jsonLikesReport{Date: d.String(), Days: prooflog.RecentDays, Faces: []jsonFace{}, CountsFile: string(ours)}
	for _, r := range reports {
		f := jsonFace{Face: r.scope.Face, ScopeString: r.scope.String}
		if b := r.rep.Broken; b != nil {
			f.Line, f.Code = b.Line, b.Code
		} else {
			f.Valid = true
			n, cards, recent := len(r.rep.Likes), r.rep.Count.Cards, r.rep.Count.Recent
			f.Likes, f.Cards, f.Recent = &n, &cards, &recent
			results := []jsonLikeResult{}
			for i, l := range r.rep.Likes {
				day, _ := l.Date()
				results = append(results, jsonLikeResult{i + 1, l.ScopedID, day.String(), r.rep.Results[i].Valid, r.rep.Results[i].Reason})
			}
			f.Results = &results
		}
		out.Faces = append(out.Faces, f)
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
