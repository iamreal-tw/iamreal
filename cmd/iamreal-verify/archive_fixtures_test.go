package main

import (
	"crypto/rsa"
	"crypto/x509"
	"os"
	"path/filepath"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
)

const (
	spartanFixtures = "testdata/spartan"
	crlA            = "G2-2026111605.crl"
	crlB            = "G3-2026112005.crl"
	crlC            = "G3-2026112105.crl"
)

// testIssuerKeys reads the throwaway issuer keys of testdata/, named G2 and
// G3. Only tests use them.
func testIssuerKeys() ([]crl.NamedKey, error) {
	return fixtureIssuerKeys("testdata")
}

func spartanFixtureIssuerKeys() ([]crl.NamedKey, error) {
	return fixtureIssuerKeys(spartanFixtures)
}

func fixtureIssuerKeys(dir string) ([]crl.NamedKey, error) {
	var out []crl.NamedKey
	for _, name := range []string{"G2", "G3"} {
		der, err := os.ReadFile(filepath.Join(dir, "issuer-"+name+".der"))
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

// The download and publication tests still use the frozen Noir archive.
func skipNoirRootComparison(t *testing.T) {
	t.Helper()
	t.Skip("the frozen fixtures retain their Noir roots; TestArchive checks the rebuilt Spartan2 roots")
}
