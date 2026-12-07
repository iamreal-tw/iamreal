package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const snapshotKey = "proof-log/offsite-snapshot.json"

var commitPattern = regexp.MustCompile("^[a-f0-9]{40}$")
var snapshotDataKey = regexp.MustCompile("^(proof-log/([0-9]{16}|redactions)\\.jsonl|crl/[0-9a-f]{64}\\.crl|account-owner-settings/[0-9]{4}-[0-9]{2}-[0-9]{2}\\.jsonl)$")

type snapshotObject struct {
	Version string `json:"version_id"`
	SHA256  string `json:"sha256"`
}

type copySnapshot struct {
	etag             string
	LegacyBaseline   bool    `json:"legacy_baseline,omitempty"`
	IndependentLines *int    `json:"independent_lines"`
	OwnerSettings    *string `json:"owner_settings"`

	Commit            string                    `json:"independent_commit"`
	IndependentSHA256 string                    `json:"independent_sha256"`
	Publications      string                    `json:"publications_jsonl"`
	Accepted          uint64                    `json:"accepted_redactions"`
	Records           uint64                    `json:"records"`
	Fingerprint       string                    `json:"fingerprint"`
	Objects           map[string]snapshotObject `json:"objects"`
}

// HEAD binds the checksum to a version. A new upload also requires a GET of
// those exact bytes. On read failure retry without creating another version.
func verifiedVersion(store copyStore, dir, key string, sum [32]byte, read bool) (snapshotObject, error) {
	var last error
	for attempt := 0; attempt < 3; attempt++ {
		head, err := store.head(key)
		switch {
		case err != nil:
			last = err
		case head.version == "" || head.version == "null":
			last = fmt.Errorf("missing version ID")
		case head.sum != nil && *head.sum != sum:
			last = fmt.Errorf("current checksum differs")
		default:
			if read || head.sum == nil {
				path := filepath.Join(dir, "version-readback")
				if err := store.getVersion(key, head.version, path); err != nil {
					last = fmt.Errorf("version %s: %w", head.version, err)
					continue
				}
				data, err := os.ReadFile(path)
				if err != nil {
					return snapshotObject{}, err
				}
				if sha256.Sum256(data) != sum {
					last = fmt.Errorf("readback checksum differs")
					continue
				}
			}
			return snapshotObject{head.version, fmt.Sprintf("%x", sum)}, nil
		}
	}
	return snapshotObject{}, invalidCopyf("%s: current version did not pass verification: %v; resolve before the previous verified version expires", key, last)
}

func readPreviousSnapshot(store copyStore, dir string, current map[string]int64) (*copySnapshot, []byte, error) {
	if _, ok := current[snapshotKey]; !ok {
		return &copySnapshot{}, nil, nil
	}
	head, err := store.head(snapshotKey)
	if err != nil {
		return nil, nil, err
	}
	if head.version == "" || head.etag == "" {
		return nil, nil, invalidCopyf("snapshot lacks version or ETag")
	}
	path := filepath.Join(dir, "previous-snapshot.json")
	if err := store.getVersion(snapshotKey, head.version, path); err != nil {
		return nil, nil, fmt.Errorf("%s version %s: %w", snapshotKey, head.version, err)
	}
	prior, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, err
	}
	old, err := parseSnapshot(prior)
	if err == nil {
		old.etag = head.etag
	}
	return old, prior, err
}

func publishSnapshot(store copyStore, dir string, current map[string]int64, snapshot copySnapshot, old *copySnapshot, prior []byte, log io.Writer) error {
	// Carry forward archived settings and CRLs, including pre-manifest data.
	for key, ref := range old.Objects {
		if _, checked := snapshot.Objects[key]; !checked {
			if _, present := current[key]; !present {
				return invalidCopyf("%s: previously listed snapshot object is missing", key)
			}
			head, err := store.head(key)
			if err != nil {
				return err
			}
			if head.version != ref.Version {
				path := filepath.Join(dir, "prior-version")
				if err := store.getVersion(key, ref.Version, path); err != nil {
					return fmt.Errorf("%s: previous verified version %s: %w", key, ref.Version, err)
				}
				if err := checkSnapshotFile(path, ref); err != nil {
					return err
				}
				fmt.Fprintf(log, "attention: %s uses a verified noncurrent version; resolve before it expires\n", key)
			}
			snapshot.Objects[key] = ref
		}
	}
	for key := range current {
		if _, ok := snapshot.Objects[key]; ok || !snapshotDataKey.MatchString(key) {
			continue
		}
		raw, err := readCopy(store, dir, key)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(raw)
		switch {
		case strings.HasPrefix(key, ownerSettingsPrefix):
			if err := validateOwnerSettings(raw); err != nil {
				return err
			}
		case key == fmt.Sprintf("crl/%x.crl", sum):
		default:
			return invalidCopyf("%s: unexpected snapshot object", key)
		}
		ref, err := verifiedVersion(store, dir, key, sum, true)
		if err != nil {
			return err
		}
		snapshot.Objects[key] = ref
	}
	data, err := json.Marshal(snapshot)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(data)
	if bytes.Equal(data, prior) {
		return nil
	}
	path := filepath.Join(dir, "snapshot.json")
	if err := os.WriteFile(path, data, 0600); err != nil {
		return err
	}
	if err := store.put(stagedCopy{key: snapshotKey, ifMatch: old.etag, path: path, size: int64(len(data)), sum: sum}); err != nil {
		return err
	}
	_, err = verifiedVersion(store, dir, snapshotKey, sum, true)
	return err
}

