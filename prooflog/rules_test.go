//go:build iamrealnoir

package prooflog_test

import (
	"errors"
	"reflect"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

func date(t *testing.T, s string) verifier.Date {
	t.Helper()
	d, err := verifier.ParseDate(s)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func oneRecord(challenge string) []*verifier.Record {
	return []*verifier.Record{{
		Seq: 1, ScopeString: "iamreal:public:0_______________",
		ScopedID: "QSP7N676SNSV57YS61FXVMVQDD9ETF5SGJ2N0CNGFF2EN8D0V880",
		Accounts: []verifier.Account{{Platform: "threads", Username: "alice", Salt: "000G40R40M30E209185GR38E1W"}}, Challenge: challenge, Issuer: "G3", SMTRoot: rootOf(1),
	}}
}

// Several usable CRLs can have the same root (no new revocations between
// them). The root is recognized if the date fits any one of them.
func TestRootOfSeveralCRLs(t *testing.T) {
	recs := oneRecord("2026-03-10.G9PYF6T6FCEQ2GH6DG2XHGFV74")
	for _, c := range []struct {
		dates []string
		valid bool
	}{
		{[]string{"2026-03-01", "2026-03-09"}, true},
		{[]string{"2026-03-09", "2026-03-01"}, true},
		{[]string{"2026-03-01", "2026-03-11"}, true},  // d = CRL date − 1
		{[]string{"2026-03-01", "2026-03-12"}, false}, // d = CRL date − 2
		{[]string{"2026-03-06", "2026-03-20"}, false}, // d = CRL date + 4
		{[]string{"2026-03-07"}, true},                // d = CRL date + 3
		{nil, false},
	} {
		var ds []verifier.Date
		for _, s := range c.dates {
			ds = append(ds, date(t, s))
		}
		st, err := prooflog.Apply(recs, verifier.Production, fakeProofs{1: true}, fakeArchive{rootOf(1): ds})
		if err != nil {
			t.Fatal(err)
		}
		if st.Records[0].Valid != c.valid {
			t.Errorf("CRL dates %v: %+v, want valid %v", c.dates, st.Records[0], c.valid)
		}
	}
}

type brokenVerifier struct{}

func (brokenVerifier) VerifyRecord(*verifier.Record) error { return errors.New("bb could not start") }

type brokenArchive struct{}

func (brokenArchive) CRLDates(string, string) ([]verifier.Date, error) {
	return nil, errors.New("archive unreadable")
}

// When check 1 or check 3 cannot be made, the rules stop instead of giving
// a code: an error of the verifier says nothing about the record.
func TestCannotCheckStops(t *testing.T) {
	recs := oneRecord("2026-03-10.G9PYF6T6FCEQ2GH6DG2XHGFV74")
	if _, err := prooflog.Apply(recs, verifier.Production, brokenVerifier{}, fakeArchive{}); err == nil {
		t.Errorf("verifier error: no error")
	}
	if _, err := prooflog.Apply(recs, verifier.Production, fakeProofs{1: true}, brokenArchive{}); err == nil {
		t.Errorf("archive error: no error")
	}
	// A record that does not verify never reaches check 3.
	st, err := prooflog.Apply(recs, verifier.Production, fakeProofs{}, brokenArchive{})
	if err != nil || st.Records[0].Reason != prooflog.CodeProof {
		t.Errorf("%v %+v", err, st)
	}
}

// The cards of every scope string of a proof log are counted together
// (spec/record-rules.md, "The ordinal"): the same scoped ID under a second
// scope string is another card, with the next ordinal. The vectors have one
// scope string a case until retiring a scope is specified.
func TestOrdinalAcrossScopes(t *testing.T) {
	const id = "QSP7N676SNSV57YS61FXVMVQDD9ETF5SGJ2N0CNGFF2EN8D0V880"
	var recs []*verifier.Record
	archive := fakeArchive{}
	proofs := fakeProofs{}
	for i, scope := range []string{"iamreal:public:0_______________", "iamreal:public:1_______________", "iamreal:public:0_______________"} {
		r := oneRecord("2026-03-10." + verifier.EncodeBase32([]byte{byte(i + 1), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0}))[0]
		r.Seq, r.ScopeString, r.SMTRoot = uint64(i+1), scope, rootOf(uint64(i+1))
		archive[r.SMTRoot] = []verifier.Date{date(t, "2026-03-10")}
		proofs[r.Seq] = true
		recs = append(recs, r)
	}
	st, err := prooflog.Apply(recs, verifier.Production, proofs, archive)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]int{}
	for _, s := range st.Scopes {
		for _, c := range s.Cards {
			if c.ScopedID == id {
				got[s.ScopeString] = c.Ordinal
			}
		}
	}
	if want := map[string]int{"iamreal:public:0_______________": 1, "iamreal:public:1_______________": 2}; !reflect.DeepEqual(got, want) {
		t.Errorf("ordinals %v, want %v", got, want)
	}
}
