package main

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"slices"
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

func copyOffsite(src source, kind verifier.ProofLog, store copyStore, log io.Writer, startedAt time.Time) int {
	logSource := src.sub("proof-log")
	entries, err := readPartFingerprints(logSource)
	if err != nil {
		return copyStatus(log, err)
	}
	rawHistory, history, err := readPartRedactions(logSource, entries)
	if err != nil {
		return copyStatus(log, err)
	}
	latest := entries[len(entries)-1]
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
	historyChanged := false
	for _, object := range objects {
		key := object.key
		size, exists := current[key]
		if !exists {
			fmt.Fprintf(log, "missing from copy: %s\n", key)
		}

		if exists && object.crlHash != "" {
			length, err := copySourceSize(src, key)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			if size != length {
				return copyStatus(log, wrongCopySize(key, size, length))
			}
			expectedSizes[key] = length
			continue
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
		sum := sha256.Sum256(data)
		expectedSizes[key] = int64(len(data))
		expectedSums[key] = sum
		if exists {
			head, err := store.head(key)
			if err != nil {
				return copyStatus(log, err)
			}
			if object.crlHash == "" && !object.redactions && head.date > latest.Date.String() {
				return copyStatus(log, fmt.Errorf("%s: the source publication is older than the copy", key))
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
				// A history update must match even record files whose bytes did not change.
				if historyChanged && !object.redactions {
					if _, err := check(object, data); err != nil {
						return copyStatus(log, fmt.Errorf("%s: %w", key, err))
					}
				}
				continue
			}
			if object.partial && head.date == "" {
				return copyStatus(log, fmt.Errorf("%s: the source publication is older than the copy", key))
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
		if _, err := check(object, data); err != nil {
			return copyStatus(log, fmt.Errorf("%s: %w", key, err))
		}
		historyChanged = historyChanged || object.redactions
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
		ownerSettingsSum = sha256.Sum256(settings)
		size := int64(len(settings))
		staged = append(staged, stagedCopy{key: key, path: path, size: size, sum: ownerSettingsSum})
		expectedSizes[key] = size
		object := copyObject{key: key, ownerSettings: true}
		samples = append([]copyObject{object}, copySamples(objects, 2)...)
		objects = append(objects, object)
		summary = "; verified " + key
	}

	for _, file := range staged {
		if err := store.put(file); err != nil {
			fmt.Fprintf(log, "upload failed: %v\n", err)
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

// Immutable CRLs expose their byte sizes without a download.
func copySourceSize(src source, key string) (int64, error) {
	switch s := src.(type) {
	case dirSource:
		info, err := os.Stat(s.path(key))
		if err != nil {
			return 0, err
		}
		return info.Size(), nil
	case urlSource:
		req, err := http.NewRequest(http.MethodHead, s.url(key), nil)
		if err != nil {
			return 0, err
		}
		req.Header.Set("Accept-Encoding", "identity")
		res, err := s.client.Do(req)
		if err != nil {
			return 0, err
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return 0, fmt.Errorf("%s: %s", s.url(key), res.Status)
		}
		if res.ContentLength < 0 || !strings.EqualFold(res.Header.Get("Content-Encoding"), "identity") && res.Header.Get("Content-Encoding") != "" {
			return 0, fmt.Errorf("%s: no unencoded content length", s.url(key))
		}
		return res.ContentLength, nil
	default:
		return 0, fmt.Errorf("cannot read the source size")
	}
}
