//! Feed the linked circom calculator canonical field values. No JSON or
//! files are needed for a private witness.

use iamreal_device_checks::{
    circuit_inputs::CircuitInputs,
    field::{Fe, fe_of_u64, pack31},
    hash::Sha256,
    issuers::IssuerName,
};

use crate::{IDC_ERR_INPUT, IDC_ERR_INTERNAL, artifacts::BUILT_IN, hashes::Sha2};

pub struct Input<'a> {
    pub card: &'a CircuitInputs,
    pub serial: Fe,
    pub scoped_id: Fe,
}

#[repr(C)]
struct Signal {
    hash: u64,
    values: *const Fe,
    len: usize,
}

impl Signal {
    fn new(name: &str, values: &[Fe]) -> Self {
        let hash = name.bytes().fold(0xcbf29ce484222325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3)
        });
        Self {
            hash,
            values: values.as_ptr(),
            len: values.len(),
        }
    }
}

unsafe extern "C" {
    fn iamreal_witness_rs2048(
        data: *const u8,
        data_len: usize,
        signals: *const Signal,
        signal_count: usize,
        output: *mut Fe,
        output_len: usize,
    ) -> i32;
    fn iamreal_witness_rs4096(
        data: *const u8,
        data_len: usize,
        signals: *const Signal,
        signal_count: usize,
        output: *mut Fe,
        output_len: usize,
    ) -> i32;
}

pub fn calculate(issuer: IssuerName, data: &[u8], input: Input<'_>) -> Result<Vec<Fe>, i32> {
    // The native reader consumes generated circuit metadata. A session's
    // test trust can never substitute its own metadata for the linked code.
    if Sha2.sha256(data) != BUILT_IN.circuit_of(issuer).witness_data {
        return Err(IDC_ERR_INTERNAL);
    }
    let card = input.card;
    let tbs: Vec<_> = card
        .tbs
        .iter()
        .map(|&byte| fe_of_u64(u64::from(byte)))
        .collect();
    let scope = pack31(&card.scope);
    let code = pack31(&card.declaration_code);
    let is_old0 = fe_of_u64(u64::from(card.smt_is_old0));
    let one = |name, value| Signal::new(name, std::slice::from_ref(value));
    let signals = [
        Signal::new("issuer_modulus", &card.issuer_modulus),
        one("smt_root", &card.smt_root),
        one("current_time", &card.current_time),
        one("nullifier", &input.scoped_id),
        one("scope_packed", &scope),
        one("declaration_code_packed", &code),
        Signal::new("tbs", &tbs),
        one("serial", &input.serial),
        Signal::new("issuer_signature", &card.issuer_signature),
        Signal::new("smt_siblings", &card.smt_siblings),
        one("smt_old_key", &card.smt_old_key),
        one("smt_old_value", &card.smt_old_value),
        one("smt_is_old0", &is_old0),
        Signal::new("scope_signature", &card.scope_signature),
        Signal::new(
            "declaration_code_signature",
            &card.declaration_code_signature,
        ),
    ];
    type Calculate =
        unsafe extern "C" fn(*const u8, usize, *const Signal, usize, *mut Fe, usize) -> i32;
    let (calculate, count): (Calculate, usize) = match issuer {
        IssuerName::G2 => (iamreal_witness_rs2048, 1_658_832),
        IssuerName::G3 => (iamreal_witness_rs4096, 1_852_053),
    };
    let mut output = Vec::new();
    output
        .try_reserve_exact(count)
        .map_err(|_| IDC_ERR_INTERNAL)?;
    output.resize(count, [0u8; 32]);
    // SAFETY: both inputs are borrowed for this call, every signal points
    // to a live slice, and the output has the advertised number of wires.
    match unsafe {
        calculate(
            data.as_ptr(),
            data.len(),
            signals.as_ptr(),
            signals.len(),
            output.as_mut_ptr(),
            output.len(),
        )
    } {
        0 => Ok(output),
        1 => Err(IDC_ERR_INPUT),
        _ => Err(IDC_ERR_INTERNAL),
    }
}
