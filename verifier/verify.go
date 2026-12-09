package verifier

import (
	"fmt"
	"math/big"
)

// Verifier verifies records by passing their proofs and reconstructed public
// inputs to the proof verification command. Close releases its resources.
type Verifier struct {
	cfg     Config
	issuers map[string]*big.Int
	engine  proofEngine
}

// Rejection is the error of a record that does not verify: the reason code
// `proof` of the record rules. Every other error from VerifyRecord means the
// verifier itself could not run and says nothing about the record.
type Rejection struct{ Reason string }

func (e *Rejection) Error() string { return "proof: " + e.Reason }

func reject(format string, args ...any) error {
	return &Rejection{Reason: fmt.Sprintf(format, args...)}
}

// PublicInputs rebuilds the public inputs of r's proof from r's fields and
// the tables compiled into the program, in the circuit's order
// (spec/record.md, step 2; spec/proof-verification.md, "Public inputs"). It
// also returns the circuit whose verification key has SHA-256 r.Circuit,
// after checking that it is accepted and goes with r.Issuer (step 1). An
// error is a Rejection.
func PublicInputs(r *Record) (Circuit, []Field, error) {
	return publicInputs(r, productionModuli())
}

// PublicInputs is the function PublicInputs with the verifier's issuer table.
func (v *Verifier) PublicInputs(r *Record) (Circuit, []Field, error) {
	return publicInputs(r, v.issuers)
}

func productionModuli() map[string]*big.Int {
	m := map[string]*big.Int{}
	for _, is := range productionIssuers {
		m[is.Name] = is.Modulus
	}
	return m
}

func publicInputs(r *Record, issuers map[string]*big.Int) (Circuit, []Field, error) {
	c, err := recordCircuit(r)
	if err != nil {
		return c, nil, err
	}
	inputs, err := cardProofInputs(r, c, issuers)
	return c, inputs, err
}

func recordCircuit(r *Record) (Circuit, error) {
	c, ok := LookupCircuit(r.Circuit)
	if !ok {
		return c, reject("circuit %s is not accepted", r.Circuit)
	}
	if c.Issuer != r.Issuer {
		return c, reject("circuit %s is not the circuit of issuer %s", c.Name, r.Issuer)
	}
	return c, nil
}

func cardProofInputs(r *Record, c Circuit, issuers map[string]*big.Int) ([]Field, error) {
	modulus, ok := issuers[r.Issuer]
	if !ok {
		return nil, reject("unknown issuer %s", r.Issuer)
	}
	limbs, err := ModulusLimbs(modulus, c.Limbs)
	if err != nil {
		return nil, reject("issuer %s: %v", r.Issuer, err)
	}
	root, err := ParseFieldHex(r.SMTRoot)
	if err != nil {
		return nil, reject("smt_root: %v", err)
	}
	date, err := ParseChallenge(r.Challenge)
	if err != nil {
		return nil, reject("%v", err)
	}
	nullifier, err := ParseRecordScopedID(r.ScopedID)
	if err != nil {
		return nil, reject("%v", err)
	}
	scope, err := ScopePacked(r.ScopeString)
	if err != nil {
		return nil, reject("%v", err)
	}
	code := DeclarationCodePacked(DeclarationCode(r.ScopeString, r.Accounts, r.Challenge))
	return append(limbs, root, currentTimeField(date), nullifier, scope, code), nil
}

// EncodePublicInputs writes public inputs as required by the verification command: each a
// 32-byte big-endian integer, concatenated.
func EncodePublicInputs(inputs []Field) []byte {
	out := make([]byte, 0, 32*len(inputs))
	for _, f := range inputs {
		out = append(out, f[:]...)
	}
	return out
}

// VerifyRecord verifies a record whose line is well formed: steps 1 to 3 of
// spec/record.md, "Verifying a record", with the checks of
// spec/proof-verification.md around the verification command. It returns nil if the record
// verifies, a *Rejection if it does not, and any other error if the verifier
// could not run.
func (v *Verifier) VerifyRecord(r *Record) error {
	c, err := recordCircuit(r)
	if err != nil {
		return err
	}
	proof, err := r.ProofBytes()
	if err != nil {
		return reject("%v", err)
	}
	if err := checkProofLength(c, proof); err != nil {
		return err
	}
	inputs, err := cardProofInputs(r, c, v.issuers)
	if err != nil {
		return err
	}
	return v.verifyProof(c, proof, inputs)
}

// VerifyProof verifies proof after checking the selected circuit's byte length,
// public input count, and field range.
func (v *Verifier) VerifyProof(c Circuit, proof []byte, inputs []Field) error {
	if err := checkProofLength(c, proof); err != nil {
		return err
	}
	return v.verifyProof(c, proof, inputs)
}

func checkProofLength(c Circuit, proof []byte) error {
	if len(proof) != c.ProofLength {
		return reject("proof of %d bytes, expected %d", len(proof), c.ProofLength)
	}
	return nil
}

func (v *Verifier) verifyProof(c Circuit, proof []byte, inputs []Field) error {
	if len(inputs) != c.PublicInputCount() {
		return reject("%d public inputs, expected %d", len(inputs), c.PublicInputCount())
	}
	for i, f := range inputs {
		if err := CheckField(f); err != nil {
			return reject("public input %d: %v", i, err)
		}
	}
	return v.runProof(c, proof, EncodePublicInputs(inputs))
}