// Older manifests recorded the exact fingerprint file digest but not its length.
func (s *copySnapshot) fixedLines(raw []byte) (int, error) {
	if s.IndependentLines != nil {
		lines := splitLines(raw)
		n := *s.IndependentLines
		if n < 0 || n > len(lines) {
			return 0, invalidCopyf("invalid independent line count")
		}
		h := sha256.New()
		for _, line := range lines[:n] {
			h.Write(line)
		}
		if fmt.Sprintf("%x", h.Sum(nil)) != s.IndependentSHA256 {
			return 0, invalidCopyf("independent history does not extend the snapshot")
		}
		return n, nil
	}
	h := sha256.New()
	for i, line := range splitLines(raw) {
		if fmt.Sprintf("%x", h.Sum(nil)) == s.IndependentSHA256 {
			return i, nil
		}
		h.Write(line)
	}
	if fmt.Sprintf("%x", h.Sum(nil)) == s.IndependentSHA256 {
		return len(splitLines(raw)), nil
	}
	return 0, invalidCopyf("independent history does not extend the snapshot")
}

// Pin the legacy versions before the first data PUT. Match the record count
// and fingerprint to a real source publication, then run the recovery check.
func bootstrapSnapshot(store copyStore, dir string, current map[string]int64, entries []fingerprintLine, fixed, sourceHistory []byte, kind verifier.ProofLog, commit string, log io.Writer) (*copySnapshot, []byte, error) {
	stage := filepath.Join(dir, "legacy")
	if err := os.MkdirAll(filepath.Join(stage, "proof-log"), 0700); err != nil {
		return nil, nil, err
	}
	s := copySnapshot{Commit: commit, IndependentSHA256: fmt.Sprintf("%x", sha256.Sum256(fixed)), IndependentLines: new(len(splitLines(fixed))), Objects: map[string]snapshotObject{}, LegacyBaseline: true}
	var historyBytes []byte
	for key := range current {
		if !snapshotDataKey.MatchString(key) {
			continue
		}
		head, err := store.head(key)
		if err != nil {
			return nil, nil, err
		}
		if head.version == "" || head.version == "null" {
			return nil, nil, fmt.Errorf("%s lacks version ID", key)
		}
		path := filepath.Join(stage, key)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return nil, nil, err
		}
		if err := store.getVersion(key, head.version, path); err != nil {
			return nil, nil, fmt.Errorf("%s version %s: %w", key, head.version, err)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return nil, nil, err
		}
		sum := sha256.Sum256(data)
		switch {
		case key == "proof-log/"+redactionsFile:
			historyBytes = data
		case strings.HasPrefix(key, "proof-log/"):
			lines := splitLines(data)
			if len(lines) == 0 || len(lines) > prooflog.LinesPerFile {
				return nil, nil, fmt.Errorf("%s: invalid part length", key)
			}
			s.Records += uint64(len(lines))
		case strings.HasPrefix(key, ownerSettingsPrefix):
			if err := validateOwnerSettings(data); err != nil {
				return nil, nil, err
			}
		case key != fmt.Sprintf("crl/%x.crl", sum):
			return nil, nil, fmt.Errorf("%s: CRL checksum differs", key)
		}
		s.Objects[key] = snapshotObject{head.version, fmt.Sprintf("%x", sum)}
	}
	if !bytes.HasPrefix(sourceHistory, historyBytes) {
		return nil, nil, fmt.Errorf("source differs from archived redactions")
	}
	if s.Records == 0 {
		s.Fingerprint = prooflog.EmptyFingerprint
	}
	history, err := prooflog.ReadRedactions(historyBytes)
	if err != nil {
		return nil, nil, err
	}
	s.Accepted = uint64(len(splitLines(historyBytes)))
	var publications strings.Builder
	for _, e := range entries {
		if e.Count > s.Records {
			break
		}
		if _, err := history.Publication(e.Count, e.Redactions, e.RedactionsHash); err != nil {
			break
		}
		publications.Write(e.line())
		if e.Count == s.Records {
			s.Fingerprint = e.Fingerprint
		}
	}
	s.Publications = publications.String()
	data, err := json.Marshal(s)
	if err != nil {
		return nil, nil, err
	}
	if err := os.WriteFile(filepath.Join(stage, snapshotKey), data, 0600); err != nil {
		return nil, nil, err
	}
	if err := verifyOfflineSnapshot(stage, fixed, kind); err != nil {
		return nil, nil, err
	}
	if err := publishSnapshot(store, dir, current, s, &copySnapshot{}, nil, log); err != nil {
		return nil, nil, err
	}
	current[snapshotKey] = int64(len(data))
	saved, raw, err := readPreviousSnapshot(store, dir, current)
	if err == nil && !bytes.Equal(raw, data) {
		return nil, nil, invalidCopyf("snapshot changed during bootstrap")
	}
	return saved, raw, err
}
