package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func parseSnapshot(raw []byte) (*copySnapshot, error) {
	var s copySnapshot
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil, err
	}
	if !commitPattern.MatchString(s.Commit) || s.Objects == nil || s.Records > verifier.MaxSeq {
		return nil, invalidCopyf("invalid snapshot header")
	}
	for key, obj := range s.Objects {
		// Earlier manifests also pinned archives. Those keys now recover independently.
		if archiveKey.MatchString(key) {
			delete(s.Objects, key)
			continue
		}
		if !snapshotDataKey.MatchString(key) || obj.Version == "" || obj.Version == "null" || len(obj.SHA256) != 64 {
			return nil, invalidCopyf("invalid snapshot object")
		}
		if _, err := hex.DecodeString(obj.SHA256); err != nil {
			return nil, invalidCopyf("invalid snapshot checksum for %s", key)
		}
	}
	return &s, nil
}

func downloadSnapshot(store copyStore, dest string, log io.Writer) error {
	if _, err := os.Lstat(dest); !os.IsNotExist(err) {
		return fmt.Errorf("choose a new destination directory: %s", dest)
	}
	stage, err := os.MkdirTemp(filepath.Dir(dest), ".offsite-recovery-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	files, err := store.list()
	if err != nil {
		return err
	}
	objects := map[string]snapshotObject{}
	if _, ok := files[snapshotKey]; ok {
		raw, err := readCopy(store, stage, snapshotKey)
		if err != nil {
			return err
		}
		s, err := parseSnapshot(raw)
		if err != nil {
			return err
		}
		objects = s.Objects
		if err := os.MkdirAll(filepath.Join(stage, "proof-log"), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(stage, snapshotKey), raw, 0600); err != nil {
			return err
		}
		fmt.Fprintf(log, "snapshot fingerprints commit %s, accepted history %d lines\n", s.Commit, s.Accepted)
	} else {
		fmt.Fprintln(log, "legacy copy: no snapshot manifest; retrieving current versions")
		for key := range files {
			if snapshotDataKey.MatchString(key) {
				objects[key] = snapshotObject{}
			}
		}
	}
	latestSettings := ""
	for key := range files {
		if !archiveKey.MatchString(key) {
			continue
		}
		if strings.HasPrefix(key, ownerSettingsPrefix) {
			latestSettings = max(latestSettings, key)
		} else {
			objects[key] = snapshotObject{}
		}
	}
	if latestSettings != "" {
		objects[latestSettings] = snapshotObject{}
	}
	var settingsVersion string
	for key, obj := range objects {
		path := filepath.Join(stage, key)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		var downloadedVersion string
		if obj.Version == "" {
			downloadedVersion, err = store.get(key, path)
		} else {
			err = store.getVersion(key, obj.Version, path)
		}
		if err != nil {
			return fmt.Errorf("%s version %s: %w", key, obj.Version, err)
		}
		if key == latestSettings {
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			if err := validateOwnerSettings(data); err != nil {
				return fmt.Errorf("%s: %w", key, err)
			}
			settingsVersion = downloadedVersion
		} else if strings.HasPrefix(key, "crl/") {
			sum := strings.TrimSuffix(filepath.Base(key), ".crl")
			if err := checkSnapshotFile(path, snapshotObject{SHA256: sum}); err != nil {
				return err
			}
		} else if obj.Version != "" {
			if err := checkSnapshotFile(path, obj); err != nil {
				return err
			}
		}
	}
	if err := os.Rename(stage, dest); err != nil {
		return err
	}
	if latestSettings != "" {
		if settingsVersion == "" {
			settingsVersion = "unavailable"
		}
		fmt.Fprintf(log, "downloaded current settings: %s (version ID %s)\n", latestSettings, settingsVersion)
	}
	return nil
}

// A private download still carrying its manifest must contain the specified
// versions. A public or remediated staging directory has no private manifest.
func checkLocalRecoveryManifest(logDir string, log io.Writer) error {
	raw, err := os.ReadFile(filepath.Join(logDir, filepath.Base(snapshotKey)))
	if os.IsNotExist(err) {
		fmt.Fprintln(log, "no snapshot manifest in recovery directory; checking supplied current files")
		return nil
	}
	if err != nil {
		return err
	}
	s, err := parseSnapshot(raw)
	if err != nil {
		return err
	}
	return s.checkFiles(filepath.Dir(logDir))
}

func (s *copySnapshot) checkFiles(dir string) error {
	for key, ref := range s.Objects {
		if err := checkSnapshotFile(filepath.Join(dir, key), ref); err != nil {
			return err
		}
	}
	return nil
}

func checkSnapshotFile(path string, obj snapshotObject) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return err
	}
	if hex.EncodeToString(hash.Sum(nil)) != obj.SHA256 {
		return invalidCopyf("%s: snapshot checksum differs", path)
	}
	return nil
}

