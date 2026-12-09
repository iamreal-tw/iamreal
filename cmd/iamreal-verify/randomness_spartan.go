//go:build !iamrealnoir

package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"

	"github.com/iamreal-tw/iamreal/verifier"
)

const (
	spartanScalarBytes = 32
	spartanPointBytes  = 33
	spartanHyraxCols   = 1024
	spartanWitnessRows = 2048
)

// The order here matches the serialized IPA arguments and instances.
var spartanIPAFields = [...]string{
	"ipa_proof_outer.delta", "ipa_proof_outer.beta", "ipa_proof_outer.z_beta",
	"ipa_instance_outer.comm_a_vec",
	"ipa_proof_inner.delta", "ipa_proof_inner.beta", "ipa_proof_inner.z_beta",
	"ipa_instance_inner.comm_a_vec",
	"eval_arg.ipa.delta", "eval_arg.ipa.beta", "eval_arg.ipa.z_beta",
}

type spartanRandomness struct {
	seq  uint64
	rows []byte
	// Points use all 33 bytes. Scalars occupy the first 32.
	ipa [len(spartanIPAFields)][spartanPointBytes]byte
}

// proofLayout walks the pinned fixed-int bincode serialization. The diagnostic
// checks the layout of the two card circuits. The Rust verifier checks the proof.
type proofLayout struct {
	rest []byte
	bad  bool
}

func (p *proofLayout) take(n int) []byte {
	if n > len(p.rest) {
		p.bad = true
		return nil
	}
	b := p.rest[:n]
	p.rest = p.rest[n:]
	return b
}

func (p *proofLayout) expectUint(want uint64) {
	if b := p.take(8); b == nil || binary.LittleEndian.Uint64(b) != want {
		p.bad = true
	}
}

func (p *proofLayout) vector(count, elemBytes int) []byte {
	p.expectUint(uint64(count))
	return p.take(count * elemBytes)
}

func (p *proofLayout) expectAbsent() {
	if b := p.take(1); b == nil || b[0] != 0 {
		p.bad = true
	}
}

// readSpartanRandomness follows R1CSSNARK in Spartan2 at 0578977f. See
// docs/proof-randomness.md for the field order, sizes and expected dimensions.
func readSpartanRandomness(proof []byte, circuit verifier.Circuit) (spartanRandomness, bool) {
	var fields spartanRandomness
	if len(proof) != circuit.ProofLength {
		return fields, false
	}
	p := proofLayout{rest: proof}

	// SplitR1CSInstance: the two optional commitments are absent.
	p.expectAbsent() // comm_W_shared
	p.expectAbsent() // comm_W_precommitted
	rows := p.vector(spartanWitnessRows, spartanPointBytes)
	p.expectUint(0) // num_shared
	p.expectUint(0) // num_precommitted
	p.expectUint(spartanWitnessRows * spartanHyraxCols)
	p.expectAbsent() // blind_vars
	p.vector(circuit.PublicInputCount(), spartanScalarBytes)
	p.expectUint(0) // challenges

	next := 0
	save := func(size int) {
		copy(fields.ipa[next][:], p.take(size))
		next++
	}
	ipa := func(size int) {
		save(spartanPointBytes)            // delta
		save(spartanPointBytes)            // beta
		p.vector(size, spartanScalarBytes) // z_vec
		p.take(spartanScalarBytes)         // z_delta
		save(spartanScalarBytes)           // z_beta
	}
	sumcheck := func(rounds, degree int) {
		p.expectUint(uint64(rounds))
		for range rounds {
			p.vector(degree, spartanScalarBytes) // compressed round coefficients
		}
		ipa(rounds * degree)
		save(spartanPointBytes)                     // comm_a_vec
		p.vector(rounds*degree, spartanScalarBytes) // b_vec
		p.take(spartanScalarBytes)                  // c
	}
	sumcheck(21, 3)
	p.take(3 * spartanScalarBytes) // claims_outer
	sumcheck(22, 2)
	p.take(spartanScalarBytes) // eval_W
	ipa(spartanHyraxCols)      // eval_arg.ipa

	if p.bad || len(p.rest) != 0 {
		return spartanRandomness{}, false
	}
	// Keep the row commitments without retaining the rest of the decoded proof.
	fields.rows = bytes.Clone(rows)
	return fields, true
}

func reportProofDiagnostics(w io.Writer, records []*verifier.Record) {
	// Record parsing requires canonical base64, so equal proof strings carry
	// the same bytes. Compare only the first occurrence of each proof.
	seenProofs := make(map[string]struct{})
	var proofs []spartanRandomness
	for _, record := range records {
		if _, ok := seenProofs[record.Proof]; ok {
			continue
		}
		circuit, ok := verifier.LookupCircuit(record.Circuit)
		if !ok {
			continue
		}
		proof, err := record.ProofBytes()
		if err != nil {
			continue
		}
		if fields, ok := readSpartanRandomness(proof, circuit); ok {
			seenProofs[record.Proof] = struct{}{}
			fields.seq = record.Seq
			proofs = append(proofs, fields)
		}
	}
	if len(proofs) < 2 {
		return
	}

	// Compare one field at a time to reuse a single index across all rows.
	first := make(map[[spartanPointBytes]byte]uint64, len(proofs))
	warn := func(name string, value func(*spartanRandomness) [spartanPointBytes]byte) {
		clear(first)
		repeats := make(map[uint64][]uint64)
		for i := range proofs {
			proof := &proofs[i]
			key := value(proof)
			if seq, ok := first[key]; ok {
				repeats[seq] = append(repeats[seq], proof.seq)
			} else {
				first[key] = proof.seq
			}
		}
		seqs := make([]uint64, 0, len(repeats))
		for seq := range repeats {
			seqs = append(seqs, seq)
		}
		slices.Sort(seqs)
		for _, seq := range seqs {
			numbers := []string{strconv.FormatUint(seq, 10)}
			for _, other := range repeats[seq] {
				numbers = append(numbers, strconv.FormatUint(other, 10))
			}
			fmt.Fprintf(w, "iamreal-verify: warning: repeated proof randomness: %s in records %s\n", name, strings.Join(numbers, ", "))
		}
	}
	for row := range spartanWitnessRows {
		warn(fmt.Sprintf("comm_W_rest[%d]", row), func(p *spartanRandomness) [spartanPointBytes]byte {
			return [spartanPointBytes]byte(p.rows[row*spartanPointBytes:])
		})
	}
	for i, name := range spartanIPAFields {
		warn(name, func(p *spartanRandomness) [spartanPointBytes]byte { return p.ipa[i] })
	}
}
