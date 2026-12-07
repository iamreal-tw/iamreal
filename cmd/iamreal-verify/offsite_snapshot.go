package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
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
					last = err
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
	prior, err := readCopy(store, dir, snapshotKey)
	if err != nil {
		return nil, nil, err
	}
	old, err := parseSnapshot(prior)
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
					return fmt.Errorf("%s: previous verified version: %w", key, err)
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
	if err := store.put(stagedCopy{key: snapshotKey, path: path, size: int64(len(data)), sum: sum}); err != nil {
		return err
	}
	_, err = verifiedVersion(store, dir, snapshotKey, sum, true)
	return err
}
