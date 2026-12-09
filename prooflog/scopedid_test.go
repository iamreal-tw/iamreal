//go:build !iamrealnoir

package prooflog_test

import (
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func TestCardStateScopedIDBoundary(t *testing.T) {
	var v struct {
		Cases []struct {
			Name    string
			Content string
			Valid   bool
			Line    int
			Code    string
		} `json:"scoped_id_format"`
	}
	load(t, "card-state-file.json", &v)
	if len(v.Cases) == 0 {
		t.Fatal("no scoped ID format cases")
	}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			rows, broken := prooflog.ReadCardStateFile([]byte(c.Content), verifier.Production)
			if c.Valid {
				if broken != nil || len(rows) != 1 {
					t.Fatalf("want one valid row, got %d (%v)", len(rows), broken)
				}
				if got := string(prooflog.CardStateFile(rows)); got != c.Content {
					t.Fatalf("got %q, want %q", got, c.Content)
				}
				return
			}
			if broken == nil || broken.Line != c.Line || broken.Code != c.Code || !strings.Contains(broken.Err.Error(), "scoped_id") {
				t.Fatalf("want scoped_id error at line %d with code %s, got %v", c.Line, c.Code, broken)
			}
		})
	}
}

func TestDeclarationSummaryScopedIDBoundary(t *testing.T) {
	var v struct {
		Cases []struct {
			ScopedID string  `json:"scoped_id"`
			Content  *string `json:"content"`
		} `json:"scoped_id_format"`
	}
	load(t, "declaration-summary.json", &v)
	if len(v.Cases) == 0 {
		t.Fatal("no scoped ID format cases")
	}
	for _, c := range v.Cases {
		t.Run(c.ScopedID, func(t *testing.T) {
			record := &verifier.Record{Seq: 1, ScopeString: "iamreal:public:0_______________", ScopedID: c.ScopedID,
				Challenge: "2026-01-01.000G40R40M30E209185GR38E1W", Accounts: []verifier.Account{{Platform: "threads", Username: "alice"}}}
			results := []prooflog.RecordResult{{Seq: 1, Valid: true, Kinds: []prooflog.PlatformKind{{Platform: "threads", Kind: prooflog.KindFirst}}}}
			got, err := prooflog.DeclarationSummary([]*verifier.Record{record}, results)
			if c.Content == nil {
				if err == nil || !strings.Contains(err.Error(), "scoped_id") {
					t.Fatalf("want scoped_id error, got %v (output %q)", err, got)
				}
			} else if err != nil || string(got) != *c.Content {
				t.Fatalf("got %q, %v; want %q", got, err, *c.Content)
			}
		})
	}
}
