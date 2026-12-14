package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func writeTestFile(t *testing.T, dir, name string, data []byte) {
	t.Helper()
	file := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
}

type memoryCopy struct {
	beforeSnapshot    func()
	failKey           string
	noChecksum        bool
	listError         error
	files             map[string][]byte
	dates             map[string]string
	puts              []string
	reads             []string
	versions          map[string][][]byte
	corruptRead       string
	transientKey      string
	transientFailures int
}

const testCommit = "0123456789abcdef0123456789abcdef01234567"

func (m *memoryCopy) list() (map[string]int64, error) {
	if m.listError != nil {
		return nil, m.listError
	}
	sizes := make(map[string]int64)
	for k, b := range m.files {
		sizes[k] = int64(len(b))
	}
	return sizes, nil
}

func (m *memoryCopy) head(key string) (copyHead, error) {
	if m.noChecksum {
		return copyHead{etag: fmt.Sprintf("%x", sha256.Sum256(m.files[key])), version: fmt.Sprint(len(m.versions[key])), date: m.dates[key]}, nil
	}
	sum := sha256.Sum256(m.files[key])
	return copyHead{etag: fmt.Sprintf("%x", sha256.Sum256(m.files[key])), version: fmt.Sprint(len(m.versions[key])), date: m.dates[key], sum: &sum}, nil
}

func (m *memoryCopy) put(file stagedCopy) error {
	if file.key == snapshotKey && m.beforeSnapshot != nil {
		hook := m.beforeSnapshot
		m.beforeSnapshot = nil
		hook()
	}
	if file.key == snapshotKey {
		old, ok := m.files[file.key]
		if ok && file.ifMatch != fmt.Sprintf("%x", sha256.Sum256(old)) || !ok && file.ifMatch != "" {
			return fmt.Errorf("precondition failed")
		}
	}
	if file.key == m.failKey {
		return fmt.Errorf("interrupted at %s", file.key)
	}
	b, err := os.ReadFile(file.path)
	if err != nil {
		return err
	}
	if sha256.Sum256(b) != file.sum || int64(len(b)) != file.size {
		return fmt.Errorf("wrong bytes for %s", file.key)
	}
	if m.versions == nil {
		m.versions = map[string][][]byte{}
	}
	m.versions[file.key] = append(m.versions[file.key], b)
	m.files[file.key] = b
	m.dates[file.key] = file.date
	if file.key != snapshotKey {
		m.puts = append(m.puts, file.key)
	}
	return nil
}

func (m *memoryCopy) get(key, path string) (string, error) {
	if key != snapshotKey {
		m.reads = append(m.reads, key)
	}
	data := m.files[key]
	if key == m.corruptRead {
		data = bytes.Replace(data, []byte("alice"), []byte("alicz"), 1)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		return "", err
	}
	if versions := len(m.versions[key]); versions > 0 {
		return fmt.Sprint(versions), nil
	}
	return "", nil
}

func (m *memoryCopy) getVersion(key, version, path string) error {
	if key != snapshotKey {
		m.reads = append(m.reads, key)
	}
	if key == m.transientKey && m.transientFailures > 0 {
		m.transientFailures--
		return fmt.Errorf("temporary read failure")
	}
	for i, data := range m.versions[key] {
		if fmt.Sprint(i+1) == version {
			if key == m.corruptRead {
				data = bytes.Replace(data, []byte("alice"), []byte("alicz"), 1)
			}
			return os.WriteFile(path, data, 0600)
		}
	}
	return fmt.Errorf("missing %s version %s", key, version)
}

