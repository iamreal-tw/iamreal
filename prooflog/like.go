package prooflog

// The like log of one like scope (spec/like.md): checking its file and its
// published directory, verifying each like, counting the two numbers, the
// published files and the like counts file. Nothing here reads or writes a
// proof log; the checks share only the rule that recognizes a root.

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

// RecentDays is how many dates, ending with the date of the count, the
// recent cards cover (spec/like.md, "Counting").
const RecentDays = 30

// CodeDirectory is the code of a published like log directory that breaks
// the rules of its files (spec/like.md, "The published like logs"). A
// broken like log file has CodeLine or CodeOrder (its scoped_id is less
// than the one of the line before); an invalid like CodeProof or CodeRoot.
const CodeDirectory = "directory"

// LikeCountsFileName is the name of the like counts file, beside the
// directories of the published like logs.
const LikeCountsFileName = "likes.json"

// LikeVerifier is check 1 of a like: whether its proof verifies
// (spec/like.md, "Verifying a like"). *verifier.Verifier is one.
//
// VerifyLike returns nil if the proof verifies and a *verifier.Rejection if
// it does not. Any other error means the check could not be made.
type LikeVerifier interface {
	VerifyLike(l *verifier.Like) error
}

// LikeResult is the result of one like: valid, or invalid with its reason
// code.
type LikeResult struct {
	Valid  bool
	Reason string // CodeProof or CodeRoot, for an invalid like
	Detail string // what was wrong, for people; not part of the result
}

// CheckLike runs the checks of "Verifying a like" on a like whose line is
// well formed, in order; the first that fails gives the reason code. The
// checks read no other like, no list of card faces and not the date of
// today. An error means a check could not be made.
func CheckLike(l *verifier.Like, proofs LikeVerifier, crls CRLArchive) (LikeResult, error) {
	d, err := l.Date()
	if err != nil {
		return LikeResult{}, err
	}
	// 1. The like's proof verifies.
	if err := proofs.VerifyLike(l); err != nil {
		var rej *verifier.Rejection
		if !errors.As(err, &rej) {
			return LikeResult{}, err
		}
		return LikeResult{Reason: CodeProof, Detail: rej.Reason}, nil
	}
	// 2. Its root is recognized for its issuer and date, as a record's.
	ok, err := rootRecognized(crls, l.Issuer, l.SMTRoot, d)
	if err != nil {
		return LikeResult{}, err
	}
	if !ok {
		return LikeResult{Reason: CodeRoot}, nil
	}
	return LikeResult{Valid: true}, nil
}

// ReadLikeLog checks the file of the like log of like scope ls line by
// line, in order (spec/like.md, "The like log"): each line is well formed
// (CodeLine), and its scoped_id is not less than the one of the line before
// (CodeOrder). The first failure ends the check. For a valid file it
// returns the likes, in the order of the file.
func ReadLikeLog(data []byte, ls verifier.LikeScope) ([]*verifier.Like, *Broken) {
	var likes []*verifier.Like
	for i, n := 0, 1; i < len(data); n++ {
		end := len(data)
		if j := bytes.IndexByte(data[i:], '\n'); j >= 0 {
			end = i + j + 1
		}
		l, err := verifier.ParseLikeLine(data[i:end], ls)
		if err != nil {
			return nil, &Broken{Line: n, Code: CodeLine, Err: err}
		}
		if len(likes) > 0 && l.ScopedID < likes[len(likes)-1].ScopedID {
			return nil, &Broken{Line: n, Code: CodeOrder, Err: fmt.Errorf("scoped_id %s after %s", l.ScopedID, likes[len(likes)-1].ScopedID)}
		}
		likes = append(likes, l)
		i = end
	}
	return likes, nil
}

// SortLikes returns the likes of a like scope in the order of their like
// log, given in the order the server received them: ascending scoped_id by
// byte value, and the likes of one scoped_id in the order received.
func SortLikes(received []*verifier.Like) []*verifier.Like {
	out := append([]*verifier.Like(nil), received...)
	sort.SliceStable(out, func(i, j int) bool { return out[i].ScopedID < out[j].ScopedID })
	return out
}

