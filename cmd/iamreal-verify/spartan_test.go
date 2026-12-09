//go:build !iamrealnoir && iamrealtest

package main

import (
	"bytes"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
)

func TestSpartanCommand(t *testing.T) {
	command := os.Getenv("IAMREAL_SPARTAN_VERIFY")
	keys := os.Getenv("IAMREAL_SPARTAN_KEY_DIR")
	if command == "" || keys == "" {
		t.Skip("set IAMREAL_SPARTAN_VERIFY and IAMREAL_SPARTAN_KEY_DIR")
	}

	vectors := filepath.Join("..", "..", "spec", "vectors")
	read := func(name string) []byte {
		t.Helper()
		out, err := os.ReadFile(filepath.Join(vectors, name))
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	var source struct {
		Issuers []struct{ Issuer, Modulus string }
	}
	if err := json.Unmarshal(read("circuit-inputs.json"), &source); err != nil {
		t.Fatal(err)
	}
	issuerDir := t.TempDir()
	var issuerKeys []crl.NamedKey
	for _, issuer := range source.Issuers {
		modulus, ok := new(big.Int).SetString(strings.TrimPrefix(issuer.Modulus, "0x"), 16)
		if !ok {
			t.Fatal("invalid test issuer modulus")
		}
		key := &rsa.PublicKey{N: modulus, E: 65537}
		der, err := x509.MarshalPKIXPublicKey(key)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(issuerDir, "issuer-"+issuer.Issuer+".der"), der, 0o600); err != nil {
			t.Fatal(err)
		}
		issuerKeys = append(issuerKeys, crl.NamedKey{Name: issuer.Issuer, Key: key})
	}

	// Build one log with a valid proof followed by the same proof with a
	// changed bit and then the same proof with a changed declaration.
	var original bytes.Buffer
	if err := json.Compact(&original, read("spartan-verify/record.json")); err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	var originalLine []byte
	for i, name := range []string{"valid.proof", "changed-bit.proof", "valid.proof"} {
		line := append(bytes.Clone(bytes.TrimSuffix(original.Bytes(), []byte("}"))), []byte(`,"proof":"`)...)
		line = base64.StdEncoding.AppendEncode(line, read("spartan-verify/"+name))
		line = append(line, '"', '}', '\n')
		line = bytes.Replace(line, []byte(`"seq":1`), []byte(`"seq":`+strconv.Itoa(i+1)), 1)
		if i == 0 {
			originalLine = bytes.Clone(line)
		}
		if i == 2 {
			line = bytes.Replace(line, []byte(`"username":"alice"`), []byte(`"username":"bob"`), 1)
		}
		log.Write(line)
	}
	var treeFixtures struct {
		CRLs []struct{ Name, CRL string }
	}
	if err := json.Unmarshal(read("revocation-tree.json"), &treeFixtures); err != nil {
		t.Fatal(err)
	}
	var der []byte
	for _, fixture := range treeFixtures.CRLs {
		if fixture.Name == "g2-empty" {
			var err error
			der, err = hex.DecodeString(fixture.CRL)
			if err != nil {
				t.Fatal(err)
			}
			break
		}
	}
	if len(der) == 0 {
		t.Fatal("missing g2-empty CRL")
	}
	crlName := fmt.Sprintf("%x.crl", sha256.Sum256(der))
	archiveDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(archiveDir, crlName), der, 0o600); err != nil {
		t.Fatal(err)
	}
	index, err := crl.BuildIndex(archiveDir, issuerKeys, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(index) != 1 || !index[0].Usable() {
		t.Fatalf("expected one usable CRL, got %v", index)
	}

	verify := func(t *testing.T, records []byte, dir string, published crl.IndexLine, trustIndex bool) (int, string, string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, crl.IndexFileName), crl.FormatIndex([]crl.IndexLine{published}), 0o600); err != nil {
			t.Fatal(err)
		}
		path := filepath.Join(t.TempDir(), "records.jsonl")
		if err := os.WriteFile(path, records, 0o600); err != nil {
			t.Fatal(err)
		}
		args := []string{
			"-spartan-verify", command, "-vk-dir", keys, "-proof-log", "test",
			"-test-issuers", issuerDir, "-crl-archive", dir,
		}
		if trustIndex {
			args = append(args, "-crl-trust-index")
		}
		var stdout, stderr bytes.Buffer
		exit := run(append(args, path), &stdout, &stderr, deps{newVerifier, openArchive(crl.MOICAKeys)})
		return exit, stdout.String(), stderr.String()
	}

	t.Run("proof and declaration checks", func(t *testing.T) {
		exit, out, diagnostics := verify(t, log.Bytes(), archiveDir, index[0], false)
		if exit != exitInvalid || !strings.Contains(out, "log file: valid") ||
			strings.Count(out, "invalid proof") != 2 || !strings.Contains(out, "  1 valid threads first\n") {
			t.Fatalf("exit %d\n%s\n%s", exit, out, diagnostics)
		}
	})

	t.Run("changed split counts still verify and are diagnosed", func(t *testing.T) {
		proof := read("spartan-verify/valid.proof")
		line := bytes.Replace(originalLine, base64.StdEncoding.AppendEncode(nil, proof),
			base64.StdEncoding.AppendEncode(nil, changeSplitCounts(proof)), 1)
		exit, out, diagnostics := verify(t, line, archiveDir, index[0], false)
		if exit != exitAllValid || !strings.Contains(out, "  1 valid threads first\n") ||
			!strings.HasSuffix(diagnostics, "iamreal-verify: proof randomness: 1 verified, 1 checked, 0 retransmitted, 0 incomplete, 0 warnings\n") {
			t.Fatalf("exit %d\n%s\n%s", exit, out, diagnostics)
		}
	})

	const validRecord = "  1 valid threads first\n"
	const unknownRoot = "  1 invalid root\n"
	wrongRoot := index[0]
	wrongRoot.Root = strings.Repeat("0", 64)
	emptyArchive := t.TempDir()
	for _, c := range []struct {
		name       string
		dir        string
		published  crl.IndexLine
		trustIndex bool
		exit       int
		record     string
		diagnostic string
	}{
		{
			name: "published root differs from rebuilt root", dir: archiveDir, published: wrongRoot,
			exit: exitInvalid, record: validRecord, diagnostic: "the index differs from the files:",
		},
		{
			name: "trusting a wrong published root", dir: archiveDir, published: wrongRoot, trustIndex: true,
			exit: exitInvalid, record: unknownRoot,
		},
		{
			name: "listed CRL is missing", dir: emptyArchive, published: index[0],
			exit: exitInvalid, record: unknownRoot, diagnostic: "the index lists a file the archive does not have:",
		},
		{
			name: "trusting the index for a missing CRL", dir: emptyArchive, published: index[0], trustIndex: true,
			exit: exitAllValid, record: validRecord,
		},
	} {
		t.Run(c.name, func(t *testing.T) {
			exit, out, diagnostics := verify(t, originalLine, c.dir, c.published, c.trustIndex)
			rebuilt := strings.Contains(diagnostics, "1 difference(s) between index.jsonl and the CRL files; continuing with the index rebuilt from the files")
			if exit != c.exit || !strings.Contains(out, c.record) || rebuilt != (c.diagnostic != "") ||
				!strings.Contains(diagnostics, c.diagnostic) {
				t.Fatalf("exit %d (want %d), expected %q and %q\n%s\n%s", exit, c.exit, c.record, c.diagnostic, out, diagnostics)
			}
		})
	}
}