func TestOffsiteCopy(t *testing.T) {
	const full = prooflog.LinesPerFile
	parts := prooflog.DirectoryFiles(longProofLog()[:full+2])
	fullKey := "proof-log/" + parts[0].ProofLogFile.Name
	partialKey := "proof-log/" + parts[1].ProofLogFile.Name
	crlBytes := []byte("the CRL bytes")
	sha := fmt.Sprintf("%x", sha256.Sum256(crlBytes))
	crlKey := "crl/" + sha + ".crl"
	index := crl.IndexLine{Issuer: "-", CRLNumber: "-", ThisUpdate: "-", NextUpdate: "-", CRLDate: "-", SHA256: sha, Root: "-parse"}.Line()
	for _, tc := range []struct {
		name    string
		change  func(map[string][]byte)
		want    int
		message string
	}{
		{"download unavailable", func(files map[string][]byte) { delete(files, partialKey) }, 2, partialKey},
		{"record tampered", func(files map[string][]byte) {
			files[partialKey] = bytes.Replace(files[partialKey], []byte("alice"), []byte("alicz"), 1)
		}, 1, partialKey},
		{"CRL tampered", func(files map[string][]byte) { files[crlKey] = []byte("other bytes") }, 1, crlKey},
		{"verified batch and repair", nil, 0, "sample"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			files := map[string][]byte{
				fullKey: parts[0].ProofLogFile.Data, partialKey: parts[1].ProofLogFile.Data, crlKey: crlBytes,
				"proof-log/" + parts[0].HashList.Name: parts[0].HashList.Data,
				"proof-log/" + parts[1].HashList.Name: parts[1].HashList.Data,
				"proof-log/fingerprints.jsonl":        []byte(fingerprintEntry("2026-11-18", full+1)),
				"crl/index.jsonl":                     index,
			}

			dir := t.TempDir()
			for name, b := range files {
				writeTestFile(t, dir, name, b)
			}
			m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}}
			if tc.want != 0 {
				if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &bytes.Buffer{}, time.Time{}, testCommit); got != 0 {
					t.Fatalf("initial copy: %d", got)
				}
				m.puts = nil
				tc.change(files)
				if _, ok := files[partialKey]; !ok {
					if err := os.Remove(filepath.Join(dir, partialKey)); err != nil {
						t.Fatal(err)
					}
				}
				for name, data := range files {
					writeTestFile(t, dir, name, data)
				}
				// Require a CRL source read even when an older copy exists.
				if tc.name == "CRL tampered" {
					delete(m.files, crlKey)
				}
			}
			var log bytes.Buffer
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != tc.want || !strings.Contains(log.String(), tc.message) {
				t.Fatalf("exit %d, want %d; %s", got, tc.want, &log)
			}
			if tc.want != 0 {
				if len(m.puts) != 0 || !bytes.Equal(m.files[partialKey], longProofLog()[full].Line()) {
					t.Fatalf("unverified batch uploaded: %v", m.puts)
				}
				return
			}
			if len(m.puts) != 3 || len(m.reads) < 3 || !bytes.Equal(m.files[partialKey], longProofLog()[full].Line()) {
				t.Fatalf("wrong writes or samples: %v, %v", m.puts, m.reads)
			}
			m.puts = nil
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 0 || len(m.puts) != 0 {
				t.Fatalf("repeat run: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.files[crlKey] = bytes.Repeat([]byte{0}, len(crlBytes))
			if status := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); status != 0 || !bytes.Equal(m.files[crlKey], crlBytes) || !slices.Equal(m.puts, []string{crlKey}) {
				t.Fatalf("equal-length CRL repair: %s", &log)
			}
			m.puts = nil
			delete(m.files, fullKey)
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 0 || len(m.puts) != 1 || m.puts[0] != fullKey {
				t.Fatalf("repair: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.puts = nil
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", full+1)+fingerprintEntry("2026-11-19", full+1)))
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 0 ||
				len(m.puts) != 0 {
				t.Fatalf("unchanged bytes at a new publication: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.puts = nil
			m.dates[partialKey] = "2026-11-19"
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", full+1)))
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 1 || len(m.puts) != 0 {
				t.Fatalf("older publication: writes %v, exit %d; %s", m.puts, got, &log)
			}
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", full+1)+fingerprintEntry("2026-11-19", full+1)))
			writeTestFile(t, dir, "account-owner-settings.jsonl", nil)
			m.reads = nil
			runAt := time.Date(2026, 11, 19, 16, 45, 0, 0, time.UTC)
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, runAt, testCommit); got != 0 ||
				len(m.reads) < 3 || !slices.Contains(m.reads, crlKey) ||
				!slices.Contains(m.reads, "account-owner-settings/2026-11-20.jsonl") {
				t.Fatalf("assigned samples: %v, exit %d; %s", m.reads, got, &log)
			}
			if err := os.Remove(filepath.Join(dir, "account-owner-settings.jsonl")); err != nil {
				t.Fatal(err)
			}
			m.corruptRead = fullKey
			if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 1 {
				t.Fatalf("same-size corrupt S3 sample: exit %d; %s", got, &log)
			}
		})
	}
}

func TestOffsiteCopySealsPartial(t *testing.T) {
	const full = prooflog.LinesPerFile
	part := prooflog.DirectoryFiles(longProofLog()[:full])[0]
	key := "proof-log/" + part.ProofLogFile.Name
	dir := t.TempDir()
	writeTestFile(t, dir, key, part.ProofLogFile.Data)
	writeTestFile(t, dir, "proof-log/"+part.HashList.Name, part.HashList.Data)
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", full)))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}}
	old := []byte(fingerprintEntry("2026-11-17", 1))
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, old)
	if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &bytes.Buffer{}, time.Time{}, testCommit); got != 0 {
		t.Fatalf("initial partial: %d", got)
	}
	m.puts = nil
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, append(old, []byte(fingerprintEntry("2026-11-18", full))...))
	var log bytes.Buffer
	if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 0 ||
		len(m.puts) != 1 || !bytes.Equal(m.files[key], part.ProofLogFile.Data) {
		t.Fatalf("sealing a partial copy: writes %v, exit %d; %s", m.puts, got, &log)
	}
}

func TestOffsiteCopyListingFailure(t *testing.T) {
	dir := t.TempDir()
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", 0)))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	m := &memoryCopy{listError: fmt.Errorf("AccessDenied")}
	var log bytes.Buffer
	if got := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, m, &log, time.Time{}, testCommit); got != 1 ||
		!strings.Contains(log.String(), "AccessDenied") {
		t.Fatalf("listing: exit %d; %s", got, &log)
	}
}

