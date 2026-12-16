package tw.iamreal.app.core

import tw.iamreal.app.Environment

/**
 * For tests only: the JNI functions available besides those of [DeviceCore] (android/build-native.sh, "test-issuers"). This file is
 * compiled into the build type `fake` and the unit tests, and into no
 * installer that goes out (app/build.gradle.kts).
 */
object TestingCore {
    /**
     * Opens a session as [DeviceCore.sessionOpen] does, but one that checks certificates and CRLs against
     * the issuer keys given in place of MOICA's: how a fake card, whose certificate a test key issued,
     * gets past the first check. [issuersJson] is a JSON array of `{"issuer":"G2","modulus":"<hex>"}`.
     */
    fun sessionOpen(issuersJson: ByteArray): Long {
        // The library is loaded by DeviceCore.
        DeviceCore.selfCheck()
        return nativeSessionOpen(Environment.PROOF_LOG, issuersJson)
    }

    /** Reads the core's choice using the same JNI budget conversion as a proof request. */
    fun proofThreads(budget: ProofBudget): Int {
        DeviceCore.selfCheck()
        return nativeProofThreads(budget.availableBytes, budget.availableCpus)
    }

    private external fun nativeProofThreads(availableBytes: Long, availableCpus: Int): Int

    private external fun nativeSessionOpen(proofLog: Int, issuersJson: ByteArray): Long
}
