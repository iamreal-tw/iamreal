package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/iamreal-tw/iamreal/verifier"
)

const snapshotTestPart = "proof-log/0000000000000000.jsonl"
const snapshotTestHistory = "proof-log/redactions.jsonl"

type publicationFixture struct {
	dir, anchor      string
	fp               fingerprintLine
	first, second    []byte
	initial, changed []byte
}

func newPublicationFixture(t *testing.T) publicationFixture {
	t.Helper()
	read := func(path string) []byte {
		b, err := os.ReadFile(filepath.Join(spartanFixtures, path))
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	public := splitLines(read("proof-log.jsonl"))
	hidden := splitLines(read("redacted/0000000000000000.jsonl"))
	redacts := splitLines(read("redacted/redactions.jsonl"))
	fp, err := parseFingerprintLine(read("redacted/fingerprints.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	fp.Redactions = 1
	fp.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(redacts[0]))
	f := publicationFixture{
		dir: t.TempDir(), anchor: t.TempDir(), fp: fp, first: redacts[0], second: redacts[1],
		initial: bytes.Join([][]byte{hidden[0], public[1], public[2]}, nil),
		changed: bytes.Join([][]byte{public[0], hidden[1], public[2]}, nil),
	}
	writeTestFile(t, f.dir, snapshotTestPart, f.initial)
	writeTestFile(t, f.dir, snapshotTestHistory, f.first)
	writeTestFile(t, f.dir, "proof-log/hashes/0000000000000000.txt", read("redacted/hashes/0000000000000000.txt"))
	writeTestFile(t, f.dir, "crl/index.jsonl", nil)
	f.publish(t, f.fp.line(), f.fp.line())
	return f
}

func (f publicationFixture) publish(t *testing.T, source, independent []byte) {
	t.Helper()
	writeTestFile(t, f.dir, "proof-log/"+fingerprintsFileName, source)
	writeTestFile(t, f.anchor, fingerprintsFileName, independent)
}

func (f publicationFixture) prefix(t *testing.T, count int) []byte {
	t.Helper()
	var raw []byte
	for i := 0; i < count; i++ {
		e := f.fp
		var err error
		e.Date, err = verifier.ParseDate(fmt.Sprintf("2026-11-%02d", 24+i))
		if err != nil {
			t.Fatal(err)
		}
		raw = append(raw, e.line()...)
	}
	return raw
}

func (f publicationFixture) wait(t *testing.T) []byte {
	t.Helper()
	restore := []byte("{\"date\":\"2026-11-25\",\"action\":\"restore\",\"seq\":1,\"platform\":\"threads\",\"reason\":\"error\"}\n")
	h := bytes.Join([][]byte{f.first, f.second, restore}, nil)
	writeTestFile(t, f.dir, snapshotTestHistory, h)
	writeTestFile(t, f.dir, snapshotTestPart, f.changed)
	return h
}

func (f publicationFixture) run(t *testing.T, m copyStore, day int, status int) string {
	t.Helper()
	var report bytes.Buffer
	// Noon in Taiwan, on the given day.
	now := time.Date(2026, 11, day, 4, 0, 0, 0, time.UTC)
	if got := copyOffsite(dirSource(f.dir), dirSource(f.anchor), verifier.Test, m, &report, now, testCommit); got != status {
		t.Fatalf("day %d exit %d, want %d: %s", day, got, status, &report)
	}
	return report.String()
}

func snapshotTestStore() *memoryCopy {
	return &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}, versions: map[string][][]byte{}}
}

type snapshotTestExpiryStore struct {
	*memoryCopy
	expiredKey, expiredVersion string
}

func (s *snapshotTestExpiryStore) getVersion(key, version, path string) error {
	if key == s.expiredKey && version == s.expiredVersion {
		return fmt.Errorf("version expired")
	}
	return s.memoryCopy.getVersion(key, version, path)
}

