package verifier_test

// Tests against spec/vectors/like.json (like codes, lines) and the face IDs
// and like scopes of spec/vectors/scope.json.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

// likeTokens replaces every token of like.json in s.
func likeTokens(tokens map[string]string, s string) string {
	for k, v := range tokens {
		s = strings.ReplaceAll(s, k, v)
	}
	return s
}

func TestVectorsFaces(t *testing.T) {
	var v struct {
		Faces []struct {
			Face   string `json:"face"`
			Valid  bool   `json:"valid"`
			Reason string `json:"reason"`
		} `json:"faces"`
	}
	loadVectors(t, "scope.json", &v)
	if len(v.Faces) == 0 {
		t.Fatal("no faces")
	}
	for _, c := range v.Faces {
		t.Run(fmt.Sprintf("%q", c.Face), func(t *testing.T) {
			if got := verifier.ValidFace(c.Face); got != c.Valid {
				t.Errorf("valid %v, want %v (%s)", got, c.Valid, c.Reason)
			}
			// A like scope is made for a face ID, and for nothing else.
			_, err := verifier.NewLikeScope(verifier.Production, c.Face)
			if (err == nil) != c.Valid {
				t.Errorf("NewLikeScope: %v", err)
			}
		})
	}
}

func TestVectorsLikeScopes(t *testing.T) {
	var v struct {
		LikeScopes []struct {
			LikeLog     string `json:"like_log"`
			ScopeString string `json:"scope_string"`
			Accepted    bool   `json:"accepted"`
			Face        string `json:"face"`
			ScopePacked string `json:"scope_packed"`
			Reason      string `json:"reason"`
		} `json:"like_scopes"`
	}
	loadVectors(t, "scope.json", &v)
	if len(v.LikeScopes) == 0 {
		t.Fatal("no like scopes")
	}
	for _, c := range v.LikeScopes {
		t.Run(fmt.Sprintf("%s/%q", c.LikeLog, c.ScopeString), func(t *testing.T) {
			r := proofLogOf(t, c.LikeLog)
			ls, err := verifier.ParseLikeScope(r, c.ScopeString)
			if (err == nil) != c.Accepted {
				t.Fatalf("error %v, want accepted %v (%s)", err, c.Accepted, c.Reason)
			}
			// No proof log accepts a like scope string, accepted or not.
			for _, log := range []verifier.ProofLog{verifier.Production, verifier.Test} {
				if _, ok := verifier.LookupScope(log, c.ScopeString); ok && c.Accepted {
					t.Errorf("the %s proof log accepts it", log)
				}
			}
			if !c.Accepted {
				return
			}
			if ls.Face != c.Face || ls.String != c.ScopeString || ls.LikeLog != r {
				t.Errorf("got %+v", ls)
			}
			again, err := verifier.NewLikeScope(r, c.Face)
			if err != nil || again != ls {
				t.Errorf("NewLikeScope: %+v, %v", again, err)
			}
			p, err := verifier.ScopePacked(c.ScopeString)
			if err != nil || fieldHex(p) != c.ScopePacked {
				t.Errorf("scope_packed %s (%v), want %s", fieldHex(p), err, c.ScopePacked)
			}
		})
	}
}

