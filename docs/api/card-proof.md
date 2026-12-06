# Card proof API

Status: **Draft**. The interface between the cardholder's device (`web/`,
later the apps) and the server for one card proof. The server is the
Worker (`worker/`). Terms follow
[`GLOSSARY.md`](../../GLOSSARY.md). The formats of the values are defined in
[`spec/`](../../spec/README.md); this document only says which request
carries which value.

This is not part of the protocol specification: nothing here changes what a
record is or how it is verified. It can change without invalidating records.

This file keeps the opening above and an index. Each section is a file of [`card-proof/`](card-proof): to change a section, change its file. A new endpoint or section is a new file there (named in lower case, with digits and hyphens, its first line a `## ` heading) and, in the index below, the same heading with one line under it that holds one link, to that file (`card-proof/<name>.md`, without an anchor). `worker/test/docs-index.test.ts` checks that the index and the files of `card-proof/` match one to one.

## Rules for every endpoint

What holds for every endpoint: the format of requests and responses, the headers, the limits, the errors, and what the server keeps in its connection log. See [`card-proof/rules.md`](card-proof/rules.md).

## `POST /api/v1/challenges`

Issues a challenge. See [`card-proof/challenges.md`](card-proof/challenges.md).

## `POST /api/v1/card-state`

The state of one card, as computed by the record rules. See [`card-proof/card-state.md`](card-proof/card-state.md).

## `POST /api/v1/records`

Submits one card proof: the card's whole list of accounts. See [`card-proof/records.md`](card-proof/records.md).

## `POST /api/v1/card-face`

Chooses a face for a card, with the permit its last card proof gave. See [`card-proof/card-face.md`](card-proof/card-face.md).

## `GET /api/v1/config`

The settings a device reads, and the mark of a start. See [`card-proof/config.md`](card-proof/config.md).

## `GET /api/v1/fingerprint`

The last line of the fingerprint file the server published. See [`card-proof/fingerprint.md`](card-proof/fingerprint.md).

## `GET /api/v1/rebuild`

How far the last rebuild from the proof log has come. See [`card-proof/rebuild.md`](card-proof/rebuild.md).

## `POST /api/v1/counts`

One count: a visitor opened a page, or a card proof reached a step or stopped. See [`card-proof/counts.md`](card-proof/counts.md).

## `GET /api/v1/faces`

The faces a card can be drawn with. See [`card-proof/faces.md`](card-proof/faces.md).

## `POST /api/v1/face-preview`

The card of a card page as it would be with another face of the list. See [`card-proof/face-preview.md`](card-proof/face-preview.md).

## `POST /api/v1/card-page`

What a card page says now, and the card's records of today; with the list of when a device sends a short ID. See [`card-proof/card-page.md`](card-proof/card-page.md).

## `GET /api/v1/account-owner-post`

Gives the configured URL of the Threads post for requesting a display setting. See [`card-proof/account-owner-post.md`](card-proof/account-owner-post.md).

## `POST /api/v1/account-display`

Reads an account owner's display setting before signing. See [`card-proof/account-display.md`](card-proof/account-display.md).

## `POST /api/v1/card-image`

The image of one card of a short ID as it is drawn now. See [`card-proof/card-image.md`](card-proof/card-image.md).

## What an app keeps on the phone

Each thing the Android and iOS apps keep once a card proof is done, when it is stored and deleted, and which changes to that list change ADR-0016 first. See [`card-proof/on-the-phone.md`](card-proof/on-the-phone.md).

## Public files

The CRL archive, the published proof log and the other files on the data domain. See [`card-proof/public-files.md`](card-proof/public-files.md).