func TestOffsiteHistoricalSettingsExpiry(t *testing.T) {
	f := newPublicationFixture(t)
	s := &snapshotTestExpiryStore{memoryCopy: snapshotTestStore()}
	const oldKey = "account-owner-settings/2026-11-24.jsonl"
	old := []byte("{\"platform\":\"threads\",\"username\":\"alice\",\"only\":null,\"date\":\"2026-11-24\"}\n")
	writeTestFile(t, f.dir, ownerSettingsFile, old)
	f.run(t, s, 24, 0)
	prior := bytes.Clone(s.files[snapshotKey])
	h := f.wait(t)
	writeTestFile(t, f.dir, ownerSettingsFile, nil)
	f.run(t, s, 24, 0)
	if !bytes.Equal(prior, s.files[snapshotKey]) || len(s.versions[oldKey]) != 2 || len(s.files[oldKey]) != 0 {
		t.Fatal("wait did not preserve snapshot while updating current settings")
	}
	oldDest := filepath.Join(t.TempDir(), "old")
	var downloadLog bytes.Buffer
	if err := downloadSnapshot(s, oldDest, &downloadLog); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(downloadLog.String(), oldKey+" (version ID 2)") {
		t.Fatalf("download did not report the current settings version: %s", &downloadLog)
	}
	got, err := os.ReadFile(filepath.Join(oldDest, oldKey))
	if err != nil || len(got) != 0 {
		t.Fatalf("wait recovery did not retrieve current settings: %v", err)
	}
	e := f.fp
	e.Date, _ = verifier.ParseDate("2026-11-25")
	e.Redactions = 3
	e.RedactionsHash = fmt.Sprintf("%x", sha256.Sum256(h))
	fp := append(f.fp.line(), e.line()...)
	f.publish(t, fp, fp)
	f.run(t, s, 25, 0)
	if bytes.Contains(s.files[snapshotKey], []byte("account-owner-settings")) {
		t.Fatal("manifest includes an independent archive")
	}
	dest := filepath.Join(t.TempDir(), "new")
	if err := downloadSnapshot(s, dest, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := verifyOfflineSnapshot(dest, fp, verifier.Test); err != nil {
		t.Fatal(err)
	}
	// A manifest written by an older runner can still mention the expired version.
	var legacy copySnapshot
	if err := json.Unmarshal(s.files[snapshotKey], &legacy); err != nil {
		t.Fatal(err)
	}
	legacy.Objects[oldKey] = snapshotObject{"1", fmt.Sprintf("%x", sha256.Sum256(old))}
	raw, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	s.files[snapshotKey] = raw
	s.versions[snapshotKey] = append(s.versions[snapshotKey], raw)
	s.expiredKey, s.expiredVersion = oldKey, "1"
	dest = filepath.Join(t.TempDir(), "expired")
	if err := downloadSnapshot(s, dest, io.Discard); err != nil {
		t.Fatal(err)
	}
	if err := verifyOfflineSnapshot(dest, fp, verifier.Test); err != nil {
		t.Fatal(err)
	}
	f.run(t, s, 26, 0)
}

func TestOffsiteWaitIndependentLengthBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name          string
		base, current int
		hasSnapshot   bool
		exit          int
		message       string
	}{
		{"two", 1, 3, true, 0, "waiting for independent fingerprints"},
		{"three", 1, 4, true, 1, "restore line 3 remains unfixed after 3 additional independent publications"},
		{"shorter", 2, 1, true, 1, "invalid independent line count"},
		{"empty", 1, 0, true, 1, "invalid independent line count"},
		{"no manifest", 0, 4, false, 0, "waiting for independent fingerprints"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, s := newPublicationFixture(t), snapshotTestStore()
			if tc.hasSnapshot {
				base := f.prefix(t, tc.base)
				f.publish(t, base, base)
				f.run(t, s, 24, 0)
			}
			oldVersions := len(s.versions[snapshotKey])
			f.wait(t)
			f.publish(t, f.prefix(t, max(1, tc.current)), f.prefix(t, tc.current))
			if log := f.run(t, s, 27, tc.exit); !strings.Contains(log, tc.message) {
				t.Fatal(log)
			}
			if len(s.versions[snapshotKey]) != oldVersions {
				t.Fatal("wait changed manifest")
			}
		})
	}
}

func TestOffsiteIndependentLengthRegressesOutsideWait(t *testing.T) {
	f, s := newPublicationFixture(t), snapshotTestStore()
	two, one := f.prefix(t, 2), f.prefix(t, 1)
	f.publish(t, two, two)
	f.run(t, s, 25, 0)
	f.publish(t, two, one)
	before := bytes.Clone(s.files[snapshotKey])
	f.run(t, s, 26, 1)
	if !bytes.Equal(before, s.files[snapshotKey]) {
		t.Fatal("shortened independent history changed the manifest")
	}
	rewritten := bytes.Replace(two, []byte("2026-11-24"), []byte("2026-11-23"), 1)
	f.publish(t, rewritten, rewritten)
	f.run(t, s, 26, 1)
	if !bytes.Equal(before, s.files[snapshotKey]) {
		t.Fatal("rewritten independent history changed the manifest")
	}
}

