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
	listError error
	files     map[string][]byte
	dates     map[string]string
	puts      []string
	reads     []string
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

func (m *memoryCopy) publication(key string) (string, error) {
	return m.dates[key], nil
}

func (m *memoryCopy) put(file stagedCopy) error {
	b, err := os.ReadFile(file.path)
	if err != nil {
		return err
	}
	if sha256.Sum256(b) != file.sum || int64(len(b)) != file.size {
		return fmt.Errorf("wrong bytes for %s", file.key)
	}
	m.files[file.key] = b
	m.dates[file.key] = file.date
	m.puts = append(m.puts, file.key)
	return nil
}

func (m *memoryCopy) get(key, path string) error {
	m.reads = append(m.reads, key)
	return os.WriteFile(path, m.files[key], 0o600)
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
				len(m.puts) != 1 || m.puts[0] != partialKey {
				t.Fatalf("new publication: writes %v, exit %d; %s", m.puts, got, &log)
			}
			m.puts = nil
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
			m.files[fullKey] = bytes.Replace(m.files[fullKey], []byte("alice"), []byte("alicz"), 1)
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
