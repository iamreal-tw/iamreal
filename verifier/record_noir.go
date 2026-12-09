//go:build iamrealnoir

package verifier

// The frozen format is used by the Noir comparison and the pre-migration
// Worker and device integration tests.
const (
	ProofLength     = 14656
	ProofTextLength = 19544
	MaxProofLength  = ProofLength
)

// ParseRecordScopedID reads the identifier used by this build's record format.
func ParseRecordScopedID(s string) (Field, error) { return ParseNoirScopedID(s) }

var recordFieldModulus = noirFieldModulus
