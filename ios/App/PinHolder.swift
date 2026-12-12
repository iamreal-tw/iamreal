import Foundation

/// A single use on one tap. Plaintext is scoped to forming the VERIFY
/// command, before the transport can suspend.
@MainActor
final class PinSource {
    nonisolated let cardTakesPIN: Bool
    private var read: (() throws -> PIN)?

    init(validating pin: PIN, _ read: @escaping () throws -> PIN) {
        cardTakesPIN = CardChannel.cardTakes(pin)
        self.read = read
    }

    func take<T>(_ use: (PIN) throws -> T) throws -> T {
        guard let read else { throw CardFailure.cancelled }
        self.read = nil
        let pin = try read()
        defer { pin.clear() }
        return try use(pin)
    }
}

/// Owns the PIN that may be used on a retry, and the time it shares with
/// the signatures. Clearing the PIN alone leaves the signatures' deadline.
@MainActor
final class PinHolder {
    private let clock: () -> HeldSince
    private let lifetime: TimeInterval
    private var signedAt: HeldSince?
    private(set) var pin: PIN?

    init(lifetime: TimeInterval, clock: @escaping () -> HeldSince) {
        self.clock = clock
        self.lifetime = lifetime
    }

    var remaining: TimeInterval? { signedAt?.left(of: lifetime, at: clock()) }

    func put(_ pin: PIN) {
        if self.pin !== pin { clear() }
        self.pin = pin
    }

    func signed() { signedAt = clock() }

    enum Expired: Error { case deadline }

    func source(for expected: PIN) -> PinSource {
        PinSource(validating: expected) { [self] in
            if remaining == 0 {
                clear()
                throw Expired.deadline
            }
            guard pin === expected, !expected.isEmpty else { throw CardFailure.cancelled }
            return expected.copy()
        }
    }

    func clear() {
        pin?.clear()
        pin = nil
    }

    func reset() {
        clear()
        signedAt = nil
    }
}
