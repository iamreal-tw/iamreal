//go:build !iamrealnoir

package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func TestRecoveryEarlierPublicationWithRedactions(t *testing.T) {
	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(filepath.Join(spartanFixtures, "redacted"))); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, fingerprintsFileName))
	if err != nil {
		t.Fatal(err)
	}
	later, err := parseFingerprintLine(raw)
	if err != nil {
		t.Fatal(err)
	}
	later.Count++
	later.Date, _ = verifier.ParseDate("2026-11-25")
	// A later independent publication can anchor additional records.
	next := sha256.Sum256([]byte("fourth independent record"))
	later.Fingerprint = prooflog.NextFingerprint(later.Fingerprint, hex.EncodeToString(next[:]))
	independent := t.TempDir()
	if err := os.WriteFile(filepath.Join(independent, fingerprintsFileName), append(bytes.Clone(raw), later.line()...), 0o600); err != nil {
		t.Fatal(err)
	}
	var out, diagnostics bytes.Buffer
	d := fakeDeps(allVerify{}, everyRoot{})
	d.archive = openArchive(spartanFixtureIssuerKeys)
	status := run([]string{"-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-proof-log", "test", "-crl-archive", filepath.Join(spartanFixtures, "archive"), "-recovery-fingerprints", filepath.Join(independent, fingerprintsFileName), dir}, &out, &diagnostics, d)
	msg := diagnostics.String()
	if status != 0 || !strings.Contains(msg, "rebuilding") || !strings.Contains(msg, "independent redaction prefix checked: 3 lines") {
		t.Fatalf("exit %d: %s %s", status, msg, out.String())
	}
}
