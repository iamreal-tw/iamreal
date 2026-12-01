package verifier

// Ballots (spec/ballot.md) and their vote scopes (spec/scope.md, "Vote
// scopes"). A ballot is made with the circuits and verification keys of a
// card proof; only its second message, the ballot code, differs.

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
)

// BallotVersion is the version tag of spec/ballot.md.
const BallotVersion = "iamreal-ballot-v1"

// MaxFaceLength is the longest face ID.
const MaxFaceLength = 32

// The first and the last month with a vote scope string.
const (
	firstVoteYear, firstVoteMonth = 2026, 12
	lastVoteYear, lastVoteMonth   = 2049, 12
)

// VoteScope is the vote scope of one month in the production ballot logs or
// in the test ones.
type VoteScope struct {
	BallotLog   ProofLog // whose names apply: Production is "iamreal", Test "iamreal-test"
	Year        int
	MonthNumber int    // 1 to 12
	String      string // the 31-byte vote scope string
}

// Month writes the month of the vote scope as YYYY-MM.
func (vs VoteScope) Month() string { return fmt.Sprintf("%04d-%02d", vs.Year, vs.MonthNumber) }

// Contains reports whether date d is in the month of the vote scope.
func (vs VoteScope) Contains(d Date) bool {
	y, m, _ := d.YMD()
	return y == vs.Year && m == vs.MonthNumber
}

func voteScopeName(r ProofLog) (string, error) {
	switch r {
	case Production:
		return "iamreal", nil
	case Test:
		return "iamreal-test", nil
	}
	return "", fmt.Errorf("unknown ballot log %v", r)
}

// NewVoteScope returns the vote scope of month year-month in ballot logs r:
// a month from 2026-12 to 2049-12.
func NewVoteScope(r ProofLog, year, month int) (VoteScope, error) {
	name, err := voteScopeName(r)
	if err != nil {
		return VoteScope{}, err
	}
	if month < 1 || month > 12 {
		return VoteScope{}, fmt.Errorf("month %d", month)
	}
	ym := year*12 + month
	if ym < firstVoteYear*12+firstVoteMonth || ym > lastVoteYear*12+lastVoteMonth {
		return VoteScope{}, fmt.Errorf("%04d-%02d is not a month from 2026-12 to 2049-12", year, month)
	}
	s := fmt.Sprintf("%s:faces-%04d-%02d:0", name, year, month)
	s += strings.Repeat("_", ScopeStringLength-len(s))
	return VoteScope{BallotLog: r, Year: year, MonthNumber: month, String: s}, nil
}

// ParseVoteScope checks that s is the vote scope string of a month in ballot
// logs r, in its one spelling.
func ParseVoteScope(r ProofLog, s string) (VoteScope, error) {
	name, err := voteScopeName(r)
	if err != nil {
		return VoteScope{}, err
	}
	prefix := name + ":faces-"
	rest, ok := strings.CutPrefix(s, prefix)
	if !ok || len(rest) < 7 {
		return VoteScope{}, fmt.Errorf("%q is not a vote scope string of the %s ballot logs", s, r)
	}
	vs, err := ParseVoteMonth(r, rest[:7])
	if err != nil {
		return VoteScope{}, fmt.Errorf("%q: %w", s, err)
	}
	if vs.String != s {
		return VoteScope{}, fmt.Errorf("%q is not the vote scope string of %s", s, vs.Month())
	}
	return vs, nil
}

// ParseVoteMonth returns the vote scope of month ym, written YYYY-MM, in
// ballot logs r.
func ParseVoteMonth(r ProofLog, ym string) (VoteScope, error) {
	if len(ym) != 7 || ym[4] != '-' || !digits(ym[:4]) || !digits(ym[5:]) {
		return VoteScope{}, fmt.Errorf("month %q: not YYYY-MM", ym)
	}
	return NewVoteScope(r, atoi(ym[:4]), atoi(ym[5:]))
}

// ValidFace reports whether s is a face ID: 1 to 32 characters of a-z, 0-9
// and "-".
func ValidFace(s string) bool {
	return usernameOf(s, MaxFaceLength, func(c byte) bool { return c == '-' })
}

// BallotPreimage returns the bytes hashed into the ballot code: the version
// tag, the vote scope string, the face ID and the challenge, separated by LF,
// without a trailing LF. The arguments are taken as they are; a ballot's
// values are checked when its line is.
func BallotPreimage(scopeString, face, challenge string) []byte {
	return []byte(strings.Join([]string{BallotVersion, scopeString, face, challenge}, "\n"))
}

// BallotCode returns the 31-byte ballot code: "V" followed by the first 30
// characters of the base32 of SHA-256 of the preimage.
func BallotCode(scopeString, face, challenge string) string {
	sum := sha256.Sum256(BallotPreimage(scopeString, face, challenge))
	return "V" + EncodeBase32(sum[:])[:30]
}