// Verify every archived record against the saved independent checkpoints,
// followed by the source-only tail and the accepted redaction prefix.
func verifyOfflineSnapshot(dir string, independent []byte, kind verifier.ProofLog) error {
	raw, err := os.ReadFile(filepath.Join(dir, snapshotKey))
	if err != nil {
		return err
	}
	s, err := parseSnapshot(raw)
	if err != nil {
		return err
	}
	if fmt.Sprintf("%x", sha256.Sum256(independent)) != s.IndependentSHA256 {
		return invalidCopyf("independent fingerprints differ from snapshot commit %s", s.Commit)
	}
	if s.IndependentLines != nil && *s.IndependentLines != len(splitLines(independent)) {
		return invalidCopyf("independent line count differs")
	}
	if err := s.checkFiles(dir); err != nil {
		return err
	}
	var historyBytes []byte
	if _, ok := s.Objects["proof-log/"+redactionsFile]; ok {
		historyBytes, err = os.ReadFile(filepath.Join(dir, "proof-log", redactionsFile))
		if err != nil {
			return err
		}
	}
	if uint64(bytes.Count(historyBytes, []byte{'\n'})) != s.Accepted {
		return invalidCopyf("snapshot history length differs")
	}
	history, err := prooflog.ReadRedactions(historyBytes)
	if err != nil {
		return err
	}
	fixed := uint64(0)
	var entries []fingerprintLine
	if len(independent) > 0 {
		entries, err = parsePartFingerprints(independent)
		if err != nil {
			return err
		}
		for i, e := range entries {
			if s.LegacyBaseline && e.Count > s.Records {
				entries = entries[:i]
				break
			}
			if s.LegacyBaseline && e.Redactions > s.Accepted {
				continue
			}
			if _, err := history.Publication(e.Count, e.Redactions, e.RedactionsHash); err != nil {
				return err
			}
			fixed = e.Redactions
		}
	}
	if line := firstUnfixedRestore(historyBytes, fixed); line > 0 {
		return invalidCopyf("snapshot includes unfixed restore line %d", line)
	}
	fp := prooflog.EmptyFingerprint
	idx := 0
	check := func(count uint64) error {
		for idx < len(entries) && entries[idx].Count == count {
			if entries[idx].Fingerprint != fp {
				return invalidCopyf("independent fingerprint differs at record %d", count)
			}
			idx++
		}
		return nil
	}
	if err := check(0); err != nil {
		return err
	}
	for before := uint64(0); before < s.Records; before += prooflog.LinesPerFile {
		key := "proof-log/" + prooflog.ProofLogFileName(before)
		if _, ok := s.Objects[key]; !ok {
			return invalidCopyf("%s: missing from snapshot", key)
		}
		data, err := os.ReadFile(filepath.Join(dir, key))
		if err != nil {
			return err
		}
		lines := splitLines(data)
		if uint64(len(lines)) != min(uint64(prooflog.LinesPerFile), s.Records-before) {
			return invalidCopyf("%s: incorrect record count", key)
		}
		for i, line := range lines {
			seq := before + uint64(i) + 1
			r, broken := prooflog.ReadLine(line, kind, int(seq))
			if broken != nil {
				return invalidCopyf("%s: %v", key, broken)
			}
			if err := history.CheckRecord(r); err != nil {
				return invalidCopyf("%s record %d: %v", key, seq, err)
			}
			fp = prooflog.NextFingerprint(fp, r.Hash())
			if err := check(seq); err != nil {
				return err
			}
		}
	}
	if idx != len(entries) || fp != s.Fingerprint {
		return invalidCopyf("snapshot publication fingerprint differs")
	}
	return nil
}

func runOffsiteRecovery(command string, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet(command, flag.ContinueOnError)
	fs.SetOutput(stderr)
	var bucket, independent, kind string
	if command == "download-snapshot" {
		fs.StringVar(&bucket, "bucket", "", "offsite bucket")
	} else {
		fs.StringVar(&independent, "independent-fingerprints", "", "fingerprint file from the manifest commit")
		fs.StringVar(&kind, "proof-log", "production", "production or test")
	}
	if err := fs.Parse(args); err != nil {
		return exitError
	}
	if fs.NArg() != 1 {
		return copyStatus(stderr, fmt.Errorf("%s requires one directory", command))
	}
	dir := fs.Arg(0)
	if command == "download-snapshot" {
		if !copyBucketPattern.MatchString(bucket) {
			return copyStatus(stderr, fmt.Errorf("invalid bucket"))
		}
		if err := downloadSnapshot(offsiteS3{bucket}, dir, stdout); err != nil {
			return copyStatus(stderr, err)
		}
	} else {
		logKind, err := copyProofLog(kind)
		if err != nil {
			return copyStatus(stderr, err)
		}
		raw, err := os.ReadFile(independent)
		if err != nil {
			return copyStatus(stderr, err)
		}
		if err := verifyOfflineSnapshot(dir, raw, logKind); err != nil {
			return copyStatus(stderr, err)
		}
		fmt.Fprintln(stdout, "offline snapshot verified")
	}
	return 0
}
