package prooflog

// The ballot log of one vote scope (spec/ballot.md): checking its file,
// verifying each ballot, counting, the published files and the result
// file. Nothing here reads or writes a proof log; the checks share only the
// rule that recognizes a root.

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"sort"
	"strconv"

	"github.com/iamreal-tw/iamreal/verifier"
)

// CodeMonth is the code of a ballot whose date is not in the month of its
// vote scope (spec/ballot.md). A broken ballot log has CodeLine or CodeOrder
// (its scoped_id is less than the one of the line before); an invalid
// ballot CodeProof, CodeRoot or CodeMonth.
const CodeMonth = "month"

// BallotVerifier is check 1 of a ballot: whether its proof verifies
// (spec/ballot.md, "Verifying a ballot"). *verifier.Verifier is one.
//
// VerifyBallot returns nil if the proof verifies and a *verifier.Rejection
// if it does not. Any other error means the check could not be made.
type BallotVerifier interface {
	VerifyBallot(b *verifier.Ballot) error
}

// BallotResult is the result of one ballot: valid, or invalid with its
// reason code.
type BallotResult struct {
	Valid  bool
	Reason string // CodeProof, CodeRoot or CodeMonth, for an invalid ballot
	Detail string // what was wrong, for people; not part of the result
}

// CheckBallot runs the checks of "Verifying a ballot" on a ballot whose line
// is well formed in the ballot log of vote scope vs, in order; the first
// that fails gives the reason code. The checks read no other ballot. An
// error means a check could not be made.
func CheckBallot(b *verifier.Ballot, vs verifier.VoteScope, proofs BallotVerifier, crls CRLArchive) (BallotResult, error) {
	d, err := b.Date()
	if err != nil {
		return BallotResult{}, err
	}
	// 1. The ballot's proof verifies.
	if err := proofs.VerifyBallot(b); err != nil {
		var rej *verifier.Rejection
		if !errors.As(err, &rej) {
			return BallotResult{}, err
		}
		return BallotResult{Reason: CodeProof, Detail: rej.Reason}, nil
	}
	// 2. Its root is recognized for its issuer and date, as a record's.
	ok, err := rootRecognized(crls, b.Issuer, b.SMTRoot, d)
	if err != nil {
		return BallotResult{}, err
	}
	if !ok {
		return BallotResult{Reason: CodeRoot}, nil
	}
	// 3. Its date is in the month of its vote scope.
	if !vs.Contains(d) {
		return BallotResult{Reason: CodeMonth, Detail: fmt.Sprintf("dated %s, not in %s", d, vs.Month())}, nil
	}
	return BallotResult{Valid: true}, nil
}

// ReadBallotLog checks the file of the ballot log of vote scope vs line by
// line, in order (spec/ballot.md, "The ballot log"): each line is well
// formed (CodeLine), and its scoped_id is not less than the one of the line
// before (CodeOrder). The first failure ends the check. For a valid file it
// returns the ballots, in the order of the file.
func ReadBallotLog(data []byte, vs verifier.VoteScope) ([]*verifier.Ballot, *Broken) {
	var ballots []*verifier.Ballot
	for i, n := 0, 1; i < len(data); n++ {
		end := len(data)
		if j := bytes.IndexByte(data[i:], '\n'); j >= 0 {
			end = i + j + 1
		}
		b, err := verifier.ParseBallotLine(data[i:end], vs)
		if err != nil {
			return nil, &Broken{Line: n, Code: CodeLine, Err: err}
		}
		if len(ballots) > 0 && b.ScopedID < ballots[len(ballots)-1].ScopedID {
			return nil, &Broken{Line: n, Code: CodeOrder, Err: fmt.Errorf("scoped_id %s after %s", b.ScopedID, ballots[len(ballots)-1].ScopedID)}
		}
		ballots = append(ballots, b)
		i = end
	}
	return ballots, nil
}

// SortBallots returns the ballots of a vote scope in the order of their
// ballot log, given in the order the server received them: ascending
// scoped_id by byte value, and the ballots of one scoped_id in the order
// received.
func SortBallots(received []*verifier.Ballot) []*verifier.Ballot {
	out := append([]*verifier.Ballot(nil), received...)
	sort.SliceStable(out, func(i, j int) bool { return out[i].ScopedID < out[j].ScopedID })
	return out
}

// FaceVotes is the votes of one face.
type FaceVotes struct {
	Face  string
	Votes uint64
}

