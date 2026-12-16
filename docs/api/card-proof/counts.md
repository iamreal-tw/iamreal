## `POST /api/v1/counts`

One count reports an event, such as a visitor opening a page, a card
proof stopping, or a button being pressed (ADR-0032, ADR-0039). The table
every value is chosen from, the members of a count and which counts are taken are in
[`spec/counts.md`](../../../spec/counts.md).

- Request: one count, a JSON object whose values are all strings, at most
  2,048 bytes:
  `{"client":"web","event":"stop","reason":"no_reader","device_id":"0123456789abcdef0123456789abcdef","attempt_id":"fedcba9876543210fedcba9876543210","browser":"chrome","os":"windows"}`
- Response `204`, with no body, whether the count was taken or dropped. A
  client does not read the answer and does not wait for it: a count that
  could not be sent is not sent again, and a card proof goes on without it.
- A count that is not as `spec/counts.md` has it is dropped whole: a value
  that is not in the table, a member too many or too few, an ID or a version
  or a card reader's name not in its format, a body that is not JSON or is
  longer than the limit. A dropped count leaves nothing on the server.
- What the server keeps of a count that is taken is the count, rebuilt
  member by member from the table, and the minute it was received in (UTC).
  Not the IP address, which is used for the limit below and for nothing
  else; no header of the request; not the request ID. A count is not in the
  connection log, and nothing of a count is written to the live log: when
  the server itself fails to keep one, the line it writes there says that
  it failed and nothing of the count.
- The counts of one minute are written as one file, in a place that is not
  public, where they are deleted after 31 days. A minute holds a set number
  of counts at most (the maintainer's setting); more than that in one minute
  are not kept, and the file only says how many there were.
- The part of the server that takes counts does not ask the part that
  writes the proof log, so counts never wait on a card proof, nor a card
  proof on them.
- Counts can be sent by anyone, with any values the table has. The maintainer
  uses them to understand use of the service and where card proofs stop.
  They decide nothing about any record (ADR-0005).
- Errors, each with the JSON body of any error: `429` `rate_limited`
  ("Rules for every endpoint"), and the count is then not read; `405` for
  another method; `500` `internal` when the server's settings are not
  right, as for every endpoint.
