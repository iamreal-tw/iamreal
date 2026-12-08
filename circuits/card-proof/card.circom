pragma circom 2.2.3;

include "certificate.circom";
include "revocation.circom";

// Each message is exactly 31 bytes, little-endian in its public field.
template SignedMessage(scope) {
    signal input packed;
    signal input modulus[18];
    signal input signature[18];
    signal bits[248] <== Num2Bits(248)(packed);
    signal padded[64];
    for (var i = 0; i < 31; i++) {
        var value = 0;
        for (var j = 0; j < 8; j++) { value += bits[i * 8 + j] * (2 ** j); }
        padded[i] <== value;
    }
    padded[31] <== 128;
    for (var i = 32; i < 63; i++) { padded[i] <== 0; }
    padded[63] <== 248;

    var first = scope ? 97 : 65;
    signal below <== LessThan(8)([padded[0], first]);
    signal within <== LessThan(8)([padded[0], first + 26]);
    signal special <== IsEqual()([padded[0], 83]);
    if (scope) { within - below + special === 1; }
    else { within - below - special === 1; }
    CanonicalSignature(18, 2048)(signature, modulus);
    CertRSA256Verify(64, 120, 18)(padded, 64, modulus, signature);
}

template ScopedId() {
    signal input signature[18];
    signal output id;
    var prefix[21] = [105,97,109,114,101,97,108,47,115,99,111,112,101,100,45,105,100,47,118,50,0];
    component hash = Sha256Bytes(320);
    for (var i = 0; i < 21; i++) { hash.paddedIn[i] <== prefix[i]; }
    component limbs[18];
    for (var i = 0; i < 18; i++) {
        var width = i == 17 ? 8 : 120;
        limbs[i] = Num2Bits(width);
        limbs[i].in <== signature[i];
        for (var b = 0; b < width \ 8; b++) {
            var value = 0;
            for (var j = 0; j < 8; j++) { value += limbs[i].out[b * 8 + j] * (2 ** j); }
            hash.paddedIn[21 + 255 - 15 * i - b] <== value;
        }
    }
    hash.paddedIn[277] <== 128;
    for (var i = 278; i < 318; i++) { hash.paddedIn[i] <== 0; }
    hash.paddedIn[318] <== 8;
    hash.paddedIn[319] <== 168; // 277 * 8 = 0x08a8
    hash.paddedInLength <== 320;
    var prefixValue = 0;
    for (var i = 0; i < 248; i++) { prefixValue = 2 * prefixValue + hash.out[i]; }
    id <== prefixValue;
}

template CardProof(k, issuerBits) {
    signal input issuer_modulus[k];
    signal input smt_root;
    signal input current_time;
    signal input nullifier;
    signal input scope_packed;
    signal input declaration_code_packed;

    signal input tbs[1536];
    signal input serial;
    signal input issuer_signature[k];
    signal input smt_siblings[128];
    signal input smt_old_key;
    signal input smt_old_value;
    signal input smt_is_old0;
    signal input scope_signature[18];
    signal input declaration_code_signature[18];

    signal modulus[18] <== CardCertificate(k, issuerBits)(tbs, issuer_modulus, issuer_signature, serial, current_time);
    Absence()(smt_root, serial, smt_siblings, smt_old_key, smt_old_value, smt_is_old0);
    SignedMessage(1)(scope_packed, modulus, scope_signature);
    SignedMessage(0)(declaration_code_packed, modulus, declaration_code_signature);
    signal id <== ScopedId()(scope_signature);
    id === nullifier;
}
