package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

type acceptRandomnessFixture struct{}

func (acceptRandomnessFixture) VerifyRecord(*verifier.Record) error { return nil }

func randomnessFixtures(t *testing.T, prefix, proofLog string) ([]byte, []byte, func(*testing.T, ...[]byte) string) {
	t.Helper()
	read := func(name string) []byte {
		t.Helper()
		data, err := os.ReadFile(filepath.Join("..", "..", "spec", "vectors", "spartan-verify", prefix+name))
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
	check := func(t *testing.T, proofs ...[]byte) string {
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
		args := []string{"-proof-log", proofLog, "-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-json", path}
		// No archive is supplied. The root verdict stays invalid even when a
		// warning is printed for the structurally valid log.
		code := run(args, &out, &stderr, deps{
			verifier: func(verifier.Config) (proofVerifier, error) { return acceptRandomnessFixture{}, nil },
		})
		if code != exitInvalid || !json.Valid(out.Bytes()) || strings.Contains(out.String(), "randomness") {
			t.Fatalf("exit %d\n%s\n%s", code, &out, &stderr)
		}
		return stderr.String()
	}
	return first, independent, check
}

func randomnessWarnings(stderr string) []string {
	const prefix = "iamreal-verify: warning: repeated proof randomness: "
	var warnings []string
	for _, line := range strings.Split(stderr, "\n") {
		if field, ok := strings.CutPrefix(line, prefix); ok {
			warnings = append(warnings, field)
		}
	}
	return warnings
}

func TestSpartanProofRandomnessWarnings(t *testing.T) {
	first, independent, check := randomnessFixtures(t, "", "test")
	diagnostics := check(t, first, independent, first)
	if !strings.HasSuffix(diagnostics, "iamreal-verify: proof randomness: 3 verified, 2 checked, 1 retransmitted, 0 incomplete, 0 warnings\n") ||
		len(randomnessWarnings(diagnostics)) != 0 {
		t.Fatalf("unexpected diagnostics:\n%s", diagnostics)
	}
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
			warnings := randomnessWarnings(check(t, first, first, repeated))
			if want := field.name + " in records 1, 3"; len(warnings) != 1 || warnings[0] != want {
				t.Fatalf("warnings: %q, want %q", warnings, want)
			}
		})
	}

	t.Run("redundant split counts do not hide repeated fields", func(t *testing.T) {
		repeated := changeSplitCounts(independent)
		copy(repeated[72717:72750], first[72717:72750]) // ipa_instance_outer.comm_a_vec
		diagnostics := check(t, first, repeated)
		warnings := randomnessWarnings(diagnostics)
		if want := "ipa_instance_outer.comm_a_vec in records 1, 2"; len(warnings) != 1 || warnings[0] != want {
			t.Fatalf("warnings: %q, want %q\n%s", warnings, want, diagnostics)
		}
	})

	t.Run("malformed vectors", func(t *testing.T) {
		malformed := bytes.Clone(first)
		malformed[9] = 0xff // impossible commitment count
		diagnostics := check(t, first, malformed)
		if len(randomnessWarnings(diagnostics)) != 0 ||
			!strings.Contains(diagnostics, "proof randomness check incomplete for record 2\n") ||
			!strings.HasSuffix(diagnostics, "iamreal-verify: proof randomness: 2 verified, 1 checked, 0 retransmitted, 1 incomplete, 0 warnings\n") {
			t.Fatalf("unexpected diagnostics:\n%s", diagnostics)
		}
	})
}

