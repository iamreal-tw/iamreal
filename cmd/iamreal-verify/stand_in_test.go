package main

import (
	"github.com/iamreal-tw/iamreal/crl"
	"github.com/iamreal-tw/iamreal/prooflog"
	"github.com/iamreal-tw/iamreal/verifier"
)

type allVerify struct{}

func (allVerify) VerifyRecord(*verifier.Record) error { return nil }

type everyRoot struct{}

func (everyRoot) CRLDates(string, string) ([]verifier.Date, error) {
	d, _ := verifier.ParseDate("2026-11-16")
	e, _ := verifier.ParseDate("2027-01-01")
	return []verifier.Date{d, e}, nil
}

// fakeDeps verifies with pv and opens every archive as crls.
func fakeDeps(pv proofVerifier, crls prooflog.CRLArchive) deps {
	return deps{
		verifier: func(verifier.Config) (proofVerifier, error) { return pv, nil },
		archive: func(crlFiles, bool, func(string)) (prooflog.CRLArchive, []crl.IndexMismatch, error) {
			return crls, nil, nil
		},
	}
}
