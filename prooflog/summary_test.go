package prooflog_test

// Tests against spec/vectors/declaration-summary.json: each summary is that
// of the first `count` events of a case of record-rules.json, with the
// results the rules give them.

import (
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

type summaryCase struct {
	Name            string `json:"name"`
	RecordRulesCase string `json:"record_rules_case"`
	ProofLog        string `json:"proof_log"`
	Count           int    `json:"count"`
	Redacted        bool   `json:"redacted"`
	Content         string `json:"content"`
}

func TestVectorsDeclarationSummary(t *testing.T) {
	var v struct {
		RulesVersion *int          `json:"rules_version"`
		Summaries    []summaryCase `json:"summaries"`
	}
	load(t, "declaration-summary.json", &v)
	if len(v.Summaries) == 0 {
		t.Fatal("no cases")
	}
	// The results the summaries were computed from are those of one version
	// of the rules, as record-rules.json's are (version_test.go).
	if v.RulesVersion == nil || *v.RulesVersion != prooflog.RulesVersion {
		t.Fatalf("RulesVersion is %d, spec/vectors/declaration-summary.json has %v", prooflog.RulesVersion, v.RulesVersion)
	}
	var rules struct {
		Cases []rulesCase `json:"cases"`
	}
	load(t, "record-rules.json", &rules)
	cases := map[string]rulesCase{}
	for _, c := range rules.Cases {
		cases[c.Name] = c
	}
	for _, s := range v.Summaries {
		t.Run(s.Name, func(t *testing.T) {
			c, ok := cases[s.RecordRulesCase]
			if !ok {
				t.Fatalf("no case %q in record-rules.json", s.RecordRulesCase)
			}
			if c.ProofLog != s.ProofLog || s.Count > len(c.Events) {
				t.Fatalf("case of the %s log with %d events, the summary says %s and count %d", c.ProofLog, len(c.Events), s.ProofLog, s.Count)
			}
			records, proofs, archive := caseRecords(t, c)
			st, err := prooflog.Apply(records[:s.Count], proofLogOf(t, c.ProofLog), proofs, archive)
			if err != nil {
				t.Fatal(err)
			}
			if s.Redacted {
				// Hide the names, keeping the kinds already assigned by the rules.
				for _, r := range records[:s.Count] {
					for i := range r.Accounts {
						r.Accounts[i].Username = ""
					}
				}
			}
			got, err := prooflog.DeclarationSummary(records[:s.Count], st.Records)
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != s.Content {
				t.Errorf("summary\n got %q\nwant %q", got, s.Content)
			}
		})
	}
}

// A kind on a platform that the record rules never give there stops the
// summary with an error (spec/declaration-summary.md, "A card's history"),
// as in every other implementation. The records are those of a case of
// record-rules.json whose first two records are of one card, each listing an
// account on threads; the results are made up.
func TestDeclarationSummaryRejectsWhatTheRulesNeverGive(t *testing.T) {
	var rules struct {
		Cases []rulesCase `json:"cases"`
	}
	load(t, "record-rules.json", &rules)
	var records []*verifier.Record
	for _, c := range rules.Cases {
		if c.Name == "first declaration, refresh, withdraw by the empty list" {
			records, _, _ = caseRecords(t, c)
		}
	}
	if len(records) < 2 || records[0].ScopedID != records[1].ScopedID || len(records[0].Accounts) != 1 || len(records[1].Accounts) != 1 {
		t.Fatal("the case does not begin with two records of one card, each with one account")
	}
	valid := func(seq uint64, kind string) prooflog.RecordResult {
		return prooflog.RecordResult{Seq: seq, Valid: true, Kinds: []prooflog.PlatformKind{{Platform: "threads", Kind: kind}}}
	}
	other := *records[1]
	other.Accounts = []verifier.Account{{Platform: "threads", Username: "not-" + records[0].Accounts[0].Username}}
	for _, c := range []struct {
		name    string
		second  *verifier.Record
		results []prooflog.RecordResult
	}{
		{"a switch on a platform that has never had an account", records[1], []prooflog.RecordResult{valid(1, prooflog.KindSwitch)}},
		{"a refresh on a platform that has never had an account", records[1], []prooflog.RecordResult{valid(1, prooflog.KindRefresh)}},
		{"a withdraw without an open span", records[1], []prooflog.RecordResult{valid(1, prooflog.KindWithdraw)}},
		{"a first on a platform that has had an account", records[1], []prooflog.RecordResult{valid(1, prooflog.KindFirst), valid(2, prooflog.KindFirst)}},
		{"a refresh of another account than the open span's", &other, []prooflog.RecordResult{valid(1, prooflog.KindFirst), valid(2, prooflog.KindRefresh)}},
	} {
		t.Run(c.name, func(t *testing.T) {
			recs := []*verifier.Record{records[0], c.second}[:len(c.results)]
			if b, err := prooflog.DeclarationSummary(recs, c.results); err == nil {
				t.Errorf("no error, wrote %q", b)
			}
		})
	}
}