// BallotCount is the count of a ballot log (spec/ballot.md, "Counting").
type BallotCount struct {
	// Cards is the number of scoped_ids with a valid ballot.
	Cards uint64
	// Faces is every face with at least one vote, in ascending order of
	// face ID by byte value.
	Faces []FaceVotes
}

// CountBallots counts the ballots of a valid ballot log, in the order of the
// file, with the result of each: each scoped_id counts once, for the face of
// its last valid ballot.
func CountBallots(ballots []*verifier.Ballot, results []BallotResult) BallotCount {
	last := map[string]string{} // scoped_id -> the face of its last valid ballot so far
	for i, b := range ballots {
		if results[i].Valid {
			last[b.ScopedID] = b.Face
		}
	}
	votes := map[string]uint64{}
	for _, face := range last {
		votes[face]++
	}
	c := BallotCount{Cards: uint64(len(last))}
	for face, n := range votes {
		c.Faces = append(c.Faces, FaceVotes{face, n})
	}
	sort.Slice(c.Faces, func(i, j int) bool { return c.Faces[i].Face < c.Faces[j].Face })
	return c
}

// BallotLogFiles returns the files of the published ballot log of ballots,
// in the order of the file: cut every LinesPerFile lines, each named by the
// number of ballots before it (spec/ballot.md, "The published ballot log").
// A ballot log with no ballots has no file.
func BallotLogFiles(ballots []*verifier.Ballot) []File {
	var out []File
	for before := 0; before < len(ballots); before += LinesPerFile {
		var data []byte
		for _, b := range ballots[before:min(before+LinesPerFile, len(ballots))] {
			data = append(data, b.Line()...)
		}
		out = append(out, File{ProofLogFileName(uint64(before)), data})
	}
	return out
}

// BallotResultFileName is the name of the result file in the directory of
// a published ballot log.
const BallotResultFileName = "result.json"

// BallotResultFile writes the result file of the ballot log of vote scope vs
// (spec/ballot.md, "The result file"): the number of its ballots, its count
// and its published files.
func BallotResultFile(vs verifier.VoteScope, ballots int, count BallotCount, files []File) []byte {
	var b bytes.Buffer
	b.WriteString(`{"scope_string":"` + vs.String + `","ballots":` + strconv.Itoa(ballots))
	b.WriteString(`,"cards":` + strconv.FormatUint(count.Cards, 10) + `,"faces":[`)
	for i, f := range count.Faces {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(`{"face":"` + f.Face + `","votes":` + strconv.FormatUint(f.Votes, 10) + `}`)
	}
	b.WriteString(`],"files":[`)
	for i, f := range files {
		if i > 0 {
			b.WriteByte(',')
		}
		sum := sha256.Sum256(f.Data)
		b.WriteString(`{"name":"` + f.Name + `","sha256":"` + hex.EncodeToString(sum[:]) + `"}`)
	}
	b.WriteString("]}\n")
	return b.Bytes()
}

// BallotReport is the result of counting a ballot log file again.
type BallotReport struct {
	Broken  *Broken // nil if the file is valid; nothing below is then set
	Ballots []*verifier.Ballot
	Results []BallotResult // one per ballot, in the order of the file
	Count   BallotCount
	// Files are the files of the published ballot log, cut from the
	// ballots (BallotLogFiles).
	Files []File
	// ResultFile is the result file written from the count and Files.
	ResultFile []byte
}

// CheckBallotLog reads the file of the ballot log of vote scope vs and, if
// it is valid, verifies every ballot, counts and writes the result file.
func CheckBallotLog(data []byte, vs verifier.VoteScope, proofs BallotVerifier, crls CRLArchive) (*BallotReport, error) {
	ballots, broken := ReadBallotLog(data, vs)
	if broken != nil {
		return &BallotReport{Broken: broken}, nil
	}
	rep := &BallotReport{Ballots: ballots, Results: make([]BallotResult, len(ballots))}
	for i, b := range ballots {
		res, err := CheckBallot(b, vs, proofs, crls)
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", i+1, err)
		}
		rep.Results[i] = res
	}
	rep.Count = CountBallots(ballots, rep.Results)
	rep.Files = BallotLogFiles(ballots)
	rep.ResultFile = BallotResultFile(vs, len(ballots), rep.Count, rep.Files)
	return rep, nil
}
