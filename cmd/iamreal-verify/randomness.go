//go:build iamrealnoir

package main

import (
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"

	"github.com/iamreal-tw/iamreal/verifier"
)

// warnRepeatedRandomness compares the randomness-only groups from
// spec/vectors/proof-randomness.json across all records in a well-formed log.
func warnRepeatedRandomness(w io.Writer, records []*verifier.Record) {
	const fieldBytes = 32
	groups := []struct {
		name       string
		start, end int
		first      map[string]uint64
		repeats    map[uint64][]uint64
	}{
		{"Gemini", 8, 12, make(map[string]uint64), make(map[uint64][]uint64)},
		{"Libra commitment", 44, 48, make(map[string]uint64), make(map[uint64][]uint64)},
		{"Libra:Sum", 48, 49, make(map[string]uint64), make(map[uint64][]uint64)},
	}
	for _, record := range records {
		proof, _ := record.ProofBytes() // the proof encoding and length were checked by ReadFile
		for i := range groups {
			group := &groups[i]
			value := proof[group.start*fieldBytes : group.end*fieldBytes]
			first, seen := group.first[string(value)]
			if !seen {
				group.first[string(value)] = record.Seq
				continue
			}
			group.repeats[first] = append(group.repeats[first], record.Seq)
		}
	}
	for _, group := range groups {
		firsts := make([]uint64, 0, len(group.repeats))
		for first := range group.repeats {
			firsts = append(firsts, first)
		}
		slices.Sort(firsts)
		for _, first := range firsts {
			seqs := []string{strconv.FormatUint(first, 10)}
			for _, seq := range group.repeats[first] {
				seqs = append(seqs, strconv.FormatUint(seq, 10))
			}
			fmt.Fprintf(w, "iamreal-verify: warning: repeated proof randomness: %s in records %s\n", group.name, strings.Join(seqs, ", "))
		}
	}
}

type proofDiagnostics struct {
	proofVerifier
	records []*verifier.Record
}

func (d *proofDiagnostics) VerifyRecord(record *verifier.Record) error {
	d.records = append(d.records, record)
	return d.proofVerifier.VerifyRecord(record)
}

func (d *proofDiagnostics) report(w io.Writer, wellFormedLog bool) {
	if wellFormedLog {
		warnRepeatedRandomness(w, d.records)
	}
	d.records = nil
}

func (*proofDiagnostics) summarize(io.Writer) {}
