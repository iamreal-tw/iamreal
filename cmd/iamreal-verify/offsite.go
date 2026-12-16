package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	ownerSettingsFile   = "account-owner-settings.jsonl"
	ownerSettingsPrefix = "account-owner-settings/"
	maxOwnerSettings    = 64 << 20
)

var offsiteTaiwan = time.FixedZone("UTC+8", 8*60*60)

type copyStore interface {
	list() (map[string]int64, error)
	head(key string) (copyHead, error)
	put(stagedCopy) error
	get(key, path string) (version string, err error)
	getVersion(key, version, path string) error
}

type copyHead struct {
	etag    string
	version string
	date    string
	sum     *[sha256.Size]byte
}

type stagedCopy struct {
	ifMatch         string
	key, path, date string
	size            int64
	sum             [sha256.Size]byte
}

type copyObject struct {
	key        string
	before     uint64
	partial    bool
	crlHash    string
	redactions bool
}

func validateOwnerSettings(data []byte) error {
	platform, _ := verifier.LookupPlatform(verifier.Production, "threads")
	var previous string
	for i, line := range splitLines(data) {
		var row struct {
			Platform string  `json:"platform"`
			Username string  `json:"username"`
			Only     *string `json:"only"`
			Date     string  `json:"date"`
		}
		err := json.Unmarshal(line, &row)
		canonical, _ := json.Marshal(row)
		_, dateErr := verifier.ParseDate(row.Date)
		var idErr error
		if row.Only != nil {
			_, idErr = verifier.ParseRecordScopedID(*row.Only)
		}
		if err != nil || !bytes.Equal(line, append(canonical, '\n')) || row.Platform != platform.ID || !platform.ValidUsername(row.Username) || row.Username <= previous || dateErr != nil || idErr != nil {
			return invalidCopyf("%s line %d: invalid setting", ownerSettingsFile, i+1)
		}
		previous = row.Username
	}
	return nil
}

func currentChecksum(store copyStore, dir, key string, head copyHead) ([sha256.Size]byte, error) {
	if head.sum != nil {
		return *head.sum, nil
	}
	data, err := readCopy(store, dir, key)
	return sha256.Sum256(data), err
}

