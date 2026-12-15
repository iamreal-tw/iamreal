## `GET /api/v1/rebuild`

For the maintainer, and for anyone who wants to see it: how far the last
rebuild from the proof log is (ADR-0033; `worker/README.md`, "從證明紀錄重建").
No device reads it.

- Response `200`: `{"name":"2026-11-27-1","status":"running","records":3000,"reason":null}`
  - `name`: the name the maintainer gave the rebuild (`REBUILD_PROOF_LOG`), 1 to
    40 of `A-Za-z0-9._-`.
  - `status`: `running`; `swapped`, when what was computed was put in place
    of what the server had; `refused`, when it ended without changing
    anything.
  - `records`: the number of records applied so far, from the first; for a
    rebuild that ended, how far it came.
  - `reason`: for `refused`, why, in a sentence of English that names a
    record's `seq` or a file where it can; otherwise `null`.
  - `unmatched_files`: when a rebuild from the bucket found dated card state or summary files without a fingerprint for that date, a list of objects with their `key` and `date`, less those whose date the server has since written to the fingerprint file and read back. Omitted when the list is empty.
- A server that never began a rebuild:
  `{"name":null,"status":null,"records":0,"reason":null}`.
- It says what the last rebuild begun was, not whether one is asked for: a
  name the maintainer set while card proofs were not stopped begins nothing,
  and the answer stays what it was.
- While a rebuild is `running`, `challenges` and `records` answer `paused`.
- Errors: `429` `rate_limited`, `503` `busy` ("Rules for every endpoint").