type snapshotTestPartPutHook struct {
	*memoryCopy
	hook func()
}

func (m *snapshotTestPartPutHook) put(file stagedCopy) error {
	if file.key == snapshotTestPart && m.hook != nil {
		hook := m.hook
		m.hook = nil
		hook()
	}
	return m.memoryCopy.put(file)
}

func TestOffsiteLaterDataPutChangesCurrentVersion(t *testing.T) {
	f := newPublicationFixture(t)
	s := &snapshotTestPartPutHook{memoryCopy: snapshotTestStore()}
	// Begin with the original named publication.
	original, err := os.ReadFile(spartanFixtures + "/proof-log.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	hidden, err := os.ReadFile(spartanFixtures + "/redacted/0000000000000000.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	e := f.fp
	e.Redactions, e.RedactionsHash = 0, emptyRedactionsHash
	f.publish(t, e.line(), e.line())
	writeTestFile(t, f.dir, snapshotTestPart, original)
	if err := os.Remove(filepath.Join(f.dir, snapshotTestHistory)); err != nil {
		t.Fatal(err)
	}
	f.run(t, s, 24, 0)
	// The earlier copy hides one account. The next copy also hides a second.
	writeTestFile(t, f.dir, snapshotTestPart, f.initial)
	writeTestFile(t, f.dir, snapshotTestHistory, f.first)
	later := bytes.Join([][]byte{splitLines(hidden)[0], splitLines(hidden)[1], splitLines(original)[2]}, nil)
	s.hook = func() {
		writeTestFile(t, f.dir, snapshotTestPart, later)
		writeTestFile(t, f.dir, snapshotTestHistory, bytes.Join([][]byte{f.first, f.second}, nil))
		f.run(t, s, 24, 0)
	}
	f.run(t, s, 24, 1)
	latest, err := parseSnapshot(s.files[snapshotKey])
	if err != nil || latest.Accepted != 2 || !bytes.Equal(s.files[snapshotTestPart], f.initial) || len(s.versions[snapshotTestPart]) != 3 {
		t.Fatalf("unexpected final manifest or current bytes: %v %+v", err, latest)
	}
	dest := filepath.Join(t.TempDir(), "concurrent")
	if err := downloadSnapshot(s, dest, io.Discard); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(dest, snapshotTestPart))
	if err != nil || !bytes.Equal(got, later) {
		t.Fatalf("latest manifest not pinned to later copy: %v", err)
	}
	if err := verifyOfflineSnapshot(dest, e.line(), verifier.Test); err != nil {
		t.Fatal(err)
	}
}

type unavailableSourceFile struct {
	source
	key string
}

func (s unavailableSourceFile) get(key string, limit int64) ([]byte, error) {
	if key == s.key {
		return nil, fmt.Errorf("source file unavailable")
	}
	return s.source.get(key, limit)
}

func TestOffsiteWaitExpiryAndArchiveFailure(t *testing.T) {
	for _, tc := range []struct {
		name, readKey, uploadKey string
		status                   int
	}{
		{"settings read", ownerSettingsFile, "", exitError},
		{"CRL index read", "crl/index.jsonl", "", exitError},
		{"settings upload", "", "account-owner-settings/2026-11-27.jsonl", exitInvalid},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f, s := newPublicationFixture(t), snapshotTestStore()
			f.run(t, s, 24, 0)
			f.wait(t)
			fixed := f.prefix(t, 4)
			f.publish(t, fixed, fixed)
			writeTestFile(t, f.dir, ownerSettingsFile, nil)
			s.failKey = tc.uploadKey
			var report bytes.Buffer
			now := time.Date(2026, 11, 27, 0, 0, 0, 0, time.UTC)
			status := copyOffsite(unavailableSourceFile{dirSource(f.dir), tc.readKey}, dirSource(f.anchor), verifier.Test, s, &report, now, testCommit)
			if status != tc.status || !strings.Contains(report.String(), "waiting: restore line 3 remains unfixed after 3 additional independent publications") || !strings.Contains(report.String(), tc.readKey+tc.uploadKey) {
				t.Fatalf("missing expiry or archive failure: %d %s", status, &report)
			}
		})
	}
}

