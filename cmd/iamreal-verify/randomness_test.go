//go:build iamrealnoir

package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func TestProofRandomnessWarnings(t *testing.T) {
	data, err := os.ReadFile("../../spec/vectors/proof-randomness.json")
	if err != nil {
		t.Fatal(err)
	}
	var layout struct {
		FieldBytes int               `json:"field_bytes"`
		FieldCount int               `json:"field_count"`
		Groups     map[string][2]int `json:"must_change_as_group"`
	}
	if err := json.Unmarshal(data, &layout); err != nil {
		t.Fatal(err)
	}

	records, _, broken := prooflog.ReadFile(sameDay(t), verifier.Production)
	if broken != nil {
		t.Fatal(broken)
	}
	makeLog := func(repeat bool) []byte {
		proofs := make([][]byte, len(records))
		for i := range proofs {
			proofs[i] = bytes.Repeat([]byte{byte(i + 1)}, layout.FieldBytes*layout.FieldCount)
		}
		copyGroup := func(name string, to, from int) {
			elements, ok := layout.Groups[name]
			if !ok {
				t.Fatalf("missing layout group %q", name)
			}
			start, end := elements[0]*layout.FieldBytes, elements[1]*layout.FieldBytes
			copy(proofs[to][start:end], proofs[from][start:end])
		}
		// An equal witness commitment or a partial Gemini match is silent.
		copyGroup("witness commitment 1", 1, 0)
		offset := layout.Groups["Gemini"][0] * layout.FieldBytes
		end := offset + layout.FieldBytes
		copy(proofs[1][offset:end], proofs[0][offset:end])
		if repeat {
			copyGroup("Gemini", 2, 0)
			copyGroup("Gemini", 3, 0)
			copyGroup("Libra commitment", 3, 1)
			copyGroup("Libra:Sum", 2, 1)
		}
		var file []byte
		for i, record := range records {
			record.Proof = base64.StdEncoding.EncodeToString(proofs[i])
			file = append(file, record.Line()...)
		}
		return file
	}

	const prefix = "iamreal-verify: warning: repeated proof randomness: "
	_, _, baseline := runWith(t, makeLog(false), allVerify{}, everyRoot{}, "-json")
	if strings.Contains(baseline, prefix) {
		t.Fatalf("distinct proofs warned:\n%s", baseline)
	}
	for _, tc := range []struct {
		name   string
		repeat bool
		want   string
	}{
		{name: "distinct"},
		{
			name:   "repeated",
			repeat: true,
			want: prefix + "Gemini in records 1, 3, 4\n" +
				prefix + "Libra commitment in records 2, 4\n" +
				prefix + "Libra:Sum in records 2, 3\n",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			file := makeLog(tc.repeat)
			code, stdout, stderr := runWith(t, file, allVerify{}, everyRoot{}, "-json")
			if code != exitAllValid {
				t.Errorf("exit %d, want %d; stderr:\n%s", code, exitAllValid, stderr)
			}
			if !json.Valid([]byte(stdout)) || strings.Contains(stdout, "randomness") {
				t.Error("warnings must stay out of JSON output")
			}
			if stderr != baseline+tc.want {
				t.Errorf("stderr:\n%s\nwant:\n%s", stderr, baseline+tc.want)
			}
		})
	}
	code, stdout, stderr := runWith(t, makeLog(true), allVerify{}, nil)
	if code != exitInvalid || !strings.Contains(stdout, "  1 invalid root\n") ||
		!strings.Contains(stderr, prefix+"Gemini in records 1, 3, 4\n") {
		t.Errorf("want invalid records and a separate warning, got exit %d:\n%s\n%s", code, stdout, stderr)
	}
}
