//! The app's proving key and the data for the linked circom calculator.
//! The core checks both before use (ADR-0035). The verification-key digest
//! identifies the circuit in the record.

use iamreal_device_checks::{hash::Sha256, hex::bytes_of_hex, issuers::IssuerName};

#[derive(Clone, Copy)]
pub struct CircuitFiles {
    pub witness_data: [u8; 32],
    pub proving_key: [u8; 32],
    pub verification_key: [u8; 32],
}

#[derive(Clone, Copy)]
pub struct Artifacts {
    pub rs2048: CircuitFiles,
    pub rs4096: CircuitFiles,
}

// Witness data comes from the pinned circom build with --c --no_asm.
// Proving-key digests come from circuits/card-proof/artifacts.sha256 and
// verification-key digests from spec/proof-verification.md.
pub const BUILT_IN: Artifacts = Artifacts {
    rs2048: CircuitFiles {
        witness_data: bytes_of_hex(b"47fbf2250c882961249fd28d49d5aac42267d78445521283d5f304373c4a3733"),
        proving_key: bytes_of_hex(b"bee591ddab9fd9090989aa7daf8928f92bea5d39d69d45d961f5a7f425c48f12"),
        verification_key: bytes_of_hex(b"0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1"),
    },
    rs4096: CircuitFiles {
        witness_data: bytes_of_hex(b"d25eefbe36050941d6aac8c417facadf311e6967406fcbf32d0c4843120f2a27"),
        proving_key: bytes_of_hex(b"3217b764d89861d100ba4d68430f4f2a2defb7b8a710ca7583500bf2192cf1d8"),
        verification_key: bytes_of_hex(b"fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35"),
    },
};

impl Artifacts {
    pub fn circuit_of(&self, issuer: IssuerName) -> &CircuitFiles {
        match issuer {
            IssuerName::G2 => &self.rs2048,
            IssuerName::G3 => &self.rs4096,
        }
    }

    pub fn match_files(
        &self,
        issuer: IssuerName,
        witness_data: &[u8],
        proving_key: &[u8],
        sha256: &mut impl Sha256,
    ) -> bool {
        let files = self.circuit_of(issuer);
        sha256.sha256(witness_data) == files.witness_data
            && sha256.sha256(proving_key) == files.proving_key
    }
}
