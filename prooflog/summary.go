package prooflog

// The declaration summary (spec/declaration-summary.md): one row a card,
// each account the card has declared on each platform with the dates from
// and to which, computed from the valid records and the kinds the record
// rules give them. It does not judge again which records are valid or what
// kind a record is: it lays out the rules' results as a history. A
// re-verifier writes the summary of the first `count` records and compares
// it with the published file line by line (CompareSummary).

import (
	"bytes"
	"fmt"
	"sort"

	"github.com/iamreal-tw/iamreal/verifier"
)

// span is one account a card declared on a platform: from a date, and to a
// date once it is closed (to nil while open).
type span struct {
	username string
	from     verifier.Date
	to       *verifier.Date
}

// history is a card's history ("A card's history").
type history struct {
	scopedID      string
	first         verifier.Date
	lastCardProof verifier.Date
	spans         map[string][]span // by platform; only platforms with a span
	switchCount   map[string]int
}

// open returns the index of the open span of the platform, or -1.
func (h *history) open(platform string) int {
	s := h.spans[platform]
	if n := len(s); n > 0 && s[n-1].to == nil {
		return n - 1
	}
	return -1
}

// DeclarationSummary writes the declaration summary of records, the first
// records of a valid log file in seq order, given results, the result the
// record rules give each (results[i] is that of records[i]). Only the valid
// records are read. A kind on a platform that the rules never give there
// (spec/declaration-summary.md, "A card's history") is an error, as are
// records of more than one scope string, whose summary is not specified
// ("One scope string") and scoped IDs outside their format.
func DeclarationSummary(records []*verifier.Record, results []RecordResult) ([]byte, error) {
	if len(results) != len(records) {
		return nil, fmt.Errorf("%d records and %d results", len(records), len(results))
	}
	cards := map[string]*history{}
	var order []*history // by first valid record
	scope := ""
	for i, r := range records {
		res := results[i]
		if res.Seq != r.Seq {
			return nil, fmt.Errorf("the result of seq %d is that of seq %d", r.Seq, res.Seq)
		}
		if !res.Valid {
			continue
		}
		if scope == "" {
			scope = r.ScopeString
		} else if r.ScopeString != scope {
			return nil, fmt.Errorf("seq %d: a second scope string: the summary of such a proof log is not specified", r.Seq)
		}
		d, err := r.Date()
		if err != nil {
			return nil, fmt.Errorf("seq %d: %w", r.Seq, err)
		}
		h := cards[r.ScopedID]
		if h == nil {
			if _, err := verifier.ParseRecordScopedID(r.ScopedID); err != nil {
				return nil, fmt.Errorf("seq %d: %w", r.Seq, err)
			}
			h = &history{scopedID: r.ScopedID, first: d, spans: map[string][]span{}, switchCount: map[string]int{}}
			cards[r.ScopedID] = h
			order = append(order, h)
		}
		h.lastCardProof = d
		for _, k := range res.Kinds {
			if err := h.apply(k, r, d); err != nil {
				return nil, fmt.Errorf("seq %d: %s %s: %w", r.Seq, k.Platform, k.Kind, err)
			}
			if k.Kind == KindSwitch {
				h.switchCount[k.Platform]++
			}
		}
	}
	var b bytes.Buffer
	for _, h := range order {
		h.write(&b)
	}
	return b.Bytes(), nil
}

// apply applies one (platform, kind) of a valid record of date d to the
// card's spans: the table of "A card's history".
func (h *history) apply(k PlatformKind, r *verifier.Record, d verifier.Date) error {
	open := h.open(k.Platform)
	entry, listed := verifier.AccountOn(r.Accounts, k.Platform)
	opens := func() error {
		if !listed {
			return fmt.Errorf("the record's list has no account on the platform")
		}
		h.spans[k.Platform] = append(h.spans[k.Platform], span{username: entry, from: d})
		return nil
	}
	closes := func() { h.spans[k.Platform][open].to = &d }
	switch {
	case k.Kind == KindFirst && open < 0 && len(h.spans[k.Platform]) == 0:
		return opens()
	case k.Kind == KindSwitch && open >= 0:
		closes()
		return opens()
	case (k.Kind == KindSwitch || k.Kind == KindRefresh) && open < 0:
		// After a withdrawal: the platform has had an account.
		if len(h.spans[k.Platform]) == 0 {
			return fmt.Errorf("on a platform that has never had an account")
		}
		return opens()
	case k.Kind == KindRefresh:
		if !listed || h.spans[k.Platform][open].username != entry {
			return fmt.Errorf("the open span is not of the record's account")
		}
		return nil
	case k.Kind == KindWithdraw && open >= 0:
		closes()
		return nil
	}
	return fmt.Errorf("not a combination the record rules give")
}

// write writes the card's row from the template, followed by LF.
func (h *history) write(b *bytes.Buffer) {
	b.WriteString(`{"scoped_id":"` + h.scopedID + `","first":"` + h.first.String() + `","last_card_proof":"` + h.lastCardProof.String() + `","accounts":{`)
	platforms := make([]string, 0, len(h.spans))
	for p := range h.spans {
		platforms = append(platforms, p)
	}
	sort.Strings(platforms)
	for i, p := range platforms {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(`"` + p + `":[`)
		for j, s := range h.spans[p] {
			if j > 0 {
				b.WriteByte(',')
			}
			name := "null"
			if s.username != "" {
				name = usernameText(&s.username)
			}
			b.WriteString(`{"username":` + name + `,"from":"` + s.from.String() + `","to":` + dateText(s.to) + `}`)
		}
		b.WriteByte(']')
	}
	b.WriteString(`},"switch_count":{`)
	for i, p := range platforms {
		if i > 0 {
			b.WriteByte(',')
		}
		fmt.Fprintf(b, `"%s":%d`, p, h.switchCount[p])
	}
	b.WriteString("}}\n")
}

// CompareSummary compares a published declaration summary with the one a
// re-verifier writes itself, line by line (spec/declaration-summary.md,
// "Comparing"): a line is the bytes up to and including the next LF, and
// the bytes after the last LF, if any, are one more line. It returns 0 if
// every line is equal; otherwise the first line, counting from 1, that
// differs: the first that is not equal, or, where one has more lines than
// the other, the first line that only one of them has.
func CompareSummary(published, computed []byte) int {
	for n := 1; ; n++ {
		if len(published) == 0 && len(computed) == 0 {
			return 0
		}
		p, restP := cutLine(published)
		c, restC := cutLine(computed)
		if len(published) == 0 || len(computed) == 0 || !bytes.Equal(p, c) {
			return n
		}
		published, computed = restP, restC
	}
}

// cutLine returns the first line of b, with its LF if it has one, and the
// bytes after it.
func cutLine(b []byte) (line, rest []byte) {
	if i := bytes.IndexByte(b, '\n'); i >= 0 {
		return b[:i+1], b[i+1:]
	}
	return b, nil
}
