//! What is pinned for each card circuit, in the order of the circuit table
//! of spec/proof-verification.md. The published key's SHA-256 is that
//! table's `circuit`; the proof length and the number of public inputs are
//! that table's. `spartan-verify-stream check` derives
//! the other three values from the published key and compares them with
//! these.

#[derive(Clone, Copy)]
pub struct Pin {
    /// SHA-256 of the published key file: the record's `circuit`.
    pub published_sha256: [u8; 32],
    /// What Spartan2 absorbs into the transcript for this key: the
    /// published file's SHA3-256.
    pub transcript_digest: [u8; 32],
    /// SHA-256 and length of the compact key.
    pub compact_sha256: [u8; 32],
    pub compact_len: usize,
    pub proof_len: usize,
    pub input_count: usize,
}

pub const PINS: [Pin; 4] = [
    // G2, card_proof_rs2048
    Pin {
        published_sha256: hex("0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1"),
        transcript_digest: hex("e7120d3588d36c4eeac50e2858538f89f2b7c48c06120998d15f26633c6af12d"),
        compact_sha256: hex("d17ed040030038bbc8bf364fe0f84da13e0f0ffd550a6a4059e34a4ba2ea62d5"),
        compact_len: 38_783_893,
        proof_len: 112_459,
        input_count: 23,
    },
    // G3, card_proof_rs4096
    Pin {
        published_sha256: hex("fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35"),
        transcript_digest: hex("3a3726da0142feeb1c44538c19b65ae160069c83b28897c0916a5fc898155bb0"),
        compact_sha256: hex("6042d4b79837c9d8335f98cbe9a0642aee85dcb8664eb714fc60e27e48d78e78"),
        compact_len: 46_812_054,
        proof_len: 113_003,
        input_count: 40,
    },
    // G2, card_proof_rs2048_v2
    Pin {
        published_sha256: hex("c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46"),
        transcript_digest: hex("fb27b36c872a57bb1389c725cd9af8b492c1dd436358aace42038563f1e665ea"),
        compact_sha256: hex("eda8cc6ffec32d30f2cc4097876acb730bcfb041e7317da7bb4ac6fddad78282"),
        compact_len: 38_817_334,
        proof_len: 112_459,
        input_count: 23,
    },
    // G3, card_proof_rs4096_v2
    Pin {
        published_sha256: hex("dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a"),
        transcript_digest: hex("4ae567fd1a0fad097ff5d5b26c980155ccce40299f4933655ea9ef1af787886e"),
        compact_sha256: hex("c4ce20fdb31fd38dd8760fc905a830d925e40916ba69fd5145e7530f0cdc698d"),
        compact_len: 46_858_919,
        proof_len: 113_003,
        input_count: 40,
    },
];

#[cfg(feature = "test-entries")]
impl Pin {
    /// For tests and the comparison only: a pin that takes `blob` at its
    /// word (its own length and SHA-256, the digests its header states),
    /// for a compact key that is not a card circuit's.
    pub fn stated_by(blob: &[u8], proof_len: usize, input_count: usize) -> crate::Result<Pin> {
        use sha2::{Digest, Sha256};
        let key = crate::compact::parse(blob)?;
        Ok(Pin {
            published_sha256: key.sha256,
            transcript_digest: key.transcript_digest,
            compact_sha256: Sha256::digest(blob).into(),
            compact_len: blob.len(),
            proof_len,
            input_count,
        })
    }
}

pub fn for_circuit(published_sha256: &[u8; 32]) -> Option<&'static Pin> {
    PINS.iter()
        .find(|pin| &pin.published_sha256 == published_sha256)
}

const fn hex(text: &str) -> [u8; 32] {
    const fn nibble(c: u8) -> u8 {
        match c {
            b'0'..=b'9' => c - b'0',
            b'a'..=b'f' => c - b'a' + 10,
            _ => panic!("expected lowercase hexadecimal"),
        }
    }
    let text = text.as_bytes();
    assert!(text.len() == 64);
    let mut out = [0; 32];
    let mut i = 0;
    while i < 32 {
        out[i] = nibble(text[2 * i]) << 4 | nibble(text[2 * i + 1]);
        i += 1;
    }
    out
}
