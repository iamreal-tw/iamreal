//go:build iamrealtest

package main

// The test log of testdata/ through the command with its real proofs,
// checked by bb, and the CRL archive of testdata/. The issuer keys of the
// test proofs reach the verifier through verifier.NewWithIssuers, which
// exists only with the build tag iamrealtest:
//
//	IAMREAL_BB=<bb 6.0.0> go test -tags iamrealtest ./cmd/iamreal-verify
//
// Without IAMREAL_BB the test is skipped. IAMREAL_CRS may name a directory
// holding bn254_g1.dat; without it the test writes that file (the point
// (1, 2)) itself, and verifier.New checks its SHA-256 either way.

import (
	"encoding/json"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

func TestEndToEnd(t *testing.T) {
	bb := os.Getenv("IAMREAL_BB")
	if bb == "" {
		t.Skip("IAMREAL_BB is not set: no bb to run")
	}
	crs := os.Getenv("IAMREAL_CRS")
	if crs == "" {
		crs = t.TempDir()
		point := make([]byte, 64)
		point[31], point[63] = 1, 2
		if err := os.WriteFile(filepath.Join(crs, verifier.CRSFile), point, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	keys, err := testIssuerKeys()
	if err != nil {
		t.Fatal(err)
	}
	moduli := map[string]*big.Int{}
	for _, k := range keys {
		moduli[k.Name] = k.Key.N
	}
	mk := func(cfg verifier.Config) (proofVerifier, error) { return verifier.NewWithIssuers(cfg, moduli) }
	runArchiveCases(t, mk, "-bb", bb, "-crs", crs)

	// With the issuer keys compiled into the program, every proof fails.
	proofLogFile := filepath.Join("testdata", "proof-log.jsonl")
	a := []string{"-bb", bb, "-crs", crs, "-proof-log", "test", "-crl-archive", filepath.Join("testdata", "archive"), proofLogFile}
	var out, errOut strings.Builder
	prod := func(cfg verifier.Config) (proofVerifier, error) { return verifier.New(cfg) }
	if code := run(a, &out, &errOut, deps{prod, openArchive(testIssuerKeys)}); code != exitInvalid ||
		strings.Count(out.String(), "invalid proof") != 3 {
		t.Errorf("MOICA's keys: exit %d\n%s\n%s", code, out.String(), errOut.String())
	}
}

func TestRedactedDirectory(t *testing.T) {
	bb := os.Getenv("IAMREAL_BB")
	if bb == "" {
		t.Skip("IAMREAL_BB is not set")
	}
	crs := t.TempDir()
	point := make([]byte, 64)
	point[31], point[63] = 1, 2
	if err := os.WriteFile(filepath.Join(crs, verifier.CRSFile), point, 0600); err != nil {
		t.Fatal(err)
	}
	keys, err := testIssuerKeys()
	if err != nil {
		t.Fatal(err)
	}
	moduli := map[string]*big.Int{}
	for _, k := range keys {
		moduli[k.Name] = k.Key.N
	}
	verify := func(cfg verifier.Config) (proofVerifier, error) { return verifier.NewWithIssuers(cfg, moduli) }
	// Re-enable archive rebuilding in #1317 when these proofs use the new roots.
	args := []string{"-crl-trust-index", "-json", "-bb", bb, "-crs", crs, "-proof-log", "test", "-crl-archive", "testdata/archive"}
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS("testdata/redacted")); err != nil {
		t.Fatal(err)
	}
	history := filepath.Join(dir, "redactions.jsonl")
	original, err := os.ReadFile(history)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, data   string
		validRecords bool
	}{
		{"declared", string(original), true},
		{"one line removed", strings.SplitN(string(original), "\n", 2)[1], false},
		{"kind changed", strings.Replace(string(original), "refresh", "switch", 1), false},
		{"no declaration", "", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			if err := os.WriteFile(history, []byte(c.data), 0600); err != nil {
				t.Fatal(err)
			}
			var out, diagnostics strings.Builder
			code := run(append(args, dir), &out, &diagnostics, deps{verify, openArchive(testIssuerKeys)})
			var result jsonReport
			if err := json.Unmarshal([]byte(out.String()), &result); err != nil {
				t.Fatalf("%v: %s", err, diagnostics.String())
			}
			if c.validRecords {
				// The proofs and redactions verify. The fixture's Noir card state
				// file is outside the published scoped ID format until #1317.
				if code != exitInvalid || !strings.Contains(diagnostics.String(), "card-state/2026-11-24.jsonl: broken at line 1: line (scoped_id: value exceeds 248 bits)") {
					t.Fatalf("Noir card state file: exit %d %s", code, diagnostics.String())
				}
				if !result.Valid || len(result.Results) != 3 || result.RedactedDeclarations == nil || *result.RedactedDeclarations != 2 || !result.Results[2].Kinds[1].Redacted {
					t.Fatalf("exit %d %s %s", code, out.String(), diagnostics.String())
				}
				for _, record := range result.Results {
					if !record.Valid {
						t.Fatalf("seq %d did not verify: %s", record.Seq, out.String())
					}
				}
				for _, scope := range *result.State {
					if len(scope.Accounts) != 0 {
						t.Fatalf("unexpected username index: %v", scope.Accounts)
					}
				}
			} else if code != exitInvalid || result.Code != "redactions" {
				t.Fatalf("exit %d %s %s", code, out.String(), diagnostics.String())
			}
		})
	}
}
