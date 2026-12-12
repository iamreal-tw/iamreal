package main

// The published proof log of spec/vectors/record-circom.json through the command:
// the log directories of "generated_proof_log", written from the names and
// lines the vectors give, and the fingerprint files of "fingerprint_files".

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

type recordVectors struct {
	Tokens map[string]struct {
		Block  string
		Repeat int
		Suffix string
	} `json:"tokens"`
	ProofLogs []struct {
		ProofLog string `json:"proof_log"`
		Records  []struct {
			Line string `json:"line"`
		} `json:"records"`
		HashList string `json:"hash_list"`
	} `json:"proof_logs"`
	Generated struct {
		LineTemplate string `json:"line_template"`
		Directories  []struct {
			Name     string `json:"name"`
			ProofLog string `json:"proof_log"`
			Count    int    `json:"count"`
			Files    []struct {
				Name     string `json:"name"`
				FirstSeq int    `json:"first_seq"`
				Lines    int    `json:"lines"`
				SHA256   string `json:"sha256"`
			} `json:"files"`
			HashLists []struct {
				Name   string `json:"name"`
				SHA256 string `json:"sha256"`
			} `json:"hash_lists"`
			Fingerprint     string `json:"fingerprint"`
			FingerprintFile struct {
				Name    string `json:"name"`
				Content string `json:"content"`
			} `json:"fingerprint_file"`
		} `json:"directories"`
	} `json:"generated_proof_log"`
	FingerprintFiles []struct {
		Name      string `json:"name"`
		Code      string `json:"code"`
		RecordsOf string `json:"records_of"`
		Content   string `json:"content"`
		Valid     bool   `json:"valid"`
		Line      int    `json:"line"`
	} `json:"fingerprint_files"`
}

func loadVectors(t *testing.T) *recordVectors {
	t.Helper()
	b, err := os.ReadFile("../../spec/vectors/record-circom.json")
	if err != nil {
		t.Fatal(err)
	}
	var v recordVectors
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return &v
}

