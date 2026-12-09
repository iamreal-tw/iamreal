//go:build !iamrealnoir

package main

// Reading a log directory that the back end wrote (worker/, the full
// log files and their record hash lists it moved to the data bucket):
// worker/test/proof-log-files.test.ts copies the bucket's log directory to
// a directory, runs this test on it, and reads what the command printed.
//
// The two implementations do not import each other (CLAUDE.md); what they
// exchange here is the log directory itself, as spec/record.md writes
// it, and the command's own output.

import (
	"bytes"
	"crypto/rsa"
	"crypto/x509"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

// TestWorkerDirectory runs the command, with the fake verifier and archive
// of stand_in_test.go, on the log directory named by
// IAMREAL_WORKER_DIRECTORY, as a test log, and writes its JSON output to
// verify.json and what it printed for people to verify.txt, both next to
// the directory. It is skipped without the variable. The records of the
// directory carry placeholder proofs: the fake verifier accepts every
// record, and the fake archive knows every root as that of a CRL dated
// 2026-11-16.
func TestWorkerDirectory(t *testing.T) {
	dir := os.Getenv("IAMREAL_WORKER_DIRECTORY")
	if dir == "" {
		t.Skip("IAMREAL_WORKER_DIRECTORY is not set: worker/test/proof-log-files.test.ts sets it")
	}
	var out, errOut bytes.Buffer
	args := []string{"-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-crl-archive", "archive", "-proof-log", "test", "-json"}
	code := run(append(args, dir), &out, &errOut, fakeDeps(allVerify{}, everyRoot{}))
	if code == exitError {
		t.Fatalf("the check could not be made: %s", errOut.String())
	}
	for name, text := range map[string]string{"verify.json": out.String(), "verify.txt": errOut.String(), "verify.code": strconv.Itoa(code)} {
		if err := os.WriteFile(filepath.Join(filepath.Dir(dir), name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

// TestWorkerData runs the command as it runs by default, on everything the
// back end published (worker/test/publication-verify.test.ts): the directory
// named by IAMREAL_WORKER_DATA holds data/ with the record and CRL files
// and a saved fingerprint file. The command rebuilds the hash lists, then
// the test adds the other derived files from derived/ (including the
// rebuilt card states, the CRL index and patches) for full re-verification.
// issuers/ holds the two keys that sign the archive's CRLs (issuer-G2.der,
// issuer-G3.der, SubjectPublicKeyInfo). The default invocation checks the CRL
// transfers and rebuilding. The second reads the published Noir index to
// verify the records, their lists, card states and summaries during migration.
// The two sets of results have the prefixes rebuilt and verify, respectively.
//
// data/ is served by a local HTTP server, as the data domain serves the
// bucket, so that the command reads it as it reads a URL: each issuer
// key's first CRL whole, every later one from the CRL patch the mirror wrote
// in crl/patches/ (README.md, "下載"). A local directory would be read
// whole.
//
// The records carry placeholder proofs, so the proof verifier is the fake
// one of stand_in_test.go, which accepts every record. Everything else is the
// command's own: the record rules, the fingerprints, the lists, the
// comparison of the card state file, the CRL archive and its dates.
func TestWorkerData(t *testing.T) {
	dir := os.Getenv("IAMREAL_WORKER_DATA")
	if dir == "" {
		t.Skip("IAMREAL_WORKER_DATA is not set: worker/test/publication-verify.test.ts sets it")
	}
	data := filepath.Join(dir, "data")
	var out, errOut bytes.Buffer
	if code := run([]string{"rebuild-hash-lists", "-proof-log", "test", filepath.Join(data, "proof-log")}, &out, &errOut, deps{}); code != exitAllValid {
		t.Fatalf("rebuilding hash lists: exit %d: %s", code, errOut.String())
	}
	if err := os.CopyFS(data, os.DirFS(filepath.Join(dir, "derived"))); err != nil {
		t.Fatal(err)
	}
	runOnWorkerData(t, dir, "rebuilt")
	// The mirror still publishes Noir roots. Re-enable default verification of
	// those records in #1325. The first run still downloads and applies patches.
	runOnWorkerData(t, dir, "verify", "-crl-trust-index")
}

// Serve the published files, run the verifier and keep its output under prefix.
func runOnWorkerData(t *testing.T, dir, prefix string, flags ...string) {
	t.Helper()
	var keys []crl.NamedKey
	for _, name := range []string{"G2", "G3"} {
		der, err := os.ReadFile(filepath.Join(dir, "issuers", "issuer-"+name+".der"))
		if err != nil {
			t.Fatal(err)
		}
		k, err := x509.ParsePKIXPublicKey(der)
		if err != nil {
			t.Fatal(err)
		}
		keys = append(keys, crl.NamedKey{Name: name, Key: k.(*rsa.PublicKey)})
	}
	srv := httptest.NewServer(http.FileServer(http.Dir(filepath.Join(dir, "data"))))
	defer srv.Close()
	var out, errOut bytes.Buffer
	mk := func(verifier.Config) (proofVerifier, error) { return allVerify{}, nil }
	code := run(append([]string{"-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-proof-log", "test", "-json"}, append(flags, "-data", srv.URL+"/")...),
		&out, &errOut, deps{mk, openArchive(func() ([]crl.NamedKey, error) { return keys, nil })})
	for name, text := range map[string]string{prefix + ".json": out.String(), prefix + ".txt": errOut.String(), prefix + ".code": strconv.Itoa(code)} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
