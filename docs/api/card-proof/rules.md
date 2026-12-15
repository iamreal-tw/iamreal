## Rules for every endpoint

- Same origin as the page. No cookies, no credentials, no CORS headers.
- Requests and responses are JSON (`application/json`, UTF-8) unless stated.
- Responses carry `Cache-Control: no-store`, except the static files and
  the list of faces (`faces`).
- Every response carries `X-Content-Type-Options: nosniff`.
- **A request that carries a scoped ID or a short ID is a `POST` with it in
  the body, never in the URL.** Of a short ID that is so for `face-preview`,
  `card-page` and `card-image`, which a client sends once a card proof was done (`card-page` lists when): the
  network the service is reached through keeps the address of a request,
  and lists no field of its body ([ADR-0039](../../adr/0039-counts-carry-ids-that-live-under-a-month.md#不動的線)). What that rests on:
  Cloudflare's own view of requests covers 31 days (ADR-0022) and includes
  IP, path and query string
  ([Security Analytics](https://developers.cloudflare.com/waf/analytics/security-analytics/),
  [Security Events](https://developers.cloudflare.com/waf/analytics/security-events/),
  [the fields of HTTP requests](https://developers.cloudflare.com/logs/reference/log-fields/zone/http_requests/)),
  and its documents list no field for the body of a request.
  [Payload logging](https://developers.cloudflare.com/waf/managed-rules/payload-logging/),
  which does record a request's body, is for the Enterprise plan only, has
  to be turned on, and records only the part that matched a rule; this site
  is on the Free plan (ADR-0026).
  [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
  records the request method and URL for at most seven days. The URL of
  these requests has no short ID or face change permit.
  The documents do not state that the body
  of a request is not stored, so nothing written for the public says so as a
  fact. They were read again when `face-preview` and `card-page` were made
  ([#726](https://github.com/iamreal-tw/iamreal/issues/726), 2026-12-02),
  with the same conclusion. Reading the documents again and writing down
  what they say changes no ADR; a short ID or a scoped ID in an address
  changes ADR-0016 first. Change ADR-0039 and the privacy statement
  first if an app's short ID or permit goes in the URL, those requests
  enter the connection log, or a change crosses the 31-day limit on
  linking a record.
- **Every endpoint can answer `429` `rate_limited`**, with a `Retry-After`
  header: the number of seconds to wait, a whole minute at most. The server
  counts the requests of one network in each minute, an IPv4 address by
  itself and an IPv6 address by its /64, and counts them apart in ten
  classes, so that being over one's limit does not stop the others
  (ADR-0026): `challenges`; `card-state`; `records`; `card-face`; the public reads `config`, `fingerprint`,
  `rebuild`, `faces` and `account-display` together; `counts`; `feedback`
  ([`feedback.md`](../feedback.md)); `face-preview` and `card-image`
  together; `card-page`; and the visitors' pages.
  A request that is answered `429` was not read: it does not count towards
  a challenge's five submissions, and nothing is kept of it. The limits
  are more than a household or an office behind one address uses; they
  are the maintainer's settings and not part of this document. A request
  that was answered `429` can be sent again as it was once the time has
  passed: the card does not have to be read or sign again for it. The web
  page and the two apps offer to send again after a `429` to
  `challenges`, `card-state` or `records`, and a `429` to a `config`
  without the mark (`config`, below) does not stop their card proofs.
- **Every endpoint that asks the proof log can answer `503` `busy`**, with
  a `Retry-After` header: the proof log is overloaded and turned the
  request away (ADR-0026, "Durable Object 撐不住時"). Like a `429`, the
  request can be sent again as it was once the time has passed. A
  submission turned away after it was counted is kept in the connection
  log as a refused one (error `busy`); one turned away before is not.
  `config` answers `503` `busy` too, when it carries the mark of a card
  proof's start and too many card proofs started in this minute (`config`,
  below).
- **The server keeps a connection log of one kind of request, and of no
  other** (ADR-0022): a submission of a record (`POST /api/v1/records`)
  that carried a challenge the server issued and that it counted towards
  the challenge's five (under `records`: "a submission counts once the
  challenge passed the first look"). For each such submission it keeps one entry, for
  31 days, after which the entry is deleted:
  - the request ID, the time, the HTTP status answered, the IP address the
    request came from, the country code and the AS number of that address,
    and the card proof device ID if the request carried one (`device_id`,
    under `records`);
  - for a submission that became a record, the record's `seq`, and not the
    body: it is in the proof log;
  - for a submission that did not, the error code answered and the body as
    it came (the scoped ID, the accounts, the challenge, the proof): what
    it takes to reproduce a failed verification.

  Nothing is written for any other request: a page, a static file,
  `config`, `challenges`, `card-state`, `card-face`, `fingerprint`, `faces`,
  `face-preview`, `card-page`, `card-image`, a count (`counts`,
  which is kept elsewhere and without an address: see there), a feedback
  (`feedback.md`, kept elsewhere and without an address too), and a
  submission that was not counted: one that is not well formed, one refused because
  card proofs are stopped, and one whose challenge does not pass the first
  look (the server did not issue it or it has expired, a record was
  already written for it, or it was counted five times). Those can be sent
  without end by anyone, so they are not kept. In particular the server
  keeps no entry that puts the scoped ID of a `card-state` request next to
  an IP address. The entry of a submission that became a record does put an
  IP address next to a `seq`, and through it next to a scoped ID and its
  accounts, for those 31 days; the privacy notice says so. The network the
  service is reached through has its own view of requests' addresses, for
  the same 31 days: a sample, not every request (ADR-0022).
- Every API response carries the header `X-Request-Id`. For a request that
  has an entry in the connection log, the entry carries the same ID. For
  any other request the server writes nothing, unless it fails itself
  (`500`): then one line with the ID, the endpoint and where it failed, and
  nothing that came in the request, to its live log, which is not kept. The
  device shows the ID next to an error from the server, so that a
  cardholder can report it.
- The body of `POST /api/v1/records` is at most 163,840 bytes. The default
  for endpoints that read a body is 65,536 bytes. A body over either limit
  gives `400` `malformed`. [Counts](counts.md) and [feedback](../feedback.md)
  have their own limits and errors. `challenges` ignores its body.
- A body that is read is `400` `malformed` unless it is UTF-8 without a byte
  order mark and one JSON value with nothing but whitespace around it. No
  request nests arrays and objects more than 3 deep; one that nests more
  than 16 deep is `malformed` whatever else it holds. What each endpoint
  requires of the value is under "Reading the request" (`records`) and holds
  for `card-state` too: exactly the keys listed, each once, spelled as
  shown.
- **Early access** (#1759). While the maintainer has set early-access
  codes (`config` answers `early_access: true`), the two requests that
  start and submit a card proof, `POST /api/v1/challenges` and
  `POST /api/v1/records`, carry the header `Early-Access-Code` with one of
  them. A request without one of the codes is answered `403`
  `early_access`, after the per-network limit and before anything else:
  its body is not read, the proof log is not asked, and nothing is written
  to the connection log. The server compares the code, letter case
  included, in constant time, and never keeps or logs it. The device asks
  the cardholder for the code before the card is read, sends it with those
  two requests, and on `early_access` asks for it again. While
  `early_access` is `false` the header is not needed and is ignored. Other
  endpoints never need it.
- Besides the codes listed per endpoint: `404` `not_found` for a path that
  is no endpoint; `405` `method_not_allowed` for an endpoint asked with
  another method, with the header `Allow` naming the one it takes; `500`
  `internal`.
- An error is a 4xx or 5xx status with `{"error":"CODE"}`. The device shows a
  message for the code. Of a failure of its own (a card that cannot pass, a
  challenge it refused) it tells the server one thing: a reason code of a
  fixed table, in a count (`counts`; ADR-0032). Nothing else of the failure
  leaves the device (ADR-0016).
- The device treats every value it receives as described under "What the
  device does with it". The server deciding a value is never enough
  (ADR-0016).