func (v *recordVectors) sub(s string) string {
	for k, val := range v.Tokens {
		s = strings.ReplaceAll(s, k, strings.Repeat(val.Block, val.Repeat)+val.Suffix)
	}
	return s
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// Each directory is written with the names, first seq and number of lines
// the vectors give, and its record hash lists from the proof log package, each
// checked against its SHA-256; the command reads it as valid and prints its
// fingerprint.
func TestVectorsDirectory(t *testing.T) {
	v := loadVectors(t)
	line := func(seq int) string {
		return strings.Replace(v.sub(v.Generated.LineTemplate), "@SEQ@", strconv.Itoa(seq), 1)
	}
	for _, d := range v.Generated.Directories {
		t.Run(d.Name, func(t *testing.T) {
			files := map[string][]byte{}
			var records []*verifier.Record
			for _, f := range d.Files {
				var b []byte
				for seq := f.FirstSeq; seq < f.FirstSeq+f.Lines; seq++ {
					b = append(b, line(seq)...)
					r, err := verifier.ParseLine([]byte(line(seq)), verifier.Production)
					if err != nil {
						t.Fatal(err)
					}
					records = append(records, r)
				}
				if got := sha256Hex(b); got != f.SHA256 {
					t.Fatalf("%s: SHA-256 %s, want %s", f.Name, got, f.SHA256)
				}
				files[f.Name] = b
			}
			for i, p := range prooflog.DirectoryFiles(records) {
				l := p.HashList
				if want := d.HashLists[i]; l.Name != want.Name || sha256Hex(l.Data) != want.SHA256 {
					t.Fatalf("list %s, want %s with SHA-256 %s", l.Name, want.Name, want.SHA256)
				}
				files[l.Name] = l.Data
			}
			// The fingerprint file of the directory, published once with every record.
			fp := d.FingerprintFile
			if fp.Name != fingerprintsFileName {
				t.Fatalf("fingerprint file %q, want %q", fp.Name, fingerprintsFileName)
			}
			if want := fmt.Sprintf(`{"date":"2026-11-16","count":%d,"fingerprint":"%s"`+emptyRedactionsFields+`}`+"\n", d.Count, d.Fingerprint); fp.Content != want {
				t.Fatalf("fingerprint file %q, want %q", fp.Content, want)
			}
			fps := fp.Content
			code, out, errOut := runDir(t, writeDir(t, files, fps), "-json")
			var got jsonReport
			if err := json.Unmarshal([]byte(out), &got); err != nil {
				t.Fatalf("%v\n%s", err, out)
			}
			if !got.Valid || got.Fingerprint != d.Fingerprint || len(got.Results) != d.Count {
				t.Errorf("exit %d: valid %v, fingerprint %s, %d results; want %s\n%s", code, got.Valid, got.Fingerprint, len(got.Results), d.Fingerprint, errOut)
			}
			for _, w := range []string{"every list is the proof log's", "every fingerprint is the proof log's"} {
				if !strings.Contains(errOut, w) {
					t.Errorf("stderr does not say %q:\n%s", w, errOut)
				}
			}
		})
	}
}

var problemLine = regexp.MustCompile(`fingerprints\.jsonl line (\d+):`)

// Each fingerprint file is checked against the records of its proof log; the
// first line the command reports is the one the vectors give.
func TestVectorsFingerprintFiles(t *testing.T) {
	v := loadVectors(t)
	dirs := map[string]map[string][]byte{}
	for _, rs := range v.ProofLogs {
		var b []byte
		for _, r := range rs.Records {
			b = append(b, v.sub(r.Line)...)
		}
		dirs[rs.ProofLog] = map[string][]byte{"0000000000000000.jsonl": b, "hashes/0000000000000000.txt": []byte(rs.HashList)}
	}
	for _, f := range v.FingerprintFiles {
		t.Run(f.Name, func(t *testing.T) {
			exit, out, errOut := runDir(t, writeDir(t, dirs[f.RecordsOf], f.Content), "-proof-log", f.RecordsOf)
			if f.Code == prooflog.CodeRedactions {
				if exit != 1 || !strings.Contains(out, fmt.Sprintf("broken at line %d: %s", f.Line, f.Code)) {
					t.Fatalf("%s\n%s", out, errOut)
				}
				return
			}
			if !strings.Contains(out, "log file: valid") || !strings.Contains(errOut, "every list is the proof log's") {
				t.Fatalf("%s\n%s", out, errOut)
			}
			m := problemLine.FindStringSubmatch(errOut)
			switch {
			case f.Valid && (m != nil || !strings.Contains(errOut, "every fingerprint is the proof log's")):
				t.Errorf("not valid:\n%s", errOut)
			case !f.Valid && m == nil:
				t.Errorf("valid, want line %d to fail:\n%s", f.Line, errOut)
			case !f.Valid && m[1] != strconv.Itoa(f.Line):
				t.Errorf("line %s fails first, want %d:\n%s", m[1], f.Line, errOut)
			}
		})
	}
}

func TestDirectoryWithRedactionTail(t *testing.T) {
	data, err := os.ReadFile("../../spec/vectors/redactions.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Pair struct {
			Lists [][]struct{ Platform, Commitment string } `json:"redacted_lists"`
		} `json:"pair_refresh"`
		Publication struct {
			Lines     []json.RawMessage
			Snapshots []struct {
				Count, Redactions int
				Hash              string `json:"redactions_hash"`
				Pending           int    `json:"pending_redactions"`
				Code              string
			}
		}
	}
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatal(err)
	}
	var history bytes.Buffer
	for _, line := range v.Publication.Lines {
		if err := json.Compact(&history, line); err != nil {
			t.Fatal(err)
		}
		history.WriteByte('\n')
	}
	first, second := *longProofLog()[0], *longProofLog()[1]
	second.ScopedID = first.ScopedID
	records := []*verifier.Record{&first, &second}
	for i, r := range records {
		a := v.Pair.Lists[i][0]
		r.Accounts = []verifier.Account{{Platform: a.Platform, HiddenCommitment: a.Commitment}}
	}
	files := map[string][]byte{"redactions.jsonl": history.Bytes()}
	for _, f := range prooflog.DirectoryFiles(records) {
		files[f.ProofLogFile.Name] = f.ProofLogFile.Data
		files[f.HashList.Name] = f.HashList.Data
	}
	var previous string
	for i, s := range v.Publication.Snapshots {
		day := fmt.Sprintf("2026-12-%02d", 7+i)
		fp := fmt.Sprintf(`{"date":"%s","count":%d,"fingerprint":"%s","redactions":%d,"redactions_hash":"%s"}`+"\n", day, s.Count, prooflog.Fingerprint(records[:s.Count]), s.Redactions, s.Hash)
		d, _ := first.Date()
		c := v.Pair.Lists[s.Count-1][0].Commitment
		card := prooflog.CardRow{ScopeString: first.ScopeString, ScopedID: first.ScopedID, LastSeq: uint64(s.Count), State: prooflog.CardState{LastCardProof: &d, Slots: map[string]prooflog.Slot{"threads": {CurrentCommitment: c, LastCommitment: c}}}}
		files["card-state/"+day+".jsonl"] = prooflog.CardStateFile([]prooflog.CardRow{card})
		if s.Code != "" {
			previous = ""
		}
		dir := writeDir(t, files, previous+fp)
		code, out, diag := runDir(t, dir, "-json")
		var result jsonReport
		if err := json.Unmarshal([]byte(out), &result); err != nil {
			t.Fatal(err)
		}
		if s.Code != "" {
			if code != exitInvalid || result.Code != s.Code {
				t.Fatalf("snapshot %d: exit %d, %s", i, code, out)
			}
			continue
		}
		if code != exitAllValid || !result.Valid || result.PendingRedactions == nil || *result.PendingRedactions != s.Pending {
			t.Fatalf("snapshot %d: exit %d, %s %s", i, code, out, diag)
		}
		code, out, diag = runDir(t, dir)
		if code != exitAllValid || !strings.Contains(out, fmt.Sprintf("pending redaction lines: %d\n", s.Pending)) {
			t.Fatalf("%s %s", out, diag)
		}
		previous += fp
	}
}
