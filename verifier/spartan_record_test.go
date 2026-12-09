//go:build !iamrealnoir

package verifier_test

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

func TestSpartanRecordFormat(t *testing.T) {
	raw, err := os.ReadFile("../spec/vectors/record.json")
	if err != nil {
		t.Fatal(err)
	}
	var vectors struct {
		SMTRootFormat []struct {
			Name       string
			SMTRoot    string `json:"smt_root"`
			WellFormed bool   `json:"well_formed"`
		} `json:"smt_root_format"`
	}
	if err := json.Unmarshal(raw, &vectors); err != nil {
		t.Fatal(err)
	}
	for _, c := range vectors.SMTRootFormat {
		t.Run(c.Name, func(t *testing.T) {
			if _, err := verifier.ParseFieldHex(c.SMTRoot); (err == nil) != c.WellFormed {
				t.Fatalf("root %s: error %v, want well formed %t", c.SMTRoot, err, c.WellFormed)
			}
		})
	}

	// Line format allows all registered lengths independently of issuer and digest.
	r := verifier.Record{
		Seq: 1, ScopeString: "iamreal:public:0_______________", ScopedID: strings.Repeat("0", 52),
		Challenge: "2026-11-16.000G40R40M30E209185GR38E1W", Issuer: "G2",
		SMTRoot: strings.Repeat("0", 64), Circuit: strings.Repeat("0", 64),
	}
	for _, tc := range []struct {
		name string
		size int
		ok   bool
	}{
		{"G2 length", 112459, true},
		{"G3 length", 113003, true},
		{"Noir length", 14656, false},
		{"short G2 length", 112458, false},
		{"long G2 length with the same base64 size", 112460, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r.Proof = base64.StdEncoding.EncodeToString(make([]byte, tc.size))
			_, err := verifier.ParseLine(r.Line(), verifier.Production)
			if (err == nil) != tc.ok {
				t.Fatalf("proof length %d: error %v, want well formed %t", tc.size, err, tc.ok)
			}
		})
	}
}
