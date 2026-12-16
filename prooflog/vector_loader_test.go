package prooflog_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/iamreal-tw/iamreal/verifier"
)

const vectorsDir = "../spec/vectors"

var proofLogs = map[string]verifier.ProofLog{"production": verifier.Production, "test": verifier.Test}

func proofLogOf(t *testing.T, name string) verifier.ProofLog {
	t.Helper()
	r, ok := proofLogs[name]
	if !ok {
		t.Fatalf("proof log %q", name)
	}
	return r
}

func load(t *testing.T, name string, v any) {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(vectorsDir, name))
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, v); err != nil {
		t.Fatalf("%s: %v", name, err)
	}
}
