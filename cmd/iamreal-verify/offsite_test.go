package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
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
	listError   error
	files       map[string][]byte
	dates       map[string]string
	puts        []string
	reads       []string
	versions    map[string][][]byte
	corruptRead string
}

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
	sum := sha256.Sum256(m.files[key])
	return copyHead{date: m.dates[key], sum: &sum}, nil
}

func (m *memoryCopy) put(file stagedCopy) error {
	b, err := os.ReadFile(file.path)
	if err != nil {
		return err
	}
	if sha256.Sum256(b) != file.sum || int64(len(b)) != file.size {
		return fmt.Errorf("wrong bytes for %s", file.key)
	}
	if m.versions != nil {
		m.versions[file.key] = append(m.versions[file.key], b)
	}
	m.files[file.key] = b
	m.dates[file.key] = file.date
	m.puts = append(m.puts, file.key)
	return nil
}

func (m *memoryCopy) get(key, path string) error {
	m.reads = append(m.reads, key)
	data := m.files[key]
	if key == m.corruptRead {
		data = bytes.Replace(data, []byte("alice"), []byte("alicz"), 1)
	}
	return os.WriteFile(path, data, 0o600)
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
			if tc.change != nil {
				tc.change(files)
			}
			dir := t.TempDir()
			for name, b := range files {
				writeTestFile(t, dir, name, b)
			}
			m := &memoryCopy{files: map[string][]byte{}, dates: map[string]string{}}
			var log bytes.Buffer
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != tc.want || !strings.Contains(log.String(), tc.message) {
				t.Fatalf("exit %d, want %d; %s", got, tc.want, &log)
			}
			if tc.want != 0 {
				if len(m.puts) != 0 {
					t.Fatalf("unverified batch uploaded: %v", m.puts)
				}
				return
			}
			if len(m.puts) != 3 || len(m.reads) != 3 || !bytes.Equal(m.files[partialKey], longProofLog()[full].Line()) {
				t.Fatalf("wrong writes or samples: %v, %v", m.puts, m.reads)
			}
			m.puts = nil
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 0 || len(m.puts) != 0 {
				t.Fatalf("repeat run: writes %v, exit %d; %s", m.puts, got, &log)
			}
			delete(m.files, fullKey)
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 0 || len(m.puts) != 1 || m.puts[0] != fullKey {
				t.Fatalf("repair: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.puts = nil
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-19", full+1)))
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 0 ||
				len(m.puts) != 0 {
				t.Fatalf("unchanged bytes at a new publication: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.puts = nil
			m.dates[partialKey] = "2026-11-19"
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-18", full+1)))
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 2 || len(m.puts) != 0 {
				t.Fatalf("older publication: writes %v, exit %d; %s", m.puts, got, &log)
			}
			writeTestFile(t, dir, "proof-log/fingerprints.jsonl", []byte(fingerprintEntry("2026-11-19", full+1)))
			writeTestFile(t, dir, "account-owner-settings.jsonl", nil)
			m.reads = nil
			runAt := time.Date(2026, 11, 19, 16, 45, 0, 0, time.UTC)
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, runAt); got != 0 ||
				len(m.reads) != 3 || !slices.Contains(m.reads, crlKey) ||
				!slices.Contains(m.reads, "account-owner-settings/2026-11-20.jsonl") {
				t.Fatalf("assigned samples: %v, exit %d; %s", m.reads, got, &log)
			}
			if err := os.Remove(filepath.Join(dir, "account-owner-settings.jsonl")); err != nil {
				t.Fatal(err)
			}
			m.corruptRead = fullKey
			if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 1 {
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
	m := &memoryCopy{
		files: map[string][]byte{key: longProofLog()[0].Line()},
		dates: map[string]string{key: "2026-11-17"},
	}
	var log bytes.Buffer
	if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 0 ||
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
	if got := copyOffsite(dirSource(dir), verifier.Production, m, &log, time.Time{}); got != 1 ||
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
		if status := copyOffsite(dirSource(dir), verifier.Production, store, &log, at); status != 0 {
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
	grown := append(bytes.Clone(initial), []byte(`{"platform":"threads","username":"alice_2","only":null,"date":"2026-11-19"}`+"\n")...)
	writeTestFile(t, dir, original, grown)
	if log := run(firstRun.Add(24 * time.Hour)); !bytes.Equal(store.files[firstKey], initial) ||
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
		data, err := os.ReadFile(filepath.Join("testdata", name))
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
	run := func(wantStatus int, want []byte, versions int) {
		t.Helper()
		var log bytes.Buffer
		if status := copyOffsite(dirSource(dir), verifier.Test, store, &log, time.Time{}); status != wantStatus {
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
	writeTestFile(t, dir, historyKey, history)
	run(0, redacted, 2) // Before the next fingerprint fixes the new history.
	if !bytes.Equal(store.files[historyKey], history) {
		t.Fatal("redaction history was not copied")
	}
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
	run(0, original, 3)
	run(0, original, 3)
	if !bytes.Equal(store.versions[key][1], redacted) || !bytes.Equal(store.files[historyKey], restored) ||
		len(store.versions[historyKey]) != 2 || !bytes.Equal(store.versions[historyKey][0], history) {
		t.Fatal("prior versions or restored history missing")
	}
}
