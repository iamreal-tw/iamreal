pragma circom 2.2.3;

include "rs256.circom";
include "utils/extractModulusShift.circom";

// ADR-0012 requires each signature to have one encoding. Keep these
// constraints at the call sites even when an RSA gadget also checks them.
template CanonicalSignature(k, bits) {
    signal input signature[k];
    signal input modulus[k];
    component limb[k];
    for (var i = 0; i < k; i++) {
        var width = i == k - 1 ? bits - 120 * (k - 1) : 120;
        limb[i] = Num2Bits(width);
        limb[i].in <== signature[i];
    }
    signal reduced <== BigLessThan(120, k)(signature, modulus);
    reduced === 1;
}

// Construct SHA-256 padding from the signed DER length. Ignore the unused
// suffix of the witness buffer, as the Noir reference does.
template PaddedTbs() {
    signal input tbs[1536];
    signal input length;
    signal output bytes[1536];
    signal output paddedLength;
    signal lengthBits[11] <== Num2Bits(11)(length);
    signal fits <== LessEqThan(11)([length, 1527]);
    fits === 1;
    signal blockBits[11] <== Num2Bits(11)(length + 8);
    var blocks = 1;
    for (var i = 6; i < 11; i++) {
        blocks += blockBits[i] * (2 ** (i - 6));
    }
    paddedLength <== 64 * blocks;
    var low = 0;
    var high = 0;
    for (var i = 0; i < 5; i++) { low += lengthBits[i] * (2 ** (i + 3)); }
    for (var i = 5; i < 11; i++) { high += lengthBits[i] * (2 ** (i - 5)); }

    component marker[1536];
    signal inside[1537];
    inside[0] <== 1;
    signal body[1536];
    component finalBlock[24];
    for (var b = 0; b < 24; b++) {
        finalBlock[b] = IsEqual();
        finalBlock[b].in <== [blocks, b + 1];
        for (var j = 0; j < 64; j++) {
            var i = b * 64 + j;
            marker[i] = IsEqual();
            marker[i].in <== [length, i];
            inside[i + 1] <== inside[i] - marker[i].out;
            body[i] <== inside[i + 1] * tbs[i] + 128 * marker[i].out;
            if (j == 62) {
                bytes[i] <== body[i] + finalBlock[b].out * high;
            } else if (j == 63) {
                bytes[i] <== body[i] + finalBlock[b].out * low;
            } else {
                bytes[i] <== body[i];
            }
        }
    }
}

template CardCertificate(k, issuerBits) {
    signal input tbs[1536];
    signal input issuer[k];
    signal input signature[k];
    signal input serial;
    signal input now;
    signal output modulus[18];

    // sha256WithRSAEncryption, the validity window, SPKI layout and key
    // usage use zkID's DER walk. All bytes it reads lie in the signed part.
    tbs[0] === 0x30;
    tbs[1] === 0x82;
    var version[5] = [0xa0, 3, 2, 1, 2];
    for (var i = 0; i < 5; i++) { tbs[4 + i] === version[i]; }
    component lengthByte[2];
    for (var i = 0; i < 2; i++) {
        lengthByte[i] = Num2Bits(8);
        lengthByte[i].in <== tbs[2 + i];
    }
    signal length <== 4 + tbs[2] * 256 + tbs[3];
    component padded = PaddedTbs();
    padded.tbs <== tbs;
    padded.length <== length;
    component serialCheck = VerifySerialNumber(31, 20, 11);
    for (var i = 0; i < 31; i++) { serialCheck.cert[i] <== tbs[i]; }
    serialCheck.target <== serial;
    component validity = VerifyValidity(20);
    for (var i = 0; i < 256; i++) { validity.tbs[i] <== tbs[i]; }
    validity.currentTime <== now;
    component locate = LocateModulus();
    locate.subjectHeader <== validity.subjectHeader;
    locate.subjectOffset <== validity.subjectOffset;
    for (var i = 0; i < 512; i++) { locate.tbs[i] <== tbs[i]; }

    component key = ExtractModulusShift(768, 120, 18, 2048);
    for (var i = 0; i < 768; i++) { key.in[i] <== tbs[i]; }
    key.modulusTagOffset <== locate.modulusTagOffset;
    modulus <== key.out;
    signal cardTop[8] <== Num2Bits(8)(modulus[17]);
    cardTop[7] === 1;
    component usage = VerifyKeyUsage();
    usage.modulusTagOffset <== locate.modulusTagOffset;
    for (var i = 0; i < 1024; i++) { usage.tbs[i] <== tbs[i]; }

    // Certificate policies and directory attributes for the primary card.
    // The four value bytes after this prefix must also be signed.
    var extensions[71] = [
        0x30,0x14,0x06,0x03,0x55,0x1d,0x20,0x04,0x0d,0x30,0x0b,0x30,0x09,0x06,0x07,0x60,
        0x86,0x76,0x65,0x00,0x03,0x03,0x30,0x33,0x06,0x03,0x55,0x1d,0x09,0x04,0x2c,0x30,
        0x2a,0x30,0x15,0x06,0x07,0x60,0x86,0x76,0x01,0x64,0x02,0x01,0x31,0x0a,0x06,0x08,
        0x60,0x86,0x76,0x01,0x64,0x03,0x01,0x01,0x30,0x11,0x06,0x07,0x60,0x86,0x76,0x01,
        0x64,0x02,0x33,0x31,0x06,0x0c,0x04
    ];
    signal offset <== locate.modulusTagOffset + 261 + 93;
    AssertSliceInTBS()(offset, 75, length);
    component holder = VarShiftLeft(1024, 71);
    holder.shift <== offset;
    for (var i = 0; i < 1024; i++) { holder.in[i] <== tbs[i]; }
    for (var i = 0; i < 71; i++) { holder.out[i] === extensions[i]; }

    var top = issuerBits - 120 * (k - 1);
    signal issuerTop[top] <== Num2Bits(top)(issuer[k - 1]);
    issuerTop[top - 1] === 1;
    CanonicalSignature(k, issuerBits)(signature, issuer);
    CertRSA256Verify(1536, 120, k)(padded.bytes, padded.paddedLength, issuer, signature);
}