func TestOffsiteCopyOwnerSettings(t *testing.T) {
	const original = "account-owner-settings.jsonl"
	const firstKey = "account-owner-settings/2026-11-19.jsonl"
	const nextKey = "account-owner-settings/2026-11-20.jsonl"
	dir := t.TempDir()
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", 0)))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	store := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}}
	firstRun := time.Date(2026, 11, 18, 16, 45, 0, 0, time.UTC)
	run := func(at time.Time) string {
		t.Helper()
		var log bytes.Buffer
		if status := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, store, &log, at, testCommit); status != 0 {
			t.Fatalf("exit %d; %s", status, &log)
		}
		return log.String()
	}

	if log := run(firstRun); len(store.puts) != 0 || !strings.Contains(log, "copy checked: 0 uploaded; no account-owner-settings.jsonl") {
		t.Fatalf("missing settings: writes %v; %s", store.puts, log)
	}
	initial := []byte(`{"platform":"threads","username":"alice","only":null,"date":"2026-11-18"}` + "\n")
	writeTestFile(t, dir, original, initial)
	if log := run(firstRun); !bytes.Equal(store.files[firstKey], initial) ||
		!strings.Contains(log, fmt.Sprintf("sample passed: %s (SHA-256 %x)", firstKey, sha256.Sum256(initial))) {
		t.Fatalf("first snapshot: writes %v; %s", store.puts, log)
	}
	before := len(store.puts)
	if log := run(firstRun); len(store.puts) != before || !strings.Contains(log, "sample passed: "+firstKey) {
		t.Fatalf("identical settings acquired a new version: %s", log)
	}
	writeTestFile(t, dir, original, append(bytes.Clone(initial), []byte("{}\n")...))
	var failed bytes.Buffer
	if status := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, store, &failed, firstRun, testCommit); status == 0 || len(store.puts) != before || !bytes.Equal(store.files[firstKey], initial) {
		t.Fatalf("invalid settings replaced the good version: %s", &failed)
	}
	grown := append(bytes.Clone(initial), []byte(`{"platform":"threads","username":"alice_2","only":null,"date":"2026-11-19"}`+"\n")...)
	// A previous run put a new version, but did not finish its sample.
	// A retry must prove the *current* bytes without creating a third version.
	previousManifest := bytes.Clone(store.files[snapshotKey])
	store.corruptRead = firstKey
	writeTestFile(t, dir, original, grown)
	failed.Reset()
	if status := copyOffsite(dirSource(dir), dirSource(filepath.Join(dir, "proof-log")), verifier.Production, store, &failed, firstRun, testCommit); status != 1 || !strings.Contains(failed.String(), "before the previous verified version expires") || !bytes.Equal(store.files[firstKey], grown) {
		t.Fatalf("failed sample: %s", &failed)
	}
	if !bytes.Equal(store.files[snapshotKey], previousManifest) {
		t.Fatal("published an unverified version")
	}
	store.corruptRead = ""
	// A damaged historical key must not block recovery of today's settings.
	run(firstRun.Add(24 * time.Hour))
	store.files[firstKey] = []byte("unreadable historical settings")
	recovered := filepath.Join(t.TempDir(), "recovered")
	if err := downloadSnapshot(store, recovered, &failed); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(recovered, nextKey))
	if err != nil || !bytes.Equal(got, grown) {
		t.Fatal("cross-day recovery lost current settings")
	}
	store.files[firstKey] = grown
	store.transientKey = firstKey
	store.transientFailures = 2
	writes := len(store.puts)
	if log := run(firstRun); store.transientFailures != 0 || len(store.puts) != writes || !strings.Contains(log, fmt.Sprintf("sample passed: %s (SHA-256 %x)", firstKey, sha256.Sum256(grown))) {
		t.Fatal(log)
	}
	writeTestFile(t, dir, original, grown)
	if log := run(firstRun.Add(24 * time.Hour)); !bytes.Equal(store.files[firstKey], grown) ||
		!bytes.Equal(store.files[nextKey], grown) ||
		!strings.Contains(log, fmt.Sprintf("sample passed: %s (SHA-256 %x)", nextKey, sha256.Sum256(grown))) {
		t.Fatalf("next snapshot: writes %v; %s", store.puts, log)
	}
	writeTestFile(t, dir, original, nil)
	if log := run(firstRun.Add(48 * time.Hour)); !strings.Contains(log, "sample passed: account-owner-settings/2026-11-21.jsonl") {
		t.Fatalf("empty settings: writes %v; %s", store.puts, log)
	}
}

