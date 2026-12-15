## What an app keeps on the phone

What the Android and iOS apps keep on the phone during or after a card proof:
each thing, when it is stored, when it is replaced and when it is deleted.
What the list has to hold to is ADR-0016, "app 在手機上留下什麼"; this is the
list itself.

**Changing this list.** Adding, removing or changing an item here needs no
change to ADR-0016 as long as every point of that section of it still holds
afterwards: the first of them says what each group may hold. A change after
which one of them no longer holds, a fifth group among them, changes
ADR-0016 first.

The phone keeps four groups of things. Two more are not defined here: the
highest CRL number the device has used (ADR-0015) and the card proof device
ID (ADR-0039).

**Never kept**: the PIN, the certificate and any field of it, the public
key, the signatures, the whole scoped ID.

### The proof calculation marker

Immediately before native proof calculation, the app stores only the fixed
`proving` state. The app attempts to retire that attempt’s marker after
clearing the calculation’s secrets on return, error or cancellation.
The next launch consumes a valid marker and shows the notice once.
Ownership is tracked in memory so a previous calculation cannot retire a
later calculation’s marker.

Marker storage is best effort. A write or cleanup failure never stops the
card proof. When storage remains unavailable, the notice can be missed or
shown an extra time on the next launch.

The marker is written inside an app-private directory excluded from system
backup and device transfer. Android uses its no-backup files directory.
iOS verifies the backup exclusion of the dedicated directory before
writing to it. The marker never holds the PIN, certificate, public key,
signatures, scoped ID or account. It is excluded from requests, counts,
feedback and logs. It stays on the device that created it.

### The reminder

Four values: whether the reminder is on or off, the interval the cardholder
chose, the time of day of the reminder, and the day of the next reminder.
They are stored only once the cardholder opened, from the home screen, the
page that chooses the interval and the time, and pressed 「開啟提醒」; turning
the reminder off deletes them.

Besides them, one mark that the question was asked. The home screen asks
once whether to remind (#736, 定了的, 5). The mark is left only when the
cardholder answered, or turned a reminder off; after that the question is
not asked again. Closing the app without an answer leaves no mark, and the
question is asked the next time. The mark holds no date, no account and
nothing of the card.

The phone schedules the reminder itself; it does not go through the server.
A server that sent the notifications would have to remember which phone goes
with which card.

One phone can still read the cards of several people, and has one reminder.

### The public content of the island proof last obtained

The short ID, the account name, the ordinal, the date of the last card
proof, the code of the face, the name and the credit of the face, the image
of the card, and the link for sharing (with the version of the preview
image). The home screen shows it: without the card, the cardholder sees
their own island proof on their own phone, can share it and can look through
the faces (#736, 定了的, 6 and 7).

- The app does not ask the server for it when it is opened: it shows what
  it keeps. What it keeps changes only after the cardholder did something
  and the server answered (`card-page`). The line that says more than three
  months have passed is computed by the phone, from the date it keeps.
- When `card-page` reports an account owner setting or an individual display
  stop for this card, the app removes the saved account, face, image and
  version. It keeps the short ID, ordinal, date and reason for the notice
  across restarts. A later refresh can restore the visible card.
- A receipt may include its public record sequence. After a card-page refresh reports
  redaction, the device removes the saved name and old card image, keeping the
  proof, its public display state and the remaining switch count for Threads. Only a matching record sequence permits a
  warning based on the remembered name, in memory until the app exits. Reopening
  the app uses the server's refusal after proof verification.
- When the phone cannot write that removal, the old name and image are not
  shown again after a restart (#1305). The app reads the stored proof and
  image back and counts the removal done only when they match; otherwise iOS
  deletes the file, and Android deletes the preferences, or, when they can
  be neither replaced nor deleted, writes the short ID and the reason alone
  to another file (`island_proof_hide`), so that the app opened again offline
  shows that card hidden. The next pull, today's count on the faces page, or card proof that
  reads the same state writes the removal again; the first write that
  succeeds deletes that file.
- One island proof only: when a card proof is done the app keeps the newest
  one, without asking. When it becomes another one, everything of the old
  one is deleted. A card proof done for someone else on the same phone
  replaces the one kept; no screen is designed for that use (#736, 定了的, 7).
- The settings can have the phone forget it: everything kept is deleted,
  and the app holds nothing of this island proof any more. When the
  cardholder pulls down and the server says there is no such island proof
  (every account withdrawn, or the proof log cleared), everything kept is
  deleted too.
- Out of the system's backups: otherwise a backup made before forgetting
  would bring it back to the phone when restored. On Android the preferences
  and the files are both left out. On iOS the preferences (`UserDefaults`)
  go into backups and cannot be left out, so this group is stored as a file
  that is marked as excluded from backups.
- Not sent with counts. A count carries the card proof device ID; with a
  short ID that never changes beside it, the counts of one phone from more
  than a month ago could be joined to those of now (ADR-0039, "不動的線").
- The web page keeps none of it: the card proof page does not write these
  to the browser's storage (#736, 定了的, 33).

### The permit to choose a face

A text the server signed. It says which record was the card's newest when
the permit was issued (its `seq`), when it was issued and when it expires
(`face_permit`, under `records`; `card-face`). With it a face can be chosen
on this phone without the card. It chooses a face and nothing else: it
writes no record and changes no account and no date. It expires after three
months; once expired, it is deleted from the phone the next time the
cardholder opens the page of faces. Another card proof ends the old permit.
The production server does not keep it; a site without the signing key
keeps its SHA-256 until it expires (`card-face`). It stays out of the system's backups, and the
app does not sync it to another device; it is deleted when the phone forgets
the island proof.

### What reaches the server

When the cardholder does something, the app sends the short ID; choosing a
face sends the permit instead (`card-page`, "When a device sends a short
ID"). The server receives the IP address and the short ID of such a request,
as it does when the cardholder opens the card page themselves. It keeps a
connection log of submissions only (ADR-0022; "Rules for every endpoint" here):
these requests are not in it. The short ID and the permit go in the body of
the request, never in its address ("Rules for every endpoint" says what the
network in front keeps of a request).
