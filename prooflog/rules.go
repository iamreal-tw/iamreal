package prooflog

import (
	"errors"
	"fmt"
	"sort"

	"github.com/iamreal-tw/iamreal/verifier"
)

// RulesVersion is the version number of the rules this package implements
// (spec/record-rules.md, "The version number"). The TypeScript
// implementation has the same constant (protocol/'s RULES_VERSION). When it
// goes up is written there: with every change to the rules, and when an
// implementation is corrected for a result or a state the rules do not give
// and states computed by it may be stored. Nothing stored is computed by
// this package, so correcting an error here alone does not change the
// number; a new version of the re-verification command starts the
// re-verification from the first record (ADR-0025).
const RulesVersion = 4

// Reason codes of an invalid record (spec/record-rules.md, "Per record").
const (
	CodeProof           = "proof"
	CodeChallengeReused = "challenge_reused"
	CodeRoot            = "root"
	CodeDateOrder       = "date_order"
	CodeEmpty           = "empty"
	CodeSwitchLimit     = "switch_limit"
)

// Kinds of a valid record on one platform (spec/record-rules.md, "Event
// rules").
const (
	KindFirst    = "first"
	KindRefresh  = "refresh"
	KindSwitch   = "switch"
	KindWithdraw = "withdraw"
)

// The bounds of the rules, in days.
const (
	// A record's date is at most RootAfter days after, and at most
	// RootBefore days before, the date of the CRL behind its root
	// (spec/revocation-tree.md, "Which roots a record may use").
	RootBefore = 1
	RootAfter  = 3
	// A record's date is no earlier than DateOrderDays before the latest
	// date among the earlier valid records, of any card (check 4).
	DateOrderDays = 4
	// At most MaxSwitches switches on each platform, for good ("Switches").
	MaxSwitches = 5
)

// ProofVerifier is check 1: whether a record verifies (spec/record.md,
// "Verifying a record"). *verifier.Verifier is one.
//
// VerifyRecord returns nil if the record verifies and a *verifier.Rejection
// if it does not. Any other error means the check could not be made; the
// rules then stop instead of giving the record a code.
type ProofVerifier interface {
	VerifyRecord(r *verifier.Record) error
}

// CRLArchive answers check 3 from the archive of MOICA's CRLs
// (spec/revocation-tree.md). The archive itself is outside this package.
type CRLArchive interface {
	// CRLDates returns the CRL date (thisUpdate as a date in Taiwan) of
	// every usable CRL signed by the key of issuer whose revocation tree has
	// the root smtRoot (64 lowercase hex digits, as in the record). It
	// returns no dates if there is none. An error means the archive could not
	// be read.
	CRLDates(issuer, smtRoot string) ([]verifier.Date, error)
}

// PlatformKind is what a valid record did on one platform.
type PlatformKind struct {
	Redacted bool
	Platform string
	Kind     string
	// Username is the account: the one the list has for the platform, or
	// for KindWithdraw the one withdrawn. The rules' output is the
	// (platform, kind) pair; the server also reports the account.
	Username string
}

// RecordResult is the outcome of one record: valid with its kinds, or
// invalid with its reason code.
type RecordResult struct {
	Seq   uint64
	Valid bool
	// Kinds, if valid: one for every platform on which the record has a
	// kind, in ascending order of platform; at least one.
	Kinds  []PlatformKind
	Reason string // if invalid
	Detail string // why, for people; not part of the result
}

// Equal reports whether a and b are the same result, Detail included.
func (a RecordResult) Equal(b RecordResult) bool {
	if a.Seq != b.Seq || a.Valid != b.Valid || a.Reason != b.Reason || a.Detail != b.Detail || len(a.Kinds) != len(b.Kinds) {
		return false
	}
	for i := range a.Kinds {
		if a.Kinds[i] != b.Kinds[i] {
			return false
		}
	}
	return true
}

// Card is one card of the output: the date of its last card proof, its
// ordinal and its current list, in ascending order of platform. A card that
// withdrew everything has an empty list.
type Card struct {
	ScopedID      string
	LastCardProof verifier.Date
	// Ordinal is the place of the card's first valid record among the first
	// valid records of every card of the proof log, every scope counted
	// together, from 1 (spec/record-rules.md, "The ordinal").
	Ordinal  int
	Accounts []verifier.Account
}

// AccountCard is a card whose current account on the platform is the
// account.
type AccountCard struct {
	ScopedID      string
	LastCardProof verifier.Date
}

// Account is an account, (platform, username), and the cards whose current
// account on that platform it is.
type Account struct {
	Platform string
	Username string
	Cards    []AccountCard
}

