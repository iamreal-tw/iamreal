package main

// The test log and CRL archive of testdata/ (see its README.md) with the
// real archive and a fake proof verifier. e2e_test.go runs the same with the
// real verifier and Spartan2.

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

// archiveCase is a copy of testdata/spartan/archive changed by edit, and what the
// command gives with it.
type archiveCase struct {
	name       string
	edit       func(t *testing.T, dir string)
	trustIndex bool
	exit       int
	records    []string // the per-record lines of the output, if exit is not exitError
	stderr     []string // substrings of the standard error
	// diffs is the number of differences between the index and the files
	// the command reports; it then continues with the rebuilt index.
	diffs int
}

func archiveCases() []archiveCase {
	return []archiveCase{
		{name: "full", exit: exitAllValid, records: allValid, stderr: []string{"rebuilding"}},
		{name: "trust index", trustIndex: true, exit: exitAllValid, records: allValid, stderr: []string{"trusting"}},
		// Record 3 (2026-11-24) fits only C (2026-11-21); record 2
		// (2026-11-21) still fits B (2026-11-20), which has the same root.
		{name: "without C", edit: removeCRL(crlC, true), exit: exitInvalid,
			records: []string{"1 valid threads first", "2 valid test-example first, threads first", "3 invalid root"}},
		{name: "without C, trust index", edit: removeCRL(crlC, true), trustIndex: true, exit: exitInvalid,
			records: []string{"1 valid threads first", "2 valid test-example first, threads first", "3 invalid root"}},
		{name: "without B", edit: removeCRL(crlB, true), exit: exitAllValid, records: allValid},
		{name: "without A", edit: removeCRL(crlA, true), exit: exitInvalid,
			records: []string{"1 invalid root", "2 valid test-example first, threads first", "3 valid test-example withdraw, threads refresh"}},
		// The index still lists C: rebuilding reports the difference and
		// goes on without C, so record 3 loses its CRL; trusting the index
		// does not notice.
		{name: "C removed, index unchanged", edit: removeCRL(crlC, false), exit: exitInvalid,
			records: []string{"1 valid threads first", "2 valid test-example first, threads first", "3 invalid root"},
			stderr:  []string{"the index lists a file the archive does not have: {\"issuer\":\"G3\",\"crl_number\":\"2026112105\""}, diffs: 1},
		{name: "C removed, index unchanged, trust index", edit: removeCRL(crlC, false), trustIndex: true,
			exit: exitAllValid, records: allValid},
		// C's root changed in the index: rebuilding reports it and answers
		// from the files, so every record is valid but the exit status is 1;
		// trusting the index, record 3 loses its CRL.
		{name: "C's root changed", edit: changeRoot(crlC), exit: exitInvalid, records: allValid,
			stderr: []string{"the index differs from the files"}, diffs: 1},
		{name: "C's root changed, trust index", edit: changeRoot(crlC), trustIndex: true, exit: exitInvalid,
			records: []string{"1 valid threads first", "2 valid test-example first, threads first", "3 invalid root"}},
		// A file the index does not list: it is not usable, so the result
		// does not change, but the difference is reported.
		{name: "extra file", edit: func(t *testing.T, dir string) {
			os.WriteFile(filepath.Join(dir, "junk"), []byte("x"), 0o600)
		}, exit: exitInvalid, records: allValid,
			stderr: []string{"the archive has a file the index does not list: {\"issuer\":\"-\""}, diffs: 1},
		// Every difference is reported, not only the first.
		{name: "three differences", edit: func(t *testing.T, dir string) {
			changeRoot(crlA)(t, dir)
			removeCRL(crlC, false)(t, dir)
			os.WriteFile(filepath.Join(dir, "junk"), []byte("x"), 0o600)
		}, exit: exitInvalid, records: []string{"1 valid threads first", "2 valid test-example first, threads first", "3 invalid root"},
			stderr: []string{"the index differs from the files", "the index lists a file the archive does not have",
				"the archive has a file the index does not list"}, diffs: 3},
		// No index: rebuilding reports it once and answers from the files;
		// trusting the index, there is nothing to trust.
		{name: "no index", edit: removeIndex, exit: exitInvalid, records: allValid,
			stderr: []string{"iamreal-verify: CRL archive: index.jsonl is missing\n"}, diffs: 1},
		{name: "no index, trust index", edit: removeIndex, trustIndex: true, exit: exitError,
			stderr: []string{crl.IndexFileName}},
		// Line 1 (A's) not as the spec writes it: rebuilding reports the
		// line, and A's file as one the index does not list.
		{name: "index not as the spec writes it", edit: breakLine1, exit: exitInvalid, records: allValid,
			stderr: []string{"index.jsonl line 1 is not as the spec writes it (issuer \"g2\"",
				"the archive has a file the index does not list: {\"issuer\":\"G2\""}, diffs: 2},
		{name: "index not as the spec writes it, trust index", edit: breakLine1, trustIndex: true, exit: exitError,
			stderr: []string{"index line 1"}},
		// An index that cannot be split into lines: reported once.
		{name: "index without the last LF", edit: func(t *testing.T, dir string) {
			editIndex(t, dir, func(b []byte) []byte { return b[:len(b)-1] })
		}, exit: exitInvalid, records: allValid,
			stderr: []string{"index.jsonl cannot be split into lines: does not end in LF"}, diffs: 1},
	}
}

