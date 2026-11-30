package prooflog_test

// Tests against spec/vectors/declaration-summary.json: each summary is that
// of the first `count` events of a case of record-rules.json, with the
// results the rules give them.

import (
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
)

type summaryCase struct {
	Name            string `json:"name"`
	RecordRulesCase string `json:"record_rules_case"`
	ProofLog        string `json:"proof_log"`
	Count           int    `json:"count"`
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