// ScopeState is the state of one scope.
type ScopeState struct {
	ScopeString string
	Cards       []Card
	Accounts    []Account
}

// State is the output of the rules (spec/record-rules.md, "Output"). Every
// list is sorted by the byte values of its key; Records is in seq order.
type State struct {
	RedactedDeclarations int
	Records              []RecordResult
	Scopes               []ScopeState
}

type cardKey struct{ scope, scopedID string }

type accountKey struct{ scope, platform, username string }

type slotState struct {
	hidden       bool
	current      *string
	lastDeclared *string
	switchCount  int
}

// cardState holds exactly the items of the State table of
// spec/record-rules.md: the card's last card proof, and one slot per
// platform.
type cardState struct {
	slots         map[string]*slotState // one per platform of the table
	lastCardProof *verifier.Date
	// lastSeq is the seq of the card's last valid record, 0 before the
	// first. It is not an item of the State table: the card state file
	// writes it beside the state.
	lastSeq uint64
}

func (cs *cardState) clone() *cardState {
	c := &cardState{
		slots:         make(map[string]*slotState, len(cs.slots)),
		lastCardProof: cs.lastCardProof,
		lastSeq:       cs.lastSeq,
	}
	for p, s := range cs.slots {
		ns := *s
		c.slots[p] = &ns
	}
	return c
}

// Rules applies the rules to one record at a time, in seq order, and keeps
// the state they compute. Apply (a whole log file) is a loop over it, and
// the server uses it for each record it appends, so both run the same code.
//
// Rules does not check the file as a whole (well-formed lines, seq);
// ReadFile and ReadLine do.
type Rules struct {
	history   *Redactions
	proofLog  verifier.ProofLog
	platforms []verifier.Platform // the proof log's table, in ascending order of ID
	proofs    ProofVerifier
	crls      CRLArchive
	cards     map[cardKey]*cardState
	// ordinals has every card with a valid record: its ordinal, given by
	// its first valid record and never changed. It is not part of a card's
	// state: no check reads it.
	ordinals    map[cardKey]int
	accounts    map[accountKey]int // the number of cards whose current account it is
	used        map[string]bool    // challenges of earlier records, valid or invalid
	latestValid *verifier.Date
	results     []RecordResult
}

// NewRules returns the rules before any record, for a proof log whose platform
// table is that of r.
func NewRules(r verifier.ProofLog, proofs ProofVerifier, crls CRLArchive) *Rules {
	return &Rules{
		proofLog: r, platforms: verifier.Platforms(r), proofs: proofs, crls: crls,
		cards: map[cardKey]*cardState{}, ordinals: map[cardKey]int{}, accounts: map[accountKey]int{}, used: map[string]bool{},
	}
}

func (x *Rules) newCard() *cardState {
	cs := &cardState{slots: map[string]*slotState{}}
	for _, p := range x.platforms {
		cs.slots[p.ID] = &slotState{}
	}
	return cs
}

// Check returns the result r would have as the next record, without
// applying it: nothing changes.
func (x *Rules) Check(r *verifier.Record) (RecordResult, error) {
	res, _, err := x.check(r)
	return res, err
}

// CheckWithCard returns what Check returns and, for a valid record, the
// state its card would have after it: what Card would return once r is
// applied. For an invalid record the state is the zero CardState. Nothing
// changes.
func (x *Rules) CheckWithCard(r *verifier.Record) (RecordResult, CardState, error) {
	res, next, err := x.check(r)
	if err != nil || !res.Valid {
		return res, CardState{}, err
	}
	return res, cardStateOf(next), nil
}

// Apply applies r as the next record and returns its result. A valid record
// changes the state of its card, on every platform at once; an invalid one
// changes nothing but marks its challenge as used (check 2). On an error
// nothing changes.
func (x *Rules) Apply(r *verifier.Record) (RecordResult, error) {
	res, next, err := x.check(r)
	if err != nil {
		return res, err
	}
	if res.Valid {
		key := cardKey{r.ScopeString, r.ScopedID}
		if _, ok := x.ordinals[key]; !ok {
			x.ordinals[key] = len(x.ordinals) + 1
		}
		x.countAccounts(key, x.cards[key], -1)
		x.cards[key] = next
		x.countAccounts(key, next, +1)
		d := *next.lastCardProof
		if x.latestValid == nil || d > *x.latestValid {
			x.latestValid = &d
		}
	}
	x.used[r.Challenge] = true
	x.results = append(x.results, res)
	return res, nil
}