// BallotCodePacked returns the ballot code packed as the public input the
// circuit names declaration_code_packed.
func BallotCodePacked(code string) Field { return pack31([]byte(code)) }

// Ballot is one ballot of a ballot log (spec/ballot.md, "Fields"), its values
// written exactly as in its line.
type Ballot struct {
	ScopeString string
	ScopedID    string
	Face        string
	Challenge   string
	Issuer      string
	SMTRoot     string
	Circuit     string
	Proof       string
}

// ballotKeys are the keys of a ballot's line, in the order of the template.
var ballotKeys = []string{"scope_string", "scoped_id", "face", "challenge", "issuer", "smt_root", "circuit", "proof"}

func (b *Ballot) values() []*string {
	return []*string{&b.ScopeString, &b.ScopedID, &b.Face, &b.Challenge, &b.Issuer, &b.SMTRoot, &b.Circuit, &b.Proof}
}

// Line writes the ballot from the template, followed by LF. It does not
// check the values.
func (b *Ballot) Line() []byte {
	var buf bytes.Buffer
	buf.Grow(400 + len(b.Proof))
	for i, v := range b.values() {
		if i == 0 {
			buf.WriteString(`{"`)
		} else {
			buf.WriteString(`,"`)
		}
		buf.WriteString(ballotKeys[i])
		buf.WriteString(`":"`)
		buf.WriteString(*v)
		buf.WriteByte('"')
	}
	buf.WriteString("}\n")
	return buf.Bytes()
}

// Date returns the date of the ballot: the date in its challenge.
func (b *Ballot) Date() (Date, error) { return ParseChallenge(b.Challenge) }

// ProofBytes decodes the proof, which must be the one base64 spelling of
// exactly ProofLength bytes.
func (b *Ballot) ProofBytes() ([]byte, error) { return decodeProof(b.Proof) }

// Code returns the ballot code of the ballot.
func (b *Ballot) Code() string { return BallotCode(b.ScopeString, b.Face, b.Challenge) }

// CheckValues checks every value against its format (spec/ballot.md,
// "Fields") in the ballot log of vote scope vs.
func (b *Ballot) CheckValues(vs VoteScope) error {
	if b.ScopeString != vs.String {
		return fmt.Errorf("scope_string: not %s, the vote scope string of this ballot log", vs.String)
	}
	if _, err := ParseScopedID(b.ScopedID); err != nil {
		return err
	}
	if !ValidFace(b.Face) {
		return errors.New("face: not 1 to 32 characters of a-z, 0-9, -")
	}
	if _, err := ParseChallenge(b.Challenge); err != nil {
		return err
	}
	if !knownIssuerName(b.Issuer) {
		return errors.New("issuer: not G2 or G3")
	}
	if _, err := ParseFieldHex(b.SMTRoot); err != nil {
		return fmt.Errorf("smt_root: %w", err)
	}
	if !isLowerHex(b.Circuit, 64) {
		return errors.New("circuit: not 64 lowercase hex digits")
	}
	if _, err := decodeProof(b.Proof); err != nil {
		return err
	}
	return nil
}

// ParseBallotLine checks one line of the ballot log of vote scope vs
// (spec/ballot.md, "The line"): line is its bytes up to and including its
// LF. It parses the line, checks every value, writes the line again from the
// template and compares bytes. An error means the line is malformed.
func ParseBallotLine(line []byte, vs VoteScope) (*Ballot, error) {
	if len(line) == 0 || line[len(line)-1] != '\n' {
		return nil, errors.New("line does not end with LF")
	}
	if bytes.IndexByte(line, '\n') != len(line)-1 {
		return nil, errors.New("LF inside the line")
	}
	members, err := parseRecordObject(line[:len(line)-1])
	if err != nil {
		return nil, err
	}
	b := &Ballot{}
	fields := map[string]*string{}
	for i, v := range b.values() {
		fields[ballotKeys[i]] = v
	}
	seen := map[string]bool{}
	for _, m := range members {
		if seen[m.key] {
			continue // a duplicate key; the byte comparison rejects the line
		}
		seen[m.key] = true
		p, ok := fields[m.key]
		if !ok {
			return nil, fmt.Errorf("unknown key %q", m.key)
		}
		if !m.value.isString {
			return nil, fmt.Errorf("%s: not a string", m.key)
		}
		*p = m.value.text
	}
	if len(seen) != len(ballotKeys) {
		return nil, errors.New("missing key")
	}
	if err := b.CheckValues(vs); err != nil {
		return nil, err
	}
	if !bytes.Equal(b.Line(), line) {
		return nil, errors.New("not written exactly as the template")
	}
	return b, nil
}
