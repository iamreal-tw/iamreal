//go:build ignore

// Writes the data of the Worker's test of likes with real proofs
// (worker/test/likes-real.test.ts): CRLs signed by throwaway issuer keys,
// and likes of two card faces with real proofs against their roots, each
// made for a challenge the test has the Worker issue. Run from the
// repository root:
//
//	go run ./cmd/iamreal-verify/testdata/like-proofs/generate.go -bb <bb> -crs <dir>
//
// The proofs are made by cmd/iamreal-verify/testdata/make-proofs.mjs, with
// the test helpers of circuits/. The CRS directory needs the 2^18-point
// bn254_g1.dat that bb prove reads. Each run makes new keys, so every file
// changes. The private keys are not kept. See README.md.
package main

import (
	"crypto/rand"
	"crypto/rsa"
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
	"strings"
	"time"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/verifier"
)

const dir = "cmd/iamreal-verify/testdata/like-proofs"

var circuits = map[string]string{"G2": "card_proof_rs2048", "G3": "card_proof_rs4096"}

// scopeOf is the test like scope string of a face ID (spec/scope.md, "Like
// scopes"): 31 bytes, padded with "_".
func scopeOf(face string) string {
	s := "iamreal-test:like-" + face + ":0"
	return s + strings.Repeat("_", 31-len(s))
}

// The CRLs, as MOICA's: one for each issuer key, both dated 2026-12-10.
type crlSpec struct {
	file       string
	issuer     string
	number     int64
	thisUpdate time.Time
}

var crls = map[string]crlSpec{
	"G2": {"A-G2.crl", "G2", 2026121005, time.Date(2026, 12, 9, 21, 12, 6, 0, time.UTC)},
	"G3": {"B-G3.crl", "G3", 2026121005, time.Date(2026, 12, 9, 21, 11, 40, 0, time.UTC)},
}

// The likes. at is the back end's clock (Taiwan time) when it issues the
// challenge and gets the like; the test sends them in an order of its own.
type likeSpec struct {
	at     string
	issuer string // whose card: one card for each issuer key
	face   string
	// declaration: the card signs a declaration code (of no account) in
	// place of the like code, in the like scope: not a like.
	declaration bool
}

// The G2 card likes two faces on one date, and the first of them again the
// next date; the G3 card likes the first face. The last is no like: the G3
// card signs, in the like scope of the second face, the declaration code of
// an empty list in place of the like code. Its proof verifies with that
// code as the last public input, and the back end refuses it as a like.
var likes = []likeSpec{
	{"2026-12-10T10:00:00+08:00", "G2", "blue-magpie", false},
	{"2026-12-10T10:05:00+08:00", "G2", "leopard-cat", false},
	{"2026-12-11T09:00:00+08:00", "G2", "blue-magpie", false},
	{"2026-12-10T10:10:00+08:00", "G3", "blue-magpie", false},
	{"2026-12-10T10:15:00+08:00", "G3", "leopard-cat", true},
}

// The file worker/test/likes-real.test.ts reads.
type like struct {
	At     string `json:"at"`
	Random string `json:"random"` // the 16 random bytes of the challenge, in hex
	Card   string `json:"card"`   // whose card it is: the issuer key's name
	Face   string `json:"face"`
	// Declaration is true for the one whose card signed a declaration code
	// in place of the like code.
	Declaration bool `json:"declaration"`
	Body        body `json:"body"` // the request body of POST /api/v1/likes
}