// countAccounts adds n to the count of every account that is current on a
// slot of cs.
func (x *Rules) countAccounts(key cardKey, cs *cardState, n int) {
	if cs == nil {
		return
	}
	for p, s := range cs.slots {
		if s.current == nil || s.hidden {
			continue
		}
		k := accountKey{key.scope, p, *s.current}
		x.accounts[k] += n
		if x.accounts[k] == 0 {
			delete(x.accounts, k)
		}
	}
}

// check runs the checks of "Per record" on r, in order; the first that
// fails gives the reason code. For a valid record it also returns the state
// its card has after it. It changes nothing.
func (x *Rules) check(r *verifier.Record) (RecordResult, *cardState, error) {
	res := RecordResult{Seq: r.Seq}
	d, err := r.Date()
	if err != nil {
		return res, nil, fmt.Errorf("seq %d: %w", r.Seq, err)
	}
	// The rules only ever see lists of the table, at most one account per
	// platform: anything else is a malformed line (spec/record.md), which
	// ReadLine rejects before the rules run.
	if err := verifier.CheckAccounts(x.proofLog, r.Accounts); err != nil {
		return res, nil, fmt.Errorf("seq %d: %w", r.Seq, err)
	}
	invalid := func(code, detail string) (RecordResult, *cardState, error) {
		res.Reason, res.Detail = code, detail
		return res, nil, nil
	}

	cs := x.cards[cardKey{r.ScopeString, r.ScopedID}]
	next := x.newCard()
	if cs != nil {
		next = cs.clone()
	}
	var history map[string]redactionLine
	if x.history != nil {
		history = x.history.byRecord[r.Seq]
	}
	entries := make(map[string]verifier.Account, len(r.Accounts))
	for _, a := range r.Accounts {
		entries[a.Platform] = a
	}
	for platform := range history {
		if _, ok := entries[platform]; !ok {
			return res, nil, errRedactions
		}
	}
	var kinds []PlatformKind
	blocked := ""
	for _, p := range x.platforms {
		a, listed := entries[p.ID]
		line := history[p.ID]
		hidden := a.HiddenCommitment != ""
		if line.inconsistentKind || hidden != (line.Action == "redact") {
			return res, nil, errRedactions
		}
		slot := next.slots[p.ID]
		kind, account, isBlocked := applyEntry(slot, listed, a, line.Kind)
		if isBlocked {
			kind = "blocked"
			if blocked == "" {
				blocked = p.ID
			}
		}
		if line.Kind != "" && kind != line.Kind {
			return res, nil, errRedactions
		}
		if kind != "" && !isBlocked {
			kinds = append(kinds, PlatformKind{Platform: p.ID, Kind: kind, Username: account, Redacted: hidden})
		}
	}
	// 1. The record verifies.
	if err := x.proofs.VerifyRecord(r); err != nil {
		var rej *verifier.Rejection
		if !errors.As(err, &rej) {
			return res, nil, fmt.Errorf("seq %d: %w", r.Seq, err)
		}
		return invalid(CodeProof, rej.Reason)
	}
	// 2. Its challenge appears in no earlier record.
	if x.used[r.Challenge] {
		return invalid(CodeChallengeReused, "")
	}
	// 3. Its root is recognized for its issuer and date.
	ok, err := rootRecognized(x.crls, r.Issuer, r.SMTRoot, d)
	if err != nil {
		return res, nil, fmt.Errorf("seq %d: %w", r.Seq, err)
	}
	if !ok {
		return invalid(CodeRoot, "")
	}
	// 4. Its date is no earlier than 4 days before the latest valid date,
	// and no earlier than its card's last card proof.
	if x.latestValid != nil && d < x.latestValid.AddDays(-DateOrderDays) {
		return invalid(CodeDateOrder, fmt.Sprintf("latest earlier valid date %s", x.latestValid))
	}
	if cs != nil && cs.lastCardProof != nil && d < *cs.lastCardProof {
		return invalid(CodeDateOrder, fmt.Sprintf("last card proof %s", cs.lastCardProof))
	}
	// 5. Apply the event rows only when all preceding checks passed.
	if blocked != "" {
		return invalid(CodeSwitchLimit, "platform "+blocked)
	}
	if len(kinds) == 0 {
		return invalid(CodeEmpty, "")
	}
	// Check 4 made d no earlier than last_card_proof.
	next.lastCardProof, next.lastSeq = &d, r.Seq
	res.Valid, res.Kinds = true, kinds
	return res, next, nil
}

