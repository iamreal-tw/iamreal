package verifier_test

// Tests against testdata/retired/ballot.json, no longer in spec/vectors/, (face IDs, ballot codes, lines) and
// the vote scopes of testdata/retired/vote-scopes.json.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

// ballotTokens replaces every token of ballot.json in s.
func ballotTokens(tokens map[string]string, s string) string {
	for k, v := range tokens {
		s = strings.ReplaceAll(s, k, v)
	}
	return s
}

func TestVectorsVoteScopes(t *testing.T) {
	var v struct {
		VoteScopes []struct {
			BallotLog   string `json:"ballot_log"`
			ScopeString string `json:"scope_string"`
			Accepted    bool   `json:"accepted"`
			Month       string `json:"month"`
			ScopePacked string `json:"scope_packed"`
			Reason      string `json:"reason"`
		} `json:"vote_scopes"`
	}
	loadVectors(t, "../../verifier/testdata/retired/vote-scopes.json", &v)
	for _, c := range v.VoteScopes {
		t.Run(fmt.Sprintf("%s/%q", c.BallotLog, c.ScopeString), func(t *testing.T) {
			r := proofLogOf(t, c.BallotLog)
			vs, err := verifier.ParseVoteScope(r, c.ScopeString)
			if (err == nil) != c.Accepted {
				t.Fatalf("error %v, want accepted %v (%s)", err, c.Accepted, c.Reason)
			}
			if !c.Accepted {
				return
			}
			// No proof log accepts a vote scope string.
			for _, log := range []verifier.ProofLog{verifier.Production, verifier.Test} {
				if _, ok := verifier.LookupScope(log, c.ScopeString); ok {
					t.Errorf("the %s proof log accepts it", log)
				}
			}
			if vs.Month() != c.Month || vs.String != c.ScopeString || vs.BallotLog != r {
				t.Errorf("got %+v, month %s", vs, vs.Month())
			}
			again, err := verifier.NewVoteScope(r, vs.Year, vs.MonthNumber)
			if err != nil || again != vs {
				t.Errorf("NewVoteScope: %+v, %v", again, err)
			}
			p, err := verifier.ScopePacked(c.ScopeString)
			if err != nil || fieldHex(p) != c.ScopePacked {
				t.Errorf("scope_packed %s (%v), want %s", fieldHex(p), err, c.ScopePacked)
			}
		})
	}
}

func TestVectorsBallotFaces(t *testing.T) {
	var v struct {
		Faces []struct {
			Face   string `json:"face"`
			Valid  bool   `json:"valid"`
			Reason string `json:"reason"`
		} `json:"faces"`
	}
	loadVectors(t, "../../verifier/testdata/retired/ballot.json", &v)
	for _, c := range v.Faces {
		t.Run(fmt.Sprintf("%q", c.Face), func(t *testing.T) {
			if got := verifier.ValidFace(c.Face); got != c.Valid {
				t.Errorf("valid %v, want %v (%s)", got, c.Valid, c.Reason)
			}
		})
	}
}

func TestVectorsBallotCodes(t *testing.T) {
	var v struct {
		Codes []struct {
			Label            string `json:"label"`
			ScopeString      string `json:"scope_string"`
			Face             string `json:"face"`
			Challenge        string `json:"challenge"`
			Preimage         string `json:"preimage"`
			PreimageSHA256   string `json:"preimage_sha256"`
			BallotCode       string `json:"ballot_code"`
			BallotCodePacked string `json:"ballot_code_packed"`
		} `json:"codes"`
		DeclarationCodes []struct {
			Accounts        []vectorAccount `json:"accounts"`
			DeclarationCode string          `json:"declaration_code"`
		} `json:"declaration_codes"`
	}
	loadVectors(t, "../../verifier/testdata/retired/ballot.json", &v)
	for _, c := range v.Codes {
		t.Run(c.Label, func(t *testing.T) {
			if got := string(verifier.BallotPreimage(c.ScopeString, c.Face, c.Challenge)); got != c.Preimage {
				t.Errorf("preimage %q, want %q", got, c.Preimage)
			}
			if got := sha256Hex([]byte(c.Preimage)); got != c.PreimageSHA256 {
				t.Errorf("the vector's preimage has SHA-256 %s", got)
			}
			code := verifier.BallotCode(c.ScopeString, c.Face, c.Challenge)
			if code != c.BallotCode {
				t.Errorf("ballot code %s, want %s", code, c.BallotCode)
			}
			if got := fieldHex(verifier.BallotCodePacked(code)); got != c.BallotCodePacked {
				t.Errorf("packed %s, want %s", got, c.BallotCodePacked)
			}
		})
	}
	// The declaration codes of the case whose face is alice: those of a
	// card proof with the same scope string and challenge, none of them the
	// ballot code.
	for _, c := range v.Codes {
		if c.Face != "alice" {
			continue
		}
		for _, d := range v.DeclarationCodes {
			accounts := accountsOf(d.Accounts)
			got := verifier.DeclarationCode(c.ScopeString, accounts, c.Challenge)
			if got != d.DeclarationCode {
				t.Errorf("declaration code of %v: %s, want %s", accounts, got, d.DeclarationCode)
			}
			if got == c.BallotCode {
				t.Errorf("declaration code of %v equals the ballot code", accounts)
			}
		}
		return
	}
	t.Error("no case of `codes` has the face alice")
}

