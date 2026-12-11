//go:build iamrealtest

package main

// The synthetic test log through the public CLI and native Spartan2
// verifier. The iamrealtest build recognizes synthetic issuer keys.
import (
	"encoding/json"
	"errors"
	"math/big"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

func nativeSpartanConfig(t *testing.T) verifier.Config {
	t.Helper()
	bin := os.Getenv("IAMREAL_SPARTAN_VERIFY")
	keys := os.Getenv("IAMREAL_SPARTAN_KEY_DIR")
	if bin == "" || keys == "" {
		t.Skip("set IAMREAL_SPARTAN_VERIFY and IAMREAL_SPARTAN_KEY_DIR")
	}
	return verifier.Config{SpartanVerify: bin, KeyDir: keys}
}

func TestEndToEnd(t *testing.T) {
	cfg := nativeSpartanConfig(t)
	args := []string{"-spartan-verify", cfg.SpartanVerify, "-vk-dir", cfg.KeyDir}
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
	t.Run("account list changes", func(t *testing.T) {
		v, err := verifier.NewWithIssuers(cfg, moduli)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if err := v.Close(); err != nil {
				t.Error(err)
			}
		})
		testProofAccountChanges(t, v)
	})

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

func testProofAccountChanges(t *testing.T, v *verifier.Verifier) {
	t.Helper()
	record := readSpartanProofLog(t)[1]
	if len(record.Accounts) != 2 {
		t.Fatal("expected the fixture proof with two accounts")
	}
	if err := v.VerifyRecord(record); err != nil {
		t.Fatalf("original proof: %v", err)
	}
	// Call VerifyRecord directly so the proof still has to bind the list
	// when a mutation violates the line format (duplicate or unordered platforms).
	for _, tc := range []struct {
		name   string
		change func([]verifier.Account) []verifier.Account
	}{
		{"rename", func(a []verifier.Account) []verifier.Account {
			a[1].Username = "bob"
			return a
		}},
		{"change platform", func(a []verifier.Account) []verifier.Account {
			a[1].Platform = "test-example"
			return a
		}},
		{"remove", func(a []verifier.Account) []verifier.Account { return a[1:] }},
		{"add", func(a []verifier.Account) []verifier.Account {
			extra := a[1]
			extra.Username = "bob"
			return append(a, extra)
		}},
		{"reverse order", func(a []verifier.Account) []verifier.Account {
			slices.Reverse(a)
			return a
		}},
		{"clear", func([]verifier.Account) []verifier.Account { return nil }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			changed := *record
			changed.Accounts = tc.change(slices.Clone(record.Accounts))
			var rejection *verifier.Rejection
			if err := v.VerifyRecord(&changed); !errors.As(err, &rejection) ||
				rejection.Reason != "spartan-verify rejected the proof or its public inputs" {
				t.Fatalf("expected the native verifier to reject the changed account list, got %v", err)
			}
		})
	}
}

func TestRedactedDirectory(t *testing.T) {
	cfg := nativeSpartanConfig(t)
	args := []string{"-spartan-verify", cfg.SpartanVerify, "-vk-dir", cfg.KeyDir, "-json", "-proof-log", "test",
		"-crl-archive", filepath.Join(spartanFixtures, "archive"), "-test-issuers", spartanFixtures}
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
