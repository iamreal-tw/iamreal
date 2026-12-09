//go:build !iamrealnoir

package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

type acceptRandomnessFixture struct{}

func (acceptRandomnessFixture) VerifyRecord(*verifier.Record) error { return nil }

func TestSpartanProofRandomnessWarnings(t *testing.T) {
	read := func(name string) []byte {
		t.Helper()
		data, err := os.ReadFile(filepath.Join("..", "..", "spec", "vectors", "spartan-verify", name))
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	first, independent := read("valid.proof"), read("independent.proof")
	var record bytes.Buffer
	if err := json.Compact(&record, read("record.json")); err != nil {
		t.Fatal(err)
	}
	logLine := func(seq uint64, proof []byte) []byte {
		line := bytes.Replace(record.Bytes(), []byte(`"seq":1`), []byte(`"seq":`+strconv.FormatUint(seq, 10)), 1)
		line = append(line[:len(line)-1], `,"proof":"`...)
		line = base64.StdEncoding.AppendEncode(line, proof)
		return append(line, '"', '}', '\n')
	}
	const prefix = "iamreal-verify: warning: repeated proof randomness: "
	check := func(t *testing.T, proofs ...[]byte) []string {
		t.Helper()
		var log []byte
		for i, proof := range proofs {
			log = append(log, logLine(uint64(i+1), proof)...)
		}
		path := filepath.Join(t.TempDir(), "proof-log.jsonl")
		if err := os.WriteFile(path, log, 0o600); err != nil {
			t.Fatal(err)
		}
		var out, stderr bytes.Buffer
		args := []string{"-proof-log", "test", "-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-json", path}
		// No archive is supplied. The root verdict stays invalid even when a
		// warning is printed for the structurally valid log.
		code := run(args, &out, &stderr, deps{
			verifier: func(verifier.Config) (proofVerifier, error) { return acceptRandomnessFixture{}, nil },
		})
		if code != exitInvalid || !json.Valid(out.Bytes()) || strings.Contains(out.String(), "randomness") {
			t.Fatalf("exit %d\n%s\n%s", code, &out, &stderr)
		}
		var warnings []string
		for _, line := range strings.Split(stderr.String(), "\n") {
			if field, ok := strings.CutPrefix(line, prefix); ok {
				warnings = append(warnings, field)
			}
		}
		return warnings
	}

	t.Run("independent proofs and a retransmission", func(t *testing.T) {
		if warnings := check(t, first, independent, first); len(warnings) != 0 {
			t.Fatalf("unexpected warnings: %q", warnings)
		}
	})

	// Byte ranges in the pinned G2 serialization. Copy one field at a time,
	// leaving the rest of the independently generated proof intact.
	for _, field := range []struct {
		name        string
		start, size int
	}{
		{"comm_W_rest[0]", 10, 33},
		{"comm_W_rest[2047]", 67561, 33},
		{"ipa_proof_outer.delta", 70563, 33},
		{"ipa_proof_outer.beta", 70596, 33},
		{"ipa_proof_outer.z_beta", 72685, 32},
		{"ipa_instance_outer.comm_a_vec", 72717, 33},
		{"ipa_proof_inner.delta", 76494, 33},
		{"ipa_proof_inner.beta", 76527, 33},
		{"ipa_proof_inner.z_beta", 78008, 32},
		{"ipa_instance_inner.comm_a_vec", 78040, 33},
		{"eval_arg.ipa.delta", 79553, 33},
		{"eval_arg.ipa.beta", 79586, 33},
		{"eval_arg.ipa.z_beta", 112427, 32},
	} {
		t.Run(field.name, func(t *testing.T) {
			repeated := bytes.Clone(independent)
			end := field.start + field.size
			copy(repeated[field.start:end], first[field.start:end])
			warnings := check(t, first, first, repeated)
			if want := field.name + " in records 1, 3"; len(warnings) != 1 || warnings[0] != want {
				t.Fatalf("warnings: %q, want %q", warnings, want)
			}
		})
	}

	t.Run("malformed vectors", func(t *testing.T) {
		malformed := bytes.Clone(first)
		malformed[9] = 0xff // impossible commitment count
		if warnings := check(t, first, malformed); len(warnings) != 0 {
			t.Fatalf("unexpected warnings: %q", warnings)
		}
	})
}
