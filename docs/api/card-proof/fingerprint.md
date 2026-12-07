## `GET /api/v1/fingerprint`

- Response `200`: `{"date":"2026-11-20","count":138,"fingerprint":"…","redactions":0,"redactions_hash":"…"}`:
  the last line of the fingerprint file the server published
  ([`spec/record.md`](../../../spec/record.md), "The published proof log"), with
  the fields of that line: the date in Taiwan on which it was written, the
  number of records at that moment, their proof log fingerprint, the redaction count and the hash of that prefix
  (ADR-0021). It is the last line the server wrote to that file and read
  back, as the server keeps it; the file is not read to answer. A line the
  server has decided on and not yet written to the file is not answered.
- A proof log that was never published:
  `{"date":null,"count":0,"fingerprint":"0000…0000"}`, no date, no record,
  and the proof log fingerprint of the empty proof log (64 zeros).
- It says nothing of the records written since that line: `count` here can
  be less than the `count` of `card-state`.
- It is answered while the proof log is paused.
- Errors: `429` `rate_limited`, `503` `busy` ("Rules for every endpoint").
