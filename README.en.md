# 島民證明 (iamreal.tw)

> The [Chinese README](README.md) is authoritative. This English version is shorter and may lag behind it.

Use a Taiwan Citizen Digital Certificate to sign a public statement for a Threads account. Anyone can verify the record, and the public proof log does not reveal who the cardholder is.

<p align="center">
  <img src="design/readme/cards.webp" width="32%" alt="One 島民證明 shown with five card faces. The card reads, in Chinese: someone used a Citizen Digital Certificate to state that this Threads account is Taiwanese.">
  <img src="design/readme/link.webp" width="32%" alt="Illustration of a Threads profile with a link that opens the account's 島民證明 page.">
  <img src="design/readme/nfc.webp" width="32%" alt="The mobile app asking the cardholder to hold the card against the back of the phone. The card shown is a specimen.">
</p>

<p align="center">
  <a href="https://iamreal.tw">Website</a> ·
  <a href="https://apps.apple.com/app/id6837606453">App Store</a> ·
  <a href="https://play.google.com/store/apps/details?id=tw.iamreal.app">Google Play</a> ·
  <a href="spec/README.md">Protocol specification</a> ·
  <a href="README.md">中文</a>
</p>

## What it proves, and what it does not

A 島民證明 (*dǎomín zhèngmíng*, literally "islander proof") that names `@alice` proves that:

- Someone used a certificate issued by Taiwan's Ministry of the Interior to a Taiwanese national to state that `@alice` on Threads is Taiwanese. At signing, the certificate was within its validity period and not on the revocation list used for the check.
- That card is assigned to only one Threads account at a time, and can switch accounts at most 5 times, ever.

It does **not** prove who controls `@alice`, that a real person is behind the account, that the signer is the card's owner, or that the certificate is still valid today. Someone else may have named `@alice`. The account owner acknowledges a 島民證明 by linking to it from their Threads profile.

This is not a certification by Threads or the government. The algorithms have had only a design-level review by AI, [not an external expert review](docs/adr/0007-scope-string-format.md) (in Chinese).

## How it works

1. The server sends a one-time challenge. The card signs two things: a fixed string, whose signature yields the card's pseudonymous ID, and a code computed from the account and the challenge.
2. The cardholder's device generates a zero-knowledge proof. The certificate, public key, signatures and PIN are never sent to the server.
3. The server verifies the proof before writing it to the public proof log at `data.iamreal.tw`.
4. Anyone can download the log and verify it again from the first record.

The circuits are written in circom, and the proof system is Spartan2. See the [protocol specification](spec/README.md).

## Verify it yourself

You do not need a card. The [commands in the Chinese README](README.md#自己驗證) build the verifier, rebuild the verification keys and check the whole production log. Requirements are listed there. Exit code 0 means verification passed.

## Build with the public data

The proof log and a daily summary can be downloaded without registration. See the [developer documentation](docs/developers.md) (in Chinese) for the files, examples and compatibility commitments.

## Contributing and security

Issues and pull requests are welcome in Chinese or English; see [CONTRIBUTING.md](CONTRIBUTING.md) (in Chinese). Report security problems privately, as described in [SECURITY.md](SECURITY.md) (in Chinese).

## License

The code is under the [Apache License 2.0](LICENSE). The project's name and mark, the fonts, the store badges, card faces submitted by designers and the specimen card in the picture above have separate terms: see [licensing and acknowledgements](docs/licensing.md) (in Chinese).