func TestOffsiteCopyFollowsRedactions(t *testing.T) {
	const key = "proof-log/0000000000000000.jsonl"
	const historyKey = "proof-log/redactions.jsonl"
	read := func(name string) []byte {
		t.Helper()
		data, err := os.ReadFile(filepath.Join(spartanFixtures, name))
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	original := read("proof-log.jsonl")
	redacted := read("redacted/0000000000000000.jsonl")
	history := read("redacted/redactions.jsonl")
	publication := read("redacted/fingerprints.jsonl")
	entry, err := parseFingerprintLine(publication)
	if err != nil {
		t.Fatal(err)
	}
	previous := entry
	previous.Date, err = verifier.ParseDate("2026-11-23")
	if err != nil {
		t.Fatal(err)
	}
	previous.Redactions, previous.RedactionsHash = 0, emptyRedactionsHash

	dir := t.TempDir()
	writeTestFile(t, dir, key, original)
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", previous.line())
	writeTestFile(t, dir, "proof-log/hashes/0000000000000000.txt", read("redacted/hashes/0000000000000000.txt"))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	store := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}}
	anchor := t.TempDir()
	fix := func(raw []byte) { writeTestFile(t, anchor, fingerprintsFileName, raw) }
	fix(previous.line())
	run := func(wantStatus int, want []byte, versions int) {
		t.Helper()
		var log bytes.Buffer
		if status := copyOffsite(dirSource(dir), dirSource(anchor), verifier.Test, store, &log, time.Time{}, testCommit); status != wantStatus {
			t.Fatalf("exit %d, want %d: %s", status, wantStatus, &log)
		}
		if !bytes.Equal(store.files[key], want) || len(store.versions[key]) != versions ||
			!bytes.Equal(store.versions[key][0], original) {
			t.Fatalf("wrong current record bytes or version count: %d versions", len(store.versions[key]))
		}
	}

	run(0, original, 1)
	writeTestFile(t, dir, historyKey, history)
	run(1, original, 1) // The history was published before the file was rewritten.
	if len(store.versions[historyKey]) != 0 {
		t.Fatal("history uploaded before its record files matched")
	}
	if err := os.Remove(filepath.Join(dir, historyKey)); err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, dir, key, redacted)
	run(1, original, 1) // No declared redaction can authorize the changed bytes.
	// A has verified the named rows. B finishes the redaction before A commits.
	store.beforeSnapshot = func() {
		writeTestFile(t, dir, historyKey, history)
		writeTestFile(t, dir, key, redacted)
		run(0, redacted, 2)
	}
	writeTestFile(t, dir, key, original)
	// A new independent commit also requires a conditional manifest update.
	var stale bytes.Buffer
	if code := copyOffsite(dirSource(dir), dirSource(anchor), verifier.Test, store, &stale, time.Time{}, strings.Repeat("a", 40)); code == 0 {
		t.Fatal("stale writer succeeded")
	}
	snapshot, err := parseSnapshot(store.files[snapshotKey])
	if err != nil || snapshot.Accepted != 3 || snapshot.Objects[key].Version != "2" {
		t.Fatalf("stale writer replaced redacted snapshot: %v", err)
	}
	recovered := filepath.Join(t.TempDir(), "recovered")
	if err := downloadSnapshot(store, recovered, &stale); err != nil {
		t.Fatal(err)
	}
	if err := verifyOfflineSnapshot(recovered, previous.line(), verifier.Test); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(recovered, key)); err != nil || !bytes.Equal(data, redacted) {
		t.Fatal("recovery after stale commit did not retrieve redacted records")
	}
	writeTestFile(t, dir, historyKey, history)
	run(0, redacted, 2) // Before the next fingerprint fixes the new history.
	if !bytes.Equal(store.files[historyKey], history) {
		t.Fatal("redaction history was not copied")
	}
	store.files[historyKey] = append(bytes.Clone(history), '\n')
	run(1, redacted, 2)
	if !bytes.Equal(store.files[historyKey], append(bytes.Clone(history), '\n')) {
		t.Fatal("divergent history was replaced")
	}
	store.files[historyKey] = history
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", append(previous.line(), publication...))
	writeTestFile(t, dir, historyKey, bytes.Replace(history, []byte("refresh"), []byte("switch"), 1))
	run(1, redacted, 2) // The published prefix cannot be changed.
	writeTestFile(t, dir, historyKey, history)
	run(0, redacted, 2)
	writeTestFile(t, dir, key, original)
	run(1, redacted, 2) // A matching record hash alone cannot authorize a restore.
	restored := bytes.Clone(history)
	for seq := 1; seq <= 3; seq++ {
		restored = fmt.Appendf(restored, "{\"date\":\"2026-11-25\",\"action\":\"restore\",\"seq\":%d,\"platform\":\"threads\",\"reason\":\"error\"}\n", seq)
	}
	writeTestFile(t, dir, historyKey, restored)
	run(0, redacted, 2)
	if !bytes.Equal(store.files[historyKey], history) {
		t.Fatal("unfixed restores entered the snapshot history")
	}
	if err := os.Remove(filepath.Join(anchor, fingerprintsFileName)); err != nil {
		t.Fatal(err)
	}
	run(2, redacted, 2)
	checkpoint := entry
	checkpoint.Date, _ = verifier.ParseDate("2026-11-25")
	checkpoint.Redactions = 6
	checkpoint.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(restored))
	published := append(append(previous.line(), publication...), checkpoint.line()...)
	writeTestFile(t, dir, "proof-log/fingerprints.jsonl", published)
	fix(published)
	run(0, original, 3)
	run(0, original, 3)
	if !bytes.Equal(store.versions[key][1], redacted) || !bytes.Equal(store.files[historyKey], restored) ||
		len(store.versions[historyKey]) != 2 || !bytes.Equal(store.versions[historyKey][0], history) {
		t.Fatal("prior versions or restored history missing")
	}
}

