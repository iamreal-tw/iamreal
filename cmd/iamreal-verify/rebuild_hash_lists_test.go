//go:build iamrealnoir

package main

import (
	"bytes"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
)

func TestRebuildHashLists(t *testing.T) {
	fps := fingerprints(fingerprintEntry("2026-11-17", 1000), fingerprintEntry("2026-11-20", 2001))
	for _, tt := range []struct {
		name string
		edit func(map[string][]byte)
		want string
	}{
		{name: "published files"},
		{name: "record changed after the first checkpoint", edit: func(files map[string][]byte) {
			name := prooflog.ProofLogFileName(1000)
			files[name] = bytes.Replace(files[name], []byte(`"username":"alice"`), []byte(`"username":"other"`), 1)
		}, want: "hashes/0000000000001000.txt through hashes/0000000000002000.txt"},
		{name: "no checkpoint", edit: func(files map[string][]byte) {
			files[fingerprintsFileName] = nil
		}, want: "has no published line"},
		{name: "wrong tail length", edit: func(files map[string][]byte) {
			name := prooflog.ProofLogFileName(2000)
			files[name] = bytes.Repeat(files[name], 2)
		}, want: "0000000000002000.jsonl: got 2 records, expected 1"},
		{name: "extra file", edit: func(files map[string][]byte) {
			files[prooflog.ProofLogFileName(3000)] = []byte("extra\n")
		}, want: "0000000000003000.jsonl: outside the published proof log"},
		{name: "empty published log", edit: func(files map[string][]byte) {
			for k := range files {
				delete(files, k)
			}
			files[fingerprintsFileName] = []byte(fingerprints(fingerprintEntry("2026-11-17", 0)))
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			dir := dirSource(t.TempDir())
			files := cut(2001)
			files[fingerprintsFileName] = []byte(fps)
			if tt.edit != nil {
				tt.edit(files)
			}
			for name, data := range files {
				writeTestFile(t, string(dir), name, data)
			}
			var out, errOut bytes.Buffer
			code := run([]string{"rebuild-hash-lists", string(dir)}, &out, &errOut, deps{})
			if tt.want != "" {
				if code == exitAllValid || !strings.Contains(errOut.String(), tt.want) {
					t.Fatalf("exit %d, want failure mentioning %q: %s", code, tt.want, errOut.String())
				}
				if _, err := os.Stat(dir.path("hashes")); !errors.Is(err, os.ErrNotExist) {
					t.Fatalf("failed validation left a hashes directory: %v", err)
				}
				return
			}
			if code != exitAllValid {
				t.Fatalf("exit %d: %s", code, errOut.String())
			}
			for _, part := range prooflog.DirectoryFiles(longProofLog()) {
				got, err := os.ReadFile(dir.path(part.HashList.Name))
				if _, ok := files[part.ProofLogFile.Name]; !ok {
					if !errors.Is(err, os.ErrNotExist) {
						t.Fatalf("unexpected list %s: %v", part.HashList.Name, err)
					}
				} else if err != nil || !bytes.Equal(got, part.HashList.Data) {
					t.Fatalf("%s differs from the published bytes: %v", part.HashList.Name, err)
				}
			}
		})
	}
}
