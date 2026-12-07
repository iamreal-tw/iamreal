package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const rebuildHashListsUsage = "iamreal-verify rebuild-hash-lists [-proof-log test] <local proof-log directory>"

func runRebuildHashLists(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("rebuild-hash-lists", flag.ContinueOnError)
	fs.SetOutput(stderr)
	logKind := fs.String("proof-log", "production", "whose accepted scopes apply: production or test")
	fs.Usage = func() { fmt.Fprintln(stderr, "usage:", rebuildHashListsUsage) }
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return exitAllValid
		}
		return exitError
	}
	if fs.NArg() != 1 {
		fs.Usage()
		return exitError
	}
	kind, err := copyProofLog(*logKind)
	if err != nil {
		fmt.Fprintf(stderr, "iamreal-verify: %v\n", err)
		return exitError
	}
	dir := dirSource(fs.Arg(0))
	lists, err := rebuildHashLists(dir, kind)
	if err != nil {
		fmt.Fprintf(stderr, "iamreal-verify: %v\n", err)
		var invalid invalidCopy
		if errors.As(err, &invalid) {
			return exitInvalid
		}
		return exitError
	}
	for _, list := range lists {
		if err := writeRecoveredHashList(dir.path(list.Name), list.Data); err != nil {
			fmt.Fprintf(stderr, "iamreal-verify: %s: %v\n", list.Name, err)
			return exitError
		}
	}
	fmt.Fprintf(stdout, "wrote %d hash list(s) checked against %s\n", len(lists), dir.path(fingerprintsFileName))
	return exitAllValid
}

// rebuildHashLists holds at most one record file at a time. It only returns
// lists after every checkpoint in the independently kept fingerprint file
// matches. The input must end at the last checkpoint so the restored
// directory can also be read by the back end's rebuild.
func rebuildHashLists(dir dirSource, kind verifier.ProofLog) ([]prooflog.File, error) {
	entries, err := readPartFingerprints(dir)
	if err != nil {
		return nil, err
	}
	count := entries[len(entries)-1].Count
	files, err := os.ReadDir(string(dir))
	if err != nil {
		return nil, err
	}
	for _, file := range files {
		match := partNamePattern.FindStringSubmatch(file.Name())
		if match == nil {
			continue
		}
		before, _ := strconv.ParseUint(match[1], 10, 64) // 16 decimal digits
		if before >= count || before%prooflog.LinesPerFile != 0 {
			return nil, invalidCopyf("%s: outside the published proof log", file.Name())
		}
	}

	fp := prooflog.EmptyFingerprint
	checkpoint := 0
	for checkpoint < len(entries) && entries[checkpoint].Count == 0 {
		checkpoint++ // readPartFingerprints already checked the empty fingerprint
	}
	var lastMatch uint64
	var lists []prooflog.File
	for before := uint64(0); before < count; before += prooflog.LinesPerFile {
		name := prooflog.ProofLogFileName(before)
		data, err := dir.get(name, maxProofLogFile)
		if errors.Is(err, errNotFound) {
			return nil, invalidCopyf("%s is missing", name)
		}
		if err != nil {
			return nil, err
		}
		lines := splitLines(data)
		want := int(min(count-before, prooflog.LinesPerFile))
		if len(lines) != want {
			return nil, invalidCopyf("%s: got %d records, expected %d", name, len(lines), want)
		}
		fingerprintBefore := fp
		hashes := make([]string, 0, want)
		for i, line := range lines {
			seq := before + uint64(i) + 1
			record, broken := prooflog.ReadLine(line, kind, int(seq))
			if broken != nil {
				return nil, invalidCopyf("%s: %v", name, broken)
			}
			hash := record.Hash()
			hashes = append(hashes, hash)
			fp = prooflog.NextFingerprint(fp, hash)
			for checkpoint < len(entries) && entries[checkpoint].Count == seq {
				if entries[checkpoint].Fingerprint != fp {
					first := prooflog.HashListName(lastMatch / prooflog.LinesPerFile * prooflog.LinesPerFile)
					last := prooflog.HashListName(before)
					if first != last {
						first += " through " + last
					}
					return nil, invalidCopyf("%s: fingerprint differs at record %d (%s line %d)", first, seq, fingerprintsFileName, checkpoint+1)
				}
				lastMatch = seq
				checkpoint++
			}
		}
		lists = append(lists, prooflog.File{Name: prooflog.HashListName(before), Data: prooflog.HashListBytes(fingerprintBefore, hashes)})
	}
	return lists, nil
}

// Replace one complete list at a time so an interrupted write can be retried.
func writeRecoveredHashList(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	file, err := os.CreateTemp(dir, ".hash-list-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(data)
	if err := errors.Join(writeErr, file.Close()); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
