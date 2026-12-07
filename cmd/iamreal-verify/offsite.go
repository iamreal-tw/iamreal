package main

import (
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
	publication(key string) (string, error)
	put(stagedCopy) error
	get(key, path string) error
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
}

func copyOffsite(src source, kind verifier.ProofLog, store copyStore, log io.Writer, startedAt time.Time) int {
	logSource := src.sub("proof-log")
	entries, err := readPartFingerprints(logSource)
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
		return verifyPart(logSource, entries, object.before, data, kind)
	}

	expectedSizes := make(map[string]int64, len(objects))
	var staged []stagedCopy
	for _, object := range objects {
		key := object.key
		size, exists := current[key]
		if !exists {
			fmt.Fprintf(log, "missing from copy: %s\n", key)
		}
		if exists && !object.partial {
			length, err := copySourceSize(src, key)
			if err != nil {
				return copyStatus(log, fmt.Errorf("%s: %w", key, err))
			}
			expectedSizes[key] = length
			if size == length {
				continue
			}
			// A file copied while still growing must be copied once more
			// when its 1,000th record is published.
			if object.crlHash != "" {
				return copyStatus(log, wrongCopySize(key, size, length))
			}
			copied, err := store.publication(key)
			if err != nil {
				return copyStatus(log, err)
			}
			if copied == "" {
				return copyStatus(log, wrongCopySize(key, size, length))
			}
		}
		limit := int64(maxProofLogFile)
		if object.crlHash != "" {
			limit = maxCRL
		}
		raw, err := src.get(key, limit)
		if err != nil {
			return copyStatus(log, fmt.Errorf("%s: %w", key, err))
		}
		data, err := check(object, raw)
		if err != nil {
			return copyStatus(log, fmt.Errorf("%s: %w", key, err))
		}
		expectedSizes[key] = int64(len(data))
		var date string
		if object.partial {
			date = latest.Date.String()
			if exists {
				copied, err := store.publication(key)
				if err != nil {
					return copyStatus(log, err)
				}
				if copied > date || (copied == "" && size > int64(len(data))) {
					return copyStatus(log, fmt.Errorf("%s: the source publication is older than the copy", key))
				}
				if date == copied && size == int64(len(data)) {
					continue
				}
			}
		}
		path := filepath.Join(dir, filepath.Base(key))
		if err := os.WriteFile(path, data, 0o600); err != nil {
			return copyStatus(log, err)
		}
		staged = append(staged, stagedCopy{key: key, path: path, date: date, size: int64(len(data)), sum: sha256.Sum256(data)})
		fmt.Fprintf(log, "verified for upload: %s (%d bytes)\n", key, len(data))
	}

	samples := copySamples(objects)
	summary := ""
	settings, err := src.get(ownerSettingsFile, maxOwnerSettings)
	switch {
	case errors.Is(err, errNotFound):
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
		objects = append(objects, object)
		samples = append([]copyObject{object}, samples[:min(len(samples), 2)]...)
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
		path := filepath.Join(dir, "sample")
		if err := store.get(object.key, path); err != nil {
			return copyStatus(log, err)
		}
		raw, err := os.ReadFile(path)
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
		fmt.Fprintf(log, "sample passed: %s (SHA-256 %x)\n", object.key, sha256.Sum256(raw))
	}
	fmt.Fprintf(log, "copy checked: %d uploaded%s\n", len(staged), summary)
	return exitAllValid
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

// Sample both kinds when both exist, then fill the remaining slot(s) from
// the rest. With three or fewer objects, check them all.
func copySamples(objects []copyObject) []copyObject {
	if len(objects) <= 3 {
		return objects
	}
	shuffled := slices.Clone(objects)
	rand.Shuffle(len(shuffled), func(i, j int) { shuffled[i], shuffled[j] = shuffled[j], shuffled[i] })
	first := shuffled[0].crlHash == ""
	for i := 1; i < len(shuffled); i++ {
		if (shuffled[i].crlHash == "") != first {
			shuffled[1], shuffled[i] = shuffled[i], shuffled[1]
			break
		}
	}
	return shuffled[:3]
}

// The immutable originals expose their byte sizes without a download.
// The partial log file is measured only after trimming to the fingerprint.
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
