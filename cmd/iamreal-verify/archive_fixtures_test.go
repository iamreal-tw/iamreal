package main

import (
	"crypto/rsa"
	"crypto/x509"
	"os"
	"path/filepath"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	spartanFixtures = "testdata/spartan"
	crlA            = "G2-2026111605.crl"
	crlB            = "G3-2026112005.crl"
	crlC            = "G3-2026112105.crl"
)

// spartanFixtureIssuerKeys reads the synthetic issuer keys for the CLI fixtures.
func spartanFixtureIssuerKeys() ([]crl.NamedKey, error) {
	var out []crl.NamedKey
	for _, name := range []string{"G2", "G3"} {
		der, err := os.ReadFile(filepath.Join(spartanFixtures, "issuer-"+name+".der"))
		if err != nil {
			return nil, err
		}
		k, err := x509.ParsePKIXPublicKey(der)
		if err != nil {
			return nil, err
		}
		out = append(out, crl.NamedKey{Name: name, Key: k.(*rsa.PublicKey)})
	}
	return out, nil
}

var allValid = []string{"1 valid threads first", "2 valid test-example first, threads first", "3 valid test-example withdraw, threads refresh"}

func readSpartanProofLog(t *testing.T) []*verifier.Record {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(spartanFixtures, "proof-log.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	records, _, broken := prooflog.ReadFile(raw, verifier.Test)
	if broken != nil || len(records) != 3 {
		t.Fatalf("expected three fixture records, got %d: %v", len(records), broken)
	}
	return records
}
