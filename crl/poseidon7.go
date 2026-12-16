package crl

import (
	_ "embed"
	"encoding/hex"
	"strings"

	"github.com/consensys/gnark-crypto/ecc/secp256r1/fp"
)

const rounds = 54

type parameters struct {
	width     int
	constants []fp.Element
	mds       []fp.Element
}

func readParameters(width int, text string) parameters {
	words := strings.Fields(text)
	if len(words) != width*(rounds+width) {
		panic("wrong Poseidon parameter count")
	}
	values := make([]fp.Element, len(words))
	for i, word := range words {
		raw, err := hex.DecodeString(word)
		if err != nil || values[i].SetBytesCanonical(raw) != nil {
			panic("invalid Poseidon field element")
		}
	}
	return parameters{width, values[:rounds*width], values[rounds*width:]}
}

// go:embed takes files from this package directory. The tests check these
// copies against the outputs in spec/vectors.
//go:generate cp ../spec/vectors/poseidon7-t3.txt ../spec/vectors/poseidon7-t4.txt .

//go:embed poseidon7-t3.txt
var branchWords string

//go:embed poseidon7-t4.txt
var leafWords string

var branchParams = readParameters(3, branchWords)
var leafParams = readParameters(4, leafWords)

// permute operates on the first width coordinates. Each MDS row gives
// one output coordinate of the new state.
func (p *parameters) permute(state [4]fp.Element) [4]fp.Element {
	for round := range rounds {
		for i := range p.width {
			x := &state[i]
			x.Add(x, &p.constants[round*p.width+i])
			if i == 0 || round < 4 || round >= rounds-4 {
				var square, fourth fp.Element
				square.Square(x)
				fourth.Square(&square)
				x.Mul(x, &square).Mul(x, &fourth)
			}
		}
		var next [4]fp.Element
		for row := range p.width {
			for col := range p.width {
				var term fp.Element
				term.Mul(&p.mds[row*p.width+col], &state[col])
				next[row].Add(&next[row], &term)
			}
		}
		state = next
	}
	return state
}

func hashBranch(left, right fp.Element) fp.Element {
	return branchParams.permute([4]fp.Element{{}, left, right})[0]
}

func hashLeaf(key fp.Element) fp.Element {
	return leafParams.permute([4]fp.Element{{}, key, one, one})[0]
}