func TestOffsiteConcurrentFirstManifest(t *testing.T) {
	f, s := newPublicationFixture(t), snapshotTestStore()
	s.beforeSnapshot = func() { f.run(t, s, 24, 0) }
	log := f.run(t, s, 24, 2)
	if !strings.Contains(log, "precondition failed") || len(s.versions[snapshotKey]) != 2 || len(s.versions[snapshotTestPart]) != 1 {
		t.Fatal(log)
	}
}

func TestOffsiteOldManifestIndependentDigest(t *testing.T) {
	f := newPublicationFixture(t)
	one, two := f.prefix(t, 1), f.prefix(t, 2)
	s := copySnapshot{IndependentSHA256: fmt.Sprintf("%x", sha256.Sum256(one))}
	if n, err := s.fixedLines(two); err != nil || n != 1 {
		t.Fatalf("n %d: %v", n, err)
	}
	if _, err := s.fixedLines(nil); err == nil {
		t.Fatal("missing old prefix went unnoticed")
	}
	s.IndependentLines = new(1)
	other := bytes.Replace(two, []byte("2026-11-24"), []byte("2026-11-23"), 1)
	if _, err := s.fixedLines(other); err == nil {
		t.Fatal("rewritten prefix went unnoticed")
	}
}

func TestOffsiteWorkflowGuard(t *testing.T) {
	t.Setenv("GITHUB_WORKFLOW", "")
	var report bytes.Buffer
	// Invalid kind stops before a destination is opened, including with the override.
	args := []string{"-data", ".", "-independent-directory", ".", "-bucket", "example", "-independent-commit", testCommit, "-proof-log", "invalid"}
	runOffsiteCopy(args, &report, &report)
	if !strings.Contains(report.String(), "-allow-outside-workflow") {
		t.Fatal(report.String())
	}
	report.Reset()
	runOffsiteCopy(append(args, "-allow-outside-workflow"), &report, &report)
	if !strings.Contains(report.String(), "warning:") {
		t.Fatal(report.String())
	}
}

func TestOffsiteMissingCurrentPartCannotShortenSnapshot(t *testing.T) {
	f, s := newPublicationFixture(t), snapshotTestStore()
	original, err := os.ReadFile(spartanFixtures + "/proof-log.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, f.dir, snapshotTestPart, original)
	if err := os.Remove(filepath.Join(f.dir, snapshotTestHistory)); err != nil {
		t.Fatal(err)
	}
	fp := f.fp
	fp.Redactions, fp.RedactionsHash = 0, emptyRedactionsHash
	f.publish(t, fp.line(), nil)
	f.run(t, s, 24, 0)
	before := bytes.Clone(s.files[snapshotKey])
	delete(s.files, snapshotTestPart)
	f.publish(t, []byte(fingerprintEntry("2026-11-25", 0)), nil)
	f.run(t, s, 25, 1)
	if !bytes.Equal(before, s.files[snapshotKey]) {
		t.Fatal("lost committed records")
	}
}

func TestOffsiteWaitSkipsRecordFiles(t *testing.T) {
	f, s := newPublicationFixture(t), snapshotTestStore()
	f.wait(t)
	claimed := f.fp
	var err error
	if claimed.Date, err = verifier.ParseDate("2026-11-25"); err != nil {
		t.Fatal(err)
	}
	claimed.Count, claimed.Fingerprint = claimedCount, strings.Repeat("0f", 32)
	f.publish(t, append(f.prefix(t, 1), claimed.line()...), f.prefix(t, 1))
	writeTestFile(t, f.dir, ownerSettingsFile, []byte("{\"platform\":\"threads\",\"username\":\"alice\",\"only\":null,\"date\":\"2026-11-24\"}\n"))
	var report string
	used := allocated(func() { report = f.run(t, s, 26, exitAllValid) })
	if used > claimedCountBudget || !strings.Contains(report, "waiting for independent fingerprints: 1 uploaded; verified "+ownerSettingsPrefix+"2026-11-26.jsonl") ||
		!slices.Equal(s.puts, []string{ownerSettingsPrefix + "2026-11-26.jsonl"}) || slices.Contains(s.reads, snapshotTestPart) {
		t.Fatalf("%d bytes allocated, writes %v, reads %v: %s", used, s.puts, s.reads, report)
	}
}
