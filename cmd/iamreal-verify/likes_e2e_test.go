//go:build iamrealtest

package main

// The test like logs of testdata/likes/ through the command with their
// real proofs, checked by bb, and their own CRL archive. The issuer keys of
// the test proofs and CRLs reach the command through -test-issuers, which
// exists only with the build tag iamrealtest:
//
//	IAMREAL_BB=<bb 6.0.0> go test -tags iamrealtest -run TestLikesEndToEnd ./cmd/iamreal-verify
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
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func TestLikesEndToEnd(t *testing.T) {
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
	data := filepath.Join("testdata", "likes")
	run1 := func(logDir string, testKeys bool, extra ...string) (int, string, string) {
		args := append([]string{"-bb", bb, "-crs", crs, "-proof-log", "test",
			"-crl-archive", filepath.Join(data, "crl")}, extra...)
		args = append(args, "-likes", logDir)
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

	// As generated (see testdata/README.md): on 2027-01-12, blue-magpie has
	// cards X and Y, only Y recent; Y's like dated more than 3 days after
	// its CRL is invalid. leopard-cat has Y, recent.
	logDir := filepath.Join(data, "log")
	code, out, errOut := run1(logDir, true)
	if code != exitAllValid {
		t.Fatalf("exit %d\n%s\n%s", code, out, errOut)
	}
	wantAll(t, out,
		"date: 2027-01-12\n",
		"\nblue-magpie: valid\nlike scope: iamreal-test:like-blue-magpie:0\nlikes: 4\n",
		"  2026-12-25  invalid root\n",
		"cards: 2\nrecent: 1\n",
		"\nleopard-cat: valid\nlike scope: iamreal-test:like-leopard-cat:0\nlikes: 1\n",
		"cards: 1\nrecent: 1\n",
		"likes.json: the same as the count\n",
	)
	if strings.Count(out, "  valid\n") != 4 {
		t.Errorf("not four valid likes:\n%s", out)
	}

	counts, err := os.ReadFile(filepath.Join(logDir, prooflog.LikeCountsFileName))
	if err != nil {
		t.Fatal(err)
	}
	file, err := os.ReadFile(filepath.Join(logDir, "blue-magpie", firstLF))
	if err != nil {
		t.Fatal(err)
	}
	// withMagpie writes likes.json and blue-magpie's like log made of
	// lines, without the like log of leopard-cat.
	withMagpie := func(lines [][]byte) string {
		dir := t.TempDir()
		os.MkdirAll(filepath.Join(dir, "blue-magpie"), 0o700)
		os.WriteFile(filepath.Join(dir, "blue-magpie", firstLF), bytes.Join(lines, nil), 0o600)
		os.WriteFile(filepath.Join(dir, prooflog.LikeCountsFileName), counts, 0o600)
		return dir
	}
	lines := bytes.SplitAfter(file, []byte("\n"))
	lines = lines[:len(lines)-1] // the empty piece after the last LF

	// One face, downloaded alone.
	code, out, errOut = run1(withMagpie(lines), true, "-face", "blue-magpie")
	if code != exitAllValid || !strings.Contains(out, "like logs: 1\n") || !strings.Contains(out, "likes.json: the same as the count\n") {
		t.Errorf("-face: exit %d\n%s\n%s", code, out, errOut)
	}

	// Y's like of 2026-12-20, its only valid one here, moved to
	// 2026-12-21: the proof signed the like code of the other challenge,
	// so it no longer verifies.
	var changed [][]byte
	for _, line := range lines {
		changed = append(changed, bytes.Replace(line, []byte(`"challenge":"2026-12-20.`), []byte(`"challenge":"2026-12-21.`), 1))
	}
	sameCard := -1 // the first of two adjacent lines of one card
	for i := 0; i+1 < len(lines); i++ {
		if bytes.Equal(lines[i][:120], lines[i+1][:120]) { // scope_string and scoped_id
			sameCard = i
		}
	}
	if len(lines) != 4 || sameCard < 0 || bytes.Equal(lines[1][:120], lines[2][:120]) {
		t.Fatalf("%d lines, two of one card at %d", len(lines), sameCard)
	}
	swapped := append([][]byte(nil), lines...)
	swapped[sameCard], swapped[sameCard+1] = swapped[sameCard+1], swapped[sameCard]
	unsorted := [][]byte{lines[2], lines[0], lines[1], lines[3]}
	for _, c := range []struct {
		name  string
		lines [][]byte
		want  []string
	}{
		{"a changed line", changed, []string{"  2026-12-21  invalid proof", "blue-magpie: cards: 2 in likes.json, 1 counted", "blue-magpie: recent: 1 in likes.json, 0 counted"}},
		{"a line removed", lines[1:], []string{"blue-magpie: likes: 4 in likes.json, 3 counted"}},
		{"two lines of one card swapped", swapped, []string{"blue-magpie: sha256 of 0000000000000000.jsonl:"}},
		{"not in order of scoped_id", unsorted, []string{"blue-magpie: broken at line 2: order", "likes.json: not compared: a like log is broken"}},
	} {
		code, out, errOut = run1(withMagpie(c.lines), true, "-face", "blue-magpie")
		if code != exitInvalid {
			t.Errorf("%s: exit %d\n%s\n%s", c.name, code, out, errOut)
		}
		wantAll(t, out, c.want...)
	}

	// With the issuer keys compiled into the program, every proof fails.
	code, out, errOut = run1(logDir, false)
	if code != exitInvalid || strings.Count(out, "invalid proof") != 5 || strings.Count(out, "cards: 0\nrecent: 0\n") != 2 {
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