func TestSpartanProofRandomnessEmptyPublished(t *testing.T) {
	data := t.TempDir()
	for _, name := range []string{filepath.Join("proof-log", fingerprintsFileName), filepath.Join("crl", crl.IndexFileName)} {
		path := filepath.Join(data, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var out, stderr bytes.Buffer
	args := []string{"-proof-log", "test", "-spartan-verify", "spartan-verify", "-vk-dir", "vk", "-crl-trust-index", "-data", data}
	code := run(args, &out, &stderr, deps{
		verifier: func(verifier.Config) (proofVerifier, error) { return acceptRandomnessFixture{}, nil },
		archive:  openArchive(crl.MOICAKeys),
	})
	if code != exitAllValid || !strings.Contains(out.String(), "records: 0\n") ||
		!strings.Contains(stderr.String(), "every fingerprint is the proof log's") ||
		!strings.HasSuffix(stderr.String(), "iamreal-verify: proof randomness: 0 verified, 0 checked, 0 retransmitted, 0 incomplete, 0 warnings\n") {
		t.Fatalf("exit %d\n%s\n%s", code, &out, &stderr)
	}
}

func TestSpartanProofRandomnessOutput(t *testing.T) {
	first, independent, _ := randomnessFixtures(t, "g3-", "production")
	proofs := [][]byte{first, independent}
	for _, record := range readSpartanProofLog(t)[1:] {
		proof, err := record.ProofBytes()
		if err != nil {
			t.Fatal(err)
		}
		proofs = append(proofs, proof)
	}
	records, _, broken := prooflog.ReadFile(sameDay(t), verifier.Production)
	if broken != nil || len(records) != len(proofs) {
		t.Fatalf("expected %d records, got %d: %v", len(proofs), len(records), broken)
	}
	makeLog := func() []byte {
		var file []byte
		for i, record := range records {
			record.Proof = base64.StdEncoding.EncodeToString(proofs[i])
			file = append(file, record.Line()...)
		}
		return file
	}

	assertJSON := func(t *testing.T, file []byte, wantWarnings []string) {
		t.Helper()
		code, stdout, stderr := runWith(t, file, allVerify{}, everyRoot{}, "-json")
		var report jsonReport
		if code != exitAllValid || json.Unmarshal([]byte(stdout), &report) != nil ||
			strings.Contains(stdout, "randomness") || !report.Valid || len(report.Results) != len(proofs) {
			t.Fatalf("exit %d\n%s\n%s", code, stdout, stderr)
		}
		for _, result := range report.Results {
			if !result.Valid {
				t.Errorf("record %d is invalid: %s", result.Seq, result.Reason)
			}
		}
		if got := randomnessWarnings(stderr); !slices.Equal(got, wantWarnings) {
			t.Fatalf("warnings: %q, want %q\n%s", got, wantWarnings, stderr)
		}
		wantSummary := "iamreal-verify: proof randomness: 4 verified, 4 checked, 0 retransmitted, 0 incomplete, " +
			strconv.Itoa(len(wantWarnings)) + " warnings\n"
		if !strings.HasSuffix(stderr, wantSummary) {
			t.Fatalf("missing summary %q:\n%s", wantSummary, stderr)
		}
	}
	t.Run("independent proofs", func(t *testing.T) { assertJSON(t, makeLog(), nil) })

	// The four source proofs are independent. Repeat selected fields in the
	// G3 layout to exercise diagnostics with the proof verifier stub.
	copy(proofs[2][10:43], proofs[0][10:43]) // comm_W_rest[0]
	copy(proofs[3][10:43], proofs[0][10:43])
	copy(proofs[3][80097:80130], proofs[1][80097:80130]) // eval_arg.ipa.delta
	copy(proofs[2][80130:80163], proofs[1][80130:80163]) // eval_arg.ipa.beta
	file := makeLog()
	wantWarnings := []string{
		"comm_W_rest[0] in records 1, 3, 4",
		"eval_arg.ipa.delta in records 2, 4",
		"eval_arg.ipa.beta in records 2, 3",
	}
	t.Run("warnings with successful JSON output", func(t *testing.T) { assertJSON(t, file, wantWarnings) })
	t.Run("warnings with invalid roots in text output", func(t *testing.T) {
		code, stdout, stderr := runWith(t, file, allVerify{}, nil)
		if code != exitInvalid || strings.Contains(stdout, "randomness") {
			t.Fatalf("exit %d\n%s\n%s", code, stdout, stderr)
		}
		for seq := 1; seq <= len(proofs); seq++ {
			if line := "  " + strconv.Itoa(seq) + " invalid root\n"; !strings.Contains(stdout, line) {
				t.Errorf("stdout lacks %q:\n%s", line, stdout)
			}
		}
		if got := randomnessWarnings(stderr); !slices.Equal(got, wantWarnings) {
			t.Errorf("warnings: %q, want %q\n%s", got, wantWarnings, stderr)
		}
	})
}

// These three fixed-width fields are metadata. They have no effect on
// verification or on the position of subsequent fields.
func changeSplitCounts(proof []byte) []byte {
	changed := bytes.Clone(proof)
	for _, offset := range []int{67594, 67602, 67610} {
		binary.LittleEndian.PutUint64(changed[offset:], 17)
	}
	return changed
}

func TestSpartanProofRandomnessG3(t *testing.T) {
	first, independent, check := randomnessFixtures(t, "g3-", "production")
	diagnostics := check(t, first, independent, first)
	if !strings.HasSuffix(diagnostics, "iamreal-verify: proof randomness: 3 verified, 2 checked, 1 retransmitted, 0 incomplete, 0 warnings\n") ||
		len(randomnessWarnings(diagnostics)) != 0 {
		t.Fatalf("unexpected diagnostics:\n%s", diagnostics)
	}

	repeated := bytes.Clone(independent)
	copy(repeated[80097:80130], first[80097:80130]) // eval_arg.ipa.delta
	diagnostics = check(t, first, first, repeated)
	warnings := randomnessWarnings(diagnostics)
	if want := "eval_arg.ipa.delta in records 1, 3"; len(warnings) != 1 || warnings[0] != want {
		t.Fatalf("warnings: %q, want %q\n%s", warnings, want, diagnostics)
	}
	if !strings.HasSuffix(diagnostics, "iamreal-verify: proof randomness: 3 verified, 2 checked, 1 retransmitted, 0 incomplete, 1 warnings\n") {
		t.Fatalf("unexpected diagnostics:\n%s", diagnostics)
	}
}
