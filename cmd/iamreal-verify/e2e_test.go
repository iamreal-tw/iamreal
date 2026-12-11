//go:build iamrealtest && !iamrealnoir

package main

// The synthetic test log through the public CLI and native Spartan2
// verifier. The iamrealtest build recognizes synthetic issuer keys.
import (
	"encoding/json"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

func nativeSpartanFlags(t *testing.T) []string {
	t.Helper()
	bin := os.Getenv("IAMREAL_SPARTAN_VERIFY")
	keys := os.Getenv("IAMREAL_SPARTAN_KEY_DIR")
	if bin == "" || keys == "" {
		t.Skip("set IAMREAL_SPARTAN_VERIFY and IAMREAL_SPARTAN_KEY_DIR")
	}
	return []string{"-spartan-verify", bin, "-vk-dir", keys}
}

func TestEndToEnd(t *testing.T) {
	args := nativeSpartanFlags(t)
	keys, err := spartanFixtureIssuerKeys()
	if err != nil {
		t.Fatal(err)
	}
	moduli := map[string]*big.Int{}
	for _, k := range keys {
		moduli[k.Name] = k.Key.N
	}
	mk := func(cfg verifier.Config) (proofVerifier, error) { return verifier.NewWithIssuers(cfg, moduli) }
	runArchiveCases(t, mk, args...)

	// With the issuer keys compiled into the program, every proof fails.
	proofLogFile := filepath.Join(spartanFixtures, "proof-log.jsonl")
	a := append(args, "-proof-log", "test", "-crl-archive", filepath.Join(spartanFixtures, "archive"), proofLogFile)
	var out, errOut strings.Builder
	prod := func(cfg verifier.Config) (proofVerifier, error) { return verifier.New(cfg) }
	if code := run(a, &out, &errOut, deps{prod, openArchive(spartanFixtureIssuerKeys)}); code != exitInvalid ||
		strings.Count(out.String(), "invalid proof") != 3 {
		t.Errorf("MOICA's keys: exit %d\n%s\n%s", code, out.String(), errOut.String())
	}
}

func TestRedactedDirectory(t *testing.T) {
	args := append(nativeSpartanFlags(t), "-json", "-proof-log", "test",
		"-crl-archive", filepath.Join(spartanFixtures, "archive"), "-test-issuers", spartanFixtures)
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(filepath.Join(spartanFixtures, "redacted"))); err != nil {
		t.Fatal(err)
	}
	history := filepath.Join(dir, "redactions.jsonl")
	original, err := os.ReadFile(history)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, data string
		valid      bool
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
			code := run(append(args, dir), &out, &diagnostics, deps{newVerifier, openArchive(crl.MOICAKeys)})
			var result jsonReport
			if err := json.Unmarshal([]byte(out.String()), &result); err != nil {
				t.Fatalf("%v: %s", err, diagnostics.String())
			}
			if c.valid {
				if code != exitAllValid || result.RedactedDeclarations == nil || *result.RedactedDeclarations != 2 || !result.Results[2].Kinds[1].Redacted {
					t.Fatalf("exit %d %s %s", code, out.String(), diagnostics.String())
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
