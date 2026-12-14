// The frame every screen of the card proof shares: the header (the mark, the
// service's name and the site's) as wide as the site, and the one column the
// page sits in. On the screens where leaving loses nothing (the choice of a
// way, step 1) the header is one link to the home page, as on the visitor
// pages; on the steps after them it is not a link: leaving steps 2 to 5
// drops the certificate read and the PIN typed, and steps 6 and 7 still show
// the faces and how to put the proof on the profile (card-proof.md, on every
// step).
import { type ReactNode, useMemo } from "react";
import { COPY } from "./copy.ts";
import { logo } from "./logo.ts";
import { Dom } from "./react.tsx";

/** The header and `children`, in the column; `home`: the header links to the home page. */
export function Frame({ home, children }: { home: boolean; children: ReactNode }): ReactNode {
  const mark = useMemo(() => [logo()], []);
  const parts = (
    <>
      <Dom nodes={mark} />
      <b>{COPY.common.service_name}</b>
      <span className="domain" data-site="">{COPY.common.site_name}</span>
    </>
  );
  return (
    <>
      <header className="top">
        <div className="bar">{home ? <a className="home" href="/">{parts}</a> : parts}</div>
      </header>
      <div className="col">{children}</div>
    </>
  );
}