func TestOffsiteMixedRestore(t *testing.T) {
	for _, days := range [][]int{{25}, {25, 25, 26, 27}} {
		t.Run(fmt.Sprint(days), func(t *testing.T) { testMixedRestore(t, days) })
	}
}
func testMixedRestore(t *testing.T, days []int) {
	dir := t.TempDir()
	anchor := dirSource(t.TempDir())
	part := "proof-log/0000000000000000.jsonl"
	read := func(name string) []byte {
		b, err := os.ReadFile(spartanFixtures + "/" + name)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	public := splitLines(read("proof-log.jsonl"))
	hidden := splitLines(read("redacted/0000000000000000.jsonl"))
	redacts := splitLines(read("redacted/redactions.jsonl"))
	initial := bytes.Join([][]byte{hidden[0], public[1], public[2]}, nil)
	changed := bytes.Join([][]byte{public[0], hidden[1], public[2]}, nil)
	fp, err := parseFingerprintLine(read("redacted/fingerprints.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	fp.Redactions = 1
	fp.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(redacts[0]))
	publish := func(data []byte) {
		writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, data)
		writeTestFile(t, string(anchor), fingerprintsFileName, data)
	}
	publish(fp.line())
	writeTestFile(t, dir, part, initial)
	writeTestFile(t, dir, "proof-log/"+redactionsFile, redacts[0])
	writeTestFile(t, dir, "proof-log/hashes/0000000000000000.txt", read("redacted/hashes/0000000000000000.txt"))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}}
	run := func(day, status int) string {
		var log bytes.Buffer
		if got := copyOffsite(dirSource(dir), anchor, verifier.Test, m, &log, time.Date(2026, 11, day, 0, 0, 0, 0, time.UTC), testCommit); got != status {
			t.Fatalf("day %d exit %d: %s", day, got, &log)
		}
		return log.String()
	}
	run(24, 0)
	restore := []byte("{\"date\":\"2049-12-31\",\"action\":\"restore\",\"seq\":1,\"platform\":\"threads\",\"reason\":\"error\"}\n")
	if len(days) == 1 {
		// Redact the other, multi-platform record before restoring the first.
		// Only its Threads slot changes. A second restore then waits in this part.
		accepted := bytes.Join([][]byte{redacts[0], redacts[1]}, nil)
		second := bytes.Replace(restore, []byte(`"seq":1`), []byte(`"seq":2`), 1)
		pending := bytes.Join([][]byte{accepted, restore}, nil)
		writeTestFile(t, dir, "proof-log/"+redactionsFile, pending)
		writeTestFile(t, dir, part, changed)
		log := run(25, 0)
		if !bytes.Equal(m.files[part], initial) || !bytes.Equal(m.files["proof-log/"+redactionsFile], redacts[0]) || !strings.Contains(log, "redact line 2") || len(m.versions[snapshotKey]) != 2 {
			t.Fatalf("waiting changed proof snapshot: %s", log)
		}
		pending = append(pending, second...)
		pending = append(pending, bytes.ReplaceAll(redacts[0], []byte("2026-11-24"), []byte("2049-12-31"))...)
		final := initial
		writeTestFile(t, dir, "proof-log/"+redactionsFile, pending)
		writeTestFile(t, dir, part, final)
		fixed := fp
		fixed.Date, _ = verifier.ParseDate("2026-11-28")
		fixed.Redactions = 5
		fixed.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(pending))
		publish(append(fp.line(), fixed.line()...))
		run(28, 0)
		if !bytes.Equal(m.files[part], final) || !bytes.Equal(m.files["proof-log/"+redactionsFile], pending) {
			t.Fatal("fixed snapshot differs from source bytes")
		}
		return
	}
	history := bytes.Join([][]byte{redacts[0], restore, bytes.ReplaceAll(redacts[1], []byte("2026-11-24"), []byte("2049-12-31"))}, nil)
	writeTestFile(t, dir, "proof-log/"+redactionsFile, history)
	writeTestFile(t, dir, part, changed)
	// Upgrade a legacy copy while the very first run is waiting.
	delete(m.files, snapshotKey)
	delete(m.versions, snapshotKey)
	crlData := []byte("archived CRL")
	sum := fmt.Sprintf("%x", sha256.Sum256(crlData))
	crlKey := "crl/" + sum + ".crl"
	writeTestFile(t, dir, crlKey, crlData)
	writeTestFile(t, dir, "crl/index.jsonl", crl.IndexLine{Issuer: "-", CRLNumber: "-", ThisUpdate: "-", NextUpdate: "-", CRLDate: "-", SHA256: sum, Root: "-parse"}.Line())
	corrupted := bytes.Join(public, nil)
	m.versions[part][0] = corrupted
	m.files[part] = corrupted
	before := len(m.puts)
	if log := run(25, 1); !strings.Contains(log, "maintainer review") || len(m.puts) != before || len(m.versions[snapshotKey]) != 0 {
		t.Fatal(log)
	}
	m.versions[part][0] = initial
	m.files[part] = initial
	for _, day := range days {
		status := 0
		if day >= 26 {
			var advanced []byte
			for d := 24; d <= day; d++ {
				e := fp
				e.Date, _ = verifier.ParseDate(fmt.Sprintf("2026-11-%d", d))
				advanced = append(advanced, e.line()...)
			}
			publish(advanced)
			writeTestFile(t, dir, ownerSettingsFile, nil)
			if day == 27 {
				status = 1
			}
		}
		log := run(day, status)
		baseline, err := parseSnapshot(m.files[snapshotKey])
		if err != nil {
			t.Fatal(err)
		}
		if !baseline.LegacyBaseline || len(m.versions[snapshotKey]) != 1 || baseline.Objects[part].Version != "1" || baseline.Objects[crlKey].Version != "" || !bytes.Equal(m.files[crlKey], crlData) {
			t.Fatal("waiting did not preserve first manifest and copy the CRL independently")
		}
		if day == 27 {
			if _, ok := m.files["account-owner-settings/2026-11-27.jsonl"]; !ok {
				t.Fatal("overdue restore blocked an unrelated verified upload")
			}
		}
		if !strings.Contains(log, part+" restore line 2 seq 1 platform threads") || !strings.Contains(log, part+" redact line 3 seq 2 platform threads") || len(m.versions[part]) != 1 || !bytes.Equal(m.files[part], initial) {
			t.Fatalf("day %d: %s", day, log)
		}
		if day == 25 {
			run(30, 0)
		}
	}
	fixed := fp
	nextDay := days[len(days)-1] + 1
	fixed.Date, _ = verifier.ParseDate(fmt.Sprintf("2026-11-%d", nextDay))
	fixed.Redactions = 2
	fixed.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(append(bytes.Clone(redacts[0]), restore...)))
	publish(append(fp.line(), fixed.line()...))
	run(nextDay, 0)
	if len(m.versions[part]) != 2 || !bytes.Equal(m.files[part], changed) {
		t.Fatal("did not copy the source after restore was fixed")
	}
}

