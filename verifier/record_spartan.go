//go:build !iamrealnoir

package verifier

import "math/big"

// ParseRecordScopedID reads the identifier used by the record format.
func ParseRecordScopedID(s string) (Field, error) { return ParseScopedID(s) }

// recordFieldModulus is the order of the Tom-256 scalar field.
var recordFieldModulus, _ = new(big.Int).SetString("ffffffff00000001000000000000000000000000ffffffffffffffffffffffff", 16)
