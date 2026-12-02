package prooflog_test

// Tests against spec/vectors/like.json: verifying a like, the like log
// files and their directory, sorting, counting, the published files and the
// like counts file.

import (
	"encoding/hex"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

// vectorLike is a like as the vectors write it, before its tokens are
// replaced.
type vectorLike struct {
	ScopeString string `json:"scope_string"`
	ScopedID    string `json:"scoped_id"`
	Challenge   string `json:"challenge"`
	Issuer      string `json:"issuer"`
	SMTRoot     string `json:"smt_root"`
	Circuit     string `json:"circuit"`
	Proof       string `json:"proof"`
}

func (l vectorLike) like(tokens map[string]string) *verifier.Like {
	return &verifier.Like{
		ScopeString: l.ScopeString, ScopedID: l.ScopedID, Challenge: l.Challenge,
		Issuer: l.Issuer, SMTRoot: l.SMTRoot, Circuit: l.Circuit, Proof: replaceTokens(tokens, l.Proof),
	}
}

// vectorReceived is a like of `verification` or `received` with what the
// vectors say of its checks and its result.
type vectorReceived struct {
	Name     string     `json:"name"`
	LikeLog  string     `json:"like_log"`
	Like     vectorLike `json:"like"`
	Date     string     `json:"date"`
	Verifies bool       `json:"verifies"`
	CRLDates []string   `json:"crl_dates"`
	Result   struct {
		Valid  bool   `json:"valid"`
		Reason string `json:"reason"`
	} `json:"result"`
}

type vectorFile struct {
	Name   string `json:"name"`
	Lines  int    `json:"lines"`
	SHA256 string `json:"sha256"`
}

type vectorCount struct {
	Date   string `json:"date"`
	Cards  uint64 `json:"cards"`
	Recent uint64 `json:"recent"`
}

// vectorLikeLog is a case of `like_logs`.
type vectorLikeLog struct {
	Name        string           `json:"name"`
	LikeLog     string           `json:"like_log"`
	ScopeString string           `json:"scope_string"`
	Received    []vectorReceived `json:"received"`
	Order       []int            `json:"order"`
	Content     string           `json:"content"`
	Files       []vectorFile     `json:"files"`
	Counts      []vectorCount    `json:"counts"`
}

type likeVectors struct {
	Tokens       map[string]string `json:"tokens"`
	RecentDays   int               `json:"recent_days"`
	Verification []vectorReceived  `json:"verification"`
	LikeLogs     []vectorLikeLog   `json:"like_logs"`
	Generated    struct {
		LikeLog       string       `json:"like_log"`
		ScopeString   string       `json:"scope_string"`
		LineTemplate  string       `json:"line_template"`
		Count         int          `json:"count"`
		Challenges    []string     `json:"challenges"`
		FirstScopedID string       `json:"first_scoped_id"`
		LastScopedID  string       `json:"last_scoped_id"`
		Files         []vectorFile `json:"files"`
		Date          string       `json:"date"`
		CountOf       vectorCount  `json:"count_of_likes"`
		CountsFile    string       `json:"like_counts_file"`
	} `json:"generated_like_log"`
	CountsFiles []struct {
		Name     string   `json:"name"`
		LikeLog  string   `json:"like_log"`
		Date     string   `json:"date"`
		LikeLogs []string `json:"like_logs"`
		Content  string   `json:"content"`
	} `json:"like_counts_files"`
	Directories []struct {
		Name  string       `json:"name"`
		Files []vectorFile `json:"files"`
		Valid bool         `json:"valid"`
	} `json:"directories"`
	Files []struct {
		Name        string `json:"name"`
		LikeLog     string `json:"like_log"`
		ScopeString string `json:"scope_string"`
		Content     string `json:"content"`
		ContentHex  string `json:"content_hex"`
		Valid       bool   `json:"valid"`
		Line        int    `json:"line"`
		Code        string `json:"code"`
	} `json:"files"`
}

func loadLikes(t *testing.T) *likeVectors {
	t.Helper()
	var v likeVectors
	load(t, "like.json", &v)
	return &v
}

func replaceTokens(tokens map[string]string, s string) string {
	for k, v := range tokens {
		s = strings.ReplaceAll(s, k, v)
	}
	return s
}

func likeScopeOf(t *testing.T, likeLog, scopeString string) verifier.LikeScope {
	t.Helper()
	ls, err := verifier.ParseLikeScope(proofLogOf(t, likeLog), scopeString)
	if err != nil {
		t.Fatal(err)
	}
	return ls
}

// oneLike answers check 1 and check 2 for one like as its vector says.
type oneLike struct {
	verifies bool
	dates    []verifier.Date
}

func (o oneLike) VerifyLike(*verifier.Like) error {
	if o.verifies {
		return nil
	}
	return &verifier.Rejection{Reason: "the vector says it does not verify"}
}

func (o oneLike) CRLDates(string, string) ([]verifier.Date, error) { return o.dates, nil }

// result checks one like as its vector says and compares the result.
func (c vectorReceived) result(t *testing.T, tokens map[string]string, ls verifier.LikeScope) prooflog.LikeResult {
	t.Helper()
	l := c.Like.like(tokens)
	if _, err := verifier.ParseLikeLine(l.Line(), ls); err != nil {
		t.Fatalf("the like is not well formed: %v", err)
	}
	if d, _ := l.Date(); d.String() != c.Date {
		t.Errorf("date %s, the vector says %s", d, c.Date)
	}
	o := oneLike{verifies: c.Verifies}
	for _, s := range c.CRLDates {
		o.dates = append(o.dates, date(t, s))
	}
	res, err := prooflog.CheckLike(l, o, o)
	if err != nil {
		t.Fatal(err)
	}
	if res.Valid != c.Result.Valid || res.Reason != c.Result.Reason {
		t.Errorf("result %+v, want valid %v reason %q", res, c.Result.Valid, c.Result.Reason)
	}
	return res
}

func TestVectorsLikeRecentDays(t *testing.T) {
	if v := loadLikes(t); v.RecentDays != prooflog.RecentDays {
		t.Errorf("recent_days %d, RecentDays %d", v.RecentDays, prooflog.RecentDays)
	}
}

func TestVectorsLikeVerification(t *testing.T) {
	v := loadLikes(t)
	if len(v.Verification) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range v.Verification {
		t.Run(c.Name, func(t *testing.T) {
			c.result(t, v.Tokens, likeScopeOf(t, c.LikeLog, c.Like.ScopeString))
		})
	}
}

// A verifier that could not run stops the check instead of giving a code.
func TestCheckLikeVerifierError(t *testing.T) {
	l := &verifier.Like{ScopeString: "iamreal:like-blue-magpie:0_____", Challenge: "2026-12-10.000G40R40M30E209185GR38E1W"}
	if _, err := prooflog.CheckLike(l, failing{}, failing{}); err == nil {
		t.Error("no error")
	}
}

type failing struct{}

func (failing) VerifyLike(*verifier.Like) error { return errors.New("bb is gone") }
func (failing) CRLDates(string, string) ([]verifier.Date, error) {
	return nil, errors.New("no archive")
}

func filesOf(files []prooflog.File) []vectorFile {
	out := []vectorFile{}
	for _, f := range files {
		out = append(out, vectorFile{f.Name, strings.Count(string(f.Data), "\n"), sha256Hex(f.Data)})
	}
	return out
}

func nonNil(files []vectorFile) []vectorFile {
	if files == nil {
		return []vectorFile{}
	}
	return files
}

// readLikeLog sorts the likes of a case of `like_logs` as received,
// compares the result with its file and reads the file back; it returns the
// likes of the file and the result of each.
func readLikeLog(t *testing.T, v *likeVectors, c vectorLikeLog) (verifier.LikeScope, []*verifier.Like, []prooflog.LikeResult) {
	t.Helper()
	ls := likeScopeOf(t, c.LikeLog, c.ScopeString)
	var received []*verifier.Like
	results := map[*verifier.Like]prooflog.LikeResult{}
	for _, r := range c.Received {
		l := r.Like.like(v.Tokens)
		received = append(received, l)
		results[l] = r.result(t, v.Tokens, ls)
	}
	// Sorting the likes as received gives the lines of the file.
	sorted := prooflog.SortLikes(received)
	var content []byte
	var lineResults []prooflog.LikeResult
	for i, l := range sorted {
		if i >= len(c.Order) || received[c.Order[i]-1] != l {
			t.Fatalf("line %d is not received like %v", i+1, c.Order)
		}
		content = append(content, l.Line()...)
		lineResults = append(lineResults, results[l])
	}
	want := replaceTokens(v.Tokens, c.Content)
	if string(content) != want {
		t.Fatalf("the sorted likes are not the file")
	}
	// The file reads back as the same likes.
	read, broken := prooflog.ReadLikeLog([]byte(want), ls)
	if broken != nil {
		t.Fatalf("broken: %v", broken)
	}
	if len(read) != len(sorted) {
		t.Fatalf("%d likes read, want %d", len(read), len(sorted))
	}
	for i := range read {
		if *read[i] != *sorted[i] {
			t.Errorf("line %d reads as another like", i+1)
		}
	}
	return ls, read, lineResults
}

func TestVectorsLikeLogs(t *testing.T) {
	v := loadLikes(t)
	if len(v.LikeLogs) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range v.LikeLogs {
		t.Run(c.Name, func(t *testing.T) {
			_, likes, results := readLikeLog(t, v, c)
			if got := filesOf(prooflog.LikeLogFiles(likes)); !reflect.DeepEqual(got, nonNil(c.Files)) {
				t.Errorf("files %+v, want %+v", got, c.Files)
			}
			for _, want := range c.Counts {
				got := prooflog.CountLikes(likes, results, date(t, want.Date))
				if got.Cards != want.Cards || got.Recent != want.Recent {
					t.Errorf("on %s: %+v, want cards %d recent %d", want.Date, got, want.Cards, want.Recent)
				}
			}
		})
	}
}

// encodeBase32Digits writes n in base32 with exactly digits characters,
// most significant first.
func encodeBase32Digits(n, digits int) string {
	const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	out := make([]byte, digits)
	for i := digits - 1; i >= 0; i-- {
		out[i] = alphabet[n%32]
		n /= 32
	}
	return string(out)
}

func TestVectorsGeneratedLikeLog(t *testing.T) {
	v := loadLikes(t)
	g := v.Generated
	ls := likeScopeOf(t, g.LikeLog, g.ScopeString)
	template := replaceTokens(v.Tokens, g.LineTemplate)
	var data []byte
	for n := 1; n <= g.Count; n++ {
		line := strings.ReplaceAll(template, "@SCOPED_ID@", encodeBase32Digits(n, 4)+strings.Repeat("0", 48))
		line = strings.ReplaceAll(line, "@CHALLENGE@", g.Challenges[(n-1)%len(g.Challenges)])
		data = append(data, line...) // the template ends with its LF
	}
	everyValid := oneLike{verifies: true, dates: []verifier.Date{verifier.NewDate(2026, 12, 10), verifier.NewDate(2027, 1, 20)}}
	rep, err := prooflog.CheckLikeLog(data, ls, date(t, g.Date), everyValid, everyValid)
	if err != nil || rep.Broken != nil {
		t.Fatalf("%v %v", err, rep.Broken)
	}
	if rep.Likes[0].ScopedID != g.FirstScopedID || rep.Likes[len(rep.Likes)-1].ScopedID != g.LastScopedID {
		t.Fatalf("scoped IDs %s to %s", rep.Likes[0].ScopedID, rep.Likes[len(rep.Likes)-1].ScopedID)
	}
	if rep.Count.Cards != g.CountOf.Cards || rep.Count.Recent != g.CountOf.Recent {
		t.Errorf("count %+v, want %+v", rep.Count, g.CountOf)
	}
	if got := filesOf(rep.Files); !reflect.DeepEqual(got, g.Files) {
		t.Errorf("files %+v, want %+v", got, g.Files)
	}
	if got := string(prooflog.LikeCountsFile(date(t, g.Date), []prooflog.FaceCount{rep.Face(ls)})); got != g.CountsFile {
		t.Errorf("like counts file\n%s\nwant\n%s", got, g.CountsFile)
	}
	// The files of the directory join back into the like log.
	joined, broken := prooflog.JoinLikeLogFiles(rep.Files)
	if broken != nil || string(joined) != string(data) {
		t.Errorf("joined: %v", broken)
	}
}

func TestVectorsLikeCountsFiles(t *testing.T) {
	v := loadLikes(t)
	if len(v.CountsFiles) == 0 {
		t.Fatal("no cases")
	}
	logs := map[string]vectorLikeLog{}
	for _, c := range v.LikeLogs {
		logs[c.ScopeString] = c
	}
	for _, c := range v.CountsFiles {
		t.Run(c.Name, func(t *testing.T) {
			d := date(t, c.Date)
			var faces []prooflog.FaceCount
			for _, s := range c.LikeLogs {
				log, ok := logs[s]
				if !ok {
					t.Fatalf("no like log %s", s)
				}
				ls, likes, results := readLikeLog(t, v, log)
				faces = append(faces, prooflog.FaceCount{
					Scope: ls, Likes: len(likes), Count: prooflog.CountLikes(likes, results, d),
					Files: prooflog.LikeLogFiles(likes),
				})
			}
			// The order given is not the order of the file.
			for i, j := 0, len(faces)-1; i < j; i, j = i+1, j-1 {
				faces[i], faces[j] = faces[j], faces[i]
			}
			got := string(prooflog.LikeCountsFile(d, faces))
			if got != replaceTokens(v.Tokens, c.Content) {
				t.Errorf("\n%s\nwant\n%s", got, c.Content)
			}
			if !strings.HasPrefix(got, string(prooflog.LikeCountsFilePrefix(d))) {
				t.Error("not the prefix")
			}
			for _, f := range faces {
				if f.Likes > 0 && !strings.Contains(got, string(prooflog.LikeCountsEntry(f))) {
					t.Errorf("no entry of %s", f.Scope.Face)
				}
				if !prooflog.LikeCountsFileHas([]byte(got), d, f) {
					t.Errorf("LikeCountsFileHas: not the entry of %s", f.Scope.Face)
				}
				if prooflog.LikeCountsFileHas([]byte(got), d.AddDays(1), f) {
					t.Errorf("LikeCountsFileHas: %s, on another date", f.Scope.Face)
				}
				if f.Likes > 0 {
					more := f
					more.Count.Recent++
					if prooflog.LikeCountsFileHas([]byte(got), d, more) {
						t.Errorf("LikeCountsFileHas: %s with another number", f.Scope.Face)
					}
					none := f
					none.Likes = 0
					if prooflog.LikeCountsFileHas([]byte(got), d, none) {
						t.Errorf("LikeCountsFileHas: %s listed, though it has no likes", f.Scope.Face)
					}
				}
			}
		})
	}
}

func TestVectorsLikeDirectories(t *testing.T) {
	v := loadLikes(t)
	if len(v.Directories) == 0 {
		t.Fatal("no cases")
	}
	line := "x\n"
	for _, c := range v.Directories {
		t.Run(c.Name, func(t *testing.T) {
			var files []prooflog.File
			var want []byte
			for i := len(c.Files) - 1; i >= 0; i-- { // in another order than the names
				f := c.Files[i]
				files = append(files, prooflog.File{Name: f.Name, Data: []byte(strings.Repeat(line, f.Lines))})
			}
			for _, f := range c.Files {
				want = append(want, strings.Repeat(line, f.Lines)...)
			}
			data, broken := prooflog.JoinLikeLogFiles(files)
			if !c.Valid {
				if broken == nil || broken.Code != prooflog.CodeDirectory {
					t.Errorf("not broken with %s: %v", prooflog.CodeDirectory, broken)
				}
				return
			}
			if broken != nil || string(data) != string(want) {
				t.Errorf("broken %v", broken)
			}
		})
	}
	// Bytes after the last LF are a line of the last file.
	if _, broken := prooflog.JoinLikeLogFiles([]prooflog.File{{Name: "0000000000000000.jsonl", Data: []byte(strings.Repeat(line, 1000) + "x")}}); broken == nil {
		t.Error("1,001 lines accepted")
	}
	// A line cut between two files: the first file ends without its LF, so
	// it does not hold 1,000 lines, though the files joined do.
	cut := []prooflog.File{
		{Name: "0000000000000000.jsonl", Data: []byte(strings.Repeat(line, 999) + "x")},
		{Name: "0000000000001000.jsonl", Data: []byte("\n")},
	}
	if _, broken := prooflog.JoinLikeLogFiles(cut); broken == nil || broken.Code != prooflog.CodeDirectory || broken.Line != 1 {
		t.Errorf("a line cut between two files: %v", broken)
	}
}

func TestVectorsLikeLogFiles(t *testing.T) {
	v := loadLikes(t)
	if len(v.Files) == 0 {
		t.Fatal("no cases")
	}
	for _, f := range v.Files {
		t.Run(f.Name, func(t *testing.T) {
			data := []byte(replaceTokens(v.Tokens, f.Content))
			if f.ContentHex != "" {
				var err error
				if data, err = hex.DecodeString(f.ContentHex); err != nil {
					t.Fatal(err)
				}
			}
			likes, broken := prooflog.ReadLikeLog(data, likeScopeOf(t, f.LikeLog, f.ScopeString))
			if !f.Valid {
				if broken == nil {
					t.Fatalf("valid, want broken at line %d with %s", f.Line, f.Code)
				}
				if broken.Line != f.Line || broken.Code != f.Code {
					t.Errorf("broken at line %d with %s (%v), want line %d with %s", broken.Line, broken.Code, broken.Err, f.Line, f.Code)
				}
				return
			}
			if broken != nil {
				t.Fatalf("broken: %v", broken)
			}
			var again []byte
			for _, l := range likes {
				again = append(again, l.Line()...)
			}
			if string(again) != string(data) {
				t.Error("the lines written again are not the file")
			}
		})
	}
}

// The count of the spec's own words: each scoped_id counts once in each
// number, a scoped_id without a valid like counts for nothing, a like dated
// after the date of the count is recent, and D − 29 is the first recent
// date.
func TestCountLikes(t *testing.T) {
	l := func(id, d string) *verifier.Like {
		return &verifier.Like{ScopedID: id, Challenge: d + ".000G40R40M30E209185GR38E1W"}
	}
	likes := []*verifier.Like{
		l("A", "2026-12-01"), l("A", "2026-12-31"), // once in each number
		l("B", "2026-12-01"), l("B", "2026-12-02"), // D − 30 and D − 29
		l("C", "2026-12-31"), // invalid
		l("D", "2027-01-05"), // after D
		l("E", "2026-12-01"), // only D − 30, before the 30 dates
	}
	valid, invalid := prooflog.LikeResult{Valid: true}, prooflog.LikeResult{Reason: prooflog.CodeProof}
	results := []prooflog.LikeResult{valid, valid, valid, valid, invalid, valid, valid}
	got := prooflog.CountLikes(likes, results, verifier.NewDate(2026, 12, 31))
	if want := (prooflog.LikeCount{Cards: 4, Recent: 3}); got != want {
		t.Errorf("%+v, want %+v", got, want)
	}
	if fmt.Sprint(prooflog.CountLikes(nil, nil, verifier.NewDate(2026, 12, 31))) != fmt.Sprint(prooflog.LikeCount{}) {
		t.Error("count of no likes")
	}
}
