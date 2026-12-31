package fixturegen

import (
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/pem"
	"fmt"
	"io/fs"
	"math/big"
	"math/rand/v2"
	"os"
	"path/filepath"

	"github.com/iamreal-tw/iamreal/verifier"
)

// Circuit returns the row of the circuit table called name, or with no name
// the last row of issuer: the one the sources build and a device proves with
// (spec/proof-verification.md, "Source and rebuilding"). current is false for
// an earlier row. No proving key of an earlier row is kept, so the generators
// keep its proofs from the published fixture instead of making them again.
func Circuit(issuer, name string) (row verifier.Circuit, current bool, err error) {
	var last verifier.Circuit
	for _, c := range verifier.AcceptedCircuits() {
		if c.Issuer != issuer {
			continue
		}
		last = c
		if c.Name == name {
			row = c
		}
	}
	if name == "" {
		row = last
	}
	if row.Name == "" {
		return row, false, fmt.Errorf("no circuit %q of issuer %s", name, issuer)
	}
	return row, row == last, nil
}

// Bytes derives fixture data from a public label. These bytes are only
// for synthetic cards, certificates, challenges and account openings.
func Bytes(label string, size int) []byte {
	data := make([]byte, size)
	stream := rand.NewChaCha8(sha256.Sum256([]byte("iamreal/test-fixtures/v1/" + label)))
	_, _ = stream.Read(data)
	return data
}

// RSAKey makes a reproducible, publicly derivable fixture key.
func RSAKey(label string, bits int) (*rsa.PrivateKey, error) {
	exponent := big.NewInt(65537)
	one := big.NewInt(1)
	prime := func(suffix string) *big.Int {
		data := Bytes(label+"/"+suffix, bits/16)
		data[0] |= 0xc0 // The product of the primes has the requested bit length.
		data[len(data)-1] |= 1
		candidate := new(big.Int).SetBytes(data)
		two := big.NewInt(2)
		for {
			phi := new(big.Int).Sub(candidate, one)
			if new(big.Int).Mod(phi, exponent).Sign() != 0 && candidate.ProbablyPrime(32) {
				return candidate
			}
			candidate.Add(candidate, two)
		}
	}
	p, q := prime("p"), prime("q")
	phi := new(big.Int).Mul(new(big.Int).Sub(p, one), new(big.Int).Sub(q, one))
	key := &rsa.PrivateKey{
		PublicKey: rsa.PublicKey{N: new(big.Int).Mul(p, q), E: 65537},
		D:         new(big.Int).ModInverse(exponent, phi),
		Primes:    []*big.Int{p, q},
	}
	if err := key.Validate(); err != nil {
		return nil, err
	}
	key.Precompute()
	return key, nil
}

// CardPEM encodes a synthetic 2048-bit card key as PKCS #8.
func CardPEM(label string) (string, error) {
	key, err := RSAKey(label, 2048)
	if err != nil {
		return "", err
	}
	p8, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return "", err
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: p8})), nil
}

// Publish copies the completed fixture set to the selected directory. The
// generators call it after every circuit input and record has been checked.
func Publish(from, to string) error {
	return fs.WalkDir(os.DirFS(from), ".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		target := filepath.Join(to, filepath.FromSlash(path))
		if entry.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := os.ReadFile(filepath.Join(from, filepath.FromSlash(path)))
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
}
