package main

// spec/vectors/revocation-tree.json and spec/vectors/circuit-inputs.json:
// `prove` gives every path of these vectors, from the CRL files in them.

import (
	"bytes"
	"crypto/rsa"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/iamreal-tw/iamreal/crl"
)

const vectorsDir = "../../spec/vectors"

type vectorPath struct {
	Root     string   `json:"smt_root"`
	Siblings []string `json:"smt_siblings"`
	OldKey   string   `json:"smt_old_key"`
	OldValue string   `json:"smt_old_value"`
	IsOld0   bool     `json:"smt_is_old0"`
}

type testIssuer struct {
	Issuer  string `json:"issuer"`
	Bits    int    `json:"modulus_bits"`
	Modulus string `json:"modulus"`
}

// The CRLs of revocation-tree.json.
type vectorCRL struct {
	Name   string `json:"name"`
	Issuer string `json:"issuer"`
	CRL    string `json:"crl"`
	Root   string `json:"root"`
}

type treeVectors struct {
	Issuers []testIssuer `json:"issuers"`
	CRLs    []vectorCRL  `json:"crls"`
	Cases   []struct {
		Label  string      `json:"label"`
		CRL    string      `json:"crl"`
		Serial string      `json:"serial"`
		InTree bool        `json:"in_tree"`
		Path   *vectorPath `json:"path"`
	} `json:"cases"`
}

// crlsByName loads revocation-tree.json and indexes its CRLs by name.
func crlsByName(t *testing.T) (treeVectors, map[string]vectorCRL) {
	t.Helper()
	var fixtures, v treeVectors
	loadVectors(t, "revocation-tree.json", &fixtures)
	loadVectors(t, "revocation-tree-poseidon7.json", &v)
	v.Issuers = fixtures.Issuers
	m := map[string]vectorCRL{}
	for _, crl := range fixtures.CRLs {
		m[crl.Name] = crl
	}
	for i, expected := range v.CRLs {
		fixture, ok := m[expected.Name]
		if !ok {
			t.Fatalf("missing signed fixture %q", expected.Name)
		}
		fixture.Root = expected.Root
		v.CRLs[i] = fixture
		m[expected.Name] = fixture
	}
	return v, m
}

func loadVectors(t *testing.T, name string, v any) {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(vectorsDir, name))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, v); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
}

// keyFiles writes each test issuer's public key to a file, for -key-g2 and
// -key-g3.
func keyFiles(t *testing.T, issuers []testIssuer) map[string]string {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{}
	for _, i := range issuers {
		n, ok := new(big.Int).SetString(i.Modulus, 0)
		if !ok || n.BitLen() != i.Bits {
			t.Fatalf("test issuer %s: modulus %q", i.Issuer, i.Modulus)
		}
		der, err := x509.MarshalPKIXPublicKey(&rsa.PublicKey{N: n, E: 65537})
		if err != nil {
			t.Fatal(err)
		}
		f := filepath.Join(dir, i.Issuer+".der")
		if err := os.WriteFile(f, der, 0o644); err != nil {
			t.Fatal(err)
		}
		files[i.Issuer] = f
	}
	return files
}

// proveVector runs `iamreal-crl prove` on a CRL of the vectors.
func proveVector(t *testing.T, keys map[string]string, issuer string, crlHex string, serial string) (vectorPath, error) {
	t.Helper()
	der, err := hex.DecodeString(crlHex)
	if err != nil {
		t.Fatal(err)
	}
	f := filepath.Join(t.TempDir(), "list.crl")
	if err := os.WriteFile(f, der, 0o644); err != nil {
		t.Fatal(err)
	}
	var out, errs bytes.Buffer
	err = prove([]string{"-issuer", issuer, "-key-g2", keys["G2"], "-key-g3", keys["G3"], "-serial", serial, f}, &out, &errs)
	if err != nil {
		return vectorPath{}, err
	}
	var p vectorPath
	if err := json.Unmarshal(out.Bytes(), &p); err != nil {
		t.Fatal(err)
	}
	return p, nil
}

