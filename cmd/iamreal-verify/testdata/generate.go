//go:build ignore

// Rebuilds the synthetic Spartan2 fixtures. Run from the repository root.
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
	"time"

	"github.com/iamreal-tw/iamreal/cmd/iamreal-verify/testdata/fixturegen"
	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const scope = "iamreal-test:public:0__________"

// The circuit of each issuer key (spec/record.md, "Accepted circuits").
var circuits = map[string]string{"G2": "card_proof_rs2048", "G3": "card_proof_rs4096"}

// crlSpec is one CRL of the archive.
type crlSpec struct {
	file       string
	issuer     string
	number     int64
	thisUpdate time.Time
	serials    string // which set of serial numbers
}

// The archive: A (G2), and B and C (G3) with the same serial numbers, C a
// day after B. B and C have the same root.
var crls = []crlSpec{
	{"G2-2026111605.crl", "G2", 2026111605, time.Date(2026, 11, 15, 21, 12, 6, 0, time.UTC), "a"},
	{"G3-2026112005.crl", "G3", 2026112005, time.Date(2026, 11, 19, 21, 11, 40, 0, time.UTC), "b"},
	{"G3-2026112105.crl", "G3", 2026112105, time.Date(2026, 11, 20, 21, 12, 15, 0, time.UTC), "b"},
}

// recordSpec is one record of the proof log; crl is the index into crls of the
// CRL whose root it uses.
type recordSpec struct {
	issuer   string
	accounts []verifier.Account
	date     string
	crl      int
}

var (
	alice = verifier.Account{Platform: "threads", Username: "alice", Salt: "000G40R40M30E209185GR38E1W"}
	ab    = verifier.Account{Platform: "test-example", Username: "a-b", Salt: "041061050R3GG28A1C60T3GF20"}
)

// Record 2 (2026-11-21) fits B (2026-11-20) and C (2026-11-21); record 3
// (2026-11-24) only C. Record 3 leaves out the account of record 2 on
// test-example, which withdraws it.
var records = []recordSpec{
	{"G2", []verifier.Account{alice}, "2026-11-16", 0},
	{"G3", []verifier.Account{ab, alice}, "2026-11-21", 1},
	{"G3", []verifier.Account{alice}, "2026-11-24", 1},
}