// LikeCount is the two numbers of a like log on a date (spec/like.md,
// "Counting").
type LikeCount struct {
	Cards  uint64 // scoped_ids with a valid like
	Recent uint64 // scoped_ids with a valid like dated D − 29 or later
}

// CountLikes counts the likes of a valid like log on date d, given the
// result of each like: each scoped_id counts once in each number, however
// many likes it has. A like dated after d counts as recent.
func CountLikes(likes []*verifier.Like, results []LikeResult, d verifier.Date) LikeCount {
	from := d.AddDays(-(RecentDays - 1))
	cards, recent := map[string]bool{}, map[string]bool{}
	for i, l := range likes {
		if !results[i].Valid {
			continue
		}
		cards[l.ScopedID] = true
		if date, err := l.Date(); err == nil && date >= from {
			recent[l.ScopedID] = true
		}
	}
	return LikeCount{Cards: uint64(len(cards)), Recent: uint64(len(recent))}
}

// LikeLogFiles returns the files of the published like log of likes, in the
// order of the file: cut every LinesPerFile lines, each named by the number
// of likes before it (spec/like.md, "The published like logs"). A like log
// with no likes has no file.
func LikeLogFiles(likes []*verifier.Like) []File {
	var out []File
	for before := 0; before < len(likes); before += LinesPerFile {
		var data []byte
		for _, l := range likes[before:min(before+LinesPerFile, len(likes))] {
			data = append(data, l.Line()...)
		}
		out = append(out, File{ProofLogFileName(uint64(before)), data})
	}
	return out
}

// JoinLikeLogFiles checks the .jsonl files of the directory of one
// published like log, given by name in any order, and returns the like log:
// the files concatenated in name order (spec/like.md, "The published like
// logs"). The files must be named by the number of likes before them, from
// 0 in steps of LinesPerFile with none missing; each holds exactly
// LinesPerFile lines but the last, which holds 1 to LinesPerFile. Lines
// are counted by LF, plus one for bytes after the last LF; every file but
// the last ends with LF, so no line is cut between two files. A directory
// that breaks this, or that has no file, is broken with CodeDirectory, at
// the first line of the file that breaks it, or at line 0 when no line
// says where.
func JoinLikeLogFiles(files []File) ([]byte, *Broken) {
	broken := func(line uint64, format string, args ...any) ([]byte, *Broken) {
		return nil, &Broken{Line: int(line), Code: CodeDirectory, Err: fmt.Errorf(format, args...)}
	}
	if len(files) == 0 {
		return broken(0, "no file: a like log with no likes has no directory")
	}
	sorted := append([]File(nil), files...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Name < sorted[j].Name })
	var data []byte
	for i, f := range sorted {
		before := uint64(i) * LinesPerFile
		if f.Name != ProofLogFileName(before) {
			return broken(before+1, "%s is not named by the number of likes before it, %s", f.Name, ProofLogFileName(before))
		}
		lines := bytes.Count(f.Data, []byte("\n"))
		if len(f.Data) > 0 && f.Data[len(f.Data)-1] != '\n' {
			lines++
		}
		switch last := i == len(sorted)-1; {
		case lines == 0:
			return broken(before+1, "%s is empty", f.Name)
		case !last && lines != LinesPerFile:
			return broken(before+1, "%s has %d lines, not %d", f.Name, lines, LinesPerFile)
		case !last && f.Data[len(f.Data)-1] != '\n':
			return broken(before+1, "%s ends inside a line", f.Name)
		case last && lines > LinesPerFile:
			return broken(before+1, "%s has %d lines, more than %d", f.Name, lines, LinesPerFile)
		}
		data = append(data, f.Data...)
	}
	return data, nil
}

// FaceCount is what the like counts file says of one like log.
type FaceCount struct {
	Scope verifier.LikeScope
	Likes int // lines of the like log, valid and invalid
	Count LikeCount
	Files []File // the files of its directory, in name order
}

