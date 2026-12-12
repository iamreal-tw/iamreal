pragma circom 2.2.3;

include "card.circom";

component main {public [issuer_modulus, smt_root, current_time, nullifier, scope_packed, declaration_code_packed]} = CardProof(35, 4096);
