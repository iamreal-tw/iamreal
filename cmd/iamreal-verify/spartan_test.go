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
	for i, name := range []string{"valid.proof", "changed-bit.proof", "valid.proof"} {
		line := append(bytes.Clone(bytes.TrimSuffix(original.Bytes(), []byte("}"))), []byte(`,"proof":"`)...)
		line = base64.StdEncoding.AppendEncode(line, read("spartan-verify/"+name))
		line = append(line, '"', '}', '\n')
		line = bytes.Replace(line, []byte(`"seq":1`), []byte(`"seq":`+strconv.Itoa(i+1)), 1)
		if i == 2 {
			line = bytes.Replace(line, []byte(`"username":"alice"`), []byte(`"username":"bob"`), 1)
		}
		log.Write(line)
	}
	path := filepath.Join(t.TempDir(), "records.jsonl")
	if err := os.WriteFile(path, log.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}

	var treeFixtures struct {
		CRLs []struct{ Name, CRL string }
	}
	if err := json.Unmarshal(read("revocation-tree.json"), &treeFixtures); err != nil {
		t.Fatal(err)
	}
	archiveDir := t.TempDir()
	for _, fixture := range treeFixtures.CRLs {
		if fixture.Name != "g2-empty" {
			continue
		}
		der, err := hex.DecodeString(fixture.CRL)
		if err != nil {
			t.Fatal(err)
		}
		name := fmt.Sprintf("%x.crl", sha256.Sum256(der))
		if err := os.WriteFile(filepath.Join(archiveDir, name), der, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	index, err := crl.BuildIndex(archiveDir, issuerKeys, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(index) != 1 || !index[0].Usable() {
		t.Fatalf("expected one usable CRL, got %v", index)
	}
	if err := os.WriteFile(filepath.Join(archiveDir, crl.IndexFileName), crl.FormatIndex(index), 0o600); err != nil {
		t.Fatal(err)
	}

	var stdout, stderr bytes.Buffer
	args := []string{
		"-spartan-verify", command, "-vk-dir", keys, "-proof-log", "test",
		"-test-issuers", issuerDir, "-crl-archive", archiveDir, path,
	}
	exit := run(args, &stdout, &stderr, deps{newVerifier, openArchive(crl.MOICAKeys)})
	if exit != 1 || !strings.Contains(stdout.String(), "log file: valid") ||
		strings.Count(stdout.String(), "invalid proof") != 2 || !strings.Contains(stdout.String(), "1 valid") {
		t.Fatalf("exit %d\n%s\n%s", exit, stdout.String(), stderr.String())
	}
}