func TestVectorsBallotLines(t *testing.T) {
	var v struct {
		Tokens map[string]string `json:"tokens"`
		Well   []struct {
			BallotLog   string `json:"ballot_log"`
			ScopeString string `json:"scope_string"`
			Line        string `json:"line"`
		} `json:"well_formed_lines"`
		Malformed []struct {
			BallotLog   string `json:"ballot_log"`
			ScopeString string `json:"scope_string"`
			Line        string `json:"line"`
			Reason      string `json:"reason"`
		} `json:"malformed_lines"`
	}
	loadVectors(t, "../../verifier/testdata/retired/ballot.json", &v)
	for i, c := range v.Well {
		t.Run(fmt.Sprintf("well formed %d", i+1), func(t *testing.T) {
			vs := voteScopeOf(t, c.BallotLog, c.ScopeString)
			line := ballotTokens(v.Tokens, c.Line)
			b, err := verifier.ParseBallotLine([]byte(line), vs)
			if err != nil {
				t.Fatal(err)
			}
			if string(b.Line()) != line {
				t.Errorf("Line() differs from the line read")
			}
		})
	}
	for _, c := range v.Malformed {
		t.Run(c.Reason, func(t *testing.T) {
			vs := voteScopeOf(t, c.BallotLog, c.ScopeString)
			if _, err := verifier.ParseBallotLine([]byte(ballotTokens(v.Tokens, c.Line)), vs); err == nil {
				t.Errorf("accepted (%s)", c.Reason)
			}
		})
	}
}

// voteScopeOf returns the vote scope a ballot log of the vectors is read for.
func voteScopeOf(t *testing.T, ballotLog, scopeString string) verifier.VoteScope {
	t.Helper()
	vs, err := verifier.ParseVoteScope(proofLogOf(t, ballotLog), scopeString)
	if err != nil {
		t.Fatal(err)
	}
	return vs
}

// A ballot's public inputs are those of a record with the same fields,
// except the last: the ballot code in place of the declaration code.
func TestBallotPublicInputs(t *testing.T) {
	r := testRecord()
	b := &verifier.Ballot{
		ScopeString: "iamreal:faces-2026-12:0________", ScopedID: r.ScopedID, Face: "blue-magpie",
		Challenge: "2026-12-10.000G40R40M30E209185GR38E1W", Issuer: r.Issuer, SMTRoot: r.SMTRoot,
		Circuit: r.Circuit, Proof: r.Proof,
	}
	r.ScopeString, r.Challenge = b.ScopeString, b.Challenge
	_, want, err := verifier.PublicInputs(r)
	if err != nil {
		t.Fatal(err)
	}
	c, got, err := verifier.BallotPublicInputs(b)
	if err != nil {
		t.Fatal(err)
	}
	if c.Name != "card_proof_rs4096" || len(got) != len(want) {
		t.Fatalf("circuit %s, %d inputs, want %d", c.Name, len(got), len(want))
	}
	for i := range len(want) - 1 {
		if got[i] != want[i] {
			t.Errorf("input %d differs from the record's", i)
		}
	}
	// The packed ballot code of the example of spec/ballot.md.
	if h := fieldHex(got[len(got)-1]); h != "0x00345948474634563050353439354144484530454839505a3558303559443856" {
		t.Errorf("last input %s", h)
	}
	// A circuit of the other issuer is a rejection, as for a record.
	b.Issuer = "G2"
	if _, _, err := verifier.BallotPublicInputs(b); err == nil {
		t.Error("G2 with the G3 circuit accepted")
	}
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
