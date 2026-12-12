pragma circom 2.2.3;

include "rs256.circom";
include "tree-parameters.circom";

template TreeHash(t) {
    signal input children[t - 1];
    signal output out;
    var constants[54 * t] = RoundConstants(t);
    var matrix[t * t] = MixMatrix(t);
    signal state[55][t];
    state[0][0] <== 0;
    for (var j = 1; j < t; j++) {
        state[0][j] <== children[j - 1];
    }

    signal square[54][t];
    signal fourth[54][t];
    signal sixth[54][t];
    signal nonlinear[54][t];
    for (var r = 0; r < 54; r++) {
        for (var j = 0; j < t; j++) {
            var x = state[r][j] + constants[r * t + j];
            if (r < 4 || r >= 50 || j == 0) {
                square[r][j] <== x * x;
                fourth[r][j] <== square[r][j] * square[r][j];
                sixth[r][j] <== fourth[r][j] * square[r][j];
                nonlinear[r][j] <== sixth[r][j] * x;
            } else {
                nonlinear[r][j] <== x;
            }
        }
        for (var i = 0; i < t; i++) {
            var sum = 0;
            for (var j = 0; j < t; j++) {
                sum += matrix[i * t + j] * nonlinear[r][j];
            }
            state[r + 1][i] <== sum;
        }
    }
    out <== state[54][0];
}

template Absence() {
    signal input root;
    signal input serial;
    signal input siblings[128];
    signal input oldKey;
    signal input oldValue;
    signal input empty;
    signal bits[160] <== Num2Bits(160)(serial);

    empty * (empty - 1) === 0;
    signal same <== IsEqual()([serial, oldKey]);
    (1 - empty) * same === 0;
    signal leaf <== TreeHash(4)([oldKey, oldValue, 1]);
    signal node[128];
    signal active[128];
    node[127] <== (1 - empty) * leaf;
    active[127] <== 0;
    siblings[127] === 0;

    component zero[127];
    component branch[127];
    signal left[127];
    for (var d = 126; d >= 0; d--) {
        zero[d] = IsZero();
        zero[d].in <== siblings[d];
        active[d] <== 1 - zero[d].out * (1 - active[d + 1]);
        left[d] <== node[d + 1] + bits[d] * (siblings[d] - node[d + 1]);
        branch[d] = TreeHash(3);
        branch[d].children <== [left[d], siblings[d] + node[d + 1] - left[d]];
        node[d] <== node[d + 1] + active[d] * (branch[d].out - node[d + 1]);
    }
    node[0] === root;
}