func TestOffsiteInterruption(t *testing.T) {
	const count = prooflog.LinesPerFile + 1
	public := slices.Clone(longProofLog()[:count])
	last := *public[count-1]
	last.ScopedID = public[0].ScopedID
	public[count-1] = &last
	redacted := slices.Clone(public)
	var changes []byte
	for _, i := range []int{0, count - 1} {
		rec := *public[i]
		a := rec.Accounts[0]
		rec.Accounts = []verifier.Account{{Platform: a.Platform, HiddenCommitment: a.Commitment()}}
		redacted[i] = &rec
		kind := "first"
		if i > 0 {
			kind = "refresh"
		}
		changes = fmt.Appendf(changes, "{\"date\":\"2026-11-18\",\"action\":\"redact\",\"seq\":%d,\"platform\":\"threads\",\"reason\":\"law\",\"kind\":\"%s\"}\n", i+1, kind)
	}
	previous, next := prooflog.DirectoryFiles(public), prooflog.DirectoryFiles(redacted)
	for _, fail := range []int{0, 1, 2} {
		dir := t.TempDir()
		anchor := dirSource(t.TempDir())
		entry, _ := parseFingerprintLine([]byte(fingerprintEntry("2026-11-18", count)))
		entry.Fingerprint = prooflog.Fingerprint(public)
		fp := entry.line()
		writeTestFile(t, string(anchor), fingerprintsFileName, fp)
		writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, fp)
		writeTestFile(t, dir, "crl/index.jsonl", nil)
		m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}, noChecksum: true}
		for _, part := range previous {
			writeTestFile(t, dir, "proof-log/"+part.ProofLogFile.Name, part.ProofLogFile.Data)
			writeTestFile(t, dir, "proof-log/"+part.HashList.Name, part.HashList.Data)
		}
		run := func(want int) {
			t.Helper()
			var log bytes.Buffer
			if code := copyOffsite(dirSource(dir), anchor, verifier.Production, m, &log, time.Time{}, testCommit); code != want {
				t.Fatalf("exit %d want %d: %s", code, want, &log)
			}
		}
		run(0)
		writeTestFile(t, dir, "proof-log/"+redactionsFile, changes)
		for _, part := range next {
			writeTestFile(t, dir, "proof-log/"+part.ProofLogFile.Name, part.ProofLogFile.Data)
		}
		if fail == 0 {
			delete(m.files, snapshotKey)
			delete(m.versions, snapshotKey)
		}
		partIndex := min(fail, 1)
		key := "proof-log/" + next[partIndex].ProofLogFile.Name
		m.failKey = key
		if fail == 2 {
			m.failKey = snapshotKey
		}
		entry, _ = parseFingerprintLine(fp)
		entry.Date, _ = verifier.ParseDate("2026-11-19")
		entry.Redactions = 2
		entry.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(changes))
		latest := append(bytes.Clone(fp), entry.line()...)
		writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, latest)
		writeTestFile(t, string(anchor), fingerprintsFileName, latest)
		if fail == 2 {
			run(exitError)
		} else {
			run(exitInvalid)
		}
		wantManifests := 2
		if fail == 0 {
			wantManifests = 1
		}
		if len(m.files[snapshotKey]) == 0 || len(m.versions[snapshotKey]) != wantManifests {
			t.Fatal("interruption lost the previously committed snapshot")
		}
		if fail < 2 && (!bytes.Equal(m.files[key], previous[partIndex].ProofLogFile.Data) || len(m.versions[key]) != 1) {
			t.Fatal("interrupted part was superseded")
		}
		dest := filepath.Join(t.TempDir(), "recovered")
		var report bytes.Buffer
		if err := downloadSnapshot(m, dest, &report); err != nil {
			t.Fatal(err)
		}
		pinned := fp
		if fail == 0 {
			pinned = latest
		}
		if err := verifyOfflineSnapshot(dest, pinned, verifier.Production); err != nil {
			t.Fatal(err)
		}
		writeTestFile(t, string(anchor), fingerprintsFileName, latest)
		logDir := filepath.Join(dest, "proof-log")
		writeTestFile(t, logDir, fingerprintsFileName, fp)
		if status, _, msg := runDir(t, logDir, "-recovery-fingerprints", filepath.Join(string(anchor), fingerprintsFileName)); status == 0 || !strings.Contains(msg, "independent redaction prefix") {
			t.Fatalf("public recovery: exit %d: %s", status, msg)
		}
		// A directory assembled from current keys cannot claim a manifest's
		// verified versions, even if its history still passes the older anchor.
		writeTestFile(t, dest, key, next[partIndex].ProofLogFile.Data)
		writeTestFile(t, string(anchor), "pinned.jsonl", fp)
		if status, _, msg := runDir(t, logDir, "-recovery-fingerprints", filepath.Join(string(anchor), "pinned.jsonl")); status == 0 || !strings.Contains(msg, "snapshot checksum differs") {
			t.Fatalf("mixed local recovery: exit %d: %s", status, msg)
		}
		m.failKey = ""
		writeTestFile(t, dir, key, previous[partIndex].ProofLogFile.Data)
		run(1)
		if fail < 2 && len(m.versions[key]) != 1 {
			t.Fatal("mixed source superseded the good part")
		}
		writeTestFile(t, dir, key, next[partIndex].ProofLogFile.Data)
		run(0)
		for _, part := range next {
			key := "proof-log/" + part.ProofLogFile.Name
			if !bytes.Equal(m.files[key], part.ProofLogFile.Data) || len(m.versions[key]) != 2 {
				t.Fatal(key)
			}
		}
	}
}