// LikeCountsEntry writes the FACE of the like counts file for f
// (spec/like.md, "The like counts file").
func LikeCountsEntry(f FaceCount) []byte {
	var b bytes.Buffer
	b.WriteString(`{"scope_string":"` + f.Scope.String + `","likes":` + strconv.Itoa(f.Likes))
	b.WriteString(`,"cards":` + strconv.FormatUint(f.Count.Cards, 10))
	b.WriteString(`,"recent":` + strconv.FormatUint(f.Count.Recent, 10) + `,"files":[`)
	for i, file := range f.Files {
		if i > 0 {
			b.WriteByte(',')
		}
		sum := sha256.Sum256(file.Data)
		b.WriteString(`{"name":"` + file.Name + `","sha256":"` + hex.EncodeToString(sum[:]) + `"}`)
	}
	b.WriteString("]}")
	return b.Bytes()
}

// LikeCountsFilePrefix is the start of the like counts file of date d, up
// to the first FACE.
func LikeCountsFilePrefix(d verifier.Date) []byte {
	return []byte(`{"date":"` + d.String() + `","days":` + strconv.Itoa(RecentDays) + `,"faces":[`)
}

// LikeCountsFile writes the like counts file of date d (spec/like.md, "The
// like counts file"): every like log of faces with at least one line, in
// ascending order of its like scope string by byte value.
func LikeCountsFile(d verifier.Date, faces []FaceCount) []byte {
	listed := make([]FaceCount, 0, len(faces))
	for _, f := range faces {
		if f.Likes > 0 {
			listed = append(listed, f)
		}
	}
	sort.Slice(listed, func(i, j int) bool { return listed[i].Scope.String < listed[j].Scope.String })
	b := LikeCountsFilePrefix(d)
	for i, f := range listed {
		if i > 0 {
			b = append(b, ',')
		}
		b = append(b, LikeCountsEntry(f)...)
	}
	return append(b, likeCountsFileEnd...)
}

// likeCountsFileEnd ends the like counts file, after the last FACE.
const likeCountsFileEnd = "]}\n"

// LikeCountsFileHas reports whether published is a like counts file of
// date d whose entry for the like log of f is the one LikeCountsFile writes
// for f, or that has no entry for it when f has no likes. The file has one
// spelling, so an entry is its bytes: what the file says of other like logs
// is not read.
func LikeCountsFileHas(published []byte, d verifier.Date, f FaceCount) bool {
	if !bytes.HasPrefix(published, LikeCountsFilePrefix(d)) || !bytes.HasSuffix(published, []byte(likeCountsFileEnd)) {
		return false
	}
	if f.Likes == 0 {
		return !bytes.Contains(published, []byte(`{"scope_string":"`+f.Scope.String+`"`))
	}
	entry := LikeCountsEntry(f)
	return bytes.Contains(published, append(append([]byte{}, entry...), ',')) ||
		bytes.Contains(published, append(append([]byte{}, entry...), ']'))
}

// LikeReport is the result of counting a like log file again.
type LikeReport struct {
	Broken  *Broken // nil if the file is valid; nothing below is then set
	Likes   []*verifier.Like
	Results []LikeResult // one per like, in the order of the file
	Count   LikeCount
	// Files are the files of the published like log, cut from the likes
	// (LikeLogFiles).
	Files []File
}

// Face returns what the like counts file says of the like log of ls, from
// the report of a valid one.
func (r *LikeReport) Face(ls verifier.LikeScope) FaceCount {
	return FaceCount{Scope: ls, Likes: len(r.Likes), Count: r.Count, Files: r.Files}
}

// CheckLikeLog reads the file of the like log of like scope ls and, if it
// is valid, verifies every like and counts on date d.
func CheckLikeLog(data []byte, ls verifier.LikeScope, d verifier.Date, proofs LikeVerifier, crls CRLArchive) (*LikeReport, error) {
	likes, broken := ReadLikeLog(data, ls)
	if broken != nil {
		return &LikeReport{Broken: broken}, nil
	}
	rep := &LikeReport{Likes: likes, Results: make([]LikeResult, len(likes))}
	for i, l := range likes {
		res, err := CheckLike(l, proofs, crls)
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", i+1, err)
		}
		rep.Results[i] = res
	}
	rep.Count = CountLikes(likes, rep.Results, d)
	rep.Files = LikeLogFiles(likes)
	return rep, nil
}
