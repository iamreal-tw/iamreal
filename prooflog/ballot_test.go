package prooflog_test

// Tests against verifier/testdata/retired/ballot.json (the vectors of the
// monthly vote, no longer in spec/vectors/): verifying a ballot, the ballot
// log files, sorting, counting, the published files and the result file.

import (
	"encoding/hex"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// vectorBallot is a ballot as the vectors write it, before its tokens are
// replaced.
type vectorBallot struct {
	ScopeString string `json:"scope_string"`
	ScopedID    string `json:"scoped_id"`
	Face        string `json:"face"`
	Challenge   string `json:"challenge"`
	Issuer      string `json:"issuer"`
	SMTRoot     string `json:"smt_root"`
	Circuit     string `json:"circuit"`
	Proof       string `json:"proof"`
}

func (b vectorBallot) ballot(tokens map[string]string) *verifier.Ballot {
	return &verifier.Ballot{
		ScopeString: b.ScopeString, ScopedID: b.ScopedID, Face: b.Face, Challenge: b.Challenge,
		Issuer: b.Issuer, SMTRoot: b.SMTRoot, Circuit: b.Circuit, Proof: replaceTokens(tokens, b.Proof),
	}
}

// vectorReceived is a ballot of `verification` or `received` with what the
// vectors say of its checks and its result.
type vectorReceived struct {
	Name      string       `json:"name"`
	BallotLog string       `json:"ballot_log"`
	Ballot    vectorBallot `json:"ballot"`
	Date      string       `json:"date"`
	Verifies  bool         `json:"verifies"`
	CRLDates  []string     `json:"crl_dates"`
	Result    struct {
		Valid  bool   `json:"valid"`
		Reason string `json:"reason"`
	} `json:"result"`
}

type vectorFaceVotes struct {
	Face  string `json:"face"`
	Votes uint64 `json:"votes"`
}

type vectorCount struct {
	Cards uint64            `json:"cards"`
	Faces []vectorFaceVotes `json:"faces"`
}

type vectorFile struct {
	Name   string `json:"name"`
	Lines  int    `json:"lines"`
	SHA256 string `json:"sha256"`
}

func replaceTokens(tokens map[string]string, s string) string {
	for k, v := range tokens {
		s = strings.ReplaceAll(s, k, v)
	}
	return s
}

func voteScopeOf(t *testing.T, ballotLog, scopeString string) verifier.VoteScope {
	t.Helper()
	vs, err := verifier.ParseVoteScope(proofLogOf(t, ballotLog), scopeString)
	if err != nil {
		t.Fatal(err)
	}
	return vs
}

// oneBallot answers check 1 and check 2 for one ballot as its vector says.
type oneBallot struct {
	verifies bool
	dates    []verifier.Date
}

func (o oneBallot) VerifyBallot(*verifier.Ballot) error {
	if o.verifies {
		return nil
	}
	return &verifier.Rejection{Reason: "the vector says it does not verify"}
}

func (o oneBallot) CRLDates(string, string) ([]verifier.Date, error) { return o.dates, nil }

func (c vectorReceived) checks(t *testing.T) oneBallot {
	t.Helper()
	o := oneBallot{verifies: c.Verifies}
	for _, s := range c.CRLDates {
		d, err := verifier.ParseDate(s)
		if err != nil {
			t.Fatal(err)
		}
		o.dates = append(o.dates, d)
	}
	return o
}

// result checks one ballot as its vector says and compares the result.
func (c vectorReceived) result(t *testing.T, tokens map[string]string, vs verifier.VoteScope) prooflog.BallotResult {
	t.Helper()
	b := c.Ballot.ballot(tokens)
	if _, err := verifier.ParseBallotLine(b.Line(), vs); err != nil {
		t.Fatalf("the ballot is not well formed: %v", err)
	}
	if d, _ := b.Date(); d.String() != c.Date {
		t.Errorf("date %s, the vector says %s", d, c.Date)
	}
	o := c.checks(t)
	res, err := prooflog.CheckBallot(b, vs, o, o)
	if err != nil {
		t.Fatal(err)
	}
	if res.Valid != c.Result.Valid || res.Reason != c.Result.Reason {
		t.Errorf("result %+v, want valid %v reason %q", res, c.Result.Valid, c.Result.Reason)
	}
	return res
}

func TestVectorsBallotVerification(t *testing.T) {
	var v struct {
		Tokens       map[string]string `json:"tokens"`
		Verification []vectorReceived  `json:"verification"`
	}
	load(t, "../../verifier/testdata/retired/ballot.json", &v)
	for _, c := range v.Verification {
		t.Run(c.Name, func(t *testing.T) {
			c.result(t, v.Tokens, voteScopeOf(t, c.BallotLog, c.Ballot.ScopeString))
		})
	}
}

// A verifier that could not run stops the check instead of giving a code.
func TestCheckBallotVerifierError(t *testing.T) {
	vs, _ := verifier.NewVoteScope(verifier.Production, 2026, 12)
	b := &verifier.Ballot{ScopeString: vs.String, Challenge: "2026-12-10.000G40R40M30E209185GR38E1W"}
	if _, err := prooflog.CheckBallot(b, vs, failing{}, failing{}); err == nil {
		t.Error("no error")
	}
}

type failing struct{}

func (failing) VerifyBallot(*verifier.Ballot) error { return errors.New("bb is gone") }
func (failing) CRLDates(string, string) ([]verifier.Date, error) {
	return nil, errors.New("no archive")
}

func checkFilesAndResult(t *testing.T, ballots []*verifier.Ballot, count prooflog.BallotCount, vs verifier.VoteScope, wantFiles []vectorFile, wantCount vectorCount, wantResult string) {
	t.Helper()
	gotCount := vectorCount{Cards: count.Cards, Faces: []vectorFaceVotes{}}
	for _, f := range count.Faces {
		gotCount.Faces = append(gotCount.Faces, vectorFaceVotes{f.Face, f.Votes})
	}
	if wantCount.Faces == nil {
		wantCount.Faces = []vectorFaceVotes{}
	}
	if !reflect.DeepEqual(gotCount, wantCount) {
		t.Errorf("count %+v, want %+v", gotCount, wantCount)
	}
	files := prooflog.BallotLogFiles(ballots)
	gotFiles := []vectorFile{}
	for _, f := range files {
		gotFiles = append(gotFiles, vectorFile{f.Name, strings.Count(string(f.Data), "\n"), sha256Hex(f.Data)})
	}
	if wantFiles == nil {
		wantFiles = []vectorFile{}
	}
	if !reflect.DeepEqual(gotFiles, wantFiles) {
		t.Errorf("files %+v, want %+v", gotFiles, wantFiles)
	}
	if got := string(prooflog.BallotResultFile(vs, len(ballots), count, files)); got != wantResult {
		t.Errorf("result file\n%s\nwant\n%s", got, wantResult)
	}
}

func TestVectorsBallotLogs(t *testing.T) {
	var v struct {
		Tokens     map[string]string `json:"tokens"`
		BallotLogs []struct {
			Name        string           `json:"name"`
			BallotLog   string           `json:"ballot_log"`
			ScopeString string           `json:"scope_string"`
			Received    []vectorReceived `json:"received"`
			Order       []int            `json:"order"`
			Content     string           `json:"content"`
			Files       []vectorFile     `json:"files"`
			Count       vectorCount      `json:"count"`
			ResultFile  string           `json:"result_file"`
		} `json:"ballot_logs"`
	}
	load(t, "../../verifier/testdata/retired/ballot.json", &v)
	for _, c := range v.BallotLogs {
		t.Run(c.Name, func(t *testing.T) {
			vs := voteScopeOf(t, c.BallotLog, c.ScopeString)
			var received []*verifier.Ballot
			results := map[*verifier.Ballot]prooflog.BallotResult{}
			for _, r := range c.Received {
				b := r.Ballot.ballot(v.Tokens)
				received = append(received, b)
				results[b] = r.result(t, v.Tokens, vs)
			}
			// Sorting the ballots as received gives the lines of the file.
			sorted := prooflog.SortBallots(received)
			var content []byte
			var lineResults []prooflog.BallotResult
			for i, b := range sorted {
				if i >= len(c.Order) || received[c.Order[i]-1] != b {
					t.Fatalf("line %d is not received ballot %v", i+1, c.Order)
				}
				content = append(content, b.Line()...)
				lineResults = append(lineResults, results[b])
			}
			want := replaceTokens(v.Tokens, c.Content)
			if string(content) != want {
				t.Fatalf("the sorted ballots are not the file")
			}
			// The file reads back as the same ballots.
			read, broken := prooflog.ReadBallotLog([]byte(want), vs)
			if broken != nil {
				t.Fatalf("broken: %v", broken)
			}
			if len(read) != len(sorted) {
				t.Fatalf("%d ballots read, want %d", len(read), len(sorted))
			}
			for i := range read {
				if *read[i] != *sorted[i] {
					t.Errorf("line %d reads as another ballot", i+1)
				}
			}
			count := prooflog.CountBallots(read, lineResults)
			checkFilesAndResult(t, read, count, vs, c.Files, c.Count, c.ResultFile)
		})
	}
}

// encodeBase32Digits writes n in base32 with exactly digits characters,
// most significant first.
func encodeBase32Digits(n, digits int) string {
	const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	out := make([]byte, digits)
	for i := digits - 1; i >= 0; i-- {
		out[i] = alphabet[n%32]
		n /= 32
	}
	return string(out)
}

func TestVectorsGeneratedBallotLog(t *testing.T) {
	var v struct {
		Tokens    map[string]string `json:"tokens"`
		Generated struct {
			BallotLog     string       `json:"ballot_log"`
			ScopeString   string       `json:"scope_string"`
			LineTemplate  string       `json:"line_template"`
			Count         int          `json:"count"`
			Faces         []string     `json:"faces"`
			FirstScopedID string       `json:"first_scoped_id"`
			LastScopedID  string       `json:"last_scoped_id"`
			Files         []vectorFile `json:"files"`
			CountOf       vectorCount  `json:"count_of_ballots"`
			ResultFile    string       `json:"result_file"`
		} `json:"generated_ballot_log"`
	}
	load(t, "../../verifier/testdata/retired/ballot.json", &v)
	g := v.Generated
	vs := voteScopeOf(t, g.BallotLog, g.ScopeString)
	template := replaceTokens(v.Tokens, g.LineTemplate)
	var data []byte
	for n := 1; n <= g.Count; n++ {
		line := strings.ReplaceAll(template, "@SCOPED_ID@", encodeBase32Digits(n, 4)+strings.Repeat("0", 48))
		line = strings.ReplaceAll(line, "@FACE@", g.Faces[(n-1)%len(g.Faces)])
		data = append(data, line...) // the template ends with its LF
	}
	ballots, broken := prooflog.ReadBallotLog(data, vs)
	if broken != nil {
		t.Fatalf("broken: %v", broken)
	}
	if ballots[0].ScopedID != g.FirstScopedID || ballots[len(ballots)-1].ScopedID != g.LastScopedID {
		t.Fatalf("scoped IDs %s to %s", ballots[0].ScopedID, ballots[len(ballots)-1].ScopedID)
	}
	results := make([]prooflog.BallotResult, len(ballots))
	for i := range results {
		results[i] = prooflog.BallotResult{Valid: true}
	}
	checkFilesAndResult(t, ballots, prooflog.CountBallots(ballots, results), vs, g.Files, g.CountOf, g.ResultFile)
}

func TestVectorsBallotLogFiles(t *testing.T) {
	var v struct {
		Tokens map[string]string `json:"tokens"`
		Files  []struct {
			Name        string `json:"name"`
			BallotLog   string `json:"ballot_log"`
			ScopeString string `json:"scope_string"`
			Content     string `json:"content"`
			ContentHex  string `json:"content_hex"`
			Valid       bool   `json:"valid"`
			Line        int    `json:"line"`
			Code        string `json:"code"`
		} `json:"files"`
	}
	load(t, "../../verifier/testdata/retired/ballot.json", &v)
	for _, f := range v.Files {
		t.Run(f.Name, func(t *testing.T) {
			data := []byte(replaceTokens(v.Tokens, f.Content))
			if f.ContentHex != "" {
				var err error
				if data, err = hex.DecodeString(f.ContentHex); err != nil {
					t.Fatal(err)
				}
			}
			ballots, broken := prooflog.ReadBallotLog(data, voteScopeOf(t, f.BallotLog, f.ScopeString))
			if !f.Valid {
				if broken == nil {
					t.Fatalf("valid, want broken at line %d with %s", f.Line, f.Code)
				}
				if broken.Line != f.Line || broken.Code != f.Code {
					t.Errorf("broken at line %d with %s (%v), want line %d with %s", broken.Line, broken.Code, broken.Err, f.Line, f.Code)
				}
				return
			}
			if broken != nil {
				t.Fatalf("broken: %v", broken)
			}
			var again []byte
			for _, b := range ballots {
				again = append(again, b.Line()...)
			}
			if string(again) != string(data) {
				t.Error("the lines written again are not the file")
			}
		})
	}
}

// The count of the spec's own words: an invalid ballot after a valid one
// changes nothing, and a scoped_id without a valid ballot counts for
// nothing.
func TestCountBallotsLastValid(t *testing.T) {
	b := func(id, face string) *verifier.Ballot { return &verifier.Ballot{ScopedID: id, Face: face} }
	ballots := []*verifier.Ballot{b("A", "x"), b("A", "y"), b("A", "z"), b("B", "x"), b("C", "y")}
	valid, invalid := prooflog.BallotResult{Valid: true}, prooflog.BallotResult{Reason: prooflog.CodeProof}
	got := prooflog.CountBallots(ballots, []prooflog.BallotResult{valid, valid, invalid, invalid, valid})
	want := prooflog.BallotCount{Cards: 2, Faces: []prooflog.FaceVotes{{Face: "y", Votes: 2}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%+v, want %+v", got, want)
	}
	if fmt.Sprint(prooflog.CountBallots(nil, nil)) != fmt.Sprint(prooflog.BallotCount{}) {
		t.Error("count of no ballots")
	}
}