// body is the request body of POST /api/v1/likes: the fields of a like
// (spec/like.md, "Fields").
type body struct {
	ScopeString string `json:"scope_string"`
	ScopedID    string `json:"scoped_id"`
	Challenge   string `json:"challenge"`
	Issuer      string `json:"issuer"`
	SMTRoot     string `json:"smt_root"`
	Circuit     string `json:"circuit"`
	Proof       string `json:"proof"`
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
	var err error
	if work, err = os.MkdirTemp("", "iamreal-like-proofs-"); err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(work)

	keys := map[string]*rsa.PrivateKey{}
	certs := map[string]*x509.Certificate{}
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
		spki, err := x509.MarshalPKIXPublicKey(&k.PublicKey)
		if err != nil {
			fatal(err)
		}
		write(filepath.Join(dir, "issuer-"+is.name+".der"), spki)
	}

	r := mrand.New(mrand.NewPCG(42, 798))
	revoked := map[string][][]byte{"G2": serials(r, 50), "G3": serials(r, 40)}
	cards := map[string][]byte{"G2": serials(r, 1)[0], "G3": serials(r, 1)[0]}

	crlDir := filepath.Join(dir, "crl")
	os.RemoveAll(crlDir)
	if err := os.MkdirAll(crlDir, 0o755); err != nil {
		fatal(err)
	}
	roots := map[string]string{}
	for issuer, c := range crls {
		der := makeCRL(c, revoked[issuer], certs[issuer], keys[issuer])
		write(filepath.Join(crlDir, c.file), der)
		parsed, err := crl.Parse(der)
		if err != nil {
			fatal(err)
		}
		tree, err := parsed.Tree(&keys[issuer].PublicKey)
		if err != nil {
			fatalf("%s: %v", c.file, err)
		}
		k, err := crl.KeyFromSerial(cards[issuer])
		if err != nil {
			fatal(err)
		}
		if _, err := tree.ProveAbsent(k); err != nil {
			fatalf("%s: the card is revoked", c.file)
		}
		roots[issuer] = tree.RootHex()
	}

	// The input of make-proofs.mjs: each like is a record with a scope of
	// its own, the like scope string of its face, and `like` true.
	type inRecord struct {
		Circuit   string   `json:"circuit"`
		Issuer    string   `json:"issuer"`
		Scope     string   `json:"scope"`
		Like      bool     `json:"like"`
		Accounts  []string `json:"accounts"`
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
	randoms := make([][]byte, len(likes))
	for i, l := range likes {
		at, err := time.Parse(time.RFC3339, l.at)
		if err != nil {
			fatal(err)
		}
		randoms[i] = make([]byte, 16)
		rand.Read(randoms[i])
		date := at.Format("2006-01-02") // at is written in Taiwan time
		var rev []string
		for _, s := range revoked[l.issuer] {
			rev = append(rev, hex.EncodeToString(s))
		}
		in.Records = append(in.Records, inRecord{circuits[l.issuer], l.issuer, scopeOf(l.face), !l.declaration, []string{},
			date + "." + verifier.EncodeBase32(randoms[i]), rev})
	}
	j, _ := json.Marshal(in)
	write(filepath.Join(work, "input.json"), j)
	cmd := exec.Command("node", "cmd/iamreal-verify/testdata/make-proofs.mjs", *bb, *crs, work)
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		fatal(err)
	}
	var out struct {
		Commit  string `json:"circuits_commit"`
		Records []struct {
			SMTRoot   string `json:"smt_root"`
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

	var result []like
	for i, l := range likes {
		o := out.Records[i]
		// The reference tree of circuits/ and crl/ agree on the root.
		if o.SMTRoot != roots[l.issuer] {
			fatalf("like %d: root %s from circuits/, %s from crl/", i+1, o.SMTRoot, roots[l.issuer])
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
		vk := ""
		for _, c := range verifier.AcceptedCircuits() {
			if c.Name == circuits[l.issuer] {
				vk = c.VKSHA256
			}
		}
		rec := in.Records[i]
		result = append(result, like{l.at, hex.EncodeToString(randoms[i]), l.issuer, l.face, l.declaration, body{
			ScopeString: rec.Scope, ScopedID: verifier.ScopedIDText(f), Challenge: rec.Challenge, Issuer: l.issuer,
			SMTRoot: o.SMTRoot, Circuit: vk, Proof: base64.StdEncoding.EncodeToString(proof),
		}})
	}
	j, err = json.MarshalIndent(result, "", "  ")
	if err != nil {
		fatal(err)
	}
	write(filepath.Join(dir, "likes.json"), append(j, '\n'))
	write(filepath.Join(dir, "circuits-commit"), []byte(out.Commit+"\n"))
	fmt.Fprintf(os.Stderr, "roots: A %s, B %s\n", roots["G2"], roots["G3"])
}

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
