package verifier_test

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/iamreal-tw/iamreal/verifier"
)

func spartanScript(t *testing.T, version, body string) string {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "spartan-verify")
	script := "#!/bin/sh\nif [ \"$1\" = --version ]; then echo '" + version + "'; exit 0; fi\n" + body + "\n"
	if err := os.WriteFile(bin, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	return bin
}

func TestNewChecksSpartanAndKeyDirectory(t *testing.T) {
	valid := spartanScript(t, verifier.SpartanVerifyVersion, "")
	badVersion := spartanScript(t, "spartan-verify 0.0.0", "")
	dir := t.TempDir()
	for _, tc := range []struct {
		name, bin, keys, want string
	}{
		{"wrong version", badVersion, dir, "expected " + verifier.SpartanVerifyVersion},
		{"missing binary", filepath.Join(dir, "missing"), dir, "--version"},
		{"missing key directory", valid, filepath.Join(dir, "missing"), "verification key directory"},
		{"key path is a file", valid, valid, "is not a directory"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v, err := verifier.New(verifier.Config{SpartanVerify: tc.bin, KeyDir: tc.keys})
			if err == nil {
				v.Close()
				t.Fatal("configuration accepted")
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error: %v, want %q", err, tc.want)
			}
		})
	}
}

func TestSpartanProcessFailures(t *testing.T) {
	// Read the full frame before testing errors during proof verification.
	c := verifier.AcceptedCircuits()[0]
	frameSize := 8 + c.ProofLength + 32*c.PublicInputCount()
	for _, tc := range []struct {
		name, body, want string
		timeout          time.Duration
	}{
		{"abort", "kill -ABRT $$", "EOF", 0},
		{"segfault", "kill -SEGV $$", "EOF", 0},
		{"nonzero exit", "exit 134", "EOF", 0},
		{"unexpected reply", "echo wrong", "unexpected response", 0},
		{"no reply", "exec sleep 30", "no response", time.Second},
		{"child keeps pipes open", "sleep 30", "no response", time.Second},
	} {
		t.Run(tc.name, func(t *testing.T) {
			// A second process should be able to verify after the first
			// process fails. Only the first sees the injected failure.
			body := "echo ready\nif [ -f \"$1.started\" ]; then\n" +
				"  head -c " + strconv.Itoa(frameSize) + " >/dev/null\n" +
				"  echo valid\n  cat >/dev/null\n  exit 0\nfi\n" +
				"touch \"$1.started\"\nhead -c " + strconv.Itoa(frameSize) + " >/dev/null\n" + tc.body
			bin := spartanScript(t, verifier.SpartanVerifyVersion, body)
			v, err := verifier.New(verifier.Config{SpartanVerify: bin, KeyDir: t.TempDir(), Timeout: tc.timeout})
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() {
				if err := v.Close(); err != nil {
					t.Error(err)
				}
			})
			proof := make([]byte, c.ProofLength)
			inputs := make([]verifier.Field, c.PublicInputCount())
			started := time.Now()
			err = v.VerifyProof(c, proof, inputs)
			var rejection *verifier.Rejection
			if !errors.As(err, &rejection) || !strings.Contains(rejection.Reason, tc.want) {
				t.Fatalf("error: %v, want rejection containing %q", err, tc.want)
			}
			if elapsed := time.Since(started); elapsed >= 20*time.Second {
				t.Errorf("verification took %v", elapsed)
			}
			if err := v.VerifyProof(c, proof, inputs); err != nil {
				t.Errorf("next request: %v", err)
			}
		})
	}
}
