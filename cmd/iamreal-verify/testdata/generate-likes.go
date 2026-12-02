//go:build ignore

// Writes the end-to-end test data of the like log mode, likes/: a CRL
// archive signed by throwaway issuer keys, and the test like logs of two
// faces whose likes carry real proofs against the roots of those CRLs,
// with their like counts file. Run from the repository root:
//
//	go run ./cmd/iamreal-verify/testdata/generate-likes.go -bb <bb> -crs <dir>
//
// The CRS directory needs the 2^18-point bn254_g1.dat that bb prove reads.
// Each run makes new keys, so every file changes. The private keys are not
// kept. See README.md.
package main

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"log"
	"math/big"
	mrand "math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	testdata = "cmd/iamreal-verify/testdata"
	dir      = testdata + "/likes"
	// countDate is the date of the like counts file: the recent cards are
	// those with a like dated 2026-12-14 or later.
	countDate = "2027-01-12"
)

// The circuit of each issuer key (spec/record.md, "Accepted circuits").
var circuits = map[string]string{"G2": "card_proof_rs2048", "G3": "card_proof_rs4096"}

// crlSpec is one CRL of the archive.
type crlSpec struct {
	file       string
	issuer     string
	number     int64
	thisUpdate time.Time
}

// The archive: A for G2, dated 2026-12-10, and B for G3, dated 2026-12-20.
// Each revokes serial numbers of its own; neither card is revoked.
var crls = []crlSpec{
	{"G2-2026121005.crl", "G2", 2026121005, time.Date(2026, 12, 9, 21, 12, 6, 0, time.UTC)},
	{"G3-2026122005.crl", "G3", 2026122005, time.Date(2026, 12, 19, 21, 11, 40, 0, time.UTC)},
}

// likeSpec is one like, in the order the server received them; crl is the
// index into crls of the CRL whose root it uses, which is also its
// issuer's.
type likeSpec struct {
	face string
	date string
	crl  int
}

// Card X (G2) likes blue-magpie on 2026-12-10 and again on 2026-12-12, both
// before the 30 dates; card Y (G3) likes leopard-cat on 2026-12-20, then
// blue-magpie on 2026-12-25, more than 3 days after B (invalid with
// `root`), then blue-magpie again on 2026-12-20, a challenge of an earlier
// date sent later.
var likes = []likeSpec{
	{"blue-magpie", "2026-12-10", 0},
	{"leopard-cat", "2026-12-20", 1},
	{"blue-magpie", "2026-12-12", 0},
	{"blue-magpie", "2026-12-25", 1},
	{"blue-magpie", "2026-12-20", 1},
}

// The count of the likes above on countDate, written out: the cards and
// the recent cards of each face in the like counts file.
var counted = map[string][2]int{
	"blue-magpie": {2, 1}, // X and Y; only Y recent
	"leopard-cat": {1, 1}, // Y
}