func main() {
	build := flag.String("build", "", "directory from circuits/card-proof/rebuild.sh")
	reactor := flag.String("reactor", "web/spartan/browser_proof.wasm", "project's browser proving reactor")
	outDir := flag.String("out", "cmd/iamreal-verify/testdata/spartan", "output directory")
	flag.Parse()
	if *build == "" {
		flag.Usage()
		os.Exit(2)
	}
	var err error
	if work, err = os.MkdirTemp("", "iamreal-verify-log-"); err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(work)
	dir := filepath.Join(work, "fixtures")
	if err := os.Mkdir(dir, 0o755); err != nil {
		fatal(err)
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
		k, err := fixturegen.RSAKey("verify-log/issuer/"+is.name, is.bits)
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

	// Serial numbers: revoked ones in sets a and b, and one card per issuer
	// that is not revoked.
	r := mrand.New(mrand.NewPCG(30, 1))
	sets := map[string][][]byte{"a": serials(r, 200), "b": serials(r, 150)}
	cards := map[string][]byte{"G2": serials(r, 1)[0], "G3": serials(r, 1)[0]}

	archive := filepath.Join(dir, "archive")
	if err := os.MkdirAll(archive, 0o755); err != nil {
		fatal(err)
	}
	roots := make([]string, len(crls))
	for i, c := range crls {
		der := makeCRL(c, sets[c.serials], certs[c.issuer], keys[c.issuer])
		write(filepath.Join(archive, c.file), der)
		parsed, err := crl.Parse(der)
		if err != nil {
			fatal(err)
		}
		tree, err := parsed.Tree(&keys[c.issuer].PublicKey)
		if err != nil {
			fatalf("%s: %v", c.file, err)
		}
		if _, err := tree.ProveAbsent(mustKey(cards[c.issuer])); err != nil {
			fatalf("%s: the card is revoked: %v", c.file, err)
		}
		roots[i] = tree.RootHex()
	}
	if roots[1] != roots[2] || roots[0] == roots[1] {
		fatal("B and C must share their root, A must not")
	}
	lines, err := crl.BuildIndex(archive, named, nil)
	if err != nil {
		fatal(err)
	}
	write(filepath.Join(archive, crl.IndexFileName), crl.FormatIndex(lines))

	// The proofs, by make-proofs.mjs.
	type inRecord struct {
		Circuit   string      `json:"circuit"`
		Issuer    string      `json:"issuer"`
		Accounts  []inAccount `json:"accounts"`
		Challenge string      `json:"challenge"`
		Revoked   []string    `json:"revoked"`
	}
	type inIssuer struct {
		Bits   int    `json:"bits"`
		KeyPEM string `json:"key_pem"`
	}
	in := struct {
		Scope   string                       `json:"scope"`
		Issuers map[string]inIssuer          `json:"issuers"`
		Cards   map[string]map[string]string `json:"cards"`
		Records []inRecord                   `json:"records"`
	}{Scope: scope, Issuers: map[string]inIssuer{}, Cards: map[string]map[string]string{}}
	for name, k := range keys {
		p8, err := x509.MarshalPKCS8PrivateKey(k)
		if err != nil {
			fatal(err)
		}
		in.Issuers[name] = inIssuer{k.N.BitLen(), string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8}))}
		in.Cards[name] = map[string]string{"serial": hex.EncodeToString(cards[name]), "key_pem": cardPEM(name)}
	}
	for _, rec := range records {
		var revoked []string
		for _, s := range sets[crls[rec.crl].serials] {
			revoked = append(revoked, hex.EncodeToString(s))
		}
		in.Records = append(in.Records, inRecord{circuits[rec.issuer], rec.issuer, inAccounts(rec.accounts), challenge(rec.date), revoked})
	}
	j, _ := json.Marshal(in)
	write(filepath.Join(work, "input.json"), j)
	cmd := exec.Command("node", "--experimental-strip-types", "cmd/iamreal-verify/testdata/make-proofs.mjs", *build, *reactor, work)
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		fatal(err)
	}
	var out struct {
		Records []struct {
			SMTRoot         string `json:"smt_root"`
			DeclarationCode string `json:"declaration_code"`
			Nullifier       string `json:"nullifier"`
		} `json:"records"`
	}
	b, err := os.ReadFile(filepath.Join(work, "output.json"))
	if err != nil {
		fatal(err)
	}
	if err := json.Unmarshal(b, &out); err != nil {
		fatal(err)
	}

	// The proof log.
	var proofLog []byte
	var redacted []*verifier.Record
	for i, rec := range records {
		o := out.Records[i]
		// The reference tree of circuits/ and crl/ agree on the root.
		if o.SMTRoot != roots[rec.crl] {
			fatalf("record %d: root %s from circuits/, %s from crl/", i+1, o.SMTRoot, roots[rec.crl])
		}
		// make-proofs.mjs and verifier/ agree on the declaration code.
		if code := verifier.DeclarationCode(scope, rec.accounts, in.Records[i].Challenge); o.DeclarationCode != code {
			fatalf("record %d: declaration code %s from make-proofs.mjs, %s from verifier/", i+1, o.DeclarationCode, code)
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
			if c.Name == circuits[rec.issuer] {
				vk = c.VKSHA256
			}
		}
		scopedID, err := verifier.ScopedIDText(f)
		if err != nil {
			fatal(err)
		}
		rr := &verifier.Record{
			Seq: uint64(i + 1), ScopeString: scope, ScopedID: scopedID,
			Accounts: rec.accounts, Challenge: in.Records[i].Challenge, Issuer: rec.issuer,
			SMTRoot: o.SMTRoot, Circuit: vk, Proof: base64.StdEncoding.EncodeToString(proof),
		}
		if _, err := verifier.ParseLine(rr.Line(), verifier.Test); err != nil {
			fatalf("record %d is not well formed: %v", i+1, err)
		}
		proofLog = append(proofLog, rr.Line()...)
		hideThreads(rr)
		redacted = append(redacted, rr)
	}
	write(filepath.Join(dir, "proof-log.jsonl"), proofLog)
	writeRedacted(dir, redacted)
	if err := fixturegen.Publish(dir, *outDir); err != nil {
		fatal(err)
	}
	fmt.Fprintf(os.Stderr, "roots: A %s, B = C %s\n", roots[0], roots[1])
}

