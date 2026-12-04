import Foundation

/// The moment something began to be held, on two clocks, in seconds: the
/// phone's (`wall`), which the cardholder or the network can set, and one
/// that only goes forward and runs on while the phone sleeps (`elapsed`).
struct HeldSince: Equatable {
    let wall: Date
    let elapsed: TimeInterval

    /// What is left at `now` of the `limit` seconds that began here: 0 when
    /// they are over by either clock. So a clock that is set back makes
    /// nothing last longer.
    func left(of limit: TimeInterval, at now: HeldSince) -> TimeInterval {
        min(max(min(limit - now.wall.timeIntervalSince(wall), limit - (now.elapsed - elapsed)), 0), limit)
    }

    /// The seconds since the phone started, those it slept included.
    static func sinceStart() -> TimeInterval {
        TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000_000
    }

    static func now() -> HeldSince { HeldSince(wall: Date(), elapsed: sinceStart()) }
}