func main() {
	bb := flag.String("bb", "", "bb 6.0.0")
	crs := flag.String("crs", "", "directory with the 2^18-point bn254_g1.dat")
	flag.Parse()
	if *crs == "" {
		flag.Usage()
		os.Exit(2)
	}
	// Before anything is written: an empty or missing bb is what
	// $(circuits/find-bb.sh) gives when its SHA-256 check fails.
	if fi, err := os.Stat(*bb); err != nil || !fi.Mode().IsRegular() {
		log.Fatalf("bb %q is not a file (see the message of circuits/find-bb.sh)", *bb)
	}
	scopes := map[string]verifier.LikeScope{}
	for _, l := range likes {
		ls, err := verifier.NewLikeScope(verifier.Test, l.face)
		if err != nil {
			log.Fatal(err)
		}
		scopes[l.face] = ls
	}
	var err error
	if work, err = os.MkdirTemp("", "iamreal-likes-"); err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(work)
	os.RemoveAll(dir)
	archive := filepath.Join(dir, "crl")
	logDir := filepath.Join(dir, "log")
	for _, d := range []string{archive, logDir} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			fatal(err)
		}
	}

	// Issuer keys, and a self-signed issuer certificate for each, which
	// x509.CreateRevocationList needs to sign a CRL.
	keys := map[string]*rsa.PrivateKey{}
	certs := map[string]*x509.Certificate{}
	var named []crl.NamedKey
	for _, is := range []struct {
		name string
		bits int
	}{{"G2", 2048}, {"G3", 4096}} {
		k, err := rsa.GenerateKey(rand.Reader, is.bits)
		if err != nil {
			fatal(err)
		}
		keys[is.name] = k
		certs[is.name] = issuerCert(is.name, k)
		named = append(named, crl.NamedKey{Name: is.name, Key: &k.PublicKey})
		spki, err := x509.MarshalPKIXPublicKey(&k.PublicKey)
		if err != nil {
			fatal(err)
		}
		write(filepath.Join(dir, "issuer-"+is.name+".der"), spki)
	}

	// Serial numbers: revoked ones per CRL, and one card per issuer that is
	// not revoked.
	r := mrand.New(mrand.NewPCG(12, 2026))
	revoked := [][][]byte{serials(r, 120), serials(r, 80)}
	cards := map[string][]byte{"G2": serials(r, 1)[0], "G3": serials(r, 1)[0]}

	roots := make([]string, len(crls))
	for i, c := range crls {
		der := makeCRL(c, revoked[i], certs[c.issuer], keys[c.issuer])
		write(filepath.Join(archive, c.file), der)
		parsed, err := crl.Parse(der)
		if err != nil {
			fatal(err)
		}
		tree, err := parsed.Tree(&keys[c.issuer].PublicKey)
		if err != nil {
			fatalf("%s: %v", c.file, err)
		}
		k, err := crl.KeyFromSerial(cards[c.issuer])
		if err != nil {
			fatal(err)
		}
		if _, err := tree.ProveAbsent(k); err != nil {
			fatalf("%s: the card is revoked: %v", c.file, err)
		}
		roots[i] = tree.RootHex()
	}
	lines, err := crl.BuildIndex(archive, named, nil)
	if err != nil {
		fatal(err)
	}
	write(filepath.Join(archive, crl.IndexFileName), crl.FormatIndex(lines))

	// The proofs, by make-proofs.mjs: a record with like set is a like.
	type inRecord struct {
		Circuit   string   `json:"circuit"`
		Issuer    string   `json:"issuer"`
		Accounts  []string `json:"accounts"`
		Like      bool     `json:"like"`
		Scope     string   `json:"scope"`
		Challenge string   `json:"challenge"`
		Revoked   []string `json:"revoked"`
	}
	type inIssuer struct {
		Bits   int    `json:"bits"`
		KeyPEM string `json:"key_pem"`
	}
	in := struct {
		Issuers map[string]inIssuer          `json:"issuers"`
		Cards   map[string]map[string]string `json:"cards"`
		Records []inRecord                   `json:"records"`
	}{Issuers: map[string]inIssuer{}, Cards: map[string]map[string]string{}}
	for name, k := range keys {
		p8, err := x509.MarshalPKCS8PrivateKey(k)
		if err != nil {
			fatal(err)
		}
		in.Issuers[name] = inIssuer{k.N.BitLen(), string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8}))}
		in.Cards[name] = map[string]string{"serial": hex.EncodeToString(cards[name])}
	}
	for _, l := range likes {
		issuer := crls[l.crl].issuer
		var rev []string
		for _, s := range revoked[l.crl] {
			rev = append(rev, hex.EncodeToString(s))
		}
		in.Records = append(in.Records, inRecord{circuits[issuer], issuer, []string{}, true, scopes[l.face].String, challenge(l.date), rev})
	}
	j, _ := json.Marshal(in)
	write(filepath.Join(work, "input.json"), j)
	cmd := exec.Command("node", filepath.Join(testdata, "make-proofs.mjs"), *bb, *crs, work)
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		fatal(err)
	}
	var out struct {
		Commit  string `json:"circuits_commit"`
		Records []struct {
			SMTRoot   string `json:"smt_root"`
			Code      string `json:"declaration_code"`
			Nullifier string `json:"nullifier"`
		} `json:"records"`
	}
	b, err := os.ReadFile(filepath.Join(work, "output.json"))
	if err != nil {
		fatal(err)
	}
	if err := json.Unmarshal(b, &out); err != nil {
		fatal(err)
	}

	// The likes of each face, in the order received.
	received := map[string][]*verifier.Like{}
	for i, spec := range likes {
		o := out.Records[i]
		// The reference tree of circuits/ and crl/ agree on the root.
		if o.SMTRoot != roots[spec.crl] {
			fatalf("like %d: root %s from circuits/, %s from crl/", i+1, o.SMTRoot, roots[spec.crl])
		}
		n, ok := new(big.Int).SetString(o.Nullifier, 16)
		if !ok {
			fatal("nullifier")
		}
		f, err := verifier.FieldFromBigInt(n)
		if err != nil {
			fatal(err)
		}
		proof, err := os.ReadFile(filepath.Join(work, fmt.Sprintf("record-%d.proof", i+1)))
		if err != nil {
			fatal(err)
		}
		issuer := crls[spec.crl].issuer
		vk := ""
		for _, c := range verifier.AcceptedCircuits() {
			if c.Name == circuits[issuer] {
				vk = c.VKSHA256
			}
		}
		ls := scopes[spec.face]
		l := &verifier.Like{
			ScopeString: ls.String, ScopedID: verifier.ScopedIDText(f),
			Challenge: in.Records[i].Challenge, Issuer: issuer, SMTRoot: o.SMTRoot,
			Circuit: vk, Proof: base64.StdEncoding.EncodeToString(proof),
		}
		// make-proofs.mjs and verifier/ agree on the like code.
		if o.Code != l.Code() {
			fatalf("like %d: like code %s from make-proofs.mjs, %s from verifier/", i+1, o.Code, l.Code())
		}
		if _, err := verifier.ParseLikeLine(l.Line(), ls); err != nil {
			fatalf("like %d is not well formed: %v", i+1, err)
		}
		received[spec.face] = append(received[spec.face], l)
	}
	// The directory of each like log: one file. The like counts file,
	// with the numbers written out above, in the order of the scope
	// strings, which for these two faces is the order of the face IDs.
	var faces []string
	for face := range received {
		faces = append(faces, face)
	}
	sort.Strings(faces)
	var entries []string
	for _, face := range faces {
		files := prooflog.LikeLogFiles(prooflog.SortLikes(received[face]))
		if len(files) != 1 {
			fatal("one file expected")
		}
		if err := os.MkdirAll(filepath.Join(logDir, face), 0o755); err != nil {
			fatal(err)
		}
		write(filepath.Join(logDir, face, files[0].Name), files[0].Data)
		sum := sha256.Sum256(files[0].Data)
		entries = append(entries, fmt.Sprintf(`{"scope_string":"%s","likes":%d,"cards":%d,"recent":%d,"files":[{"name":"%s","sha256":"%s"}]}`,
			scopes[face].String, len(received[face]), counted[face][0], counted[face][1], files[0].Name, hex.EncodeToString(sum[:])))
	}
	counts := `{"date":"` + countDate + `","days":30,"faces":[` + strings.Join(entries, ",") + "]}\n"
	write(filepath.Join(logDir, prooflog.LikeCountsFileName), []byte(counts))
	write(filepath.Join(dir, "circuits-commit"), []byte(out.Commit+"\n"))
	fmt.Fprintf(os.Stderr, "roots: A %s, B %s\n", roots[0], roots[1])
}

