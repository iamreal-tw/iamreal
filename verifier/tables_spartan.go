package verifier

// MaxProofLength is the longest proof in the accepted circuit table.
const MaxProofLength = 113003

// acceptedCircuits is the table of spec/proof-verification.md. After launch,
// adding a circuit adds a row, keeping the rows used by published records.
var acceptedCircuits = []Circuit{
	{Name: "card_proof_rs2048", Issuer: "G2", Limbs: 18, ProofLength: 112459, VKSHA256: "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1"},
	{Name: "card_proof_rs4096", Issuer: "G3", Limbs: 35, ProofLength: MaxProofLength, VKSHA256: "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35"},
	{Name: "card_proof_rs2048_v2", Issuer: "G2", Limbs: 18, ProofLength: 112459, VKSHA256: "c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46"},
	{Name: "card_proof_rs4096_v2", Issuer: "G3", Limbs: 35, ProofLength: MaxProofLength, VKSHA256: "dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a"},
}
