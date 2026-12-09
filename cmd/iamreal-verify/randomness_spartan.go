//go:build !iamrealnoir

package main

import (
	"bytes"
	"encoding/binary"
	"errors"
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
	if p.bad || n > len(p.rest) {
		p.bad = true
		return nil
	}
	b := p.rest[:n]
	p.rest = p.rest[n:]
	return b
}

// count bounds a length by the remaining bytes before converting it to int.
func (p *proofLayout) count(minElemBytes int) int {
	b := p.take(8)
	if b == nil {
		return 0
	}
	count := binary.LittleEndian.Uint64(b)
	if count > uint64(len(p.rest)/minElemBytes) {
		p.bad = true
		return 0
	}
	return int(count)
}

func (p *proofLayout) vector(elemBytes int) []byte {
	return p.take(p.count(elemBytes) * elemBytes)
}

func (p *proofLayout) present() bool {
	b := p.take(1)
	if b == nil || b[0] > 1 {
		p.bad = true
		return false
	}
	return b[0] == 1
}

// readSpartanRandomness follows R1CSSNARK in Spartan2 at 0578977f. See
// docs/proof-randomness.md for the field order and sizes.
func readSpartanRandomness(proof []byte) (spartanRandomness, bool) {
	var fields spartanRandomness
	p := proofLayout{rest: proof}

	if p.present() {
		p.vector(spartanPointBytes) // comm_W_shared
	}
	if p.present() {
		p.vector(spartanPointBytes) // comm_W_precommitted
	}
	rows := p.vector(spartanPointBytes) // comm_W_rest
	p.take(3 * 8)                       // num_shared, num_precommitted, num_rest
	if p.present() {                    // blind_vars
		for range 4 {
			// bellpepper-core AllocatedNum: Option<Scalar> then Variable(Index).
			if p.present() {
				p.take(spartanScalarBytes)
			}
			p.take(4 + 8) // fixed-int enum discriminant and usize index
		}
	}
	p.vector(spartanScalarBytes) // public_values
	p.vector(spartanScalarBytes) // challenges

	next := 0
	save := func(size int) {
		copy(fields.ipa[next][:], p.take(size))
		next++
	}
	ipa := func() {
		save(spartanPointBytes)      // delta
		save(spartanPointBytes)      // beta
		p.vector(spartanScalarBytes) // z_vec
		p.take(spartanScalarBytes)   // z_delta
		save(spartanScalarBytes)     // z_beta
	}
	sumcheck := func() {
		for range p.count(8) { // each round begins with its coefficient count
			p.vector(spartanScalarBytes) // compressed round coefficients
		}
		ipa()
		save(spartanPointBytes)      // comm_a_vec
		p.vector(spartanScalarBytes) // b_vec
		p.take(spartanScalarBytes)   // c
	}
	sumcheck()                     // sc_proof_outer and its IPA
	p.take(3 * spartanScalarBytes) // claims_outer
	sumcheck()                     // sc_proof_inner and its IPA
	p.take(spartanScalarBytes)     // eval_W
	ipa()                          // eval_arg.ipa

	if p.bad || len(p.rest) != 0 {
		return spartanRandomness{}, false
	}
	// Keep the row commitments without retaining the rest of the decoded proof.
	fields.rows = bytes.Clone(rows)
	return fields, true
}

type proofDiagnostics struct {
	proofVerifier
	seen            map[string]struct{}
	proofs          []spartanRandomness
	checked         int
	retransmissions int
	incomplete      []uint64
	warnings        int
}

func (d *proofDiagnostics) VerifyRecord(record *verifier.Record) error {
	err := d.proofVerifier.VerifyRecord(record)
	var rejected *verifier.Rejection
	if err != nil && !errors.As(err, &rejected) {
		return err
	}
	d.inspect(record, err == nil)
	return err
}

func (d *proofDiagnostics) inspect(record *verifier.Record, verified bool) {
	// Canonical base64 lets us identify byte-for-byte retransmissions.
	if _, ok := d.seen[record.Proof]; ok {
		if verified {
			d.retransmissions++
		}
		return
	}
	if proof, err := record.ProofBytes(); err == nil {
		if fields, ok := readSpartanRandomness(proof); ok {
			if d.seen == nil {
				d.seen = make(map[string]struct{})
			}
			d.seen[record.Proof] = struct{}{}
			fields.seq = record.Seq
			d.proofs = append(d.proofs, fields)
			if verified {
				d.checked++
			}
			return
		}
	}
	if verified {
		d.incomplete = append(d.incomplete, record.Seq)
	}
}

// summarize is written after all command diagnostics, including repeat warnings.
func (d *proofDiagnostics) summarize(w io.Writer) {
	total := d.checked + d.retransmissions + len(d.incomplete)
	fmt.Fprintf(w, "iamreal-verify: proof randomness: %d verified, %d checked, %d retransmitted, %d incomplete, %d warnings\n",
		total, d.checked, d.retransmissions, len(d.incomplete), d.warnings)
}

func (d *proofDiagnostics) report(w io.Writer, _ bool) {
	d.seen = nil // The proof strings are no longer needed.
	for _, seq := range d.incomplete {
		fmt.Fprintf(w, "iamreal-verify: proof randomness check incomplete for record %d\n", seq)
	}
	proofs := d.proofs
	d.proofs = nil
	if len(proofs) < 2 {
		return
	}

	// Compare one field at a time to reuse a single index across all rows.
	first := make(map[[spartanPointBytes]byte]uint64, len(proofs))
	warn := func(name string, value func(*spartanRandomness) []byte) {
		clear(first)
		repeats := make(map[uint64][]uint64)
		for i := range proofs {
			proof := &proofs[i]
			field := value(proof)
			if field == nil {
				continue
			}
			var key [spartanPointBytes]byte
			copy(key[:], field)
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
			d.warnings++
			fmt.Fprintf(w, "iamreal-verify: warning: repeated proof randomness: %s in records %s\n", name, strings.Join(numbers, ", "))
		}
	}
	var rowBytes int
	for i := range proofs {
		rowBytes = max(rowBytes, len(proofs[i].rows))
	}
	for offset := 0; offset < rowBytes; offset += spartanPointBytes {
		warn(fmt.Sprintf("comm_W_rest[%d]", offset/spartanPointBytes), func(p *spartanRandomness) []byte {
			if offset >= len(p.rows) {
				return nil
			}
			return p.rows[offset : offset+spartanPointBytes]
		})
	}
	for i, name := range spartanIPAFields {
		warn(name, func(p *spartanRandomness) []byte { return p.ipa[i][:] })
	}
}
