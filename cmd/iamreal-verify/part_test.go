//go:build iamrealnoir

package main

import (
	"bytes"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
)

func TestVerifyPartCommand(t *testing.T) {
	const before = prooflog.LinesPerFile
	parts := prooflog.DirectoryFiles(longProofLog()[:before+2])
	dir := writeDir(t, map[string][]byte{
		parts[0].HashList.Name:     parts[0].HashList.Data,
		parts[1].HashList.Name:     parts[1].HashList.Data,
		parts[0].ProofLogFile.Name: parts[0].ProofLogFile.Data,
		parts[1].ProofLogFile.Name: parts[1].ProofLogFile.Data,
	}, fingerprints(fingerprintEntry("2026-11-17", 999), fingerprintEntry("2026-11-18", before+1)))
	for _, tc := range []struct {
		name   string
		before uint64
		mutate bool
		want   int
	}{
		{"checkpoint beyond this file", 0, false, 0},
		{"ignore unpublished suffix", before, false, 0},
		{"record hash mismatch", before, true, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			name := prooflog.ProofLogFileName(tc.before)
			if tc.mutate {
				bad := bytes.Replace(parts[1].ProofLogFile.Data, []byte("alice"), []byte("alicz"), 1)
				writeTestFile(t, dir, "download/"+name, bad)
				name = "download/" + name
			}
			var out, errOut bytes.Buffer
			got := run([]string{"verify-part", "-directory", dir, fmt.Sprintf("%s/%s", dir, name)}, &out, &errOut, deps{})
			if got != tc.want || (got == 1 && !strings.Contains(errOut.String(), "record hash")) {
				t.Fatalf("exit %d, want %d; stdout=%s stderr=%s", got, tc.want, &out, &errOut)
			}
		})
	}
}

func TestReviewFivePublicationBoundary(t *testing.T) {
	const full = prooflog.LinesPerFile
	part := prooflog.DirectoryFiles(longProofLog()[:full])[0]
	dir := writeDir(t, map[string][]byte{
		part.HashList.Name: part.HashList.Data,
	}, fingerprints(fingerprintEntry("2026-11-18", full-1)))
	candidate := bytes.Join(splitLines(part.ProofLogFile.Data)[:full-1], nil)
	local := t.TempDir()
	writeTestFile(t, local, part.ProofLogFile.Name, candidate)

	var out, errOut bytes.Buffer
	status := run([]string{"verify-part", "-directory", dir, filepath.Join(local, part.ProofLogFile.Name)}, &out, &errOut, deps{})
	if status != exitInvalid || !strings.Contains(errOut.String(), "got 999 records, but hashes/") ||
		!strings.Contains(errOut.String(), "lists 1000 records") {
		t.Fatalf("exit %d, want rejection of a short candidate; stdout=%s stderr=%s", status, &out, &errOut)
	}
}
