// The minimum app version each proof log's site sends in `config` (`min_app`;
// spec/min-app.md, ADR-0035): for the Android app and the iOS app, the lowest
// build that may still do a card proof and the date in Taiwan that bound
// starts on. An app with a lower build says from that date on that it must
// be updated, and stops before it asks for the PIN or reads the card. The
// back end never looks at app versions when it accepts a card proof.
//
// This file is the one place the numbers are written. Raising one is a pull
// request that says why; `from` is the date the change of the record rules
// or of the circuit takes effect (ADR-0035, "商店的審查和生效日"). The test
// site and the production site each have their own values, by the proof log
// they serve (PROOF_LOG_KIND, src/settings.ts).
//
// Production: Android build 15 and iOS build 19 are the first builds a store
// released that prove with the `_v2` circuits (Android 15 on 2027-01-01, iOS
// 19 on 2027-01-02; iOS 18 never reached the store). The back end takes no
// new record of the circuits before those from 2027-01-03
// (record-circuits.ts, #2159), so from the same date an app that has only the
// earlier circuits stops here, before the PIN, and not at a refused record.
// Test: the production app's builds from before launch talk to the test site
// and stop. No rule changed: `from` here is the day the stores released the
// production app. Every build of the production app is below
// 1,000,000, and the test app and the development build, which go on using
// the test site, are at or above it (ADR-0036, "測試網站的最低版本").
import type { ProofLog as ProofLogKind } from "iamreal-protocol/scope.ts";

/** One app's entry of `min_app`, as `config` sends it. */
export interface MinAppEntryJson {
  /** The store's integer version number: Android's `versionCode`, iOS's build number. 1 to 2,100,000,000. */
  readonly build: number;
  /** `YYYY-MM-DD`, a date in Taiwan. */
  readonly from: string;
}

export interface MinAppJson {
  readonly android: MinAppEntryJson;
  readonly ios: MinAppEntryJson;
}

export const MIN_APP: Readonly<Record<ProofLogKind, MinAppJson>> = {
  production: {
    android: { build: 15, from: "2027-01-03" },
    ios: { build: 19, from: "2027-01-03" },
  },
  test: {
    android: { build: 1_000_000, from: "2026-12-24" },
    ios: { build: 1_000_000, from: "2026-12-24" },
  },
};