// The CLI writes the shortest hex spelling; vectors use 64 digits.
func pathNumber(t *testing.T, s string) *big.Int {
	t.Helper()
	n, ok := new(big.Int).SetString(s, 0)
	if !ok {
		t.Fatalf("not a number: %q", s)
	}
	return n
}

func sameNumber(t *testing.T, field, got, want string) {
	t.Helper()
	if pathNumber(t, got).Cmp(pathNumber(t, want)) != 0 {
		t.Errorf("%s: prove gives %s, the vector %s", field, got, want)
	}
}

func samePathShape(t *testing.T, got, want vectorPath) {
	t.Helper()
	sameNumber(t, "smt_old_key", got.OldKey, want.OldKey)
	sameNumber(t, "smt_old_value", got.OldValue, want.OldValue)
	if got.IsOld0 != want.IsOld0 {
		t.Errorf("smt_is_old0: prove gives %v, the vector %v", got.IsOld0, want.IsOld0)
	}
	if len(got.Siblings) != crl.Depth || len(want.Siblings) != crl.Depth {
		t.Fatalf("siblings: prove gives %d, the vector %d", len(got.Siblings), len(want.Siblings))
	}
	if pathNumber(t, got.Root).Sign() != pathNumber(t, want.Root).Sign() {
		t.Error("the roots disagree on whether the tree is empty")
	}
	for i := range got.Siblings {
		if pathNumber(t, got.Siblings[i]).Sign() != pathNumber(t, want.Siblings[i]).Sign() {
			t.Errorf("sibling %d: different subtree occupancy", i)
		}
	}
	sameNumber(t, "last sibling of proof", got.Siblings[crl.Depth-1], "0")
	sameNumber(t, "last sibling of vector", want.Siblings[crl.Depth-1], "0")
}

func samePathHashes(t *testing.T, got, want vectorPath) {
	t.Helper()
	sameNumber(t, "smt_root", got.Root, want.Root)
	if len(got.Siblings) != crl.Depth || len(want.Siblings) != crl.Depth {
		t.Fatalf("expected %d siblings: prove gives %d, vector gives %d", crl.Depth, len(got.Siblings), len(want.Siblings))
	}
	for i := range got.Siblings {
		sameNumber(t, fmt.Sprintf("smt_siblings[%d]", i), got.Siblings[i], want.Siblings[i])
	}
}

