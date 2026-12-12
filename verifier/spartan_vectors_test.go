package verifier_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"math/rand/v2"
	"os"
	"path/filepath"
	"slices"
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
	// Test both circuits against each public input and the fields that
	// reconstruct them. The unchanged proof already passed above.
	proof := read("valid.proof")
	reject := func(t *testing.T, err error) {
		t.Helper()
		var rejection *verifier.Rejection
		if !errors.As(err, &rejection) {
			t.Errorf("expected proof rejection, got %v", err)
		}
	}
	for i, input := range inputs {
		t.Run(fmt.Sprintf("public input %d changed", i), func(t *testing.T) {
			changed := slices.Clone(inputs)
			next := new(big.Int).Add(input.BigInt(), big.NewInt(1))
			next.Mod(next, verifier.FieldModulus)
			changed[i], _ = verifier.FieldFromBigInt(next)
			reject(t, v.VerifyProof(circuit, proof, changed))
		})
	}
	t.Run("public input range and count", func(t *testing.T) {
		high := slices.Clone(inputs)
		high[circuit.Limbs], _ = verifier.FieldFromBigInt(verifier.FieldModulus)
		reject(t, v.VerifyProof(circuit, proof, high))
		reject(t, v.VerifyProof(circuit, proof, inputs[:len(inputs)-1]))
		reject(t, v.VerifyProof(circuit, proof, append(slices.Clone(inputs), verifier.Field{})))
	})

	otherCircuit := verifier.AcceptedCircuits()[0]
	if circuit == otherCircuit {
		otherCircuit = verifier.AcceptedCircuits()[1]
	}
	changes := []struct {
		name   string
		change func(*verifier.Record)
	}{
		{"issuer and circuit", func(r *verifier.Record) { r.Issuer, r.Circuit = otherCircuit.Issuer, otherCircuit.VKSHA256 }},
		{"issuer", func(r *verifier.Record) { r.Issuer = otherCircuit.Issuer }},
		{"circuit", func(r *verifier.Record) { r.Circuit = otherCircuit.VKSHA256 }},
		{"unregistered circuit", func(r *verifier.Record) { r.Circuit = strings.Repeat("ab", 32) }},
		{"root", func(r *verifier.Record) { r.SMTRoot = strings.Repeat("0", 63) + "1" }},
		{"challenge date", func(r *verifier.Record) { r.Challenge = "2026-11-17" + r.Challenge[10:] }},
		{"challenge randomness", func(r *verifier.Record) { r.Challenge = r.Challenge[:11] + strings.Repeat("0", 26) }},
		{"scoped ID", func(r *verifier.Record) { r.ScopedID = strings.Repeat("0", 52) }},
		{"scope", func(r *verifier.Record) {
			otherLog := verifier.Test
			if proofLog == verifier.Test {
				otherLog = verifier.Production
			}
			r.ScopeString = verifier.Scopes(otherLog)[0].String
		}},
		{"account list", func(r *verifier.Record) {
			if len(r.Accounts) == 0 {
				r.Accounts = []verifier.Account{{Platform: "threads", Username: "alice", Salt: strings.Repeat("0", 26)}}
			} else {
				r.Accounts = nil
			}
		}},
	}
	for _, tc := range changes {
		t.Run(tc.name, func(t *testing.T) {
			changed := *parsed
			tc.change(&changed)
			reject(t, v.VerifyRecord(&changed))
		})
	}
	t.Run("proof encoding", func(t *testing.T) {
		reject(t, v.VerifyProof(circuit, proof[:len(proof)-1], inputs))
		reject(t, v.VerifyProof(circuit, append(slices.Clone(proof), 0), inputs))
		for _, offset := range []int{0, len(proof) / 2, len(proof) - 1} {
			changed := slices.Clone(proof)
			changed[offset] ^= 1
			reject(t, v.VerifyProof(circuit, changed, inputs))
		}
		rng := rand.NewChaCha8([32]byte{1})
		malformed := make([]byte, len(proof))
		for range 40 {
			rng.Read(malformed)
			reject(t, v.VerifyProof(circuit, malformed, inputs))
		}
		if err := v.VerifyRecord(parsed); err != nil {
			t.Fatalf("valid proof after rejections: %v", err)
		}
	})

	t.Run("missing or changed key", func(t *testing.T) {
		for _, want := range []string{"No such file", "SHA-256 mismatch"} {
			fresh, err := verifier.NewWithIssuers(verifier.Config{SpartanVerify: binary, KeyDir: loadedKeys}, moduli)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { fresh.Close() })
			err = fresh.VerifyRecord(parsed)
			var rejection *verifier.Rejection
			if err == nil || errors.As(err, &rejection) || !strings.Contains(err.Error(), want) {
				t.Errorf("key load: %v, want infrastructure error containing %q", err, want)
			}
			if want == "No such file" {
				if err := os.WriteFile(keyPath, []byte("wrong key"), 0600); err != nil {
					t.Fatal(err)
				}
			}
		}
	})

	// Keep the committed negative vectors in the Go/native interface test.
	if fixture.Issuer == "G2" {
		reject(t, v.VerifyProof(circuit, read("changed-bit.proof"), inputs))
		reject(t, v.VerifyProof(circuit, read("short.proof"), inputs))
		changed := read("changed-input.bin")
		for i := range inputs {
			inputs[i] = verifier.Field(changed[i*32 : (i+1)*32])
		}
		reject(t, v.VerifyProof(circuit, proof, inputs))
	}
}
