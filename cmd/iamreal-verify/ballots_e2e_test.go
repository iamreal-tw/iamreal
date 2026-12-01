//go:build iamrealtest

package main

// The test ballot log of testdata/ballots/ through the command with its
// real proofs, checked by bb, and its own CRL archive. The issuer keys of
// the test proofs and CRLs reach the command through -test-issuers, which
// exists only with the build tag iamrealtest:
//
//	IAMREAL_BB=<bb 6.0.0> go test -tags iamrealtest -run TestBallotsEndToEnd ./cmd/iamreal-verify
//
// Without IAMREAL_BB the test is skipped. IAMREAL_CRS is read as in
// e2e_test.go.

import (
	"bytes"
	"crypto/rsa"
	"crypto/x509"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

func TestBallotsEndToEnd(t *testing.T) {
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
	data := filepath.Join("testdata", "ballots")
	run1 := func(logDir string, testKeys bool) (int, string, string) {
		args := []string{"-bb", bb, "-crs", crs, "-proof-log", "test", "-month", "2026-12",
			"-crl-archive", filepath.Join(data, "crl"), "-ballots", logDir}
		if testKeys {
			args = append([]string{"-test-issuers", data}, args...)
		}
		// Without -test-issuers the verifier has MOICA's keys; the CRL
		// archive still opens with the test keys, so only the proofs fail.
		d := deps{newVerifier, openArchive(func() ([]crl.NamedKey, error) { return issuerKeysIn(data) })}
		var out, errOut bytes.Buffer
		code := run(args, &out, &errOut, d)
		return code, out.String(), errOut.String()
	}

	// As generated: card X changes from blue-magpie to leopard-cat; card Y's
	// second ballot is dated more than 3 days after its CRL, so its first
	// counts.
	code, out, errOut := run1(filepath.Join(data, "log"), true)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s\n%s", code, out, errOut)
	}
	for _, want := range []string{"ballots: 4\n", "  leopard-cat  2\n", "cards: 2\n", "  blue-magpie  invalid root\n", "result.json: the same as the count\n"} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in\n%s", want, out)
		}
	}
	if strings.Count(out, "  valid\n") != 3 {
		t.Errorf("not three valid ballots:\n%s", out)
	}

	// Card X's change of mind changed to blue-magpie: the proof signed
	// leopard-cat, so it no longer verifies, and X's first ballot counts.
	file, err := os.ReadFile(filepath.Join(data, "log", "0000000000000000.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	result, err := os.ReadFile(filepath.Join(data, "log", "result.json"))
	if err != nil {
		t.Fatal(err)
	}
	var changed [][]byte
	for _, line := range bytes.SplitAfter(file, []byte("\n")) {
		if bytes.Contains(line, []byte(`"face":"leopard-cat","challenge":"2026-12-12.`)) {
			line = bytes.Replace(line, []byte(`"face":"leopard-cat"`), []byte(`"face":"blue-magpie"`), 1)
		}
		changed = append(changed, line)
	}
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "0000000000000000.jsonl"), bytes.Join(changed, nil), 0o600)
	os.WriteFile(filepath.Join(dir, "result.json"), result, 0o600)
	code, out, errOut = run1(dir, true)
	if code != exitInvalid || strings.Count(out, "  blue-magpie  invalid proof") != 1 ||
		!strings.Contains(out, "votes of blue-magpie: 0 in result.json, 1 counted") {
		t.Errorf("a changed ballot: exit %d\n%s\n%s", code, out, errOut)
	}

	// The other changes of the ticket, on the same file: each is pointed out.
	lines := bytes.SplitAfter(file, []byte("\n"))
	lines = lines[:len(lines)-1] // the empty piece after the last LF
	sameCard := -1               // the first of two adjacent lines of one card
	for i := 0; i+1 < len(lines); i++ {
		if bytes.Equal(lines[i][:120], lines[i+1][:120]) { // scope_string and scoped_id
			sameCard = i
		}
	}
	if len(lines) != 4 || sameCard < 0 {
		t.Fatalf("%d lines, two of one card at %d", len(lines), sameCard)
	}
	swapped := append([][]byte(nil), lines...)
	swapped[sameCard], swapped[sameCard+1] = swapped[sameCard+1], swapped[sameCard]
	unsorted := [][]byte{lines[3], lines[1], lines[2], lines[0]}
	for _, c := range []struct {
		name  string
		lines [][]byte
		want  string
	}{
		{"a line removed", lines[1:], "ballots: 4 in result.json, 3 counted"},
		{"two ballots of one card swapped", swapped, "sha256 of 0000000000000000.jsonl:"},
		{"not in order of scoped_id", unsorted, "ballot log: broken at line 2: order"},
	} {
		dir := t.TempDir()
		os.WriteFile(filepath.Join(dir, "0000000000000000.jsonl"), bytes.Join(c.lines, nil), 0o600)
		os.WriteFile(filepath.Join(dir, "result.json"), result, 0o600)
		code, out, errOut = run1(dir, true)
		if code != exitInvalid || !strings.Contains(out, c.want) {
			t.Errorf("%s: exit %d, want %q\n%s\n%s", c.name, code, c.want, out, errOut)
		}
	}

	// With the issuer keys compiled into the program, every proof fails.
	code, out, errOut = run1(filepath.Join(data, "log"), false)
	if code != exitInvalid || strings.Count(out, "invalid proof") != 4 || !strings.Contains(out, "cards: 0\n") {
		t.Errorf("MOICA's keys: exit %d\n%s\n%s", code, out, errOut)
	}
}

// issuerKeysIn reads issuer-G2.der and issuer-G3.der in dir.
func issuerKeysIn(dir string) ([]crl.NamedKey, error) {
	var out []crl.NamedKey
	for _, name := range []string{"G2", "G3"} {
		der, err := os.ReadFile(filepath.Join(dir, "issuer-"+name+".der"))
		if err != nil {
			return nil, err
		}
		k, err := x509.ParsePKIXPublicKey(der)
		if err != nil {
			return nil, err
		}
		out = append(out, crl.NamedKey{Name: name, Key: k.(*rsa.PublicKey)})
	}
	return out, nil
}
