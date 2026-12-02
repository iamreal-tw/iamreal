package verifier

// Likes (spec/like.md) and their like scopes (spec/scope.md, "Like
// scopes"). A like is made with the circuits and verification keys of a
// card proof; only its two messages, the like scope string and the like
// code, differ.

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"strings"
)

// LikeVersion is the version tag of spec/like.md.
const LikeVersion = "iamreal-like-v1"

// MaxFaceLength is the longest face ID (spec/scope.md, "Face ID").
const MaxFaceLength = 11

// ValidFace reports whether s is a face ID: 1 to 11 characters of a-z, 0-9
// and "-", the first and the last a-z or 0-9.
func ValidFace(s string) bool {
	return usernameOf(s, MaxFaceLength, func(c byte) bool { return c == '-' }) &&
		s[0] != '-' && s[len(s)-1] != '-'
}

// LikeScope is the like scope of one card face in the production like logs
// or in the test ones.
type LikeScope struct {
	LikeLog ProofLog // whose names apply: Production is "iamreal", Test "iamreal-test"
	Face    string
	String  string // the 31-byte like scope string
}

func likeScopeName(r ProofLog) (string, error) {
	switch r {
	case Production:
		return "iamreal", nil
	case Test:
		return "iamreal-test", nil
	}
	return "", fmt.Errorf("unknown like log %v", r)
}

// NewLikeScope returns the like scope of face in like logs r.
func NewLikeScope(r ProofLog, face string) (LikeScope, error) {
	name, err := likeScopeName(r)
	if err != nil {
		return LikeScope{}, err
	}
	if !ValidFace(face) {
		return LikeScope{}, fmt.Errorf("%q is not a face ID: 1 to %d characters of a-z, 0-9, -, the first and the last a-z or 0-9", face, MaxFaceLength)
	}
	s := name + ":like-" + face + ":0"
	s += strings.Repeat("_", ScopeStringLength-len(s))
	return LikeScope{LikeLog: r, Face: face, String: s}, nil
}

// ParseLikeScope checks that s is the like scope string of a face in like
// logs r, in its one spelling.
func ParseLikeScope(r ProofLog, s string) (LikeScope, error) {
	name, err := likeScopeName(r)
	if err != nil {
		return LikeScope{}, err
	}
	rest, ok := strings.CutPrefix(s, name+":like-")
	i := strings.IndexByte(rest, ':')
	if !ok || i < 0 {
		return LikeScope{}, fmt.Errorf("%q is not a like scope string of the %s like logs", s, r)
	}
	ls, err := NewLikeScope(r, rest[:i])
	if err != nil {
		return LikeScope{}, fmt.Errorf("%q: %w", s, err)
	}
	if ls.String != s {
		return LikeScope{}, fmt.Errorf("%q is not the like scope string of %s", s, ls.Face)
	}
	return ls, nil
}

// LikePreimage returns the bytes hashed into the like code: the version
// tag, the like scope string and the challenge, separated by LF, without a
// trailing LF. The arguments are taken as they are; a like's values are
// checked when its line is.
func LikePreimage(scopeString, challenge string) []byte {
	return []byte(LikeVersion + "\n" + scopeString + "\n" + challenge)
}

// LikeCode returns the 31-byte like code: "L" followed by the first 30
// characters of the base32 of SHA-256 of the preimage.
func LikeCode(scopeString, challenge string) string {
	sum := sha256.Sum256(LikePreimage(scopeString, challenge))
	return "L" + EncodeBase32(sum[:])[:30]
}

// LikeCodePacked returns the like code packed as the public input the
// circuit names declaration_code_packed.
func LikeCodePacked(code string) Field { return pack31([]byte(code)) }

// Like is one like of a like log (spec/like.md, "Fields"), its values
// written exactly as in its line.
type Like struct {
	ScopeString string
	ScopedID    string
	Challenge   string
	Issuer      string
	SMTRoot     string
	Circuit     string
	Proof       string
}

// likeKeys are the keys of a like's line, in the order of the template.
var likeKeys = []string{"scope_string", "scoped_id", "challenge", "issuer", "smt_root", "circuit", "proof"}

func (l *Like) values() []*string {
	return []*string{&l.ScopeString, &l.ScopedID, &l.Challenge, &l.Issuer, &l.SMTRoot, &l.Circuit, &l.Proof}
}

// Line writes the like from the template, followed by LF. It does not
// check the values.
func (l *Like) Line() []byte {
	var buf bytes.Buffer
	buf.Grow(400 + len(l.Proof))
	for i, v := range l.values() {
		if i == 0 {
			buf.WriteString(`{"`)
		} else {
			buf.WriteString(`,"`)
		}
		buf.WriteString(likeKeys[i])
		buf.WriteString(`":"`)
		buf.WriteString(*v)
		buf.WriteByte('"')
	}
	buf.WriteString("}\n")
	return buf.Bytes()
}

// Date returns the date of the like: the date in its challenge.
func (l *Like) Date() (Date, error) { return ParseChallenge(l.Challenge) }

// ProofBytes decodes the proof, which must be the one base64 spelling of
// exactly ProofLength bytes.
func (l *Like) ProofBytes() ([]byte, error) { return decodeProof(l.Proof) }

// Code returns the like code of the like.
func (l *Like) Code() string { return LikeCode(l.ScopeString, l.Challenge) }

// CheckValues checks every value against its format (spec/like.md,
// "Fields") in the like log of like scope ls.
func (l *Like) CheckValues(ls LikeScope) error {
	if l.ScopeString != ls.String {
		return fmt.Errorf("scope_string: not %s, the like scope string of this like log", ls.String)
	}
	if _, err := ParseScopedID(l.ScopedID); err != nil {
		return err
	}
	if _, err := ParseChallenge(l.Challenge); err != nil {
		return err
	}
	if !knownIssuerName(l.Issuer) {
		return errors.New("issuer: not G2 or G3")
	}
	if _, err := ParseFieldHex(l.SMTRoot); err != nil {
		return fmt.Errorf("smt_root: %w", err)
	}
	if !isLowerHex(l.Circuit, 64) {
		return errors.New("circuit: not 64 lowercase hex digits")
	}
	if _, err := decodeProof(l.Proof); err != nil {
		return err
	}
	return nil
}

// ParseLikeLine checks one line of the like log of like scope ls
// (spec/like.md, "The line"): line is its bytes up to and including its LF.
// It parses the line, checks every value, writes the line again from the
// template and compares bytes. An error means the line is malformed.
func ParseLikeLine(line []byte, ls LikeScope) (*Like, error) {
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
	l := &Like{}
	fields := map[string]*string{}
	for i, v := range l.values() {
		fields[likeKeys[i]] = v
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
	if len(seen) != len(likeKeys) {
		return nil, errors.New("missing key")
	}
	if err := l.CheckValues(ls); err != nil {
		return nil, err
	}
	if !bytes.Equal(l.Line(), line) {
		return nil, errors.New("not written exactly as the template")
	}
	return l, nil
}