func removeIndex(t *testing.T, dir string) {
	if err := os.Remove(filepath.Join(dir, crl.IndexFileName)); err != nil {
		t.Fatal(err)
	}
}

func breakLine1(t *testing.T, dir string) {
	editIndex(t, dir, func(b []byte) []byte { return bytes.Replace(b, []byte(`"G2"`), []byte(`"g2"`), 1) })
}

// editPublishedCRL edits the matching line of the published test index.
func editPublishedCRL(t *testing.T, dir, name string, edit func([]crl.IndexLine, int) []crl.IndexLine) {
	t.Helper()
	der, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(der))
	editIndex(t, dir, func(b []byte) []byte {
		lines, err := crl.ParseIndex(b)
		if err != nil {
			t.Fatal(err)
		}
		i := slices.IndexFunc(lines, func(line crl.IndexLine) bool { return line.SHA256 == digest })
		if i < 0 {
			t.Fatalf("no index entry for %s", name)
		}
		return crl.FormatIndex(edit(lines, i))
	})
}

// removeCRL removes a CRL from the archive, and its line from the index if reindex.
func removeCRL(name string, reindex bool) func(*testing.T, string) {
	return func(t *testing.T, dir string) {
		t.Helper()
		if reindex {
			editPublishedCRL(t, dir, name, func(lines []crl.IndexLine, i int) []crl.IndexLine {
				return slices.Delete(lines, i, i+1)
			})
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil {
			t.Fatal(err)
		}
	}
}

// changeRoot replaces the published root with zeros.
func changeRoot(name string) func(*testing.T, string) {
	return func(t *testing.T, dir string) {
		t.Helper()
		editPublishedCRL(t, dir, name, func(lines []crl.IndexLine, i int) []crl.IndexLine {
			lines[i].Root = strings.Repeat("0", 64)
			return lines
		})
	}
}

func editIndex(t *testing.T, dir string, f func([]byte) []byte) {
	t.Helper()
	path := filepath.Join(dir, crl.IndexFileName)
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, f(b), 0o600); err != nil {
		t.Fatal(err)
	}
}

