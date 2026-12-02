package main

// The ballot log mode (-ballots): counting a ballot log again and comparing
// the result file. The proofs here are stand-ins that verify only for the
// statement they were made for (statementProofs), so a ballot whose face is
// changed fails check 1 as a real one would. ballots_e2e_test.go runs real
// proofs through bb.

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

const december = "iamreal:faces-2026-12:0________"

// statementProof is the stand-in proof of a ballot: SHA-256 of what its
// proof states (the ballot code, the scoped ID, the issuer, the root, the
// circuit), then zeros.
func statementProof(b *verifier.Ballot) string {
	sum := sha256.Sum256([]byte(strings.Join([]string{b.Code(), b.ScopedID, b.Issuer, b.SMTRoot, b.Circuit}, "\n")))
	proof := make([]byte, verifier.ProofLength)
	copy(proof, sum[:])
	return base64.StdEncoding.EncodeToString(proof)
}

// statementProofs verifies a ballot whose proof is its statementProof.
type statementProofs struct{ allVerify }

func (statementProofs) VerifyBallot(b *verifier.Ballot) error {
	if b.Proof != statementProof(b) {
		return &verifier.Rejection{Reason: "not the proof of this ballot"}
	}
	return nil
}

// decemberRoots recognizes every root on every day of 2026-12.
type decemberRoots struct{}

func (decemberRoots) CRLDates(string, string) ([]verifier.Date, error) {
	var out []verifier.Date
	for d := 1; d <= 31; d++ {
		out = append(out, verifier.NewDate(2026, 12, d))
	}
	return out, nil
}

func scopedID(first byte) string { return string(first) + strings.Repeat("0", 51) }

func ballotOf(id byte, face, date string) *verifier.Ballot {
	b := &verifier.Ballot{
		ScopeString: december, ScopedID: scopedID(id), Face: face,
		Challenge: date + ".000G40R40M30E209185GR38E1W", Issuer: "G3",
		SMTRoot: "12b47395d98620576c5a8c714a9407c9b2d3a7ff91661f67ffb79c2b03b7ea32",
		Circuit: "bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2",
	}
	b.Proof = statementProof(b)
	return b
}

// fiveBallots is a ballot log of three cards, in the order of the file:
// card 1 votes once; card 2 votes for blue-magpie, then changes to
// leopard-cat; card 3 votes for blue-magpie, then formosan-bear. The count:
// formosan-bear 1, leopard-cat 2, three cards.
func fiveBallots() [][]byte {
	var lines [][]byte
	for _, b := range []*verifier.Ballot{
		ballotOf('1', "leopard-cat", "2026-12-10"),
		ballotOf('2', "blue-magpie", "2026-12-10"),
		ballotOf('2', "leopard-cat", "2026-12-11"),
		ballotOf('3', "blue-magpie", "2026-12-12"),
		ballotOf('3', "formosan-bear", "2026-12-13"),
	} {
		lines = append(lines, b.Line())
	}
	return lines
}

// resultOf writes the result file the spec gives for a ballot log of one
// file, with the count written out by hand.
func resultOf(ballots, cards int, faces string, file []byte) []byte {
	sum := sha256.Sum256(file)
	return fmt.Appendf(nil, `{"scope_string":"%s","ballots":%d,"cards":%d,"faces":[%s],"files":[{"name":"0000000000000000.jsonl","sha256":"%s"}]}`+"\n",
		december, ballots, cards, faces, hex.EncodeToString(sum[:]))
}

const fiveFaces = `{"face":"formosan-bear","votes":1},{"face":"leopard-cat","votes":2}`

