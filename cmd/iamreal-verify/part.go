package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"path/filepath"
	"regexp"
	"strconv"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// invalidCopy marks inconsistent data. I/O errors mean the check could not be made.
type invalidCopy struct{ error }

func invalidCopyf(format string, args ...any) error {
	return invalidCopy{fmt.Errorf(format, args...)}
}

func copyStatus(stderr io.Writer, err error) int {
	var invalid invalidCopy
	if errors.As(err, &invalid) {
		fmt.Fprintf(stderr, "verification failed: %v\n", err)
		return exitInvalid
	}
	fmt.Fprintf(stderr, "could not check; retry on the next run: %v\n", err)
	return exitError
}

func copyProofLog(kind string) (verifier.ProofLog, error) {
	switch kind {
	case "test":
		return verifier.Test, nil
	case "production":
		return verifier.Production, nil
	default:
		return verifier.Production, fmt.Errorf("-proof-log %q: want production or test", kind)
	}
}

func readPartFingerprints(src source) ([]fingerprintLine, error) {
	raw, err := src.get(fingerprintsFileName, maxFingerprintFile)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", fingerprintsFileName, err)
	}
	return parsePartFingerprints(raw)
}

func parsePartFingerprints(raw []byte) ([]fingerprintLine, error) {
	var entries []fingerprintLine
	for i, line := range splitLines(raw) {
		entry, err := parseFingerprintLine(line)
		if err != nil {
			return nil, invalidCopyf("%s line %d: %v", fingerprintsFileName, i+1, err)
		}
		if entry.Count == 0 && entry.Fingerprint != prooflog.EmptyFingerprint {
			return nil, invalidCopyf("%s line %d: wrong empty fingerprint", fingerprintsFileName, i+1)
		}
		if i > 0 {
			prev := entries[i-1]
			if entry.Date <= prev.Date || entry.Count < prev.Count || entry.Redactions < prev.Redactions ||
				(entry.Count == prev.Count && entry.Fingerprint != prev.Fingerprint) {
				return nil, invalidCopyf("%s line %d: inconsistent with the previous line", fingerprintsFileName, i+1)
			}
		}
		entries = append(entries, entry)
	}
	if len(entries) == 0 {
		return nil, fmt.Errorf("%s has no published line", fingerprintsFileName)
	}
	return entries, nil
}

var partNamePattern = regexp.MustCompile(`^([0-9]{16})\.jsonl$`)
var partHashPattern = regexp.MustCompile(`^[0-9a-f]{64}\n$`)

// verifyPart authenticates the requested record hashes against a published
// fingerprint at or after the end of the part. If no fingerprint falls on
// its boundary, only the hash lists are needed to reach the next one.
// A replacement must also cover the written range in its part's hash list.
func verifyPart(src source, entries []fingerprintLine, history *prooflog.Redactions, before uint64, data []byte, kind verifier.ProofLog, replacement bool) ([]byte, error) {
	latest := entries[len(entries)-1].Count
	if before >= latest || before%prooflog.LinesPerFile != 0 {
		return nil, invalidCopyf("not a published record file")
	}
	end := min(before+prooflog.LinesPerFile, latest)
	lines, err := partLines(data, end-before)
	if err != nil {
		return nil, err
	}

	checkpoint := 0
	for checkpoint < len(entries) && entries[checkpoint].Count < before {
		checkpoint++
	}
	var fp string
	prefixBytes := 0
	for start := before; start < latest; start += prooflog.LinesPerFile {
		name := prooflog.HashListName(start)
		raw, err := src.get(name, maxHashList)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		hashes := splitLines(raw)
		count := int(min(uint64(prooflog.LinesPerFile), latest-start))
		if len(hashes) < count+1 || len(hashes) > prooflog.LinesPerFile+1 {
			return nil, invalidCopyf("%s: wrong number of hashes", name)
		}
		if replacement && start == before && len(lines) < len(hashes)-1 {
			return nil, invalidCopyf("got %d records, but %s lists %d records", len(lines), name, len(hashes)-1)
		}
		for i, hash := range hashes[:count+1] {
			if !partHashPattern.Match(hash) {
				return nil, invalidCopyf("%s line %d: malformed hash", name, i+1)
			}
			h := string(hash[:64])
			seq := start + uint64(i)
			if i == 0 {
				if (start == 0 && h != prooflog.EmptyFingerprint) || (start != before && h != fp) {
					return nil, invalidCopyf("%s: wrong previous fingerprint", name)
				}
				fp = h
			} else {
				if start == before {
					line := lines[i-1]
					rec, broken := prooflog.ReadLine(line, kind, int(seq))
					if broken != nil {
						return nil, invalidCopyf("%v", broken)
					}
					if err := history.CheckRecord(rec); err != nil {
						return nil, invalidCopyf("record %d: %v", seq, err)
					}
					if rec.Hash() != h {
						return nil, invalidCopyf("record %d: record hash differs from %s", seq, name)
					}
					prefixBytes += len(line)
				}
				fp = prooflog.NextFingerprint(fp, h)
			}
			for checkpoint < len(entries) && entries[checkpoint].Count == seq {
				if fp != entries[checkpoint].Fingerprint {
					return nil, invalidCopyf("%s: fingerprint differs at record %d", name, seq)
				}
				checkpoint++
				if seq >= end {
					return data[:prefixBytes], nil
				}
			}
		}
	}
	return nil, invalidCopyf("no fingerprint covers the file")
}