// copyTestArchive copies testdata/spartan/archive into a new directory.
func copyTestArchive(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	files, err := filepath.Glob(filepath.Join(spartanFixtures, "archive", "*"))
	if err != nil || len(files) != 4 {
		t.Fatalf("%v %v", files, err)
	}
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, filepath.Base(f)), b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// runArchiveCases runs every case with the proof verifier mk makes.
func runArchiveCases(t *testing.T, mk func(verifier.Config) (proofVerifier, error), args ...string) {
	proofLogFile, err := os.ReadFile(filepath.Join(spartanFixtures, "proof-log.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range archiveCases() {
		t.Run(c.name, func(t *testing.T) {
			dir := copyTestArchive(t)
			if c.edit != nil {
				c.edit(t, dir)
			}
			path := filepath.Join(t.TempDir(), "proof-log.jsonl")
			if err := os.WriteFile(path, proofLogFile, 0o600); err != nil {
				t.Fatal(err)
			}
			a := append(append([]string{"-proof-log", "test", "-crl-archive", dir}, args...), path)
			if c.trustIndex {
				a = append([]string{"-crl-trust-index"}, a...)
			}
			var out, errOut bytes.Buffer
			code := run(a, &out, &errOut, deps{mk, openArchive(spartanFixtureIssuerKeys)})
			t.Run("exit status", func(t *testing.T) {
				if code != c.exit {
					t.Fatalf("exit %d, want %d\n%s\n%s", code, c.exit, out.String(), errOut.String())
				}
			})
			for _, want := range c.stderr {
				if !strings.Contains(errOut.String(), want) {
					t.Errorf("stderr lacks %q:\n%s", want, errOut.String())
				}
			}
			if c.exit == exitError {
				return
			}
			// One line per difference, then the summary.
			summary := fmt.Sprintf("%d difference(s) between %s and the CRL files; continuing with the index rebuilt from the files", c.diffs, crl.IndexFileName)
			reported := 0
			for _, l := range strings.Split(errOut.String(), "\n") {
				if strings.HasPrefix(l, "iamreal-verify: CRL archive: ") && !strings.HasSuffix(l, summary) {
					reported++
				}
			}
			if reported != c.diffs || (c.diffs > 0) != strings.Contains(errOut.String(), summary) {
				t.Errorf("%d differences reported, want %d:\n%s", reported, c.diffs, errOut.String())
			}
			t.Run("record results", func(t *testing.T) {
				var got []string
				for _, l := range strings.Split(out.String(), "\n") {
					if strings.HasPrefix(l, "  ") && !strings.HasPrefix(l, "   ") && strings.Contains(l, "valid") {
						got = append(got, strings.TrimSpace(l))
					}
				}
				if strings.Join(got, "\n") != strings.Join(c.records, "\n") {
					t.Errorf("records\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(c.records, "\n"))
				}
			})
			if c.name == "full" {
				t.Run("final state", func(t *testing.T) {
					// The first card keeps Threads. The second card withdraws
					// its test-example account and refreshes Threads.
					const want = `scope iamreal-test:public:0__________
  cards:
    ST0XDT76DKS3RSKQC386T4VYZYGD4PK0G5BNH96V9Z7ZFSNQC400  last card proof 2026-11-24  ordinal 2
      threads alice
    T4WAG0EV2DKP3H4E5PGH9EA6P1C0RCWJXRJGG0A54KEN6R5NM400  last card proof 2026-11-16  ordinal 1
      threads alice
  accounts:
    threads alice
      ST0XDT76DKS3RSKQC386T4VYZYGD4PK0G5BNH96V9Z7ZFSNQC400  last card proof 2026-11-24
      T4WAG0EV2DKP3H4E5PGH9EA6P1C0RCWJXRJGG0A54KEN6R5NM400  last card proof 2026-11-16
redacted declarations: 0
pending redaction lines: 0
`
					_, state, ok := strings.Cut(out.String(), "\nscope ")
					if !ok {
						t.Fatalf("no scope in output:\n%s", out.String())
					}
					if got := "scope " + state; got != want {
						t.Errorf("final state:\n%s\nwant:\n%s", got, want)
					}
				})
			}
		})
	}
}

func TestArchive(t *testing.T) {
	runArchiveCases(t, func(verifier.Config) (proofVerifier, error) { return allVerify{}, nil }, "-spartan-verify", "spartan-verify", "-vk-dir", "vk")
}

// The index of testdata/spartan/archive is the one its files give.
func TestArchiveIndex(t *testing.T) {
	dir := filepath.Join(spartanFixtures, "archive")
	keys, err := spartanFixtureIssuerKeys()
	if err != nil {
		t.Fatal(err)
	}
	rebuilt := mustBuild(t, dir, keys)
	want, err := os.ReadFile(filepath.Join(dir, crl.IndexFileName))
	if err != nil {
		t.Fatal(err)
	}
	published, err := crl.ParseIndex(want)
	if err != nil {
		t.Fatal(err)
	}
	if len(rebuilt) != len(published) {
		t.Fatalf("rebuilt %d lines, published %d", len(rebuilt), len(published))
	}
	for i, line := range rebuilt {
		if ref := published[i]; line != ref {
			t.Errorf("line %d: rebuilt %s, published %s", i+1, line.Line(), ref.Line())
		}
	}
	t.Run("nonempty published roots", func(t *testing.T) {
		if got := crl.FormatIndex(rebuilt); !bytes.Equal(got, want) {
			t.Errorf("index\n%s\nwant\n%s", got, want)
		}
	})
	// MOICA's keys do not verify the test CRLs: the program, which has only
	// those, recognizes none of their roots.
	moica, err := crl.MOICAKeys()
	if err != nil {
		t.Fatal(err)
	}
	if _, diffs, err := crl.RebuildArchive(dir, moica, nil); err != nil || len(diffs) != 3 {
		t.Errorf("test CRLs under MOICA's keys: %v %v", diffs, err)
	}
	for _, l := range mustBuild(t, dir, moica) {
		if l.Issuer != "-" || l.Reason() != crl.ReasonSignature {
			t.Errorf("%s", l.Line())
		}
	}
}

func mustBuild(t *testing.T, dir string, keys []crl.NamedKey) []crl.IndexLine {
	t.Helper()
	lines, err := crl.BuildIndex(dir, keys, nil)
	if err != nil {
		t.Fatal(err)
	}
	return lines
}
