package main

// The like log mode (-likes): counting the published like logs again and
// comparing the like counts file. The proofs here are stand-ins that
// verify only for the statement they were made for (statementProofs), so a
// like whose challenge is changed fails check 1 as a real one would.
// likes_e2e_test.go runs real proofs through bb.

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	magpie  = "iamreal:like-blue-magpie:0_____"
	cat     = "iamreal:like-leopard-cat:0_____"
	firstLF = "0000000000000000.jsonl"
)

// statementProof is the stand-in proof of a like: SHA-256 of what its
// proof states (the like code, the scoped ID, the issuer, the root, the
// circuit), then zeros.
func statementProof(l *verifier.Like) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{l.Code(), l.ScopedID, l.Issuer, l.SMTRoot, l.Circuit}, "\n")))
	proof := make([]byte, verifier.ProofLength)
	copy(proof, sum[:])
	return base64.StdEncoding.EncodeToString(proof)
}

// statementProofs verifies a like whose proof is its statementProof.
type statementProofs struct{ allVerify }

func (statementProofs) VerifyLike(l *verifier.Like) error {
	if l.Proof != statementProof(l) {
		return &verifier.Rejection{Reason: "not the proof of this like"}
	}
	return nil
}

// winterRoots recognizes every root on every day from 2026-12-01 to
// 2027-01-31.
type winterRoots struct{}

func (winterRoots) CRLDates(string, string) ([]verifier.Date, error) {
	var out []verifier.Date
	for d := verifier.NewDate(2026, 12, 1); d <= verifier.NewDate(2027, 1, 31); d = d.AddDays(1) {
		out = append(out, d)
	}
	return out, nil
}

func scopedID(first byte) string { return string(first) + strings.Repeat("0", 51) }

func likeOf(scope string, id byte, date string) *verifier.Like {
	l := &verifier.Like{
		ScopeString: scope, ScopedID: scopedID(id),
		Challenge: date + ".000G40R40M30E209185GR38E1W", Issuer: "G3",
		SMTRoot: "12b47395d98620576c5a8c714a9407c9b2d3a7ff91661f67ffb79c2b03b7ea32",
		Circuit: "bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2",
	}
	l.Proof = statementProof(l)
	return l
}

func linesOf(likes ...*verifier.Like) [][]byte {
	var out [][]byte
	for _, l := range likes {
		out = append(out, l.Line())
	}
	return out
}

// magpieLines is the like log of blue-magpie, in the order of the file:
// card 1 likes on 2026-12-10; card 2 on 2026-12-01 and again on
// 2027-01-20; card 3 on 2026-12-31. On 2027-01-20, the recent cards are
// those with a like dated 2026-12-22 or later: three cards, two recent.
func magpieLines() [][]byte {
	return linesOf(
		likeOf(magpie, '1', "2026-12-10"),
		likeOf(magpie, '2', "2026-12-01"),
		likeOf(magpie, '2', "2027-01-20"),
		likeOf(magpie, '3', "2026-12-31"),
	)
}

// catLines is the like log of leopard-cat: card 1 likes on 2027-01-02.
func catLines() [][]byte { return linesOf(likeOf(cat, '1', "2027-01-02")) }

// entryOf writes, by hand, the FACE of a like counts file for a like log of
// one file.
func entryOf(scope string, likes, cards, recent int, file []byte) string {
	sum := sha256.Sum256(file)
	return fmt.Sprintf(`{"scope_string":"%s","likes":%d,"cards":%d,"recent":%d,"files":[{"name":"%s","sha256":"%s"}]}`,
		scope, likes, cards, recent, firstLF, hex.EncodeToString(sum[:]))
}

func countsOf(date string, entries ...string) []byte {
	return []byte(`{"date":"` + date + `","days":30,"faces":[` + strings.Join(entries, ",") + "]}\n")
}

// publishedLikes is the like logs of both faces as published on 2027-01-20.
func publishedLikes() (magpieFile, catFile, counts []byte) {
	magpieFile, catFile = bytes.Join(magpieLines(), nil), bytes.Join(catLines(), nil)
	return magpieFile, catFile, countsOf("2027-01-20", entryOf(magpie, 4, 3, 2, magpieFile), entryOf(cat, 1, 1, 1, catFile))
}