func TestOffsiteIndependentHistory(t *testing.T) {
	dir := t.TempDir()
	anchor := dirSource(t.TempDir())
	fp := []byte(fingerprintEntry("2026-11-18", 1))
	writeTestFile(t, string(anchor), fingerprintsFileName, fp)
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, fp)
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	rec := *longProofLog()[0]
	publish := func() {
		part := prooflog.DirectoryFiles([]*verifier.Record{&rec})[0]
		writeTestFile(t, dir, "proof-log/"+part.ProofLogFile.Name, part.ProofLogFile.Data)
		writeTestFile(t, dir, "proof-log/"+part.HashList.Name, part.HashList.Data)
	}
	publish()
	m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}}
	var log bytes.Buffer
	run := func(want int) {
		t.Helper()
		if got := copyOffsite(dirSource(dir), anchor, verifier.Production, m, &log, time.Time{}, testCommit); got != want {
			t.Fatalf("exit %d: %s", got, &log)
		}
	}
	writeTestFile(t, string(anchor), fingerprintsFileName, nil)
	run(0)
	if !strings.Contains(log.String(), "independent fingerprints cover 0 records; source alone covers the next 1 published records") {
		t.Fatalf("missing empty independent coverage in summary: %s", &log)
	}
	writeTestFile(t, string(anchor), fingerprintsFileName, fp)
	run(0)
	rec.Issuer = "G2"
	publish()
	entry, _ := parseFingerprintLine(fp)
	entry.Fingerprint = prooflog.Fingerprint([]*verifier.Record{&rec})
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, entry.line())
	run(1)
	key := "proof-log/" + prooflog.ProofLogFileName(0)
	if len(m.versions[key]) != 1 || !bytes.Equal(m.files[key], longProofLog()[0].Line()) {
		t.Fatal("changed source replaced the independently fixed record")
	}
}

type historyLimitSource struct {
	source
	limit int64
}

func (s *historyLimitSource) get(key string, max int64) ([]byte, error) {
	if key == redactionsFile {
		s.limit = max
		return nil, errNotFound
	}
	return s.source.get(key, max)
}
func TestOffsiteHistoryReadLimit(t *testing.T) {
	src := &historyLimitSource{}
	_, _, err := readPartRedactions(src, nil)
	if err != nil || src.limit != maxRedactionHistory {
		t.Fatalf("read budget %d, error %v", src.limit, err)
	}
}

type changingPublication struct {
	source
	onSettings func()
}

func (s changingPublication) get(key string, limit int64) ([]byte, error) {
	if key == ownerSettingsFile {
		s.onSettings()
	}
	return s.source.get(key, limit)
}
func TestOffsitePublicationChangesWhileStaging(t *testing.T) {
	dir := t.TempDir()
	anchor := dirSource(t.TempDir())
	fp := []byte(fingerprintEntry("2026-11-18", 0))
	writeTestFile(t, string(anchor), fingerprintsFileName, fp)
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, fp)
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	key := ownerSettingsPrefix + "2026-11-18.jsonl"
	initial := []byte("{\"platform\":\"threads\",\"username\":\"alice\",\"only\":null,\"date\":\"2026-11-18\"}\n")
	m := &memoryCopy{files: map[string][]byte{key: initial}, versions: map[string][][]byte{key: {initial}}, dates: map[string]string{}}
	writeTestFile(t, dir, ownerSettingsFile, nil)
	source := changingPublication{dirSource(dir), func() {
		writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, append(bytes.Clone(fp), []byte(fingerprintEntry("2026-11-19", 0))...))
	}}
	var log bytes.Buffer
	if code := copyOffsite(source, anchor, verifier.Production, m, &log, time.Date(2026, 11, 18, 0, 0, 0, 0, time.UTC), testCommit); code != 1 || !strings.Contains(log.String(), "changed during") || len(m.puts) != 0 || !bytes.Equal(m.files[key], initial) {
		t.Fatalf("exit %d: %s", code, &log)
	}
}
func TestOffsiteCompositeChecksum(t *testing.T) {
	bin := t.TempDir()
	writeTestFile(t, bin, "aws", []byte("#!/bin/sh\nprintf '%s\\n' '{\"ChecksumType\":\"COMPOSITE\",\"ChecksumSHA256\":\"multipart\"}'\n"))
	if err := os.Chmod(filepath.Join(bin, "aws"), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	head, err := (offsiteS3{"local-test"}).head("key")
	if err != nil || head.sum != nil {
		t.Fatalf("composite treated as a full digest: %v", err)
	}
	m := &memoryCopy{files: map[string][]byte{"key": []byte("contents")}}
	sum, err := currentChecksum(m, t.TempDir(), "key", head)
	if err != nil || sum != sha256.Sum256(m.files["key"]) || !slices.Equal(m.reads, []string{"key"}) {
		t.Fatal("missing full checksum did not read current bytes")
	}
}

func TestOffsiteDecliningPublishedCount(t *testing.T) {
	for _, remaining := range []int{0, 1} {
		dir := t.TempDir()
		fixed := dirSource(t.TempDir())
		anchor := []byte(fingerprintEntry("2026-11-17", 0))
		writeTestFile(t, string(fixed), fingerprintsFileName, anchor)
		writeTestFile(t, dir, "crl/index.jsonl", nil)
		for name, data := range published(2) {
			writeTestFile(t, dir, "proof-log/"+name, data)
		}
		key := "proof-log/" + prooflog.ProofLogFileName(0)
		m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}}
		run := func(count int) int {
			writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, append(bytes.Clone(anchor), []byte(fingerprintEntry("2026-11-18", count))...))
			var log bytes.Buffer
			return copyOffsite(dirSource(dir), fixed, verifier.Production, m, &log, time.Time{}, testCommit)
		}
		if run(2) != 0 || run(remaining) == 0 || len(m.versions[key]) != 1 || !bytes.Equal(m.files[key], lines(longProofLog()[:2])) {
			t.Fatalf("rollback to %d accepted", remaining)
		}
	}
}

