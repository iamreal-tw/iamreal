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
	get(key, path string) error
}

type copyHead struct {
	date string
	sum  *[sha256.Size]byte
}

type stagedCopy struct {
	key, path, date string
	size            int64
	sum             [sha256.Size]byte
}

type copyObject struct {
	key           string
	before        uint64
	partial       bool
	crlHash       string
	ownerSettings bool
	redactions    bool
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
			_, idErr = verifier.ParseScopedID(*row.Only)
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

func copyOffsite(src, independent source, kind verifier.ProofLog, store copyStore, log io.Writer, startedAt time.Time, scheduled bool) int {
	logSource := src.sub("proof-log")
	entries, err := readPartFingerprints(logSource)
	if err != nil {
		return copyStatus(log, err)
	}
	fixed, err := readPartFingerprints(independent)
	if err != nil {
		return copyStatus(log, fmt.Errorf("independent fingerprints: %w", err))
	}
	if len(entries) < len(fixed) || !slices.Equal(entries[:len(fixed)], fixed) {
		return copyStatus(log, invalidCopyf("proof-log/fingerprints.jsonl differs from the independent history"))
	}
	anchor := fixed[len(fixed)-1]
	rawHistory, history, err := readPartRedactions(logSource, entries)
	if err != nil {
		return copyStatus(log, err)
	}
	latest := entries[len(entries)-1]
	fmt.Fprintf(log, "independent fingerprints cover %d records; source alone covers the next %d published records\n", anchor.Count, latest.Count-anchor.Count)
	index, err := src.get("crl/"+crl.IndexFileName, maxIndex)
	if err != nil {
		return copyStatus(log, fmt.Errorf("crl/%s: %w", crl.IndexFileName, err))
	}
	archive, err := crl.ParseIndex(index)
	if err != nil {
		return copyStatus(log, invalidCopyf("crl/%s: %v", crl.IndexFileName, err))
	}
	var objects []copyObject
	for before := uint64(0); before < latest.Count; before += prooflog.LinesPerFile {
		objects = append(objects, copyObject{
			key:    "proof-log/" + prooflog.ProofLogFileName(before),
			before: before, partial: latest.Count-before < prooflog.LinesPerFile,
		})
	}
	seen := map[string]bool{}
	for _, line := range archive {
		if !seen[line.SHA256] {
			objects = append(objects, copyObject{key: "crl/" + line.SHA256 + ".crl", crlHash: line.SHA256})
			seen[line.SHA256] = true
		}
	}
	fmt.Fprintf(log, "published %s: %d records, %d CRL files\n", latest.Date, latest.Count, len(seen))

	current, err := listCopy(store, log)
	if err != nil {
		return exitInvalid
	}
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
	historyKey := "proof-log/" + redactionsFile
	if _, exists := current[historyKey]; exists || rawHistory != nil {
		objects = append([]copyObject{{key: historyKey, redactions: true}}, objects...)
	}
	dir, cleanup, err := tempDir()
	if err != nil {
		return copyStatus(log, err)
	}
	defer cleanup()

	var ownerSettingsSum [sha256.Size]byte
	check := func(object copyObject, data []byte) ([]byte, error) {
		if object.ownerSettings {
			if got := sha256.Sum256(data); got != ownerSettingsSum {
				return nil, invalidCopyf("SHA-256 is %x, want %x", got, ownerSettingsSum)
			}
			return data, nil
		}
		if object.crlHash != "" {
			if got := fmt.Sprintf("%x", sha256.Sum256(data)); got != object.crlHash {
				return nil, invalidCopyf("SHA-256 is %s, want %s", got, object.crlHash)
			}
			return data, nil
		}
		if object.redactions {
			if !bytes.Equal(data, rawHistory) {
				return nil, invalidCopyf("redaction history differs from the source")
			}
			return data, nil
		}
		return verifyPart(logSource, entries, history, object.before, data, kind)
	}

	expectedSizes := make(map[string]int64, len(objects))
	expectedSums := make(map[string][sha256.Size]byte)
	var staged []stagedCopy
	waits := pendingRestores(rawHistory, anchor.Redactions, latest.Count)
	var waiting []string
	activeObjects := make([]copyObject, 0, len(objects))
	for _, object := range objects {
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
				activeObjects = append(activeObjects, object)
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
			lines, err := publishedPartLines(data, latest.Count-object.before)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			length := 0
			for _, line := range lines {
				length += len(line)
			}
			data = data[:length]
		}
		if _, err := check(object, data); err != nil {
			return copyStatus(log, fmt.Errorf("%s: %w", key, err))
		}
		if pending := waits[object.before]; !object.redactions && object.crlHash == "" && len(pending) != 0 {
			var prior []byte
			if exists {
				prior, err = readCopy(store, dir, key)
				if err != nil {
					return copyStatus(log, fmt.Errorf("%s: %w", key, err))
				}
			}
			report, err := waitingPart(key, object.before, kind, data, prior, pending)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			waiting = append(waiting, report...)

			continue
		}
		activeObjects = append(activeObjects, object)
		sum := sha256.Sum256(data)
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

	objects = activeObjects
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
		ownerSettingsSum = sha256.Sum256(settings)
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
		object := copyObject{key: key, ownerSettings: true}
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
	var deadline error
	if len(waiting) > 0 {
		for _, line := range waiting {
			fmt.Fprintln(log, line)
		}
		if deadline, err = recordRestoreWaits(store, dir, current, waits, startedAt, scheduled); err != nil {
			return copyStatus(log, err)
		}
	}
	for _, file := range staged {
		if err := store.put(file); err != nil {
			fmt.Fprintf(log, "upload failed: %s: %v\n", file.key, err)
			return exitInvalid
		}
		fmt.Fprintf(log, "uploaded: %s (%d bytes, SHA-256 %x)\n", file.key, file.size, file.sum)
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
		raw, err := readCopy(store, dir, object.key)
		if err != nil {
			return copyStatus(log, err)
		}
		data, err := check(object, raw)
		if err != nil {
			return copyStatus(log, fmt.Errorf("sample %s: %w", object.key, err))
		}
		if len(raw) != len(data) || int64(len(raw)) != expectedSizes[object.key] {
			return copyStatus(log, invalidCopyf("sample %s: wrong size", object.key))
		}
		sum := sha256.Sum256(raw)
		if want, ok := expectedSums[object.key]; ok && sum != want {
			return copyStatus(log, invalidCopyf("sample %s: SHA-256 is %x, want %x", object.key, sum, want))
		}
		fmt.Fprintf(log, "sample passed: %s (SHA-256 %x)\n", object.key, sum)
	}
	if deadline != nil {
		return copyStatus(log, deadline)
	}
	if len(waiting) > 0 {
		fmt.Fprintf(log, "waiting for independent fingerprints: %d uploaded%s\n", len(staged), summary)
		return exitAllValid
	}
	fmt.Fprintf(log, "copy checked: %d uploaded%s\n", len(staged), summary)
	return exitAllValid
}

func readCopy(store copyStore, dir, key string) ([]byte, error) {
	path := filepath.Join(dir, "readback")
	if err := store.get(key, path); err != nil {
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