// ballotDir writes a ballot log directory: the files, by name, and
// result.json unless result is nil.
func ballotDir(t *testing.T, files map[string][]byte, result []byte) string {
	t.Helper()
	dir := t.TempDir()
	for name, b := range files {
		if err := os.WriteFile(filepath.Join(dir, name), b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if result != nil {
		if err := os.WriteFile(filepath.Join(dir, "result.json"), result, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func runBallotsWith(t *testing.T, pv proofVerifier, extra ...string) (int, string, string) {
	t.Helper()
	var out, errOut bytes.Buffer
	args := append([]string{"-bb", "bb", "-crs", "crs", "-crl-archive", "archive", "-month", "2026-12"}, extra...)
	code := run(args, &out, &errOut, fakeDeps(pv, decemberRoots{}))
	return code, out.String(), errOut.String()
}

func TestBallotsSame(t *testing.T) {
	file := bytes.Join(fiveBallots(), nil)
	dir := ballotDir(t, map[string][]byte{"0000000000000000.jsonl": file}, resultOf(5, 3, fiveFaces, file))
	code, out, errOut := runBallotsWith(t, statementProofs{}, "-ballots", dir)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s\n%s", code, out, errOut)
	}
	for _, want := range []string{
		"ballot log: valid\n",
		"ballots: 5\n",
		"  formosan-bear  1\n  leopard-cat  2\n",
		"cards: 3\n",
		"result.json: the same as the count\n",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in\n%s", want, out)
		}
	}
	// A file and its result file given apart give the same.
	path := filepath.Join(dir, "0000000000000000.jsonl")
	code, out2, _ := runBallotsWith(t, statementProofs{}, "-result", filepath.Join(dir, "result.json"), "-ballots", path)
	if code != exitAllValid || out2 != strings.Replace(out, "result.json:", "result file:", 1) {
		t.Errorf("exit %d\n%s\nwant\n%s", code, out2, out)
	}
}

// Each change to the published files is pointed out, and the exit code is
// exitInvalid.
func TestBallotsChanged(t *testing.T) {
	lines := fiveBallots()
	file := bytes.Join(lines, nil)
	published := resultOf(5, 3, fiveFaces, file)
	join := func(ls ...[]byte) []byte { return bytes.Join(ls, nil) }
	// Card 2's second ballot changed to blue-magpie: its proof no longer
	// verifies, so its first ballot counts.
	changed := bytes.Replace(lines[2], []byte(`"face":"leopard-cat"`), []byte(`"face":"blue-magpie"`), 1)
	for _, c := range []struct {
		name string
		file []byte
		want []string
	}{
		{"a changed ballot", join(lines[0], lines[1], changed, lines[3], lines[4]), []string{
			"  3 " + scopedID('2') + "  blue-magpie  invalid proof",
			"votes of blue-magpie: 0 in result.json, 1 counted",
			"votes of leopard-cat: 2 in result.json, 1 counted",
			"sha256 of 0000000000000000.jsonl:",
		}},
		{"a line removed", join(lines[1], lines[2], lines[3], lines[4]), []string{
			"ballots: 5 in result.json, 4 counted",
			"cards: 3 in result.json, 2 counted",
			"votes of leopard-cat: 2 in result.json, 1 counted",
		}},
		{"two ballots of one card swapped", join(lines[0], lines[2], lines[1], lines[3], lines[4]), []string{
			"votes of blue-magpie: 0 in result.json, 1 counted",
			"votes of leopard-cat: 2 in result.json, 1 counted",
			"sha256 of 0000000000000000.jsonl:",
		}},
		{"not in order of scoped_id", join(lines[1], lines[0], lines[2], lines[3], lines[4]), []string{
			"ballot log: broken at line 2: order",
			"result.json: not compared: the ballot log is broken",
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := ballotDir(t, map[string][]byte{"0000000000000000.jsonl": c.file}, published)
			code, out, errOut := runBallotsWith(t, statementProofs{}, "-ballots", dir)
			if code != exitInvalid {
				t.Errorf("exit %d, want %d\n%s", code, exitInvalid, errOut)
			}
			if c.name != "not in order of scoped_id" && !strings.Contains(out, "result.json: differs from the count\n") {
				t.Errorf("result.json not said to differ:\n%s", out)
			}
			for _, w := range c.want {
				if !strings.Contains(out, w) {
					t.Errorf("no %q in\n%s", w, out)
				}
			}
		})
	}
}

// The generated ballot log of verifier/testdata/retired/ballot.json, cut in three files,
// with the result file of the vectors.
func generatedBallotLog(t *testing.T) (files map[string][]byte, result []byte) {
	t.Helper()
	b, err := os.ReadFile("../../verifier/testdata/retired/ballot.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Tokens    map[string]string `json:"tokens"`
		Generated struct {
			LineTemplate string   `json:"line_template"`
			Count        int      `json:"count"`
			Faces        []string `json:"faces"`
			ResultFile   string   `json:"result_file"`
		} `json:"generated_ballot_log"`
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
		line = strings.ReplaceAll(line, "@FACE@", g.Faces[(n-1)%len(g.Faces)])
		name := prooflog.ProofLogFileName(uint64((n - 1) / 1000 * 1000))
		files[name] = append(files[name], line...)
	}
	return files, []byte(g.ResultFile)
}

func TestBallotsDirectory(t *testing.T) {
	files, result := generatedBallotLog(t)
	t.Run("three files", func(t *testing.T) {
		code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", ballotDir(t, files, result))
		if code != exitAllValid || !strings.Contains(out, "ballots: 2001\n") || !strings.Contains(out, "result.json: the same as the count\n") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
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
	short := without("0000000000000000.jsonl")
	short["0000000000000000.jsonl"] = files["0000000000000000.jsonl"][bytes.IndexByte(files["0000000000000000.jsonl"], '\n')+1:]
	for _, c := range []struct {
		name  string
		files map[string][]byte
		want  string
	}{
		{"a missing file", without("0000000000001000.jsonl"), "0000000000002000.jsonl is not named by the number of ballots before it"},
		{"a file named otherwise", renamed, "0000000000002001.jsonl is not named by the number of ballots before it"},
		{"a file of 999 lines", short, "ballot log: broken at line 1: directory (0000000000000000.jsonl has 999 lines, not 1000)"},
		{"an empty file", map[string][]byte{"0000000000000000.jsonl": nil}, "ballot log: broken at line 1: directory (0000000000000000.jsonl is empty)"},
	} {
		t.Run(c.name, func(t *testing.T) {
			code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", ballotDir(t, c.files, result))
			if code != exitInvalid || !strings.Contains(out, c.want) {
				t.Errorf("exit %d, want %d and %q\n%s\n%s", code, exitInvalid, c.want, out, errOut)
			}
		})
	}
	// Over HTTP nothing is listed: a file after a missing one is found by
	// asking for the names result.json lists.
	t.Run("a missing file, over HTTP", func(t *testing.T) {
		dir := ballotDir(t, without("0000000000001000.jsonl"), result)
		srv := httptest.NewServer(http.FileServer(http.Dir(dir)))
		defer srv.Close()
		code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", srv.URL+"/")
		if code != exitInvalid || !strings.Contains(out, "ballot log: broken: directory (0000000000002000.jsonl is not named by the number of ballots before it)") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
	t.Run("over HTTP", func(t *testing.T) {
		srv := httptest.NewServer(http.FileServer(http.Dir(ballotDir(t, files, result))))
		defer srv.Close()
		code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", srv.URL+"/")
		if code != exitAllValid || !strings.Contains(out, "result.json: the same as the count\n") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
	t.Run("no result.json", func(t *testing.T) {
		code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", ballotDir(t, files, nil))
		if code != exitInvalid || !strings.Contains(out, "result.json: missing\n") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
	t.Run("the empty ballot log", func(t *testing.T) {
		empty := []byte(`{"scope_string":"` + december + `","ballots":0,"cards":0,"faces":[],"files":[]}` + "\n")
		code, out, errOut := runBallotsWith(t, allVerify{}, "-ballots", ballotDir(t, nil, empty))
		if code != exitAllValid || !strings.Contains(out, "ballots: 0\n") {
			t.Errorf("exit %d\n%s\n%s", code, out, errOut)
		}
	})
}

// A file without -result is counted, and nothing is compared.
func TestBallotsFileWithoutResult(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ballots.jsonl")
	os.WriteFile(path, bytes.Join(fiveBallots(), nil), 0o600)
	code, out, _ := runBallotsWith(t, statementProofs{}, "-ballots", path)
	if code != exitAllValid || !strings.Contains(out, "result file: none given, nothing compared\n") {
		t.Errorf("exit %d\n%s", code, out)
	}
}

func TestBallotsJSON(t *testing.T) {
	lines := fiveBallots()
	file := bytes.Join(lines, nil)
	dir := ballotDir(t, map[string][]byte{"0000000000000000.jsonl": file}, resultOf(5, 3, fiveFaces, file))
	code, out, errOut := runBallotsWith(t, statementProofs{}, "-json", "-ballots", dir)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s", code, errOut)
	}
	var got struct {
		Valid       bool   `json:"valid"`
		ScopeString string `json:"scope_string"`
		Results     []struct {
			Line   int    `json:"line"`
			Valid  bool   `json:"valid"`
			Reason string `json:"reason"`
		} `json:"results"`
		Count struct {
			Cards int `json:"cards"`
			Faces []struct {
				Face  string `json:"face"`
				Votes int    `json:"votes"`
			} `json:"faces"`
		} `json:"count"`
		ResultFile string `json:"result_file"`
		Compared   *struct {
			Same        bool     `json:"same"`
			Differences []string `json:"differences"`
		} `json:"compared"`
	}
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	if !got.Valid || got.ScopeString != december || len(got.Results) != 5 || got.Count.Cards != 3 ||
		len(got.Count.Faces) != 2 || got.Count.Faces[1].Votes != 2 || got.ResultFile != string(resultOf(5, 3, fiveFaces, file)) ||
		got.Compared == nil || !got.Compared.Same {
		t.Errorf("%s", out)
	}
	// A broken one: where, and nothing else.
	broken := ballotDir(t, map[string][]byte{"0000000000000000.jsonl": bytes.Join([][]byte{lines[1], lines[0]}, nil)}, nil)
	_, out, _ = runBallotsWith(t, statementProofs{}, "-json", "-ballots", broken)
	if !strings.Contains(out, `"line": 2`) || !strings.Contains(out, `"code": "order"`) || strings.Contains(out, "result_file") {
		t.Errorf("%s", out)
	}
}

func TestBallotsUsage(t *testing.T) {
	file := filepath.Join(t.TempDir(), "ballots.jsonl")
	os.WriteFile(file, nil, 0o600)
	for _, args := range [][]string{
		{"-ballots", file},                            // no -month
		{"-ballots", file, "-month", "2026-11"},       // before the first vote scope
		{"-ballots", file, "-month", "2026-12", file}, // a log file too
		{"-ballots", file, "-month", "2026-12", "-summary", "2026-12-01"},
		{"-ballots", file, "-month", "2026-12", "-card-state", "2026-12-01"},
		{"-month", "2026-12", file}, // -month without -ballots
		{"-result", file, file},     // -result without -ballots
	} {
		var out, errOut bytes.Buffer
		if code := run(append([]string{"-bb", "bb", "-crs", "crs"}, args...), &out, &errOut, fakeDeps(allVerify{}, decemberRoots{})); code != exitError {
			t.Errorf("%v: exit %d, want %d\n%s", args, code, exitError, errOut.String())
		}
	}
}

// Without -crl-archive, the CRL archive is the one of -data, as for a proof
// log read from there.
func TestBallotsArchiveOfData(t *testing.T) {
	file := bytes.Join(fiveBallots(), nil)
	dir := ballotDir(t, map[string][]byte{"0000000000000000.jsonl": file}, resultOf(5, 3, fiveFaces, file))
	data := t.TempDir()
	os.MkdirAll(filepath.Join(data, "crl"), 0o700)
	var opened string
	d := fakeDeps(statementProofs{}, decemberRoots{})
	d.archive = func(files crlFiles, _ bool, _ func(string)) (prooflog.CRLArchive, []crl.IndexMismatch, error) {
		opened = files.dir
		return decemberRoots{}, nil, nil
	}
	var out, errOut bytes.Buffer
	code := run([]string{"-bb", "bb", "-crs", "crs", "-month", "2026-12", "-data", data, "-ballots", dir}, &out, &errOut, d)
	if code != exitAllValid || opened != filepath.Join(data, "crl") {
		t.Errorf("exit %d, archive %q\n%s", code, opened, errOut.String())
	}
}
