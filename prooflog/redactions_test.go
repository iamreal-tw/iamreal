//go:build iamrealnoir

package prooflog_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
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

type vectorAccount struct {
	Platform, Username, Salt, Commitment string
}

func TestRedactedSlotsAndHistories(t *testing.T) {
	var v struct {
		Pair struct {
			Full                     [][]vectorAccount `json:"full_lists"`
			Hidden                   [][]vectorAccount `json:"redacted_lists"`
			Redactions, Restorations []json.RawMessage
			Slots                    []json.RawMessage `json:"redacted_slots"`
			RestoredRefresh          json.RawMessage   `json:"restored_refresh_slot"`
			RestoredWithdraw         json.RawMessage   `json:"restored_withdraw_slot"`
		} `json:"pair_refresh"`
		Invalid []struct {
			Name, Code string
			Lines      []json.RawMessage
		} `json:"invalid_histories"`
		InvalidText []string `json:"invalid_history_text"`
		Mixed       struct {
			Prior   []string `json:"prior_names"`
			Blocked string   `json:"blocked_platform"`
			Other   string   `json:"other_platform"`
			Entry   vectorAccount
			Kind    string `json:"other_kind"`
			Code    string
		} `json:"blocked_with_contradiction"`
		Cases []struct {
			Name    string
			Entries []json.RawMessage
			Kinds   []string
			Final   json.RawMessage `json:"final_slot"`
		} `json:"slot_cases"`
	}
	load(t, "redactions.json", &v)
	replay := func(lists [][]vectorAccount, actions []json.RawMessage, expect []json.RawMessage, kinds []string) string {
		t.Helper()
		var lines bytes.Buffer
		for _, action := range actions {
			if err := json.Compact(&lines, action); err != nil {
				t.Fatal(err)
			}
			lines.WriteByte('\n')
		}
		h, err := prooflog.ReadRedactions(lines.Bytes())
		if err != nil {
			return err.Error()
		}
		digest := sha256.Sum256(lines.Bytes())
		if _, err := h.Publication(uint64(len(lists)), uint64(len(actions)), hex.EncodeToString(digest[:])); err != nil {
			return err.Error()
		}
		var data []byte
		proofs, archive := fakeProofs{}, fakeArchive{}
		for i, list := range lists {
			seq := uint64(i + 1)
			day := fmt.Sprintf("2026-12-%02d", seq)
			r := verifier.Record{Seq: seq, ScopeString: "iamreal-test:public:0__________", ScopedID: "QSP7N676SNSV57YS61FXVMVQDD9ETF5SGJ2N0CNGFF2EN8D0V880", Challenge: day + ".000G40R40M30E209185GR38E1W", Issuer: "G3", SMTRoot: rootOf(seq), Circuit: strings.Repeat("0", 64), Proof: base64.StdEncoding.EncodeToString(make([]byte, verifier.ProofLength))}
			for _, a := range list {
				r.Accounts = append(r.Accounts, verifier.Account{Platform: a.Platform, Username: a.Username, Salt: a.Salt, HiddenCommitment: a.Commitment})
			}
			data = append(data, r.Line()...)
			proofs[seq] = true
			archive[r.SMTRoot] = []verifier.Date{date(t, day)}
			rep, err := prooflog.CheckRedactions(data, verifier.Test, proofs, archive, h)
			if err != nil {
				t.Fatal(err)
			}
			if rep.Broken != nil {
				return rep.Broken.Code
			}
			result := rep.State.Records[i]
			blocked := kinds != nil && kinds[i] == "blocked"
			if len(rep.Cards) != 1 || result.Valid == blocked || (blocked && result.Reason != prooflog.CodeSwitchLimit) {
				t.Fatalf("seq %d: %+v", seq, rep.State.Records)
			}
			if expect != nil && expect[i] != nil {
				slot := rep.Cards[0].State.Slots["threads"]
				val := func(u *string, c string) any {
					if c != "" {
						return map[string]string{"commitment": c}
					}
					return u
				}
				got, _ := json.Marshal(map[string]any{"current": val(slot.Current, slot.CurrentCommitment), "last_declared": val(slot.LastDeclared, slot.LastCommitment), "switch_count": slot.SwitchCount})
				var want bytes.Buffer
				if err := json.Compact(&want, expect[i]); err != nil {
					t.Fatal(err)
				}
				if !bytes.Equal(got, want.Bytes()) {
					t.Fatalf("seq %d: %s, want %s", seq, got, want.Bytes())
				}
			}
		}
		return ""
	}
	p := v.Pair
	if code := replay(p.Hidden, p.Redactions, p.Slots, nil); code != "" {
		t.Fatal(code)
	}
	if code := replay(p.Full, append(p.Redactions, p.Restorations...), []json.RawMessage{nil, p.RestoredRefresh, p.RestoredWithdraw}, nil); code != "" {
		t.Fatal(code)
	}
	for _, raw := range v.InvalidText {
		if _, err := prooflog.ReadRedactions([]byte(raw)); err == nil {
			t.Errorf("read malformed redaction %q", raw)
		}
	}
	t.Run("a blocked platform still checks the other recorded kind", func(t *testing.T) {
		c := v.Mixed
		var lists [][]vectorAccount
		for _, name := range c.Prior {
			lists = append(lists, []vectorAccount{{Platform: c.Blocked, Username: name, Salt: p.Full[0][0].Salt}})
		}
		lists = append(lists, []vectorAccount{{Platform: c.Blocked, Commitment: c.Entry.Commitment}, {Platform: c.Other, Commitment: c.Entry.Commitment}})
		var actions []json.RawMessage
		for _, item := range []struct{ platform, kind string }{{c.Blocked, "blocked"}, {c.Other, c.Kind}} {
			actions = append(actions, json.RawMessage(fmt.Sprintf(`{"date":"2026-12-07","action":"redact","seq":%d,"platform":"%s","reason":"law","kind":"%s"}`, len(lists), item.platform, item.kind)))
		}
		if code := replay(lists, actions, nil, nil); code != c.Code {
			t.Fatalf("got %q, want %q", code, c.Code)
		}
	})
	for _, c := range v.Invalid {
		t.Run(c.Name, func(t *testing.T) {
			if code := replay(p.Hidden, c.Lines, nil, nil); code != c.Code {
				t.Fatalf("got %q, want %q", code, c.Code)
			}
		})
	}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var lists [][]vectorAccount
			var actions []json.RawMessage
			for i, e := range c.Entries {
				a := vectorAccount{Platform: "threads"}
				if e[0] == '"' {
					if err := json.Unmarshal(e, &a.Username); err != nil {
						t.Fatal(err)
					}
					a.Salt = p.Full[0][0].Salt
				} else {
					if err := json.Unmarshal(e, &a); err != nil {
						t.Fatal(err)
					}
					actions = append(actions, json.RawMessage(fmt.Sprintf(`{"date":"2026-12-07","action":"redact","seq":%d,"platform":"threads","reason":"law","kind":"%s"}`, i+1, c.Kinds[i])))
				}
				lists = append(lists, []vectorAccount{a})
			}
			want := make([]json.RawMessage, len(lists))
			want[len(want)-1] = c.Final
			if code := replay(lists, actions, want, c.Kinds); code != "" {
				t.Fatal(code)
			}
		})
	}
}