// work holds the private keys while the program runs; fatal removes it.
var work string

func fatal(v ...any) {
	os.RemoveAll(work)
	log.Fatal(v...)
}

func fatalf(format string, v ...any) {
	os.RemoveAll(work)
	log.Fatalf(format, v...)
}

func write(path string, b []byte) {
	if err := os.WriteFile(path, b, 0o644); err != nil {
		fatal(err)
	}
}

// serials returns n distinct positive 16-byte serial numbers as DER content
// bytes, top bit clear.
func serials(r *mrand.Rand, n int) [][]byte {
	seen := map[string]bool{}
	var out [][]byte
	for len(out) < n {
		b := make([]byte, 16)
		for i := range b {
			b[i] = byte(r.Uint32())
		}
		b[0] = b[0]&0x7f | 0x01
		if !seen[string(b)] {
			seen[string(b)] = true
			out = append(out, b)
		}
	}
	return out
}

func challenge(date string) string {
	b := make([]byte, 16)
	rand.Read(b)
	return date + "." + verifier.EncodeBase32(b)
}

func issuerCert(name string, k *rsa.PrivateKey) *x509.Certificate {
	tmpl := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{Country: []string{"TW"}, Organization: []string{"Synthetic CRL test"}, CommonName: "Synthetic test issuer " + name},
		NotBefore:             time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC),
		NotAfter:              time.Date(2036, 1, 1, 0, 0, 0, 0, time.UTC),
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageCRLSign,
		BasicConstraintsValid: true,
		IsCA:                  true,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &k.PublicKey, k)
	if err != nil {
		fatal(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		fatal(err)
	}
	return cert
}

func makeCRL(c crlSpec, set [][]byte, issuer *x509.Certificate, key *rsa.PrivateKey) []byte {
	tmpl := &x509.RevocationList{
		Number:     big.NewInt(c.number),
		ThisUpdate: c.thisUpdate,
		NextUpdate: c.thisUpdate.Add(35*time.Hour + 47*time.Minute),
	}
	for i, s := range set {
		tmpl.RevokedCertificateEntries = append(tmpl.RevokedCertificateEntries, x509.RevocationListEntry{
			SerialNumber:   new(big.Int).SetBytes(s),
			RevocationTime: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).Add(time.Duration(i) * time.Hour),
			ReasonCode:     1,
		})
	}
	der, err := x509.CreateRevocationList(rand.Reader, tmpl, issuer, key)
	if err != nil {
		fatal(err)
	}
	return der
}