// likesDir writes a directory of published like logs: the files of each
// face, by face and name, and likes.json unless counts is nil.
func likesDir(t *testing.T, faces map[string]map[string][]byte, counts []byte) string {
	t.Helper()
	dir := t.TempDir()
	for face, files := range faces {
		if err := os.MkdirAll(filepath.Join(dir, face), 0o700); err != nil {
			t.Fatal(err)
		}
		for name, b := range files {
			if err := os.WriteFile(filepath.Join(dir, face, name), b, 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
	if counts != nil {
		if err := os.WriteFile(filepath.Join(dir, prooflog.LikeCountsFileName), counts, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func bothFaces(magpieFile, catFile []byte) map[string]map[string][]byte {
	return map[string]map[string][]byte{"blue-magpie": {firstLF: magpieFile}, "leopard-cat": {firstLF: catFile}}
}

func runLikesWith(t *testing.T, pv proofVerifier, extra ...string) (int, string, string) {
	t.Helper()
	var out, errOut bytes.Buffer
	args := append([]string{"-bb", "bb", "-crs", "crs", "-crl-archive", "archive"}, extra...)
	code := run(args, &out, &errOut, fakeDeps(pv, winterRoots{}))
	return code, out.String(), errOut.String()
}

func wantAll(t *testing.T, out string, want ...string) {
	t.Helper()
	for _, w := range want {
		if !strings.Contains(out, w) {
			t.Errorf("no %q in\n%s", w, out)
		}
	}
}

func TestLikesSame(t *testing.T) {
	magpieFile, catFile, counts := publishedLikes()
	dir := likesDir(t, bothFaces(magpieFile, catFile), counts)
	code, out, errOut := runLikesWith(t, statementProofs{}, "-likes", dir)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s\n%s", code, out, errOut)
	}
	wantAll(t, out,
		"date: 2027-01-20\nrecent since: 2026-12-22\nlike logs: 2\n",
		"\nblue-magpie: valid\nlike scope: "+magpie+"\nlikes: 4\n",
		"  3 "+scopedID('2')+"  2027-01-20  valid\n",
		"  4 "+scopedID('3')+"  2026-12-31  valid\ncards: 3\nrecent: 2\n",
		"\nleopard-cat: valid\n",
		"likes.json: the same as the count\n",
	)
	if strings.Index(out, "blue-magpie:") > strings.Index(out, "leopard-cat:") {
		t.Error("not in order of the scope strings")
	}

	// One face, downloaded alone: the like counts file and its directory.
	for _, face := range []string{"blue-magpie", "leopard-cat"} {
		alone := likesDir(t, map[string]map[string][]byte{face: bothFaces(magpieFile, catFile)[face]}, counts)
		code, out, errOut := runLikesWith(t, statementProofs{}, "-face", face, "-likes", alone)
		if code != exitAllValid || !strings.Contains(out, "like logs: 1\n\n"+face+": valid\n") || !strings.Contains(out, "likes.json: the same as the count\n") {
			t.Errorf("-face %s: exit %d\n%s\n%s", face, code, out, errOut)
		}
	}

	// The like counts file given apart gives the same, but for its name.
	code, out2, _ := runLikesWith(t, statementProofs{}, "-like-counts", filepath.Join(dir, "likes.json"), "-likes", dir)
	if code != exitAllValid || out2 != strings.Replace(out, "likes.json:", "like counts file:", 1) {
		t.Errorf("exit %d\n%s\nwant\n%s", code, out2, out)
	}

	// Another date: the date and the recent cards differ.
	code, out, _ = runLikesWith(t, statementProofs{}, "-date", "2027-02-01", "-likes", dir)
	if code != exitInvalid {
		t.Errorf("exit %d", code)
	}
	wantAll(t, out, "cards: 3\nrecent: 1\n", "likes.json: differs from the count\n",
		"  date: 2027-01-20 in likes.json, 2027-02-01 counted\n",
		"  blue-magpie: recent: 2 in likes.json, 1 counted\n")
}

// Each change to the published files is pointed out, for every like log
// and for the one of -face, and the exit code is exitInvalid.
func TestLikesChanged(t *testing.T) {
	lines := magpieLines()
	_, catFile, counts := publishedLikes()
	join := func(ls ...[]byte) []byte { return bytes.Join(ls, nil) }
	// Card 3's like moved to 2026-12-21: its proof no longer verifies.
	changed := bytes.Replace(lines[3], []byte(`"challenge":"2026-12-31.`), []byte(`"challenge":"2026-12-21.`), 1)
	for _, c := range []struct {
		name string
		file []byte
		want []string
	}{
		{"a changed line", join(lines[0], lines[1], lines[2], changed), []string{
			"  4 " + scopedID('3') + "  2026-12-21  invalid proof",
			"blue-magpie: cards: 3 in likes.json, 2 counted",
			"blue-magpie: recent: 2 in likes.json, 1 counted",
			"blue-magpie: sha256 of 0000000000000000.jsonl:",
		}},
		{"a line removed", join(lines[1], lines[2], lines[3]), []string{
			"blue-magpie: likes: 4 in likes.json, 3 counted",
			"blue-magpie: cards: 3 in likes.json, 2 counted",
		}},
		{"two lines of one card swapped", join(lines[0], lines[2], lines[1], lines[3]), []string{
			"blue-magpie: valid\n",
			"blue-magpie: sha256 of 0000000000000000.jsonl:",
		}},
		{"not in order of scoped_id", join(lines[1], lines[0], lines[2], lines[3]), []string{
			"blue-magpie: broken at line 2: order",
			"likes.json: not compared: a like log is broken",
		}},
	} {
		for _, onlyFace := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, -face %v", c.name, onlyFace), func(t *testing.T) {
				dir := likesDir(t, bothFaces(c.file, catFile), counts)
				args := []string{"-likes", dir}
				if onlyFace {
					args = append([]string{"-face", "blue-magpie"}, args...)
				}
				code, out, errOut := runLikesWith(t, statementProofs{}, args...)
				if code != exitInvalid {
					t.Errorf("exit %d, want %d\n%s", code, exitInvalid, errOut)
				}
				if c.name != "not in order of scoped_id" && !strings.Contains(out, "likes.json: differs from the count\n") {
					t.Errorf("likes.json not said to differ:\n%s", out)
				}
				if strings.Contains(out, "leopard-cat") == onlyFace {
					t.Errorf("leopard-cat read %v:\n%s", !onlyFace, out)
				}
				wantAll(t, out, c.want...)
			})
		}
	}
}

// What the like counts file lists and what the directories hold, apart.
func TestLikesFacesApart(t *testing.T) {
	magpieFile, catFile, counts := publishedLikes()
	t.Run("a face of likes.json without its directory", func(t *testing.T) {
		dir := likesDir(t, map[string]map[string][]byte{"blue-magpie": {firstLF: magpieFile}}, counts)
		code, out, _ := runLikesWith(t, statementProofs{}, "-likes", dir)
		if code != exitInvalid {
			t.Errorf("exit %d", code)
		}
		wantAll(t, out, "\nleopard-cat: valid\n", "likes: 0\n", "  leopard-cat: in likes.json, no like log with likes\n")
		// The same with -face: the face has no like log, and likes.json lists one.
		code, out, _ = runLikesWith(t, statementProofs{}, "-face", "leopard-cat", "-likes", dir)
		if code != exitInvalid || !strings.Contains(out, "  leopard-cat: in likes.json, no like log with likes\n") {
			t.Errorf("-face: exit %d\n%s", code, out)
		}
	})
	t.Run("a directory of a face not in likes.json", func(t *testing.T) {
		dir := likesDir(t, bothFaces(magpieFile, catFile), countsOf("2027-01-20", entryOf(magpie, 4, 3, 2, magpieFile)))
		code, out, _ := runLikesWith(t, statementProofs{}, "-likes", dir)
		if code != exitInvalid || !strings.Contains(out, "  leopard-cat: a like log with likes, not in likes.json\n") {
			t.Errorf("exit %d\n%s", code, out)
		}
	})
	t.Run("a face with no like log, and likes.json does not list it", func(t *testing.T) {
		dir := likesDir(t, bothFaces(magpieFile, catFile), counts)
		code, out, _ := runLikesWith(t, statementProofs{}, "-face", "black-bear", "-likes", dir)
		if code != exitAllValid || !strings.Contains(out, "black-bear: valid\n") || !strings.Contains(out, "likes: 0\n") {
			t.Errorf("exit %d\n%s", code, out)
		}
	})
	t.Run("a directory that is not a face's", func(t *testing.T) {
		dir := likesDir(t, bothFaces(magpieFile, catFile), counts)
		os.Mkdir(filepath.Join(dir, "Not_A_Face"), 0o700)
		code, out, errOut := runLikesWith(t, statementProofs{}, "-likes", dir)
		if code != exitAllValid || !strings.Contains(errOut, "Not_A_Face is not a face ID") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
}

// The generated like log of spec/vectors/like.json, cut in three files,
// with the like counts file of the vectors.
func generatedLikeLog(t *testing.T) (files map[string][]byte, counts []byte, date string) {
	t.Helper()
	b, err := os.ReadFile("../../spec/vectors/like.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Tokens    map[string]string `json:"tokens"`
		Generated struct {
			LineTemplate string   `json:"line_template"`
			Count        int      `json:"count"`
			Challenges   []string `json:"challenges"`
			Date         string   `json:"date"`
			CountsFile   string   `json:"like_counts_file"`
		} `json:"generated_like_log"`
	}
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	g := v.Generated
	template := g.LineTemplate
	for k, val := range v.Tokens {
		template = strings.ReplaceAll(template, k, val)
	}
	const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	files = map[string][]byte{}
	for n := 1; n <= g.Count; n++ {
		id := []byte{alphabet[n>>15&31], alphabet[n>>10&31], alphabet[n>>5&31], alphabet[n&31]}
		line := strings.ReplaceAll(template, "@SCOPED_ID@", string(id)+strings.Repeat("0", 48))
		line = strings.ReplaceAll(line, "@CHALLENGE@", g.Challenges[(n-1)%len(g.Challenges)])
		name := prooflog.ProofLogFileName(uint64((n - 1) / 1000 * 1000))
		files[name] = append(files[name], line...)
	}
	return files, []byte(g.CountsFile), g.Date
}

// januaryRoots recognizes every root on the dates of the generated like
// log.
type januaryRoots struct{}

func (januaryRoots) CRLDates(string, string) ([]verifier.Date, error) {
	return []verifier.Date{verifier.NewDate(2026, 12, 10), verifier.NewDate(2027, 1, 20)}, nil
}

func TestLikesDirectory(t *testing.T) {
	files, counts, date := generatedLikeLog(t)
	runGenerated := func(t *testing.T, extra ...string) (int, string, string) {
		t.Helper()
		var out, errOut bytes.Buffer
		args := append([]string{"-bb", "bb", "-crs", "crs", "-crl-archive", "archive"}, extra...)
		code := run(args, &out, &errOut, fakeDeps(allVerify{}, januaryRoots{}))
		return code, out.String(), errOut.String()
	}
	dirOf := func(t *testing.T, files map[string][]byte, counts []byte) string {
		return likesDir(t, map[string]map[string][]byte{"blue-magpie": files}, counts)
	}
	t.Run("three files", func(t *testing.T) {
		code, out, errOut := runGenerated(t, "-likes", dirOf(t, files, counts))
		if code != exitAllValid || !strings.Contains(out, "date: "+date+"\n") || !strings.Contains(out, "likes: 2001\n") ||
			!strings.Contains(out, "cards: 2001\nrecent: 1000\n") || !strings.Contains(out, "likes.json: the same as the count\n") {
			t.Errorf("exit %d\n%s\n%s", code, out[max(0, len(out)-300):], errOut)
		}
	})
	without := func(name string) map[string][]byte {
		out := map[string][]byte{}
		for k, v := range files {
			if k != name {
				out[k] = v
			}
		}
		return out
	}
	renamed := without("0000000000002000.jsonl")
	renamed["0000000000002001.jsonl"] = files["0000000000002000.jsonl"]
	short := without(firstLF)
	short[firstLF] = files[firstLF][bytes.IndexByte(files[firstLF], '\n')+1:]
	for _, c := range []struct {
		name  string
		files map[string][]byte
		want  string
	}{
		{"a missing file", without("0000000000001000.jsonl"), "blue-magpie: broken at line 1001: directory (0000000000002000.jsonl is not named by the number of likes before it, 0000000000001000.jsonl)"},
		{"a file named otherwise", renamed, "blue-magpie: broken at line 2001: directory (0000000000002001.jsonl is not named by the number of likes before it, 0000000000002000.jsonl)"},
		{"a file of 999 lines", short, "blue-magpie: broken at line 1: directory (0000000000000000.jsonl has 999 lines, not 1000)"},
		{"an empty file", map[string][]byte{firstLF: nil}, "blue-magpie: broken at line 1: directory (0000000000000000.jsonl is empty)"},
		{"an empty directory", map[string][]byte{}, "blue-magpie: broken: directory (no file: a like log with no likes has no directory)"},
	} {
		t.Run(c.name, func(t *testing.T) {
			code, out, errOut := runGenerated(t, "-likes", dirOf(t, c.files, counts))
			if code != exitInvalid || !strings.Contains(out, c.want) || !strings.Contains(out, "likes.json: not compared: a like log is broken\n") {
				t.Errorf("exit %d, want %d and %q\n%s\n%s", code, exitInvalid, c.want, out, errOut)
			}
		})
	}
	// Over HTTP nothing is listed: the faces are those of likes.json, and
	// a file after a missing one is found by asking for the names
	// likes.json lists.
	t.Run("a missing file, over HTTP", func(t *testing.T) {
		srv := httptest.NewServer(http.FileServer(http.Dir(dirOf(t, without("0000000000001000.jsonl"), counts))))
		defer srv.Close()
		code, out, errOut := runGenerated(t, "-likes", srv.URL+"/")
		if code != exitInvalid || !strings.Contains(out, "blue-magpie: broken at line 1001: directory (0000000000002000.jsonl is not named") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
	t.Run("over HTTP", func(t *testing.T) {
		srv := httptest.NewServer(http.FileServer(http.Dir(dirOf(t, files, counts))))
		defer srv.Close()
		for _, extra := range [][]string{nil, {"-face", "blue-magpie"}} {
			code, out, errOut := runGenerated(t, append(extra, "-likes", srv.URL+"/")...)
			if code != exitAllValid || !strings.Contains(out, "likes: 2001\n") || !strings.Contains(out, "likes.json: the same as the count\n") {
				t.Errorf("%v: exit %d\n%s\n%s", extra, code, out[max(0, len(out)-300):], errOut)
			}
		}
	})
	t.Run("no likes.json", func(t *testing.T) {
		dir := dirOf(t, files, nil)
		code, out, errOut := runGenerated(t, "-date", date, "-likes", dir)
		if code != exitInvalid || !strings.Contains(out, "likes.json: missing\n") || !strings.Contains(out, "likes: 2001\n") {
			t.Errorf("exit %d\n%s\n%s", code, out[max(0, len(out)-300):], errOut)
		}
		// Without -date there is no date to count on.
		if code, _, errOut := runGenerated(t, "-likes", dir); code != exitError || !strings.Contains(errOut, "give -date") {
			t.Errorf("exit %d\n%s", code, errOut)
		}
	})
	t.Run("no like log", func(t *testing.T) {
		code, out, errOut := runGenerated(t, "-likes", likesDir(t, nil, []byte(`{"date":"2027-02-01","days":30,"faces":[]}`+"\n")))
		if code != exitAllValid || !strings.Contains(out, "like logs: 0\n") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
}

func TestLikesJSON(t *testing.T) {
	magpieFile, catFile, counts := publishedLikes()
	dir := likesDir(t, bothFaces(magpieFile, catFile), counts)
	code, out, errOut := runLikesWith(t, statementProofs{}, "-json", "-likes", dir)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s", code, errOut)
	}
	var got struct {
		Date  string `json:"date"`
		Days  int    `json:"days"`
		Faces []struct {
			Face        string `json:"face"`
			ScopeString string `json:"scope_string"`
			Valid       bool   `json:"valid"`
			Likes       int    `json:"likes"`
			Results     []struct {
				Line     int    `json:"line"`
				ScopedID string `json:"scoped_id"`
				Date     string `json:"date"`
				Valid    bool   `json:"valid"`
			} `json:"results"`
			Cards  int `json:"cards"`
			Recent int `json:"recent"`
		} `json:"faces"`
		CountsFile string `json:"like_counts_file"`
		Compared   *struct {
			Same bool `json:"same"`
		} `json:"compared"`
	}
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	if got.Date != "2027-01-20" || got.Days != 30 || len(got.Faces) != 2 || got.Faces[0].Face != "blue-magpie" ||
		got.Faces[0].ScopeString != magpie || !got.Faces[0].Valid || got.Faces[0].Likes != 4 || len(got.Faces[0].Results) != 4 ||
		got.Faces[0].Results[2].Date != "2027-01-20" || got.Faces[0].Cards != 3 || got.Faces[0].Recent != 2 ||
		got.CountsFile != string(counts) || got.Compared == nil || !got.Compared.Same {
		t.Errorf("%s", out)
	}
	// A broken one: where, and nothing else.
	lines := magpieLines()
	broken := likesDir(t, bothFaces(bytes.Join([][]byte{lines[1], lines[0]}, nil), catFile), counts)
	_, out, _ = runLikesWith(t, statementProofs{}, "-json", "-likes", broken)
	if !strings.Contains(out, `"line": 2`) || !strings.Contains(out, `"code": "order"`) || strings.Contains(out, "like_counts_file") || strings.Contains(out, "compared") {
		t.Errorf("%s", out)
	}
}

func TestLikesUsage(t *testing.T) {
	_, _, counts := publishedLikes()
	dir := likesDir(t, nil, counts)
	file := filepath.Join(dir, "likes.json")
	for _, args := range [][]string{
		{"-likes", file},                        // a file, not a directory
		{"-likes", dir, "-face", "Blue-Magpie"}, // not a face ID
		{"-likes", dir, "-face", "blue-magpies"},
		{"-likes", dir, "-date", "2027-1-20"},
		{"-likes", dir, file}, // a log file too
		{"-likes", dir, "-summary", "2026-12-01"},
		{"-likes", dir, "-card-state", "2026-12-01"},
		{"-likes", dir, "-like-counts", filepath.Join(dir, "none.json")},
		{"-likes", dir, "-data", dir}, // and -crl-archive
		{"-face", "blue-magpie", file},
		{"-date", "2027-01-20", file},
		{"-like-counts", file, file},
	} {
		var out, errOut bytes.Buffer
		if code := run(append([]string{"-bb", "bb", "-crs", "crs", "-crl-archive", "archive"}, args...), &out, &errOut, fakeDeps(allVerify{}, winterRoots{})); code != exitError {
			t.Errorf("%v: exit %d, want %d\n%s", args, code, exitError, errOut.String())
		}
	}
}

// -proof-log test reads test like scope strings, and a production like log
// is then broken.
func TestLikesTest(t *testing.T) {
	test := "iamreal-test:like-blue-magpie:0"
	file := bytes.Join(linesOf(likeOf(test, '1', "2027-01-02")), nil)
	dir := likesDir(t, map[string]map[string][]byte{"blue-magpie": {firstLF: file}}, countsOf("2027-01-20", entryOf(test, 1, 1, 1, file)))
	code, out, errOut := runLikesWith(t, statementProofs{}, "-proof-log", "test", "-likes", dir)
	if code != exitAllValid || !strings.Contains(out, "like scope: "+test+"\n") {
		t.Errorf("exit %d\n%s\n%s", code, out, errOut)
	}
	code, out, _ = runLikesWith(t, statementProofs{}, "-likes", dir)
	if code != exitInvalid || !strings.Contains(out, "blue-magpie: broken at line 1: line") {
		t.Errorf("as production: exit %d\n%s", code, out)
	}
}

// Without -crl-archive, the CRL archive is the one of -data, as for a proof
// log read from there.
func TestLikesArchiveOfData(t *testing.T) {
	magpieFile, catFile, counts := publishedLikes()
	dir := likesDir(t, bothFaces(magpieFile, catFile), counts)
	data := t.TempDir()
	os.MkdirAll(filepath.Join(data, "crl"), 0o700)
	var opened string
	d := fakeDeps(statementProofs{}, winterRoots{})
	d.archive = func(files crlFiles, _ bool, _ func(string)) (prooflog.CRLArchive, []crl.IndexMismatch, error) {
		opened = files.dir
		return winterRoots{}, nil, nil
	}
	var out, errOut bytes.Buffer
	code := run([]string{"-bb", "bb", "-crs", "crs", "-data", data, "-likes", dir}, &out, &errOut, d)
	if code != exitAllValid || opened != filepath.Join(data, "crl") {
		t.Errorf("exit %d, archive %q\n%s", code, opened, errOut.String())
	}
}
