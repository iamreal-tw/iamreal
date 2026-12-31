pragma circom 2.2.3;

include "certificate.circom";

// HolderExtensions by itself, for tests that check altered witnesses against
// its constraints (tests/holder-extensions.test.mjs).
component main = HolderExtensions();