func TestDownloadLegacySnapshot(t *testing.T) {
	key := "proof-log/" + prooflog.ProofLogFileName(0)
	m := &memoryCopy{files: map[string][]byte{key: []byte("legacy"), "proof-log/offsite-restore-waits.json": []byte("{}")}}
	dir := filepath.Join(t.TempDir(), "copy")
	var log bytes.Buffer
	if err := downloadSnapshot(m, dir, &log); err != nil || !strings.Contains(log.String(), "current versions") {
		t.Fatalf("%v: %s", err, &log)
	}
	data, err := os.ReadFile(filepath.Join(dir, key))
	if err != nil || string(data) != "legacy" {
		t.Fatal("missing legacy bytes")
	}
	m.files[snapshotKey] = []byte("{")
	dir = filepath.Join(t.TempDir(), "copy")
	if err := downloadSnapshot(m, dir, &log); err == nil {
		t.Fatal("invalid manifest downgraded to current objects")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("failed recovery published partial directory")
	}
}

// claimedCount is a count a source can claim without serving a single record
// file. Listing its million record files up front allocates about 430 MiB, so a
// regression fails the budget instead of exhausting memory as the largest
// count would.
const claimedCount uint64 = 100_000_000

// claimedCountBudget bounds what a run may allocate when a claimed count must
// not size its work.
const claimedCountBudget = 16 << 20

func allocated(run func()) uint64 {
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	run()
	runtime.ReadMemStats(&after)
	return after.TotalAlloc - before.TotalAlloc
}

func claimedFingerprintEntry(date string, count uint64) string {
	return fmt.Sprintf(`{"date":"%s","count":%d,"fingerprint":"%s"`+emptyRedactionsFields+"}\n", date, count, strings.Repeat("0f", 32))
}

func TestOffsiteRejectsCountAboveSeqRange(t *testing.T) {
	dir := t.TempDir()
	fixed := dirSource(t.TempDir())
	anchor := []byte(fingerprintEntry("2026-11-17", 0))
	writeTestFile(t, string(fixed), fingerprintsFileName, anchor)
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	for name, data := range published(2) {
		writeTestFile(t, dir, "proof-log/"+name, data)
	}
	valid := append(bytes.Clone(anchor), []byte(fingerprintEntry("2026-11-18", 2))...)
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, valid)
	m := snapshotTestStore()
	if code := copyOffsite(dirSource(dir), fixed, verifier.Production, m, &bytes.Buffer{}, time.Time{}, testCommit); code != exitAllValid {
		t.Fatalf("initial copy: exit %d", code)
	}
	snapshot := bytes.Clone(m.files[snapshotKey])
	m.puts, m.reads = nil, nil
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, append(valid, claimedFingerprintEntry("2026-11-19", verifier.MaxSeq+1)...))
	var log bytes.Buffer
	if code := copyOffsite(dirSource(dir), fixed, verifier.Production, m, &log, time.Time{}, testCommit); code != exitInvalid ||
		!strings.Contains(log.String(), "fingerprints.jsonl line 3: count outside its range") ||
		len(m.puts) != 0 || len(m.reads) != 0 || !bytes.Equal(m.files[snapshotKey], snapshot) {
		t.Fatalf("exit %d, writes %v, reads %v: %s", code, m.puts, m.reads, &log)
	}
}

func TestOffsiteClaimedCountDoesNotSizeWork(t *testing.T) {
	dir := t.TempDir()
	fixed := dirSource(t.TempDir())
	anchor := fingerprintEntry("2026-11-17", 0)
	writeTestFile(t, string(fixed), fingerprintsFileName, []byte(anchor))
	writeTestFile(t, dir, "crl/index.jsonl", nil)
	writeTestFile(t, dir, "proof-log/"+fingerprintsFileName, []byte(anchor+claimedFingerprintEntry("2026-11-18", claimedCount)))
	m := snapshotTestStore()
	var log bytes.Buffer
	var code int
	used := allocated(func() {
		code = copyOffsite(dirSource(dir), fixed, verifier.Production, m, &log, time.Time{}, testCommit)
	})
	first := "proof-log/" + prooflog.ProofLogFileName(0)
	if code != exitError || !strings.Contains(log.String(), "could not check; retry on the next run: "+first) || len(m.puts) != 0 || used > claimedCountBudget {
		t.Fatalf("exit %d, %d bytes allocated, writes %v: %s", code, used, m.puts, &log)
	}
}