func TestVectorsLikeCodes(t *testing.T) {
	var v struct {
		Codes []struct {
			Label          string `json:"label"`
			ScopeString    string `json:"scope_string"`
			Challenge      string `json:"challenge"`
			Preimage       string `json:"preimage"`
			PreimageSHA256 string `json:"preimage_sha256"`
			LikeCode       string `json:"like_code"`
			LikeCodePacked string `json:"like_code_packed"`
		} `json:"codes"`
		DeclarationCodes []struct {
			Accounts        []vectorAccount `json:"accounts"`
			DeclarationCode string          `json:"declaration_code"`
		} `json:"declaration_codes"`
	}
	loadVectors(t, "like.json", &v)
	if len(v.Codes) == 0 || len(v.DeclarationCodes) == 0 {
		t.Fatal("no codes")
	}
	for _, c := range v.Codes {
		t.Run(c.Label, func(t *testing.T) {
			if got := string(verifier.LikePreimage(c.ScopeString, c.Challenge)); got != c.Preimage {
				t.Errorf("preimage %q, want %q", got, c.Preimage)
			}
			if got := sha256Hex([]byte(c.Preimage)); got != c.PreimageSHA256 {
				t.Errorf("the vector's preimage has SHA-256 %s", got)
			}
			code := verifier.LikeCode(c.ScopeString, c.Challenge)
			if code != c.LikeCode {
				t.Errorf("like code %s, want %s", code, c.LikeCode)
			}
			if got := fieldHex(verifier.LikeCodePacked(code)); got != c.LikeCodePacked {
				t.Errorf("packed %s, want %s", got, c.LikeCodePacked)
			}
		})
	}
	// The declaration codes of the first case: those of a card proof with
	// the same scope string and challenge, none of them the like code.
	first := v.Codes[0]
	for _, d := range v.DeclarationCodes {
		accounts := accountsOf(d.Accounts)
		got := verifier.DeclarationCode(first.ScopeString, accounts, first.Challenge)
		if got != d.DeclarationCode {
			t.Errorf("declaration code of %v: %s, want %s", accounts, got, d.DeclarationCode)
		}
		if got == first.LikeCode {
			t.Errorf("declaration code of %v equals the like code", accounts)
		}
	}
}

func TestVectorsLikeLines(t *testing.T) {
	var v struct {
		Tokens map[string]string `json:"tokens"`
		Well   []struct {
			LikeLog     string `json:"like_log"`
			ScopeString string `json:"scope_string"`
			Line        string `json:"line"`
		} `json:"well_formed_lines"`
		Malformed []struct {
			LikeLog     string `json:"like_log"`
			ScopeString string `json:"scope_string"`
			Line        string `json:"line"`
			Reason      string `json:"reason"`
		} `json:"malformed_lines"`
	}
	loadVectors(t, "like.json", &v)
	if len(v.Well) == 0 || len(v.Malformed) == 0 {
		t.Fatal("no lines")
	}
	for i, c := range v.Well {
		t.Run(fmt.Sprintf("well formed %d", i+1), func(t *testing.T) {
			ls := likeScopeOf(t, c.LikeLog, c.ScopeString)
			line := likeTokens(v.Tokens, c.Line)
			l, err := verifier.ParseLikeLine([]byte(line), ls)
			if err != nil {
				t.Fatal(err)
			}
			if string(l.Line()) != line {
				t.Errorf("Line() differs from the line read")
			}
		})
	}
	for _, c := range v.Malformed {
		t.Run(c.Reason, func(t *testing.T) {
			ls := likeScopeOf(t, c.LikeLog, c.ScopeString)
			if _, err := verifier.ParseLikeLine([]byte(likeTokens(v.Tokens, c.Line)), ls); err == nil {
				t.Errorf("accepted (%s)", c.Reason)
			}
		})
	}
}

// likeScopeOf returns the like scope a like log of the vectors is read for.
func likeScopeOf(t *testing.T, likeLog, scopeString string) verifier.LikeScope {
	t.Helper()
	ls, err := verifier.ParseLikeScope(proofLogOf(t, likeLog), scopeString)
	if err != nil {
		t.Fatal(err)
	}
	return ls
}

// A like's public inputs are those of a record with the same fields, except
// the last: the like code in place of the declaration code.
func TestLikePublicInputs(t *testing.T) {
	r := testRecord()
	l := &verifier.Like{
		ScopeString: "iamreal:like-blue-magpie:0_____", ScopedID: r.ScopedID,
		Challenge: "2026-12-10.000G40R40M30E209185GR38E1W", Issuer: r.Issuer, SMTRoot: r.SMTRoot,
		Circuit: r.Circuit, Proof: r.Proof,
	}
	r.ScopeString, r.Challenge = l.ScopeString, l.Challenge
	_, want, err := verifier.PublicInputs(r)
	if err != nil {
		t.Fatal(err)
	}
	c, got, err := verifier.LikePublicInputs(l)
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
	// The packed like code of the example of spec/like.md.
	if h := fieldHex(got[len(got)-1]); h != "0x00314d34453054504a5038444553465038365a34433630534b3943515236354c" {
		t.Errorf("last input %s", h)
	}
	// A circuit of the other issuer is a rejection, as for a record.
	l.Issuer = "G2"
	if _, _, err := verifier.LikePublicInputs(l); err == nil {
		t.Error("G2 with the G3 circuit accepted")
	}
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