// The published redaction fixture hides every Threads account and retains
// test-example. Redaction preserves the proof and record hash.
func hideThreads(record *verifier.Record) {
	hash := record.Hash()
	for i, account := range record.Accounts {
		if account.Platform == "threads" {
			record.Accounts[i] = verifier.Account{Platform: "threads", HiddenCommitment: account.Commitment()}
		}
	}
	if record.Hash() != hash {
		fatalf("redacting record %d changed its hash", record.Seq)
	}
}

func writeRedacted(dir string, records []*verifier.Record) {
	redacted := filepath.Join(dir, "redacted")
	if err := os.MkdirAll(filepath.Join(redacted, prooflog.HashListDir), 0o755); err != nil {
		fatal(err)
	}
	for _, part := range prooflog.DirectoryFiles(records) {
		write(filepath.Join(redacted, part.ProofLogFile.Name), part.ProofLogFile.Data)
		write(filepath.Join(redacted, part.HashList.Name), part.HashList.Data)
	}
	var history []byte
	for i, kind := range []string{"first", "first", "refresh"} {
		history = fmt.Appendf(history, `{"date":"2026-11-24","action":"redact","seq":%d,"platform":"threads","reason":"law","kind":"%s"}`+"\n", i+1, kind)
	}
	write(filepath.Join(redacted, "redactions.jsonl"), history)
	fingerprints := fmt.Appendf(nil, `{"date":"2026-11-24","count":%d,"fingerprint":"%s","redactions":3,"redactions_hash":"%x"}`+"\n",
		len(records), prooflog.Fingerprint(records), sha256.Sum256(history))
	write(filepath.Join(redacted, "fingerprints.jsonl"), fingerprints)

	// The first card still has its first declaration. The second refreshed
	// its hidden Threads declaration and withdrew test-example on record 3.
	cardState := func(record *verifier.Record) prooflog.CardRow {
		date, err := verifier.ParseDate(record.Challenge[:10])
		if err != nil {
			fatal(err)
		}
		commitment := record.Accounts[0].HiddenCommitment
		return prooflog.CardRow{ScopeString: record.ScopeString, ScopedID: record.ScopedID, LastSeq: record.Seq,
			State: prooflog.CardState{LastCardProof: &date, Slots: map[string]prooflog.Slot{
				"threads": {CurrentCommitment: commitment, LastCommitment: commitment},
			}}}
	}
	first, second := cardState(records[0]), cardState(records[2])
	second.State.Slots["test-example"] = prooflog.Slot{LastDeclared: &records[1].Accounts[0].Username}
	published, err := verifier.ParseDate("2026-11-24")
	if err != nil {
		fatal(err)
	}
	if err := os.Mkdir(filepath.Join(redacted, prooflog.CardStateDir), 0o755); err != nil {
		fatal(err)
	}
	write(filepath.Join(redacted, prooflog.CardStateName(published)), prooflog.CardStateFile([]prooflog.CardRow{first, second}))
}

// work holds the private keys while the program runs; fatal removes it.
var work string

// inAccount is an account in the input of make-proofs.mjs.
type inAccount struct {
	Platform string `json:"platform"`
	Username string `json:"username"`
	Salt     string `json:"salt"`
}

func inAccounts(list []verifier.Account) []inAccount {
	out := []inAccount{}
	for _, a := range list {
		out = append(out, inAccount{a.Platform, a.Username, a.Salt})
	}
	return out
}

func cardPEM(issuer string) string {
	key, err := fixturegen.RSAKey("verify-log/card/"+issuer, 2048)
	if err != nil {
		fatal(err)
	}
	p8, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		fatal(err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8}))
}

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

func mustKey(serial []byte) crl.Key {
	k, err := crl.KeyFromSerial(serial)
	if err != nil {
		fatal(err)
	}
	return k
}

func challenge(date string) string {
	b := fixturegen.Bytes("verify-log/challenge/"+date, 16)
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
