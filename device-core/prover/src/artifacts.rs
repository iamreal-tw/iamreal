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
        witness_data: bytes_of_hex(b"3baecfa4374787d189d38d9fc487d5bfa59b666f3355623e098e1e45b6a19a37"),
        proving_key: bytes_of_hex(b"abf298435351642c48b35ff563f99a384ebddfba86ee2af6a1f979bbb1375811"),
        verification_key: bytes_of_hex(b"c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46"),
    },
    rs4096: CircuitFiles {
        witness_data: bytes_of_hex(b"880f4d692935d73f04d926da1240b3b51f4d37073c0fb9efc3761410c930ca8e"),
        proving_key: bytes_of_hex(b"cee2f58fd65b8ef097e660543680a14dfb8575e4f6b643037620378df5b4cfe5"),
        verification_key: bytes_of_hex(b"dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a"),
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
