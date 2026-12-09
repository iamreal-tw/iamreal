//go:build iamrealnoir

package verifier

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"fmt"
)

//go:embed vk/card_proof_rs2048.vk vk/card_proof_rs4096.vk
var vkFiles embed.FS

// acceptedCircuits is the table of spec/record.md. When a circuit changes, a
// row is added; old rows stay.
var acceptedCircuits = []Circuit{
	{Name: "card_proof_rs2048", Issuer: "G2", Limbs: 18, ProofLength: ProofLength, VKSHA256: "816406c75c5422cefab5acd70276f3dc8ce5d269736aefd9795e230569bd3ac8"},
	{Name: "card_proof_rs4096", Issuer: "G3", Limbs: 35, ProofLength: ProofLength, VKSHA256: "bed43ed823a5273292150785bce9a24a24162711a25e8c3a4337a61bdc9f38c2"},
}

var noirVerificationKeys = make(map[string][]byte)

func (c Circuit) VerificationKey() []byte {
	return append([]byte(nil), noirVerificationKeys[c.VKSHA256]...)
}

func init() {
	for i := range acceptedCircuits {
		c := &acceptedCircuits[i]
		vk, err := vkFiles.ReadFile("vk/" + c.Name + ".vk")
		if err != nil {
			panic(err)
		}
		if sum := sha256.Sum256(vk); hex.EncodeToString(sum[:]) != c.VKSHA256 {
			panic(fmt.Sprintf("verification key of %s does not match its SHA-256", c.Name))
		}
		noirVerificationKeys[c.VKSHA256] = vk
	}
}
