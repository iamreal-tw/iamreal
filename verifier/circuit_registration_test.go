package verifier

import (
	"encoding/json"
	"errors"
	"os"
	"testing"
)

// circuit_registration of spec/vectors/record.json: an issuer that has a
// circuit gets a second one, and the records of the first stay valid.
func TestVectorsCircuitRegistration(t *testing.T) {
	type row struct {
		Circuit    string `json:"circuit"`
		Issuer     string `json:"issuer"`
		ProofBytes int    `json:"proof_bytes"`
	}
	var file struct {
		V struct {
			InitialTable []row    `json:"initial_table"`
			AddedRow     row      `json:"added_row"`
			ProofLog     string   `json:"proof_log"`
			Lines        []string `json:"lines"`
			Expected     struct {
				FileWellFormed bool     `json:"file_well_formed"`
				RecordResults  []string `json:"record_results"`
				VerifierCalls  []int    `json:"verifier_calls"`
			} `json:"expected"`
		} `json:"circuit_registration"`
	}
	data, err := os.ReadFile("../spec/vectors/record.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	v := file.V
	if v.ProofLog != "production" || !v.Expected.FileWellFormed || len(v.Lines) != 2 || len(v.Expected.RecordResults) != 2 {
		t.Fatal("the vector is not of the form this test reads")
	}
	defer func(saved []Circuit) { acceptedCircuits = saved }(acceptedCircuits)
	circuit := func(r row) Circuit {
		return Circuit{Name: r.Circuit[:4], Issuer: r.Issuer, Limbs: 35, ProofLength: r.ProofBytes, VKSHA256: r.Circuit}
	}
	table := []Circuit{}
	for _, r := range v.InitialTable {
		table = append(table, circuit(r))
	}
	for name, accepted := range map[string][]Circuit{
		"initial table":  table,
		"with added row": append(append([]Circuit(nil), table...), circuit(v.AddedRow)),
	} {
		t.Run(name, func(t *testing.T) {
			acceptedCircuits = accepted
			// There is no command to run, so a record whose proof would be
			// verified gives another error than a Rejection.
			ver := &Verifier{cfg: Config{SpartanVerify: t.TempDir() + "/none", KeyDir: t.TempDir()}, issuers: productionModuli()}
			ver.engine.workers = map[string]*spartanProcess{}
			var calls []int
			for i, line := range v.Lines {
				r, err := ParseLine([]byte(line), Production)
				if err != nil {
					t.Fatalf("line %d: %v", i+1, err)
				}
				var rejection *Rejection
				reached := !errors.As(ver.VerifyRecord(r), &rejection)
				if reached {
					calls = append(calls, i+1)
				}
				if want := v.Expected.RecordResults[i] == "valid"; reached != want {
					t.Errorf("record %d: reached the proof verifier %v, want %v (%v)", i+1, reached, want, rejection)
				}
			}
			if len(calls) != len(v.Expected.VerifierCalls) || calls[0] != v.Expected.VerifierCalls[0] {
				t.Errorf("proof verifier called for %v, want %v", calls, v.Expected.VerifierCalls)
			}
		})
	}
}
