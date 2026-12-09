//go:build !iamrealnoir

package verifier_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

func TestSpartanProofVectors(t *testing.T) {
	binary := os.Getenv("IAMREAL_SPARTAN_VERIFY")
	keyDir := os.Getenv("IAMREAL_SPARTAN_KEY_DIR")
	if binary == "" || keyDir == "" {
		t.Skip("set IAMREAL_SPARTAN_VERIFY and IAMREAL_SPARTAN_KEY_DIR")
	}
	var cardFixtures struct {
		Issuers []struct{ Issuer, Modulus string }
	}
	raw, err := os.ReadFile(filepath.Join("..", "spec", "vectors", "circuit-inputs.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &cardFixtures); err != nil {
		t.Fatal(err)
	}
	moduli := map[string]*big.Int{}
	for _, issuer := range cardFixtures.Issuers {
		modulus, ok := new(big.Int).SetString(strings.TrimPrefix(issuer.Modulus, "0x"), 16)
		if !ok {
			t.Fatal("invalid issuer modulus in vector")
		}
		moduli[issuer.Issuer] = modulus
	}
	t.Run("G2", func(t *testing.T) {
		testSpartanProofVectors(t, binary, keyDir, "", verifier.Test, moduli)
	})
	t.Run("G3", func(t *testing.T) {
		testSpartanProofVectors(t, binary, keyDir, "g3-", verifier.Production, moduli)
	})
}

func testSpartanProofVectors(t *testing.T, binary, keyDir, prefix string, proofLog verifier.ProofLog, moduli map[string]*big.Int) {
	t.Helper()
	read := func(name string) []byte {
		t.Helper()
		data, err := os.ReadFile(filepath.Join("..", "spec", "vectors", "spartan-verify", prefix+name))
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	var fixture struct {
		Seq         uint64
		ScopeString string `json:"scope_string"`
		ScopedID    string `json:"scoped_id"`
		Challenge   string
		Issuer      string
		SMTRoot     string `json:"smt_root"`
		Circuit     string
		Accounts    []struct{ Platform, Username, Salt string }
	}
	if err := json.Unmarshal(read("record.json"), &fixture); err != nil {
		t.Fatal(err)
	}
	loadedKeys := t.TempDir()
	keyName := fixture.Circuit + ".vk"
	sourceKey, err := filepath.Abs(filepath.Join(keyDir, keyName))
	if err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(loadedKeys, keyName)
	if err := os.Symlink(sourceKey, keyPath); err != nil {
		t.Fatal(err)
	}
	v, err := verifier.NewWithIssuers(verifier.Config{SpartanVerify: binary, KeyDir: loadedKeys}, moduli)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := v.Close(); err != nil {
			t.Error(err)
		}
	})
	record := verifier.Record{
		Seq: fixture.Seq, ScopeString: fixture.ScopeString, ScopedID: fixture.ScopedID,
		Challenge: fixture.Challenge, Issuer: fixture.Issuer, SMTRoot: fixture.SMTRoot, Circuit: fixture.Circuit,
		Proof: base64.StdEncoding.EncodeToString(read("valid.proof")),
	}
	for _, a := range fixture.Accounts {
		record.Accounts = append(record.Accounts, verifier.Account{Platform: a.Platform, Username: a.Username, Salt: a.Salt})
	}
	parsed, err := verifier.ParseLine(record.Line(), proofLog)
	if err != nil {
		t.Fatal(err)
	}
	circuit, inputs, err := v.PublicInputs(parsed)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(verifier.EncodePublicInputs(inputs), read("public-inputs.bin")) {
		t.Fatal("record's public inputs differ from the shared vector")
	}
	if err := v.VerifyRecord(parsed); err != nil {
		t.Fatal(err)
	}
	// The loaded key must suffice for later requests. Removing this test's
	// symlink forces a failure if Go starts a second process for the same key.
	if err := os.Remove(keyPath); err != nil {
		t.Fatal(err)
	}
	record.Proof = base64.StdEncoding.EncodeToString(read("independent.proof"))
	if err := v.VerifyRecord(&record); err != nil {
		t.Fatalf("independent proof: %v", err)
	}
	if fixture.Issuer == "G3" {
		return
	}
	for _, tc := range []struct {
		name, file string
		wantValid  bool
	}{
		{"changed bit", "changed-bit.proof", false},
		{"short", "short.proof", false},
		{"reuse key", "valid.proof", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			record.Proof = base64.StdEncoding.EncodeToString(read(tc.file))
			err := v.VerifyRecord(&record)
			var rejection *verifier.Rejection
			if tc.wantValid && err != nil || !tc.wantValid && !errors.As(err, &rejection) {
				t.Fatalf("valid=%t, got %v", tc.wantValid, err)
			}
		})
	}
	changed := read("changed-input.bin")
	for i := range inputs {
		inputs[i] = verifier.Field(changed[i*32 : (i+1)*32])
	}
	var rejection *verifier.Rejection
	if err := v.VerifyProof(circuit, read("valid.proof"), inputs); !errors.As(err, &rejection) {
		t.Fatalf("changed public input: expected a rejection, got %v", err)
	}
}
