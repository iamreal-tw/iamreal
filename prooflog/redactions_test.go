package prooflog_test

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
)

func TestRedactionPublication(t *testing.T) {
	data, err := os.ReadFile("../spec/vectors/redactions.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Publication struct {
			Lines     []json.RawMessage
			Snapshots []struct {
				Count, Redactions uint64
				Digest            string `json:"redactions_hash"`
				Pending           int    `json:"pending_redactions"`
				Code              string
			}
		}
	}
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatal(err)
	}
	var lines bytes.Buffer
	for _, line := range v.Publication.Lines {
		if err := json.Compact(&lines, line); err != nil {
			t.Fatal(err)
		}
		lines.WriteByte('\n')
	}
	h, err := prooflog.ReadRedactions(lines.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range v.Publication.Snapshots {
		pending, err := h.Publication(s.Count, s.Redactions, s.Digest)
		if s.Code != "" {
			if err == nil || err.Error() != s.Code {
				t.Errorf("count %d fixed %d: got %v, want %s", s.Count, s.Redactions, err, s.Code)
			}
		} else if err != nil || pending != s.Pending {
			t.Errorf("count %d fixed %d: got %d, %v; want %d", s.Count, s.Redactions, pending, err, s.Pending)
		}
	}
}