func copyOffsite(src, independent source, kind verifier.ProofLog, store copyStore, log io.Writer, startedAt time.Time, commit string) int {
	dir, cleanup, err := tempDir()
	if err != nil {
		return copyStatus(log, err)
	}
	defer cleanup()

	current, err := listCopy(store, log)
	if err != nil {
		return exitInvalid
	}
	previous, priorBytes, err := readPreviousSnapshot(store, dir, current)
	if err != nil {
		return copyStatus(log, err)
	}
	logSource := src.sub("proof-log")
	entries, err := readPartFingerprints(logSource)
	if err != nil {
		return copyStatus(log, err)
	}
	rawFixed, err := independent.get(fingerprintsFileName, maxFingerprintFile)
	if err != nil {
		return copyStatus(log, fmt.Errorf("independent fingerprints: %w", err))
	}
	var fixed []fingerprintLine
	var anchor fingerprintLine
	if len(rawFixed) > 0 {
		fixed, err = parsePartFingerprints(rawFixed)
		if err != nil {
			return copyStatus(log, fmt.Errorf("independent fingerprints: %w", err))
		}
		anchor = fixed[len(fixed)-1]
	}
	if len(entries) < len(fixed) || !slices.Equal(entries[:len(fixed)], fixed) {
		return copyStatus(log, invalidCopyf("proof-log/fingerprints.jsonl differs from the independent history"))
	}
	rawHistory, history, err := readPartRedactions(logSource, entries)
	if err != nil {
		return copyStatus(log, err)
	}
	latest := entries[len(entries)-1]
	fmt.Fprintf(log, "independent fingerprints cover %d records; source alone covers the next %d published records\n", anchor.Count, latest.Count-anchor.Count)
	firstRestore := firstUnfixedRestore(rawHistory, anchor.Redactions)
	if firstRestore > 0 {
		fmt.Fprintf(log, "waiting: stopped before restore line %d; proof-log snapshot unchanged\n", firstRestore)
	}
	waitStatus := exitAllValid
	if priorBytes != nil {
		base, err := previous.fixedLines(rawFixed)
		if err != nil {
			return copyStatus(log, err)
		}
		if added := len(fixed) - base; firstRestore > 0 && added >= 3 {
			fmt.Fprintf(log, "waiting: restore line %d remains unfixed after %d additional independent publications\n", firstRestore, added)
			waitStatus = exitInvalid
		}
	}
	historyKey := "proof-log/" + redactionsFile
	bootstrap := func() error {
		previous, priorBytes, err = bootstrapSnapshot(store, dir, current, entries, rawFixed, rawHistory, kind, commit)
		return err
	}
	if priorBytes == nil {
		for key := range current {
			if snapshotDataKey.MatchString(key) || archiveKey.MatchString(key) {
				if err := bootstrap(); err != nil {
					return copyStatus(log, invalidCopyf("legacy snapshot: maintainer review required: %v", err))
				}
				break
			}
		}
	}
	if latest.Count < previous.Records {
		return copyStatus(log, invalidCopyf("source publication has fewer records than the snapshot"))
	}
	lines := splitLines(rawHistory)
	if previous.Accepted > uint64(len(lines)) {
		return copyStatus(log, invalidCopyf("source redaction history shrank"))
	}
	if ref, ok := previous.Objects[historyKey]; ok {
		h := sha256.New()
		for _, line := range lines[:previous.Accepted] {
			h.Write(line)
		}
		if fmt.Sprintf("%x", h.Sum(nil)) != ref.SHA256 {
			return copyStatus(log, invalidCopyf("source redactions differ from previous snapshot"))
		}
	}
	index, err := src.get("crl/"+crl.IndexFileName, maxIndex)
	if err != nil {
		return copyStatus(log, fmt.Errorf("crl/%s: %w", crl.IndexFileName, err))
	}
	archive, err := crl.ParseIndex(index)
	if err != nil {
		return copyStatus(log, invalidCopyf("crl/%s: %v", crl.IndexFileName, err))
	}
	var crls []copyObject
	seen := map[string]bool{}
	for _, line := range archive {
		if !seen[line.SHA256] {
			crls = append(crls, copyObject{key: "crl/" + line.SHA256 + ".crl", crlHash: line.SHA256})
			seen[line.SHA256] = true
		}
	}
	fmt.Fprintf(log, "published %s: %d records, %d CRL files\n", latest.Date, latest.Count, len(seen))

	for key := range current {
		name, ok := strings.CutPrefix(key, "proof-log/")
		if !ok {
			continue
		}
		match := partNamePattern.FindStringSubmatch(name)
		if match == nil {
			continue
		}
		before, _ := strconv.ParseUint(match[1], 10, 64)
		if before >= latest.Count {
			return copyStatus(log, invalidCopyf("%s: source publication no longer covers the copied part", key))
		}
	}
	_, copiedHistory := current[historyKey]
	// Name the record files one at a time, as each is fetched and checked: the
	// work then follows the files the source actually serves, not the count it
	// claims. While a restore waits, only the archive is copied.
	expected := func(yield func(copyObject) bool) {
		if firstRestore == 0 {
			if (copiedHistory || rawHistory != nil) && !yield(copyObject{key: historyKey, redactions: true}) {
				return
			}
			for before := uint64(0); before < latest.Count; before += prooflog.LinesPerFile {
				if !yield(copyObject{
					key:    "proof-log/" + prooflog.ProofLogFileName(before),
					before: before, partial: latest.Count-before < prooflog.LinesPerFile,
				}) {
					return
				}
			}
		}
		for _, object := range crls {
			if !yield(object) {
				return
			}
		}
	}
	if firstRestore > 0 {
		for i, line := range lines[previous.Accepted:] {
			var change historyChange
			_ = json.Unmarshal(line, &change)
			fmt.Fprintf(log, "waiting: proof-log/%s %s line %d seq %d platform %s deferred\n", prooflog.ProofLogFileName((change.Seq-1)/prooflog.LinesPerFile*prooflog.LinesPerFile), change.Action, int(previous.Accepted)+i+1, change.Seq, change.Platform)
		}
	}
	expectedSizes := map[string]int64{}
	expectedSums := map[string][sha256.Size]byte{}
	var objects []copyObject
	var staged []stagedCopy
	for object := range expected {
		objects = append(objects, object)
		key := object.key
		size, exists := current[key]
		if !exists {
			fmt.Fprintf(log, "missing from copy: %s\n", key)
		}

		// A CRL's key authenticates its whole-object checksum. Fetch the
		// source bytes only to add or repair a version.
		if exists && object.crlHash != "" {
			head, err := store.head(key)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			sum, err := currentChecksum(store, dir, key, head)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			if fmt.Sprintf("%x", sum) == object.crlHash {
				expectedSizes[key] = size
				expectedSums[key] = sum
				continue
			}
		}
		data := rawHistory
		if !object.redactions {
			limit := int64(maxProofLogFile)
			if object.crlHash != "" {
				limit = maxCRL
			}
			data, err = src.get(key, limit)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
		}
		if object.partial {
			published := latest.Count - object.before
			lines, err := partLines(data, published)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			length := 0
			for _, line := range lines[:published] {
				length += len(line)
			}
			data = data[:length]
		}
		sum := sha256.Sum256(data)
		if object.crlHash != "" {
			if got := fmt.Sprintf("%x", sum); got != object.crlHash {
				return copyStatus(log, invalidCopyf("%s: SHA-256 is %s, want %s", key, got, object.crlHash))
			}
		} else if !object.redactions {
			if _, err := verifyPart(logSource, entries, history, object.before, data, kind, false); err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
		}
		expectedSizes[key] = int64(len(data))
		expectedSums[key] = sum
		if exists {
			head, err := store.head(key)
			if err != nil {
				return copyStatus(log, err)
			}
			if object.crlHash == "" && !object.redactions && head.date > latest.Date.String() {
				return copyStatus(log, invalidCopyf("%s: the source publication is older than the copy", key))
			}
			var copied []byte
			if head.sum == nil {
				copied, err = readCopy(store, dir, key)
				if err != nil {
					return copyStatus(log, err)
				}
				saved := sha256.Sum256(copied)
				head.sum = &saved
			}
			if *head.sum == sum && size == int64(len(data)) {
				continue
			}
			if object.partial && head.date == "" {
				return copyStatus(log, invalidCopyf("%s: the source publication is older than the copy", key))
			}
			if object.partial {
				if copied == nil {
					copied, err = readCopy(store, dir, key)
					if err != nil {
						return copyStatus(log, fmt.Errorf("%s: %w", key, err))
					}
				}
				if uint64(len(splitLines(copied))) > latest.Count-object.before {
					return copyStatus(log, invalidCopyf("%s: source publication has fewer records than the copy", key))
				}
			}
			if object.redactions {
				if copied == nil {
					copied, err = readCopy(store, dir, key)
					if err != nil {
						return copyStatus(log, err)
					}
				}
				if !bytes.HasPrefix(data, copied) {
					return copyStatus(log, invalidCopyf("%s: the source does not extend the copied history", key))
				}
			}
		}
		path := filepath.Join(dir, filepath.Base(key))
		if err := os.WriteFile(path, data, 0o600); err != nil {
			return copyStatus(log, err)
		}
		var date string
		if object.partial {
			date = latest.Date.String()
		}
		staged = append(staged, stagedCopy{key: key, path: path, date: date, size: int64(len(data)), sum: sum})
		fmt.Fprintf(log, "verified for upload: %s (%d bytes)\n", key, len(data))
	}

	var samples []copyObject
	summary := ""
	settings, err := src.get(ownerSettingsFile, maxOwnerSettings)
	switch {
	case errors.Is(err, errNotFound):
		samples = copySamples(objects, 3)
		summary = "; no " + ownerSettingsFile + " at source"
	case err != nil:
		return copyStatus(log, fmt.Errorf("%s: %w", ownerSettingsFile, err))
	default:
		date := startedAt.In(offsiteTaiwan).Format(time.DateOnly)
		key := ownerSettingsPrefix + date + ".jsonl"
		path := filepath.Join(dir, ownerSettingsFile)
		if err := os.WriteFile(path, settings, 0o600); err != nil {
			return copyStatus(log, err)
		}
		ownerSettingsSum := sha256.Sum256(settings)
		size := int64(len(settings))
		if err := validateOwnerSettings(settings); err != nil {
			return copyStatus(log, err)
		}
		same := false
		if n, ok := current[key]; ok && n == size {
			head, err := store.head(key)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			sum, err := currentChecksum(store, dir, key, head)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			same = sum == ownerSettingsSum
		}
		if !same {
			staged = append(staged, stagedCopy{key: key, path: path, size: size, sum: ownerSettingsSum})
		}
		expectedSizes[key] = size
		expectedSums[key] = ownerSettingsSum
		object := copyObject{key: key}
		samples = append([]copyObject{object}, copySamples(objects, 2)...)
		objects = append(objects, object)
		summary = "; verified " + key
	}

	// Hold the verified bytes locally. If publication or redaction history
	// changed while staging, restart with one coherent view.
	again, err := readPartFingerprints(logSource)
	if err != nil {
		return copyStatus(log, err)
	}
	nowHistory, err := logSource.get(redactionsFile, maxRedactionHistory)
	if err != nil && !errors.Is(err, errNotFound) {
		return copyStatus(log, fmt.Errorf("%s: %w", historyKey, err))
	}
	if !slices.Equal(again, entries) || !bytes.Equal(nowHistory, rawHistory) {
		return copyStatus(log, invalidCopyf("proof-log/fingerprints.jsonl or %s changed during verification", historyKey))
	}
	// Even an empty destination needs a recovery point before its first data PUT.
	if priorBytes == nil && firstRestore == 0 && len(staged) > 0 {
		if err := bootstrap(); err != nil {
			return copyStatus(log, err)
		}
	}
	readBack := map[string]snapshotObject{}
	for _, file := range staged {
		if err := store.put(file); err != nil {
			fmt.Fprintf(log, "upload failed: %s: %v\n", file.key, err)
			return exitInvalid
		}
		fmt.Fprintf(log, "uploaded: %s (%d bytes, SHA-256 %x)\n", file.key, file.size, file.sum)
		ref, err := verifiedVersion(store, dir, file.key, file.sum, true)
		if err != nil {
			return copyStatus(log, err)
		}
		readBack[file.key] = ref
		// Scratch space is only needed until S3 accepts the verified bytes.
		if err := os.Remove(file.path); err != nil {
			return copyStatus(log, err)
		}
	}

	final, err := listCopy(store, log)
	if err != nil {
		return exitInvalid
	}
	for _, object := range objects {
		size, exists := final[object.key]
		if !exists {
			return copyStatus(log, invalidCopyf("missing after upload: %s", object.key))
		}
		if want := expectedSizes[object.key]; size != want {
			return copyStatus(log, wrongCopySize(object.key, size, want))
		}
	}
	fmt.Fprintf(log, "listed and checked sizes: %d expected objects\n", len(objects))

	for _, object := range samples {
		// The expected digest is from bytes that passed the full pre-upload
		// checks. Matching it verifies the entire sampled version.
		want := expectedSums[object.key]
		ref, err := verifiedVersion(store, dir, object.key, want, true)
		if err != nil {
			return copyStatus(log, err)
		}
		readBack[object.key] = ref
		fmt.Fprintf(log, "sample passed: %s (SHA-256 %x)\n", object.key, want)
	}
	if firstRestore > 0 {
		fmt.Fprintf(log, "waiting for independent fingerprints: %d uploaded%s\n", len(staged), summary)
		return waitStatus
	}
	snapshot := copySnapshot{
		IndependentLines: new(len(fixed)), Commit: commit, IndependentSHA256: fmt.Sprintf("%x", sha256.Sum256(rawFixed)),
		Records: latest.Count, Fingerprint: latest.Fingerprint, Accepted: uint64(bytes.Count(rawHistory, []byte{'\n'})),
		Objects: map[string]snapshotObject{},
	}
	var publications strings.Builder
	for _, entry := range entries {
		publications.Write(entry.line())
	}
	snapshot.Publications = publications.String()
	for key, sum := range expectedSums {
		if !snapshotDataKey.MatchString(key) {
			continue
		}
		ref, err := verifiedVersion(store, dir, key, sum, false)
		if err != nil {
			return copyStatus(log, err)
		}
		if readBack[key] != ref && previous.Objects[key] != ref {
			// An interrupted run may have already PUT these bytes without a
			// successful GET. Treat that version like a fresh upload.
			ref, err = verifiedVersion(store, dir, key, sum, true)
			if err != nil {
				return copyStatus(log, err)
			}
		}
		snapshot.Objects[key] = ref
	}
	if err := publishSnapshot(store, dir, snapshot, previous, priorBytes); err != nil {
		return copyStatus(log, err)
	}
	fmt.Fprintf(log, "copy checked: %d uploaded%s\n", len(staged), summary)
	return exitAllValid
}