func partLines(data []byte, published uint64) ([][]byte, error) {
	lines := splitLines(data)
	if uint64(len(lines)) < published || len(lines) > prooflog.LinesPerFile {
		return nil, invalidCopyf("got %d records, expected %d published records", len(lines), published)
	}
	return lines, nil
}

func readPartRedactions(src source, entries []fingerprintLine) ([]byte, *prooflog.Redactions, error) {
	raw, err := src.get(redactionsFile, maxRedactionHistory)
	if err != nil && !errors.Is(err, errNotFound) {
		return nil, nil, fmt.Errorf("%s: %w", redactionsFile, err)
	}
	history, err := prooflog.ReadRedactions(raw)
	if err != nil {
		return nil, nil, invalidCopyf("%s: %v", redactionsFile, err)
	}
	var fixed uint64
	for i, entry := range entries {
		if entry.Redactions < fixed {
			return nil, nil, invalidCopyf("%s: history count decreased at fingerprint line %d", redactionsFile, i+1)
		}
		if _, err := history.Publication(entry.Count, entry.Redactions, entry.RedactionsHash); err != nil {
			return nil, nil, invalidCopyf("%s: fingerprint line %d: %v", redactionsFile, i+1, err)
		}
		fixed = entry.Redactions
	}
	return raw, history, nil
}

func runVerifyPart(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("iamreal-verify verify-part", flag.ContinueOnError)
	fs.SetOutput(stderr)
	directory := fs.String("directory", "", "URL or directory of the record hash lists and fingerprint file")
	kind := fs.String("proof-log", "production", "production or test")
	if err := fs.Parse(args); err != nil {
		return exitError
	}
	if *directory == "" || fs.NArg() != 1 {
		fmt.Fprintln(stderr, "usage: iamreal-verify verify-part -directory <URL or directory> [-proof-log test] <record file>")
		return exitError
	}
	path := fs.Arg(0)
	match := partNamePattern.FindStringSubmatch(filepath.Base(path))
	if match == nil {
		return copyStatus(stderr, fmt.Errorf("%s: want a record file named like 0000000000000000.jsonl", path))
	}
	before, _ := strconv.ParseUint(match[1], 10, 64)
	r, err := copyProofLog(*kind)
	if err != nil {
		return copyStatus(stderr, err)
	}
	src, err := openSource(*directory)
	if err != nil {
		return copyStatus(stderr, err)
	}
	entries, err := readPartFingerprints(src)
	if err != nil {
		return copyStatus(stderr, err)
	}
	_, history, err := readPartRedactions(src, entries)
	if err != nil {
		return copyStatus(stderr, err)
	}
	data, err := dirSource(filepath.Dir(path)).get(filepath.Base(path), maxProofLogFile)
	if err != nil {
		return copyStatus(stderr, fmt.Errorf("%s: %w", path, err))
	}
	prefix, err := verifyPart(src, entries, history, before, data, r, true)
	if err != nil {
		return copyStatus(stderr, fmt.Errorf("%s: %w", path, err))
	}
	fmt.Fprintf(stdout, "%s: %d published bytes verified\n", path, len(prefix))
	return exitAllValid
}
