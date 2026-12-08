package crl

import (
	"os"
	"testing"

	"github.com/consensys/gnark-crypto/ecc/secp256r1/fp"
)

func TestPoseidon7Vectors(t *testing.T) {
	var vectors struct {
		Permutations []struct{ Inputs, Outputs []string }
		Hashes       []struct {
			Inputs []string
			Hash   string
		}
		RevocationTree struct{ Collisions [][]string } `json:"revocation_tree"`
	}
	readJSON(t, "../spec/vectors/poseidon7.json", &vectors)
	state := func(inputs []string) (s [4]fp.Element) {
		for i, word := range inputs {
			s[i].SetBigInt(hexInt(t, word))
		}
		return
	}
	for _, v := range vectors.Permutations {
		params := branchParams
		if len(v.Inputs) == 4 {
			params = leafParams
		}
		if got := params.permute(state(v.Inputs)); got != state(v.Outputs) {
			t.Fatalf("width %d permutation", params.width)
		}
	}
	for _, v := range vectors.Hashes {
		s := state(v.Inputs)
		var got fp.Element
		switch len(v.Inputs) {
		case 2:
			got = hashBranch(s[0], s[1])
		case 3:
			got = leafParams.permute([4]fp.Element{{}, s[0], s[1], s[2]})[0]
		default:
			t.Fatal("unexpected hash arity")
		}
		expected := state([]string{v.Hash})
		if got != expected[0] {
			t.Errorf("hash of %v", v.Inputs)
		}
	}
	for _, pair := range vectors.RevocationTree.Collisions {
		if _, err := NewTree([]Key{mustKey(t, pair[0]), mustKey(t, pair[1])}); err == nil {
			t.Error("tree built despite path collision")
		}
	}
}

func TestEmbeddedPoseidonParameters(t *testing.T) {
	for file, got := range map[string]string{"poseidon7-t3.txt": branchWords, "poseidon7-t4.txt": leafWords} {
		want, err := os.ReadFile("../spec/vectors/" + file)
		if err != nil || string(want) != got {
			t.Fatalf("%s: regenerate using go generate ./crl", file)
		}
	}
}