// applyEntry applies a record's entry for one platform to the slot of its
// card on that platform (spec/record-rules.md, "Event rules"): listed says
// whether the list has an account u there. The first row of the table that
// applies gives the kind: first, refresh, switch, or blocked. No row reads a
// date. It returns the kind and its account, no kind, or blocked. When
// blocked, the slot is left in some state; the caller drops the whole copy.
func applyEntry(s *slotState, listed bool, entry verifier.Account, recorded string) (kind, account string, blocked bool) {
	if !listed {
		if s.current == nil {
			return "", "", false
		}
		old := *s.current
		s.current = nil
		return KindWithdraw, old, false
	}
	u := entry.Username
	hidden := entry.HiddenCommitment != ""
	if hidden {
		u = entry.HiddenCommitment
	}
	switch {
	case s.lastDeclared == nil:
		kind = KindFirst
	case hidden && s.hidden && recorded == KindRefresh:
		kind = KindRefresh
	case !hidden && !s.hidden && *s.lastDeclared == u:
		kind = KindRefresh
	case s.switchCount < MaxSwitches:
		kind = KindSwitch
		s.switchCount++
	default:
		return "", "", true
	}
	s.current, s.lastDeclared, s.hidden = &u, &u, hidden
	return kind, entry.Username, false
}

// Count returns the number of records applied.
func (x *Rules) Count() int { return len(x.results) }

// State returns the output of the rules for the records applied so far.
func (x *Rules) State() *State {
	scopes, redacted := x.output()
	return &State{Records: append([]RecordResult(nil), x.results...), Scopes: scopes, RedactedDeclarations: redacted}
}

// Slot is the state of a card's slot on one platform (spec/record-rules.md,
// "State"). A slot never used has every pointer nil and SwitchCount 0.
type Slot struct {
	CurrentCommitment, LastCommitment string
	Current                           *string
	LastDeclared                      *string
	// SwitchCount is the number of valid switches, 0 to MaxSwitches. It
	// never decreases.
	SwitchCount int
}

// CardState is the state of one card (spec/record-rules.md, "State"): the
// card's own item and one slot per platform of the table. A card with no
// valid record has LastCardProof nil and every slot never used.
type CardState struct {
	LastCardProof *verifier.Date
	// Slots has one entry for every platform of the proof log's table, keyed
	// by platform ID.
	Slots map[string]Slot
}

// Card returns the state of the card scopedID in the scope scopeString. The
// values are copies.
func (x *Rules) Card(scopeString, scopedID string) CardState {
	cs := x.cards[cardKey{scopeString, scopedID}]
	if cs == nil {
		cs = x.newCard()
	}
	return cardStateOf(cs)
}

// cardStateOf copies cs into a CardState.
func cardStateOf(cs *cardState) CardState {
	out := CardState{Slots: map[string]Slot{}}
	for p, s := range cs.slots {
		slot := Slot{SwitchCount: s.switchCount}
		if s.current != nil {
			u := *s.current
			if s.hidden {
				slot.CurrentCommitment = u
			} else {
				slot.Current = &u
			}
		}
		if s.lastDeclared != nil {
			u := *s.lastDeclared
			if s.hidden {
				slot.LastCommitment = u
			} else {
				slot.LastDeclared = &u
			}
		}
		out.Slots[p] = slot
	}
	if cs.lastCardProof != nil {
		d := *cs.lastCardProof
		out.LastCardProof = &d
	}
	return out
}

// CardRows returns every card with a valid record among the records
// applied, with its state and the seq of its last valid record, in the
// order of a card state file (spec/record-rules.md, "The card state file"):
// the rows a re-verifier compares with the file. The values are copies.
func (x *Rules) CardRows() []CardRow {
	var rows []CardRow
	for k, cs := range x.cards {
		if cs.lastCardProof == nil {
			continue
		}
		rows = append(rows, CardRow{ScopeString: k.scope, ScopedID: k.scopedID, LastSeq: cs.lastSeq, State: cardStateOf(cs)})
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].before(rows[j]) })
	return rows
}

// AccountCards returns the number of cards in the scope scopeString whose
// current account on platform is username: the cards the output lists
// under that account ("Output", accounts). The same username on another
// platform is another account.
func (x *Rules) AccountCards(scopeString, platform, username string) int {
	return x.accounts[accountKey{scopeString, platform, username}]
}

// Apply applies the rules to the records of a valid log file of proof log
// r, in order: Rules.Apply on each record.
func Apply(records []*verifier.Record, r verifier.ProofLog, proofs ProofVerifier, crls CRLArchive) (*State, error) {
	x, err := applyAll(records, r, proofs, crls)
	if err != nil {
		return nil, err
	}
	return x.State(), nil
}