func TestVectorsRevocationTree(t *testing.T) {
	v, crls := crlsByName(t)
	keys := keyFiles(t, v.Issuers)
	if len(v.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range v.Cases {
		t.Run(c.Label, func(t *testing.T) {
			f, ok := crls[c.CRL]
			if !ok {
				t.Fatalf("no CRL %q", c.CRL)
			}
			got, err := proveVector(t, keys, f.Issuer, f.CRL, c.Serial)
			if c.InTree {
				if !errors.Is(err, crl.ErrInTree) {
					t.Errorf("in the tree: prove gives %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			samePathShape(t, got, *c.Path)
			samePathHashes(t, got, *c.Path)
			if c.Path.Root != f.Root {
				t.Errorf("the path's root %s is not the CRL's %s", c.Path.Root, f.Root)
			}
		})
	}
}

// The path of each case of circuit-inputs.json is the path of its
// certificate's serial number in the CRL it names.
func TestVectorsCircuitInputsPaths(t *testing.T) {
	tree, crls := crlsByName(t)
	var v struct {
		Issuers []testIssuer `json:"issuers"`
		Cases   []struct {
			Label       string     `json:"label"`
			Issuer      string     `json:"issuer"`
			Certificate string     `json:"certificate"`
			CRL         string     `json:"crl"`
			Path        vectorPath `json:"path"`
		} `json:"cases"`
	}
	loadVectors(t, "circuit-inputs.json", &v)
	if !reflect.DeepEqual(v.Issuers, tree.Issuers) {
		t.Fatal("the two files have different test issuers")
	}
	var circom struct {
		Cases []struct {
			CRL    string   `json:"crl"`
			Inputs []string `json:"public_inputs"`
		} `json:"cases"`
	}
	loadVectors(t, "circuit-inputs-circom.json", &circom)
	inputs := make(map[string][]string)
	for _, c := range circom.Cases {
		if _, exists := inputs[c.CRL]; exists {
			t.Fatalf("duplicate circom case for %q", c.CRL)
		}
		inputs[c.CRL] = c.Inputs
	}
	for _, name := range []string{"g2-leaf", "g2-empty", "g3-leaf", "g3-empty"} {
		if _, ok := inputs[name]; !ok {
			t.Fatalf("missing circom case for %q", name)
		}
	}
	limbs := make(map[string]int)
	for _, issuer := range tree.Issuers {
		limbs[issuer.Issuer] = (issuer.Bits + 119) / 120
	}
	keys := keyFiles(t, tree.Issuers)
	for _, c := range v.Cases {
		t.Run(c.Label, func(t *testing.T) {
			f, ok := crls[c.CRL]
			if !ok || f.Issuer != c.Issuer {
				t.Fatalf("no CRL %q of %s", c.CRL, c.Issuer)
			}
			der, err := hex.DecodeString(c.Certificate)
			if err != nil {
				t.Fatal(err)
			}
			cert, err := x509.ParseCertificate(der)
			if err != nil {
				t.Fatal(err)
			}
			got, err := proveVector(t, keys, f.Issuer, f.CRL, cert.SerialNumber.Text(16))
			if err != nil {
				t.Fatal(err)
			}
			samePathShape(t, got, c.Path)
			t.Run("root and sibling hashes", func(t *testing.T) {
				var expected *vectorPath
				for _, row := range tree.Cases {
					if row.CRL == c.CRL && !row.InTree && pathNumber(t, row.Serial).Cmp(cert.SerialNumber) == 0 {
						if expected != nil || row.Path == nil {
							t.Fatalf("expected one absence path for %s serial %x", c.CRL, cert.SerialNumber)
						}
						expected = row.Path
					}
				}
				if expected == nil {
					t.Fatalf("missing Poseidon7 path for %s serial %x", c.CRL, cert.SerialNumber)
				}
				samePathHashes(t, got, *expected)
				k := limbs[c.Issuer]
				public := inputs[c.CRL]
				if k == 0 || len(public) != k+5 {
					t.Fatalf("%s: got %d public inputs, expected %d + 5", c.CRL, len(public), k)
				}
				sameNumber(t, "circom public smt_root", got.Root, public[k])
				delete(inputs, c.CRL)
			})
		})
	}
	for name := range inputs {
		t.Errorf("circom inputs without matching fake card for %q", name)
	}
}

// The CRLs of revocation-tree.json, indexed one after another with hashes
// reused between those of one issuer key (crl.Indexer), in the order of the
// file and in the reverse order: each has the root of the vectors, and its
// line is the one crl.IndexFile gives it alone (#439).
func TestVectorRootsWithReuse(t *testing.T) {
	v, _ := crlsByName(t)
	if len(v.CRLs) == 0 {
		t.Fatal("no CRLs")
	}
	var keys []crl.NamedKey
	for _, i := range v.Issuers {
		n, ok := new(big.Int).SetString(i.Modulus, 0)
		if !ok {
			t.Fatalf("test issuer %s: modulus %q", i.Issuer, i.Modulus)
		}
		keys = append(keys, crl.NamedKey{Name: i.Issuer, Key: &rsa.PublicKey{N: n, E: 65537}})
	}
	for _, reversed := range []bool{false, true} {
		x := crl.NewIndexer(keys)
		for n := range v.CRLs {
			c := v.CRLs[n]
			if reversed {
				c = v.CRLs[len(v.CRLs)-1-n]
			}
			der, err := hex.DecodeString(c.CRL)
			if err != nil {
				t.Fatal(err)
			}
			got := x.IndexFile(der)
			if want := crl.IndexFile(der, keys); got != want {
				t.Fatalf("%s:\n got  %s want %s", c.Name, got.Line(), want.Line())
			}
			if got.Issuer != c.Issuer || "0x"+got.Root != c.Root {
				t.Errorf("%s: issuer %s root %s, want %s %s", c.Name, got.Issuer, got.Root, c.Issuer, c.Root)
			}
		}
	}
}
