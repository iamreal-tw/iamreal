package prooflog

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"

	"github.com/iamreal-tw/iamreal/verifier"
)

const CodeRedactions = "redactions"

var errRedactions = errors.New(CodeRedactions)
var platformSpelling = regexp.MustCompile("^[a-z0-9-]{1,21}$")

type redactionLine struct {
	Date             string `json:"date"`
	Action           string `json:"action"`
	Seq              uint64 `json:"seq"`
	Platform         string `json:"platform"`
	Reason           string `json:"reason"`
	Kind             string `json:"kind,omitempty"`
	inconsistentKind bool
}

type Redactions struct {
	data     []byte
	ends     []int
	refs     []uint64
	byRecord map[uint64]map[string]redactionLine
}

// ReadRedactions checks the entire file, including lines added after the last publication.
func ReadRedactions(data []byte) (*Redactions, error) {
	h := &Redactions{data: data, ends: []int{0}, byRecord: make(map[uint64]map[string]redactionLine)}
	lastDate := ""
	for start := 0; start < len(data); {
		n := bytes.IndexByte(data[start:], '\n')
		if n < 0 {
			return nil, errRedactions
		}
		raw := data[start : start+n]
		var e redactionLine
		if json.Unmarshal(raw, &e) != nil {
			return nil, errRedactions
		}
		canonical, _ := json.Marshal(e)
		if !bytes.Equal(raw, canonical) || e.Seq == 0 || e.Seq > verifier.MaxSeq || !platformSpelling.MatchString(e.Platform) {
			return nil, errRedactions
		}
		if _, err := verifier.ParseDate(e.Date); err != nil || e.Date < lastDate {
			return nil, errRedactions
		}
		slots := h.byRecord[e.Seq]
		if slots == nil {
			slots = make(map[string]redactionLine)
			h.byRecord[e.Seq] = slots
		}
		previous := slots[e.Platform]
		switch e.Action {
		case "redact":
			if e.Reason != "law" || previous.Action == "redact" {
				return nil, errRedactions
			}
			switch e.Kind {
			case KindFirst, KindRefresh, KindSwitch, "blocked":
			default:
				return nil, errRedactions
			}
			e.inconsistentKind = previous.inconsistentKind || (previous.Kind != "" && previous.Kind != e.Kind)
		case "restore":
			if previous.Action != "redact" || e.Kind != "" || (e.Reason != "error" && e.Reason != "law") {
				return nil, errRedactions
			}
			e.Kind = previous.Kind
			e.inconsistentKind = previous.inconsistentKind
		default:
			return nil, errRedactions
		}
		slots[e.Platform] = e
		start += n + 1
		h.ends = append(h.ends, start)
		h.refs = append(h.refs, e.Seq)
		lastDate = e.Date
	}
	return h, nil
}

// Publication checks the byte prefix and its references against this day's count.
func (h *Redactions) Publication(count, fixed uint64, digest string) (pending int, err error) {
	if fixed >= uint64(len(h.ends)) {
		return 0, errRedactions
	}
	sum := sha256.Sum256(h.data[:h.ends[fixed]])
	if hex.EncodeToString(sum[:]) != digest {
		return 0, errRedactions
	}
	for i, seq := range h.refs {
		if seq > count {
			if uint64(i) < fixed {
				return 0, errRedactions
			}
			pending++
		}
	}
	return pending, nil
}

// CheckRecord checks whether the record uses the representation declared by the
// history. Checking the declared kind against card state requires the rules.
func (h *Redactions) CheckRecord(record *verifier.Record) error {
	accounts := make(map[string]verifier.Account, len(record.Accounts))
	for _, account := range record.Accounts {
		accounts[account.Platform] = account
	}
	return checkRedactionAccounts(h.byRecord[record.Seq], accounts)
}

func checkRedactionAccounts(history map[string]redactionLine, accounts map[string]verifier.Account) error {
	for platform := range history {
		if _, ok := accounts[platform]; !ok {
			return errRedactions
		}
	}
	for platform, account := range accounts {
		line := history[platform]
		if line.inconsistentKind || (account.HiddenCommitment != "") != (line.Action == "redact") {
			return errRedactions
		}
	}
	return nil
}
