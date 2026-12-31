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

// The extensions after keyUsage of a citizen's primary card (ADR-0011):
// certificatePolicies, at most one subjectAltName holding one rfc822Name, and
// subjectDirectoryAttributes up to the four bytes of its last value.
//
// Whether there is a subjectAltName, and how long it is, are read from the
// certificate's own bytes. The prover supplies neither.
//
// `offset` is where certificatePolicies starts and `length` is the signed
// length. The caller must make every byte below `length` a byte (the SHA-256
// gadget does) and bound `length` by 2^13.
template HolderExtensions() {
    // 22 bytes of certificatePolicies, a subjectAltName of at most 129 and
    // the 49 pinned bytes of subjectDirectoryAttributes.
    var span = 22 + 129 + 49;
    // The largest offset a certificate can have is 847, so the window holds
    // every read. The shift below is a rotation: `fits` keeps a read from
    // continuing at the first byte of the certificate.
    var window = 847 + span;
    signal input tbs[window];
    signal input offset;
    signal input length;

    // VarShiftLeft range-checks the shift to 11 bits, so both operands of the
    // comparison are below 2^12.
    component bytes = VarShiftLeft(window, span);
    bytes.shift <== offset;
    for (var i = 0; i < window; i++) { bytes.in[i] <== tbs[i]; }
    component fits = LessEqThan(12);
    fits.in <== [offset + span, window];
    fits.out === 1;

    // certificatePolicies: the policy 2.16.886.101.0.3.3 alone.
    var policies[22] = [
        0x30,0x14,0x06,0x03,0x55,0x1d,0x20,0x04,0x0d,0x30,0x0b,0x30,0x09,0x06,0x07,0x60,
        0x86,0x76,0x65,0x00,0x03,0x03
    ];
    for (var i = 0; i < 22; i++) { bytes.out[i] === policies[i]; }

    // The next extension is a subjectAltName when the last byte of its OID
    // (2.5.29.17) says so. Otherwise it must be subjectDirectoryAttributes,
    // whose OID (2.5.29.9) ends in another byte.
    //
    //   30 n+11            Extension
    //   06 03 55 1d 11     subjectAltName, not critical
    //   04 n+4             OCTET STRING
    //   30 n+2             GeneralNames
    //   81 n  <n bytes>    one rfc822Name, 1 <= n <= 116
    //
    // The four lengths follow from the one byte n, so the name fills the
    // extension. Every length takes one byte: n + 11 <= 127.
    component isNamed = IsEqual();
    isNamed.in <== [bytes.out[28], 0x11];
    signal named <== isNamed.out;
    signal n <== bytes.out[34];
    // LessThan(8) compares 8-bit operands. n is a byte of the signed part,
    // and is range-checked here again so that this does not rest on the caller.
    component nByte = Num2Bits(8);
    nByte.in <== n;
    component short = LessThan(8);
    short.in <== [n, 117];
    component empty = IsZero();
    empty.in <== n;
    named * (1 - short.out + empty.out) === 0;
    var head[13] = [0x30, n + 11, 0x06, 0x03, 0x55, 0x1d, 0x11, 0x04, n + 4, 0x30, n + 2, 0x81, n];
    for (var i = 0; i < 13; i++) { named * (bytes.out[22 + i] - head[i]) === 0; }
    // 0 without a subjectAltName, otherwise 14 to 129.
    signal skip <== named * (13 + n);

    // subjectDirectoryAttributes: subjectType = citizen, then
    // tailOfPersonalID. The four value bytes after this prefix are not read
    // but must also be signed. skip + 49 <= 178, so this shift does not wrap.
    var attributes[49] = [
        0x30,0x33,0x06,0x03,0x55,0x1d,0x09,0x04,0x2c,0x30,0x2a,0x30,0x15,0x06,0x07,0x60,
        0x86,0x76,0x01,0x64,0x02,0x01,0x31,0x0a,0x06,0x08,0x60,0x86,0x76,0x01,0x64,0x03,
        0x01,0x01,0x30,0x11,0x06,0x07,0x60,0x86,0x76,0x01,0x64,0x02,0x33,0x31,0x06,0x0c,
        0x04
    ];
    component rest = VarShiftLeft(span - 22, 49);
    rest.shift <== skip;
    for (var i = 0; i < span - 22; i++) { rest.in[i] <== bytes.out[22 + i]; }
    for (var i = 0; i < 49; i++) { rest.out[i] === attributes[i]; }
    component signed = AssertSliceInTBS();
    signed.offset <== offset;
    signed.length <== 75 + skip;
    signed.tbsLen <== length;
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

    // certificatePolicies starts 93 bytes after the exponent. LocateModulus
    // bounds modulusTagOffset by 493, so this offset is at most 847.
    component holder = HolderExtensions();
    holder.offset <== locate.modulusTagOffset + 261 + 93;
    holder.length <== length;
    for (var i = 0; i < 1047; i++) { holder.tbs[i] <== tbs[i]; }

    var top = issuerBits - 120 * (k - 1);
    signal issuerTop[top] <== Num2Bits(top)(issuer[k - 1]);
    issuerTop[top - 1] === 1;
    CanonicalSignature(k, issuerBits)(signature, issuer);
    CertRSA256Verify(1536, 120, k)(padded.bytes, padded.paddedLength, issuer, signature);
}