func readCopy(store copyStore, dir, key string) ([]byte, error) {
	path := filepath.Join(dir, "readback")
	if _, err := store.get(key, path); err != nil {
		return nil, err
	}
	defer os.Remove(path)
	return os.ReadFile(path)
}

func listCopy(store copyStore, log io.Writer) (map[string]int64, error) {
	files, err := store.list()
	if err != nil {
		fmt.Fprintf(log, "could not list the destination: %v\n", err)
	}
	return files, err
}

func wrongCopySize(key string, size, expected int64) error {
	return invalidCopyf("%s: copy has %d bytes, want %d", key, size, expected)
}

// Sample one record file and one CRL when both exist, then fill any remaining slots.
func copySamples(objects []copyObject, limit int) []copyObject {
	if len(objects) <= limit {
		return objects
	}
	shuffled := slices.Clone(objects)
	rand.Shuffle(len(shuffled), func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
	selected := 0
	for _, wantCRL := range []bool{false, true} {
		for i := selected; i < len(shuffled); i++ {
			object := shuffled[i]
			if !object.redactions && (object.crlHash != "") == wantCRL {
				shuffled[selected], shuffled[i] = shuffled[i], shuffled[selected]
				selected++
				break
			}
		}
	}
	return shuffled[:limit]
}