// applyAll returns the rules after Rules.Apply on each record, in order.
func applyAll(records []*verifier.Record, r verifier.ProofLog, proofs ProofVerifier, crls CRLArchive) (*Rules, error) {
	x := NewRules(r, proofs, crls)
	for _, rec := range records {
		if _, err := x.Apply(rec); err != nil {
			return nil, err
		}
	}
	return x, nil
}

// rootRecognized is check 3 of a record: root is
// recognized for issuer and date d.
func rootRecognized(crls CRLArchive, issuer, root string, d verifier.Date) (bool, error) {
	dates, err := crls.CRLDates(issuer, root)
	if err != nil {
		return false, fmt.Errorf("CRL archive: %w", err)
	}
	for _, crl := range dates {
		if crl.AddDays(-RootBefore) <= d && d <= crl.AddDays(RootAfter) {
			return true, nil
		}
	}
	return false, nil
}

// output lists the state: scopes by scope string; cards by scoped_id, each
// with its current list in ascending order of platform; accounts by
// platform, then username, each with its cards by scoped_id. Every sort is
// by byte value. Cards with no valid record, accounts with no card and
// scopes with no card are not listed.
func (x *Rules) output() ([]ScopeState, int) {
	redacted := 0
	byScope := map[string]*ScopeState{}
	type acct struct{ platform, username string }
	accounts := map[string]map[acct][]AccountCard{}
	for k, cs := range x.cards {
		if cs.lastCardProof == nil {
			continue
		}
		s := byScope[k.scope]
		if s == nil {
			s = &ScopeState{ScopeString: k.scope}
			byScope[k.scope] = s
			accounts[k.scope] = map[acct][]AccountCard{}
		}
		card := Card{ScopedID: k.scopedID, LastCardProof: *cs.lastCardProof, Ordinal: x.ordinals[k], Accounts: []verifier.Account{}}
		for _, p := range x.platforms {
			if cur := cs.slots[p.ID].current; cur != nil {
				if cs.slots[p.ID].hidden {
					redacted++
					card.Accounts = append(card.Accounts, verifier.Account{Platform: p.ID, HiddenCommitment: *cur})
					continue
				}
				card.Accounts = append(card.Accounts, verifier.Account{Platform: p.ID, Username: *cur})
				a := acct{p.ID, *cur}
				accounts[k.scope][a] = append(accounts[k.scope][a], AccountCard{k.scopedID, *cs.lastCardProof})
			}
		}
		s.Cards = append(s.Cards, card)
	}
	var out []ScopeState
	for _, s := range byScope {
		sort.Slice(s.Cards, func(i, j int) bool { return s.Cards[i].ScopedID < s.Cards[j].ScopedID })
		for a, list := range accounts[s.ScopeString] {
			sort.Slice(list, func(i, j int) bool { return list[i].ScopedID < list[j].ScopedID })
			s.Accounts = append(s.Accounts, Account{a.platform, a.username, list})
		}
		sort.Slice(s.Accounts, func(i, j int) bool {
			a, b := s.Accounts[i], s.Accounts[j]
			if a.Platform != b.Platform {
				return a.Platform < b.Platform
			}
			return a.Username < b.Username
		})
		out = append(out, *s)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ScopeString < out[j].ScopeString })
	return out, redacted
}

// Report is the result of re-verifying a log file.
type Report struct {
	PendingRedactions int
	Broken            *Broken // nil if the file is valid
	Fingerprint       string  // the proof log fingerprint of a valid file
	Records           int     // the number of records of a valid file
	State             *State  // the rules applied to a valid file
	// Cards is every card with a valid record in a valid file, as
	// Rules.CardRows returns them.
	Cards []CardRow
}

// Check reads a log file of proof log r and, if it is valid, applies the
// rules to it.
func Check(data []byte, r verifier.ProofLog, proofs ProofVerifier, crls CRLArchive) (*Report, error) {
	return CheckRedactions(data, r, proofs, crls, nil)
}

func CheckRedactions(data []byte, r verifier.ProofLog, proofs ProofVerifier, crls CRLArchive, history *Redactions) (*Report, error) {
	records, fingerprint, broken := ReadFile(data, r)
	if broken != nil {
		return &Report{Broken: broken}, nil
	}
	x := NewRules(r, proofs, crls)
	x.history = history
	for _, rec := range records {
		if _, err := x.Apply(rec); err != nil {
			if errors.Is(err, errRedactions) {
				return &Report{Broken: &Broken{Line: int(rec.Seq), Code: CodeRedactions, Err: err}}, nil
			}
			return nil, err
		}
	}
	return &Report{Fingerprint: fingerprint, Records: len(records), State: x.State(), Cards: x.CardRows()}, nil
}
