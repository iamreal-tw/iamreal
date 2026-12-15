// The screens of a card proof (design/copy/card-proof.md): seven steps, one
// screen each: before you start, read the card, the PIN, your accounts,
// confirm (and in progress), your island proof (and the page of faces), hang
// it on the profile. No account new or changed: six, nothing to hang;
// everything withdrawn: five. After the last one the page opens the card's
// own page (toCardPage). There is no screen to pick a platform:
// one card proof covers the card's whole list of accounts (ADR-0017). First
// the card is confirmed, then the cardholder edits the list, then the list
// is declared. Three clicks open the component's window: read the card,
// confirm the card (first signature), the last button of step 5 (second
// signature). On top of the engine (src/flow.ts). The screen holds no value
// longer than it shows it:
//
//   - The PIN is read from its field when "confirm" is clicked, the field is
//     emptied at once, and the value goes to the engine and nowhere else (no
//     storage, URL, log, global or DOM attribute). The field is not in a form
//     and has no name, so the browser has nothing to remember it by. Until
//     that step ends, the field and the button cannot be used. The engine
//     holds it until the second signature, and drops it if that is not made
//     within 5 minutes of the first, or when "cancel" or "back to the
//     beginning" is pressed (the screen then goes back to step 1).
//   - The name on the certificate is shown on step 3 only; the screen keeps
//     it while step 3 is up.
//   - The accounts typed are kept in this module's memory while steps 4 and
//     5 are up (to fill the rows again after going back); they are not stored.
//   - The permit to choose a face (Done.facePermit), the face pressed and the
//     images the server drew are kept in memory while the steps after the
//     submission are up; none is stored, and leaving the page drops them.
//
// A window the browser blocks sends nothing: the screen says so, and the same
// button can be pressed again once the cardholder allowed the windows.
//
// Steps 1 to 5 send the cardholder elsewhere in a few places only, each in
// a new tab with noopener and noreferrer (docs/design/principles.md,
// principle 1: no link out by default): accounts.preview opens the
// account's page on the platform (window.open); step 1's question on how to
// get a card links to a map's search for household registration offices
// and to MOICA, for someone with no card yet (design/copy/card-proof.md,
// step 1, why); the link written after a stop that the cardholder
// cannot get past on this page (links.prepare, after
// stops.component_unreachable, to the site's page /prepare); step 5's line
// above its buttons (app_sign.agree_publish), to the site's terms and privacy statement
// (card-proof.md, step 5, why); and, under a stop that is an error,
// stops.report to the site's feedback page, with the stop's request ID after the # if it has one (reportHref), which the page
// puts in the text and no request carries. The new tab gets the account
// typed, a fixed address or that ID and nothing else; this page loads
// nothing from the platform, and asks for no location.
//
// Every sentence comes from copy.ts; the platforms, their display names and
// formats from the server's table (the engine's CardStatus); each
// platform's prefix, hint and address from src/platforms.ts. ids and data-*
// attributes are for the headless browser test and hold no value.
import { type CardFace, type CardPage, type CardProofFlow, type CardStatus, type Config, type Consequence, type Done, type FaceItem, type FaceList, type PauseReason, FlowStop, NewDay, type Progress, type Prover, type RedactedChoice, type Stop, accountDisplay, askToStart, beforeConfig, cardFaces, failureOf, pageCounts, createCardProof, presentationOf } from "../index.ts";
import { Button, buttonVariants } from "iamreal-ui/button.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { Fragment, type MouseEvent as ReactMouseEvent, type ReactNode, type Ref, type RefObject, createRef } from "react";
import { renewPage } from "../api.ts";
import type { Card } from "../card/card.ts";
import type { CardProofAction } from "iamreal-protocol/counts.ts";
import { cardPath, hangPath } from "../platforms.ts";
import type { KeyDownloadProgress } from "../prover/prover.ts";
import { COPY, fill, parts } from "./copy.ts";
import { categoryOfFace, FaceChoosing, hasStoppedFace } from "./face-choosing.ts";
import { OneLine, Qr, Say, type Screen, screens } from "./react.tsx";
import { IMAGE, drawInterimCard } from "./interim-card.ts";
import { Logo } from "./logo.tsx";
import { proofProgressClock } from "./proof-progress.ts";
import {
  type AccountRowView,
  type DeclaredView,
  type DoneView,
  type FillView,
  type HelpTopic,
  type ItemState,
  type ListItem,
  type Message,
  PROGRESS_ITEMS,
  READ_ITEMS,
  STEPS,
  type Sentence,
  accountsView,
  beforeView,
  chooseView,
  confirmSteps,
  confirmView,
  doneView,
  downloadDetails,
  editListView,
  faceFailure,
  facesExpired,
  firstNotDone,
  itemStates,
  onePlatform,
  pinView,
  progressButtons,
  readItemOf,
  readItemStates,
  stopMessage,
  switchView,
} from "./messages.ts";

/** A card whose component window the screen opens in the click handler (hipki.ts). */
export interface WindowedCard extends Card {
  /** Opens the window for the next request; false if the browser blocked it. */
  open(): boolean;
  /** Closes an unused window and waits until the previous window is closed. */
  release(): Promise<void>;
}

export interface AppOptions {
  root: HTMLElement;
  prover: Prover;
  card: WindowedCard;
  /**
   * The fixed link of the site's app domain (src/target.ts, APP_LINK), or
   * null: with one, the card proof starts with the choice of a way, before
   * step 1; without, at step 1.
   */
  appLink: string | null;
  mobile: boolean;
  /** Step timings, for measurements (they stay on the page). */
  onTiming?: (step: string, ms: number) => void;
}

/** The steps after the submission; how many there are, STEPS or fewer, is messages.ts's (confirmSteps, DoneView.steps). */
const YOUR_CARD_STEP = 6;
const HANG_STEP = 7;

/** Where a help link goes: what a card proof needs, a page of the site (/prepare, made by the Worker). */
const HELP_HREF: Record<HelpTopic, string> = { prepare: "/prepare" };

/**
 * before.find_office: a map's search for household registration offices
 * (the word the copy uses for them, percent-encoded), Google Maps' search URL
 * (https://developers.google.com/maps/documentation/urls/get-started). The
 * map finds what is near; this page asks for no location.
 */
const FIND_OFFICE_HREF = "https://www.google.com/maps/search/?api=1&query=%E6%88%B6%E6%94%BF%E4%BA%8B%E5%8B%99%E6%89%80";
/** app_sign.agree_publish, app_sign.agree_withdraw: links to the site's terms and privacy statement (card-proof.md, step 5). */
const TERMS_HREF = "/terms";
const PRIVACY_HREF = "/privacy";
/** before.how_to_get_moica: MOICA's page on applying (who can apply, where, what to bring: card-proof.md, step 1). */
const MOICA_HREF = "https://moica.nat.gov.tw/rac.html";

/** The count of done.share pressed, for each platform the table has one for (spec/counts.md, "Actions of a card proof"). */
const SHARE_COUNTS: Readonly<Record<string, CardProofAction>> = { threads: "done_share_threads" };

/**
 * The feedback page; with the stop's request ID after the # when it has one
 * (card-proof.md, step 5, the request ID and stops.report; ADR-0041): the page puts it in the
 * text, where the cardholder sees it and can take it out. A browser sends
 * nothing after the # to any server, and the link carries no other ID.
 */
const reportHref = (requestId: string | undefined): string => (requestId ? `/feedback#${requestId}` : "/feedback");

function stopOf(e: unknown): Stop {
  return e instanceof FlowStop ? e.stop : { code: "engine", detail: e instanceof Error ? e.message.slice(0, 200) : "unknown" };
}

/** data-* attributes, for the headless browser test; they hold no value. */
type DataAttributes = { [data: `data-${string}`]: string };

/** A link out of the page: in a new tab, as leaving this page would end the card proof. */
function NewTab({ href, children, ...attrs }: { href: string; className?: string; children: ReactNode } & DataAttributes): ReactNode {
  return <a href={href} target="_blank" rel="noopener noreferrer" {...attrs}>{children}</a>;
}

/** A message: the sentence (or the code alone), the help link, the request ID on a line of its own, and under them the link to report an error (stops.report). */
function MessageView({ m }: { m: Message }): ReactNode {
  return (
    <>
      {"code" in m ? (
        <code data-code="">{m.code}</code>
      ) : (
        <>
          <Say template={m.template} values={m.values} />
          {(m.more ?? []).map((s, i) => (
            <Fragment key={i}>
              <br />
              <Say template={s.template} values={s.values} />
            </Fragment>
          ))}
        </>
      )}
      {"link" in m && m.link ? (
        <>
          {" "}
          <NewTab href={HELP_HREF[m.link]} data-help={m.link}>{COPY.links[m.link]}</NewTab>
        </>
      ) : null}
      {m.requestId ? (
        <>
          <br />
          <span data-request-line="">
            {parts(COPY.stops.request_id, { request_id: m.requestId }).map((p, i) =>
              p.placeholder === null ? p.text : <code key={i} className="request-id" data-request-id="">{p.text}</code>,
            )}
          </span>
        </>
      ) : null}
      {m.report ? (
        <>
          <br />
          <NewTab href={reportHref(m.requestId)} data-report="">{COPY.stops.report}</NewTab>
        </>
      ) : null}
    </>
  );
}

/** A message area: on the ground of a stop (--stop) when it holds a message, nothing otherwise. `at`: the area, to bring it into view. */
function MessageArea({ m, at }: { m: Message | null; at?: Ref<HTMLParagraphElement> }): ReactNode {
  return <p ref={at} className="stop" role="alert" data-message="">{m ? <MessageView m={m} /> : null}</p>;
}

type Press = { onClick: (ev: ReactMouseEvent<HTMLButtonElement>) => void; disabled?: boolean; hidden?: boolean; className?: string; ref?: Ref<HTMLButtonElement>; children: ReactNode } & DataAttributes;

/** `wide`: a main or second button takes the row's width on a phone (style.css). */
const wide = (className?: string): string => (className ? `wide ${className}` : "wide");

/*
 * The buttons of design/ui (Button): the main one raspberry red, the second an ink frame, both size xl (56 pixels
 * high, as the site's large buttons). A quiet word under the buttons is its link variant, `quiet` for the rows it
 * stands in.
 */

/** The main button. */
function Primary({ className, children, ...props }: Press): ReactNode {
  return <Button type="button" size="xl" className={wide(className)} {...props}>{children}</Button>;
}

/** A second button. */
function Secondary({ className, children, ...props }: Press): ReactNode {
  return <Button type="button" variant="secondary" size="xl" className={wide(className)} {...props}>{children}</Button>;
}

/** A quiet word under the buttons. */
function TextButton({ children, ...props }: Press): ReactNode {
  return <Button type="button" variant="link" size="text" className="quiet" {...props}>{children}</Button>;
}

/** A link as a main or second button; `newTab` opens it in a new tab (NewTab). */
function ButtonLink({ href, secondary, newTab, children, ...attrs }: { href: string; secondary?: boolean; newTab?: boolean; "aria-label"?: string; children: ReactNode } & DataAttributes): ReactNode {
  const className = wide(buttonVariants({ variant: secondary ? "secondary" : "default", size: "xl" }));
  return newTab ? <NewTab href={href} className={className} {...attrs}>{children}</NewTab> : <a className={className} href={href} {...attrs}>{children}</a>;
}

/** A row of buttons; `end`: with no "back" before them, the main one at the end of the row, where it is when there is one. */
function Actions({ end, children }: { end?: boolean; children: ReactNode }): ReactNode {
  return <div className={end ? "actions end" : "actions"}>{children}</div>;
}

/** Where in the `steps` the screen is. */
function StepIndicator({ step, steps }: { step: number; steps: number }): ReactNode {
  return (
    <div className="where" data-where={String(step)}>
      <p className="count">{fill(COPY.common.step, { step, steps })}</p>
      <span className="bar" aria-hidden="true">
        {Array.from({ length: steps }, (_, i) => <i key={i} className={i < step ? "on" : ""} />)}
      </span>
    </div>
  );
}

/**
 * A list of what the page is doing (steps 2 and 5): each item with its state
 * in words; a stop's reason under the item where it stopped. The check mark
 * of a done item is drawn by style.css, in ink. `render` and `detail` change
 * what it shows, and the screen draws it again with `view`. The live region
 * says what changed.
 */
function taskView(group: "read" | "progress", items: readonly ListItem[]) {
  const labels = COPY[group] as Record<string, string>;
  const rows = items.map((item) => ({ key: item.key, label: labels[item.key]!, workingDetail: item.workingDetail, state: "" as ItemState, detail: item.workingDetail ?? "", detailHidden: true }));
  let why: { at: number; message: Message } | undefined;
  let announcement = "";
  const words: Record<ItemState, string> = { "": "", now: COPY.common.working, done: COPY.common.done, halt: COPY.common.halted };
  return {
    detail(key: string, text: string): void {
      const row = rows.find((r) => r.key === key)!;
      row.detail = text;
      row.detailHidden = text === "";
    },
    render(states: ItemState[], w?: { at: number; message: Message }): void {
      const changes: string[] = [];
      for (const [i, r] of rows.entries()) {
        const state = states[i] ?? "";
        if (state && state !== r.state) {
          changes.push(`${r.label} ${words[state]}`);
          if (state === "now" && r.workingDetail) changes.push(r.workingDetail);
        }
        if (r.workingDetail) r.detailHidden = state !== "now";
        r.state = state;
      }
      why = w;
      // Bytes and seconds update outside this live region.
      if (changes.length > 0) announcement = changes.join("\n");
    },
    /** `threads`: how many threads the engine proves with (step 5, for the test's measurements). */
    view(hidden: boolean, threads?: number): ReactNode {
      return (
        <>
          <ol className="tasks" data-list={group} data-threads={threads === undefined ? undefined : String(threads)} hidden={hidden}>
            {rows.map((r, i) => (
              <li key={r.key} className="task" data-item={r.key} data-state={r.state}>
                <span className="mark" aria-hidden="true" />
                <span className="label">{r.label}</span>
                <span className="st">{words[r.state]}</span>
                <span className="task-detail" hidden={r.detailHidden}>{r.detail}</span>
                {why && why.at === i ? <div className="why" data-why=""><MessageView m={why.message} /></div> : null}
              </li>
            ))}
          </ol>
          <div className="task-announcement" role="status">{announcement}</div>
        </>
      );
    },
  };
}

export function startApp(o: AppOptions): void {
  const root = o.root;
  const card = o.card;
  // A public face code, carried from its page in the fragment.
  const linkedFace = new URLSearchParams(window.location.hash.slice(1)).get("face");
  let flow: CardProofFlow | null = null;
  /** The list on screen listens to the engine's progress. */
  let onProgress: ((step: Progress) => void) | null = null;

  const drop = (): void => {
    flow?.cancel();
    flow = null;
    onProgress = null;
    card.release();
  };

  /** A FlowStop that leaves the step to be tried again (the flow did not end). */
  const retryable = (f: CardProofFlow, e: unknown): e is FlowStop => e instanceof FlowStop && f.stop === null;

  /**
   * Puts a new screen up under the header (the mark, the service's name and
   * the site's), a link to the home page when `home` (frame.tsx); the title
   * of the tab is its h1 (react.tsx).
   */
  const open = screens(root);

  /** A step's screen: where in the `steps` there are, then what it draws; the header links home on step 1. */
  function stepScreen(step: number, steps: number = STEPS): Screen {
    const s = open(step === 1);
    return {
      get current() {
        return s.current;
      },
      draw: (content) =>
        s.draw(
          <>
            <StepIndicator step={step} steps={steps} />
            {content}
          </>,
        ),
    };
  }

  /** What `config` answered when the cardholder last pressed common.next on step 1 (askToStart): the card proofs that follow fall back on it. */
  let startConfig: Config | null = null;
  /**
   * The early-access code the cardholder typed on step 1 (#1759; card-proof.md, the early-access code), sent with the card proofs that follow.
   * In memory only: a reload asks again, and so does the server refusing it. Dropped when `config` says none is needed.
   */
  let earlyAccessCode: string | null = null;


  function newFlow(redactedChoice?: RedactedChoice, onKeyDownload?: (progress: KeyDownloadProgress) => void): CardProofFlow {
    flow?.cancel();
    const f = createCardProof({
      card,
      prover: o.prover,
      startConfig,
      earlyAccessCode,
      redactedChoice,
      onTiming: o.onTiming,
      onIdle: (stop) => flow === f && before(stopMessage(stop)),
      onProgress: (step) => flow === f && onProgress?.(step),
      onKeyDownload: (progress) => { if (flow === f) onKeyDownload?.(progress); },
    });
    flow = f;
    return f;
  }

  // Before step 1: the choice of a way ------------------------------------------------

  /**
   * The choice of a way (card-proof.md, the choice of a way), on a site with
   * an app domain: not numbered. On a computer, the phone's way first, with
   * the QR code on the screen, then the reader's, whose button goes to step
   * 1; the QR code and the two lines under it centred, as one picture and
   * its caption. On a phone (narrower than the breakpoint, style.css), the
   * app's button alone. The QR code and the button hold the app domain's
   * fixed link and nothing of a card proof; the code is made on this device,
   * no request. After it, the screen stays as it is: nothing pairs the
   * computer with the phone.
   */
  function chooseWay(link: string): void {
    drop();
    const c = COPY.choose;
    const view = chooseView();
    open(true).draw(
      <section className="step" data-step="choose">
        <h1>{c.title}</h1>
        <div className="ways on-computer">
          <div className="way" data-way="phone">
            <h2>{c.by_phone}</h2>
            <p>{c.by_phone_what}</p>
            <div className="scan">
              <div className="qr" data-qr={link}>
                <Qr text={link} />
              </div>
              <p className="small">
                {c.scan}
                <br />
                {c.after_scan}
              </p>
            </div>
          </div>
          <p className="or">
            <span>{c.or}</span>
          </p>
          <div className="way" data-way="reader">
            <h2>{c.by_reader}</h2>
            <p>{c.by_reader_what}</p>
            <Actions end>
              <Primary onClick={() => before()}>{c.use_reader}</Primary>
            </Actions>
          </div>
        </div>
        <div className="on-phone" data-way="app">
          <ButtonLink href={link} data-app-link="">{c.use_app}</ButtonLink>
          <p className="small">{c.no_app}</p>
          <p className="small">
            <Say {...view.readerOnComputer} />
          </p>
        </div>
      </section>,
    );
  }

  // Step 1: before you start ---------------------------------------------------------

  /**
   * Step 1, the beginning: common.cancel and accounts.restart come back here. Everything the
   * last card proof held is dropped first. `why`: the reason the screen came
   * back here (the wait for the second signature ran out). The first screen
   * has common.back to the choice of a way where the site has one, and none
   * where it starts here (card-proof.md, step 1).
   */
  function before(why: Message | null = null, code: "ask" | "refused" | null = null): void {
    drop();
    const c = COPY.before;
    const e = COPY.early_access;
    const view = beforeView();
    const s = stepScreen(1);
    const faq = (q: string, ...answers: ReactNode[]): ReactNode => (
      <details>
        <summary>{q}</summary>
        {answers.map((a, i) => <p key={i}>{a}</p>)}
      </details>
    );
    const pauseLines: Record<PauseReason, string> = { maintenance: c.paused, proof_untrusted: c.paused_proof_untrusted, unknown: c.paused_unknown };
    /** common.next was pressed and `config` has not answered yet. */
    let starting = false;
    /** Too many people now (card-proof.md, step 1, the section on too many people): above common.next, which stays to be pressed again. */
    let busy = false;
    /**
     * The maintainer stopped taking card proofs: said here, before a card is read, in place of common.next
     * (card-proof.md, step 1). No answer: common.next stays, and step 2 asks again.
     */
    let paused: PauseReason | null = null;
    /**
     * `config` says a card proof needs an early-access code and none is held, or the server asked for one (`code`): the
     * code's field above common.next, which stays disabled while the field is empty (card-proof.md, the early-access code).
     * `refused`: the server refused a code that was sent, said above the field.
     */
    let askCode = code !== null;
    let refused = code === "refused";
    const codeField = createRef<HTMLInputElement>();
    let codeFilled = false;
    /**
     * What `config` says of early access, applied: off drops the code held, and the field with its sentence (turned off
     * since a refusal); on with no code held shows the field. Whether the field is to be filled in first.
     */
    const needsCode = (earlyAccess: boolean): boolean => {
      if (!earlyAccess) earlyAccessCode = null;
      askCode = earlyAccess && earlyAccessCode === null;
      if (!askCode) refused = false;
      return askCode;
    };
    // The start of a card proof: `config` asked with its mark, the one request counted against the site-wide
    // limit (ADR-0026), before a card is read or the component's window opens. No answer: on to step 2, which asks again.
    const start = (): void => {
      if (askCode) {
        // Full-width letters and digits as their ASCII ones (an IME's full-width 7K2 is 7K2). A code is visible ASCII
        // (worker/docs/early-access.md), and only such text can go in a header: anything else is refused here.
        const typed = (codeField.current?.value ?? "").normalize("NFKC").trim();
        if (typed === "") return;
        if (!/^[\x21-\x7e]+$/.test(typed)) {
          refused = true;
          return void draw();
        }
        earlyAccessCode = typed;
        askCode = false;
        refused = false;
      }
      starting = true;
      busy = false;
      draw();
      askToStart().then((answer) => {
        if (!s.current) return;
        starting = false;
        if (answer !== null && typeof answer === "object" && "turnedAway" in answer) {
          // Step 1 stays, to be pressed again: a retry (spec/counts.md).
          pageCounts().retry(answer.turnedAway);
          busy = true;
          return void draw();
        }
        if (answer?.pauseReason) {
          paused = answer.pauseReason;
          return void draw();
        }
        if (answer !== null && needsCode(answer.earlyAccess)) return void draw();
        startConfig = answer;
        read();
      });
    };
    const link = o.appLink;
    beforeConfig().then((config) => {
      if (config === null || !s.current || starting) return;
      needsCode(config.earlyAccess);
      if (config.pauseReason !== null) paused = config.pauseReason;
      draw();
    });

    function draw(): void {
      const back = link === null ? null : <Secondary onClick={() => chooseWay(link)}>{COPY.common.back}</Secondary>;
      const next = <Primary onClick={start} disabled={starting || (askCode && !codeFilled)}>{COPY.common.next}</Primary>;
      s.draw(
        <section className="step" data-step="before">
          <MessageArea m={why} />
          <h1>{c.title}</h1>
          {/* How long it takes, once the card and the reader are at hand (on the web only: the app has no reader). */}
          <p className="lead">{c.duration}</p>
          <p className="lead strong">{c.prepare_card}</p>
          <p className="lead">{c.citizens_only}</p>
          {/* By the platforms the device knows (there is no platform table yet): with more than one, that their accounts are
              listed together, as plain to see as the lines above, not in a question to open (it may change whether to go on,
              and cannot be undone). With one, nothing: step 5's first sentence says it is made public. */}
          {view.oneProof ? <p className="lead" data-one-proof=""><Say {...view.oneProof} /></p> : null}
          {view.listedTogether ? <p className="lead" data-listed-together="">{c.listed_together}</p> : null}
          {paused !== null ? (
            // In place of common.next; common.back stays, under the sentence.
            <>
              <p className="stop" role="status" data-paused="">{pauseLines[paused]}</p>
              {back ? <Actions>{back}</Actions> : null}
            </>
          ) : (
            <>
              {askCode ? (
                <div className="early-access" data-early-access="">
                  <h2>{e.title}</h2>
                  <p>{e.lead}</p>
                  {refused ? <p className="stop" role="status" data-early-access-refused="">{e.refused}</p> : null}
                  <label htmlFor="early-access-code">{e.label}</label>
                  <InputGroup>
                    <InputGroupInput
                      ref={codeField}
                      id="early-access-code"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck="false"
                      disabled={starting}
                      onInput={() => {
                        const now = codeField.current!.value.trim() !== "";
                        if (now !== codeFilled) {
                          codeFilled = now;
                          draw();
                        }
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter" && codeFilled && !starting) start();
                      }}
                    />
                  </InputGroup>
                </div>
              ) : null}
              {busy ? <p className="stop" role="status" data-busy="">{c.busy}</p> : null}
              {back ? <Actions>{back}{next}</Actions> : <Actions end>{next}</Actions>}
            </>
          )}
          <div className="asks">
            {faq(c.why_physical, c.why_physical_card, c.why_physical_mobile)}
            {/* Someone with no card yet cannot get past this step: where to get one, in new tabs (card-proof.md, step 1). */}
            {faq(
              c.how_to_get,
              c.how_to_get_counter,
              <ButtonLink href={FIND_OFFICE_HREF} secondary newTab data-find-office="">{c.find_office}</ButtonLink>,
              <NewTab href={MOICA_HREF} data-moica="">{c.how_to_get_moica}</NewTab>,
            )}
          </div>
        </section>,
      );
    }
    draw();
  }

  // Step 2: read the card -----------------------------------------------------------

  /**
   * Step 2, with nothing read. Going back to it (from step 3) starts a new
   * card proof. `now`: read the card at once (read.read_again pressed on step
   * 5: called in that click, so the component's window may open). `why`:
   * the reason the screen came back here (the card refused the PIN: the
   * card proof ended, and the card is read and its name seen again before
   * another PIN is typed).
   */
  function read(o: { now?: boolean; why?: Message; redactedChoice?: RedactedChoice } = {}): void {
    drop();
    const c = COPY.read;
    const s = stepScreen(2);
    let message: Message | null = o.why ?? null;
    const list = taskView("read", READ_ITEMS);
    let backDisabled = false;
    let seen = new Set<Progress>();
    /** The button after "back": read the card (its label, whether it can be pressed), or, once the card is read, common.next to step 3. */
    let readLabel = c.read_card;
    let readDisabled = false;
    let next: (() => void) | null = null;
    /** A new button each time it is set to read again or to go on: the focus does not stay on it, so one Enter does not press it. */
    let readKey = 0;

    const idle = (label: string): void => {
      readLabel = label;
      readDisabled = false;
      next = null;
      readKey++;
    };
    list.render(readItemStates(seen, { running: false, stoppedAt: null }));
    // Before read.read_card is pressed, only what to do and the button: a list of things not started is not there to
    // be pressed instead (card-proof.md, step 2). Once pressed, it stays, through a stop and another try.
    let listHidden = true;

    function onRead(): void {
      // The component's window opens now, in the click (one click, one window).
      if (!card.open()) {
        // Nothing was sent. The same button, once the browser allows the window.
        pageCounts().retry("popup_blocked");
        message = stopMessage({ code: "card", card: "popup_blocked" });
        return void draw();
      }
      readDisabled = true;
      backDisabled = true;
      message = null;
      listHidden = false;
      seen = new Set();
      list.detail("download", "");
      const f = newFlow(o.redactedChoice, (download) => {
        list.detail("download", downloadDetails(download));
        draw();
      });
      const render = (): void => {
        list.render(readItemStates(seen, { running: true, stoppedAt: null }));
        draw();
      };
      onProgress = (step) => {
        seen.add(step);
        render();
      };
      render();
      const stopped = async (e: unknown): Promise<void> => {
        if (flow !== f) return;
        await card.release();
        if (flow !== f) return;
        onProgress = null;
        backDisabled = false;
        if (retryable(f, e)) {
          // A blocked window: nothing reached the card; the same button again.
          message = stopMessage(e.stop);
          list.render(readItemStates(new Set(), { running: false, stoppedAt: null }));
          listHidden = true;
          idle(c.read_card);
          return void draw();
        }
        const stop = stopOf(e);
        if (afterRefusedCode(stop)) return;
        const states = readItemStates(seen, { running: false, stoppedAt: null });
        const at = readItemOf(stop) ?? READ_ITEMS[firstNotDone(states)]!.key;
        list.render(readItemStates(seen, { running: false, stoppedAt: at }), { at: READ_ITEMS.findIndex((item) => item.key === at), message: stopMessage(stop) });
        // Another try reads the card again: a new card proof (reading needs no PIN).
        idle(c.read_again);
        draw();
      };
      f.readCard().then(
        (r) => {
          if (flow !== f) return;
          f.checksDone().then(async () => {
            if (flow !== f) return;
            await card.release();
            if (flow !== f) return;
            onProgress = null;
            list.render(readItemStates(seen, { running: false, stoppedAt: null, allDone: true }));
            backDisabled = false;
            next = () => pin(f, r.name, o.redactedChoice);
            readKey++;
            draw();
          }, stopped);
        },
        stopped,
      );
    }

    function draw(): void {
      s.draw(
        <section className="step" data-step="read">
          <h1>{c.title}</h1>
          <p className="lead">{c.insert}</p>
          <MessageArea m={message} />
          {list.view(listHidden)}
          <Actions>
            <Secondary onClick={() => before()} disabled={backDisabled}>{COPY.common.back}</Secondary>
            {next ? <Primary key={readKey} onClick={next}>{COPY.common.next}</Primary> : <Primary key={readKey} onClick={onRead} disabled={readDisabled}>{readLabel}</Primary>}
          </Actions>
        </section>,
      );
    }

    draw();
    if (o.now) onRead();
    else {
      // A timed-out proof can restart while its last window is still closing.
      readDisabled = true;
      draw();
      void card.release().then(() => {
        readDisabled = false;
        draw();
      });
    }
  }

  /**
   * The server refused the early-access code (`early_access`, #1759): the card proof ended with nothing recorded, the code
   * is dropped, and step 1 asks for it again, with early_access.refused when one was sent (card-proof.md, the early-access code).
   * False for any other stop.
   */
  function afterRefusedCode(stop: Stop): boolean {
    if (stop.code !== "server" || stop.server !== "early_access") return false;
    // No code sent (the switch was turned on since step 1): asked for, with no sentence of a refusal.
    const sent = earlyAccessCode !== null;
    earlyAccessCode = null;
    before(null, sent ? "refused" : "ask");
    return true;
  }

  /**
   * The card refused the PIN (at either signature): the card proof ended with
   * nothing kept or submitted, and the screen goes back to step 2, which says
   * so (card-proof.md, step 2, after a wrong PIN). False for any other stop.
   */
  function afterWrongPin(stop: Stop): boolean {
    if (stop.code !== "card" || stop.card !== "pin_incorrect") return false;
    read({ why: stopMessage(stop) });
    return true;
  }

  // Step 3: the PIN ------------------------------------------------------------------

  /**
   * Step 3. The PIN's field is one React does not control: no value is drawn
   * into it and none of the screen's variables holds what is typed. It is
   * read once, from the field itself (`field`), when "confirm" is pressed,
   * and the field is emptied in the same step (docs/pin-path.md). The screen
   * keeps only whether the field is empty, for the button.
   */
  function pin(f: CardProofFlow, name: string, choice?: RedactedChoice): void {
    const c = COPY.pin;
    const pinText = pinView();
    const s = stepScreen(3);
    const field = createRef<HTMLInputElement>();
    let message: Message | null = null;
    /** Whether the field holds anything: confirm can be pressed. Not what it holds. */
    let filled = false;
    /** Until this step ends, neither the field, confirm nor "back" can be used (onConfirm). */
    let fieldDisabled = false;
    let backDisabled = false;
    /** What the card is doing (pin.signing), beside the button it follows from. */
    let working = false;
    /** progress.retry, in place of confirm: the card signed, and the server is to be asked its state again. */
    let again = false;
    /** Once the card signed, confirm is not shown again in this step (pressed, the card would sign again). */
    let confirmHidden = false;

    function afterState(status: CardStatus): void {
      if (status.dailyLimit) return accounts(f, status);
      const slot = status.slots.find(s => s.currentRedacted);
      if (!slot || !choice) return accounts(f, status);
      const back = () => redactedCurrent(status.scopedId, slot.switchesLeft);
      if (choice.action === "switch") return switchScreen(f, status, null, back);
      choose(f, listNow(status), back, (_platform, why) => {
        read({ why });
      });
    }

    function onConfirm(): void {
      // Read once, then the field is empty; the value goes to the engine only.
      const input = field.current!;
      const value = input.value;
      input.value = "";
      filled = false;
      if (value === "") return void draw(); // never sent without a PIN
      if (!card.open()) {
        // Nothing was sent, and the PIN went nowhere: typed again, pressed again.
        pageCounts().retry("popup_blocked");
        message = stopMessage({ code: "card", card: "popup_blocked" });
        draw();
        input.focus();
        return;
      }
      // Until this step ends, neither the field, the button nor "back" can be
      // used: pressed again, the card would be asked to sign again; back, a
      // new card proof would open a second window while the card signs in the
      // first.
      fieldDisabled = true;
      backDisabled = true;
      message = null;
      working = true;
      draw();
      f.confirmCard(value).then(async (status) => {
        if (flow !== f) return;
        await card.release();
        if (flow === f) afterState(status);
      }, stopped);
    }

    async function stopped(e: unknown): Promise<void> {
      if (flow !== f) return;
      await card.release();
      if (flow !== f) return;
      const stop = stopOf(e);
      if (stop.code === "redacted_current") return redactedCurrent(stop.scopedId, stop.switchesLeft);
      if (afterWrongPin(stop) || afterRefusedCode(stop)) return;
      working = false;
      backDisabled = false;
      message = stopMessage(stop);
      if (retryable(f, e) && f.phase === "card_state_failed") {
        // The card signed; the server said too many people to its state (card-proof.md, step 3): asked again
        // with nothing signed again, so neither the PIN nor the card is needed.
        again = true;
        confirmHidden = true;
        return void draw();
      }
      // A blocked window leaves the step to be tried again; nothing is resent by itself.
      if (retryable(f, e)) {
        fieldDisabled = false;
        draw();
        field.current!.focus();
        return;
      }
      // Otherwise the card proof ended: back reads the card again.
      draw();
    }

    function askAgain(): void {
      again = false;
      backDisabled = true;
      message = null;
      working = true;
      draw();
      f.retryCardState().then((status) => flow === f && afterState(status), stopped);
    }

    function draw(): void {
      const confirmDisabled = fieldDisabled || !filled;
      s.draw(
        <section className="step" data-step="pin">
          <h1>{c.title}</h1>
          <div className="cardname" data-card-read="">
            <span className="k">{c.card_read}</span>
            <span className="name">{name}</span>
            <span className="k">{c.name_note}</span>
          </div>
          <div className="pinfield">
            <label htmlFor="pin">{c.label}</label>
            <InputGroup className="pinbox">
              <InputGroupInput
              ref={field}
              id="pin"
              type="password"
              autoComplete="off"
              inputMode="numeric"
              autoCapitalize="off"
              spellCheck="false"
              disabled={fieldDisabled}
              onInput={() => {
                const now = field.current!.value !== "";
                if (now !== filled) {
                  filled = now;
                  draw();
                }
              }}
              onKeyDown={(ev) => {
                if (ev.key === "Enter" && !confirmDisabled) onConfirm();
              }}
              />
            </InputGroup>
          </div>
          <MessageArea m={message} />
          {/* The two things to say before the PIN. That whoever holds the card and the PIN can look the accounts up is in the FAQ (ADR-0004). */}
          <ul className="facts">
            <li><Say {...pinText.purpose} /></li>
            <li>{COPY.app_sign.stays}</li>
          </ul>
          {/* What the card is doing, beside the button it follows from, at the end of the row. */}
          <Actions>
            {/* Back reads the card again: a new card proof, the PIN field empty. */}
            <Secondary onClick={() => read()} disabled={backDisabled}>{COPY.common.back}</Secondary>
            <div className="go">
              <span className="busy" role="status" data-working="">{working ? <Say {...pinText.signing} /> : null}</span>
              {again ? <Primary onClick={askAgain} data-retry="">{COPY.progress.retry}</Primary> : null}
              <Primary onClick={onConfirm} disabled={confirmDisabled} hidden={confirmHidden || undefined}>{c.confirm_card}</Primary>
            </div>
          </Actions>
        </section>,
      );
    }

    draw();
    field.current!.focus();
  }

  // Step 4: your accounts -----------------------------------------------------------------

  /** Cancel on steps 4 and 5: the PIN, the certificate and the signature are dropped, and the screen goes back to step 1. */
  const Cancel = (): ReactNode => (
    <Actions>
      <TextButton onClick={() => before()}>{COPY.common.cancel}</TextButton>
    </Actions>
  );

  /**
   * Which screen of step 4: as it opens (accountsView: rows to fill, or what
   * the card declares and the actions); accounts.switch (one platform);
   * accounts.edit_list (more than one). `typed`: what the field(s) held when
   * step 5 went back here.
   */
  interface AccountsScreen {
    mode: "open" | "switch" | "edit";
    typed?: Readonly<Record<string, string>>;
  }

  /**
   * Step 4 (design/copy/card-proof.md, step 4). Whatever is pressed, what
   * goes on is one list (the engine's choose), and step 5 next: the card's
   * list as it is (accounts.refresh), with one account changed, with it
   * withdrawn, or the rows as typed.
   */
  function accounts(f: CardProofFlow, status: CardStatus, screen: AccountsScreen = { mode: "open" }): void {
    // Step 3, with the name, is taken down here.
    if (screen.mode === "switch") return switchScreen(f, status, screen.typed ?? null);
    if (screen.mode === "edit") return listScreen(f, status, editListView(status), { typed: screen.typed ?? null, editList: true });
    const view = accountsView(status);
    if (view.mode === "fill") return listScreen(f, status, view, { typed: screen.typed ?? null, editList: false });
    declaredScreen(f, status, view);
  }

  function redactedCurrent(scopedId: string, switchesLeft: number): void {
    drop();
    const a = COPY.accounts;
    const restart = (action: RedactedChoice["action"]) => read({ now: true, redactedChoice: { scopedId, action } });
    stepScreen(4).draw(
      <AccountsSection state="redacted" mode="open">
        <h1>{COPY.display_stop.redacted}</h1>
        <p>{switchesLeft ? a.redacted_current : a.redacted_exhausted}</p>
        <p>{a.redacted_original}</p>
        <Actions>
          {switchesLeft ? <Primary onClick={() => restart("switch")}>{a.switch}</Primary> : null}
          <Secondary onClick={() => restart("withdraw")}>{COPY.confirm.button_withdraw_all}</Secondary>
        </Actions>
        <Cancel />
      </AccountsSection>,
    );
  }

  /** The list of step 4 sent as `entries`: step 5, or the reason it cannot be, under a row or under the list. */
  function choose(f: CardProofFlow, entries: Record<string, string>, comeBack: (status: CardStatus) => void, showUnder: (platform: string | null, m: Message) => void): void {
    let cq: Consequence;
    try {
      cq = f.choose(entries);
    } catch (e) {
      if (flow !== f) return; // the wait ran out: step 1 is on screen already
      if (retryable(f, e)) {
        const stop = e.stop;
        // A row's problem under the row; the list's (empty, 3 today) under the list.
        const platform = (stop.code === "username" || stop.code === "blocked") && stop.platform ? stop.platform : null;
        return showUnder(platform, stopMessage(stop, false, f.cardStatus?.slots.find(s => s.platform === platform)));
      }
      return before(stopMessage(stopOf(e)));
    }
    confirmScreen(f, cq, () => goBack(f, comeBack));
  }

  /** The card's list as it is: each platform the screen offers, its account now or "". */
  const listNow = (status: CardStatus): Record<string, string> => Object.fromEntries(status.slots.filter((sl) => sl.row !== null).map((sl) => [sl.platform, sl.current ?? ""]));

  /**
   * 3 records of the card today: the sentence; the card's page (done.open_proof) and hang.rehang to the
   * page that hangs its link, since nothing more is done in this card proof today (card-proof.md, step 4, 3 records today);
   * and "back to the beginning". The PIN is dropped as the screen shows: call it once, as the screen opens.
   */
  const dailyLimitBody = (s: Sentence, status: CardStatus): ReactNode => {
    // The card will not sign again in this card proof: the PIN goes now, before a link leaves the page (the page may be kept
    // by the browser's back and forward cache), as the apps do.
    drop();
    return (
      <>
        <p className="stop" data-daily-limit=""><Say {...s} /></p>
        <p className="look">
          {parts(COPY.hang.look, { open_proof: COPY.done.open_proof }).map((p, i) =>
            p.placeholder === null ? p.text : <NewTab key={i} href={`/${cardPath(status.shortId)}`} data-open-proof="">{p.text}</NewTab>,
          )}
        </p>
        <Actions>
          {/* Only for an account on a platform the device knows: nothing to hang when everything was withdrawn today. */}
          {status.slots.some((sl) => sl.current !== null && sl.row !== null) ? <ButtonLink href={`/${hangPath(status.shortId)}`} secondary data-hang-again="">{COPY.hang.rehang}</ButtonLink> : null}
          <Secondary onClick={() => before()}>{COPY.accounts.restart}</Secondary>
        </Actions>
      </>
    );
  };

  /** Step 4's section, with its state for the tests. */
  function AccountsSection({ state, mode, children }: { state: string; mode: string; children: ReactNode }): ReactNode {
    return <section className="step" data-step="accounts" data-state={state} data-mode={mode}>{children}</section>;
  }

  /**
   * The card declares accounts: what it declares and when it last did,
   * accounts.refresh (the list as it is), and with one platform
   * accounts.switch and accounts.withdraw, with more accounts.edit_list.
   * On a day with 3 records, none of them: the sentence and
   * accounts.restart.
   */
  function declaredScreen(f: CardProofFlow, status: CardStatus, view: DeclaredView): void {
    const a = COPY.accounts;
    const s = stepScreen(4);
    let message: Message | null = null;
    const here = (st: CardStatus): void => accounts(f, st);
    const showHere = (_platform: string | null, m: Message): void => {
      message = m;
      draw();
    };
    const limit = view.dailyLimit ? dailyLimitBody(view.dailyLimit, status) : null;

    function draw(): void {
      s.draw(
        <AccountsSection state={view.dailyLimit ? "daily_limit" : "declared"} mode="declared">
          <h1><Say {...view.title} /></h1>
          <p className="status" data-status="">{COPY.accounts.declared_now}</p>
          <div className={view.current.some((c) => c.name !== null) ? "current list" : "current"} data-current="">
            {view.current.map((c) => (
              <p key={c.platform} className="current-row" data-current-row={c.platform}>
                {c.name === null ? null : <span className="plat-name">{c.name}</span>}
                <span className={c.raw ? "acct raw" : "acct"} data-current-account="">{c.account}</span>
                {c.line ? <span className="row-lines" data-row-line=""><Say {...c.line} /></span> : null}
              </p>
            ))}
          </div>
          <p className="last" data-last=""><MessageView m={view.last} /></p>
          {limit ?? (
            <>
              <MessageArea m={message} />
              {/* The main button: the list as it is, nothing to type. */}
              <div className="refresh">
                <Primary onClick={() => choose(f, listNow(status), here, showHere)}>{a.refresh}</Primary>
                <p className="small" data-refresh-note=""><Say {...view.refreshNote} /></p>
              </div>
              <div className="more" data-more="">
                {view.switchAccount ? <TextButton onClick={() => accounts(f, status, { mode: "switch" })}>{a.switch}</TextButton> : null}
                {/* Withdrawn: the list without it (one platform: the empty list). */}
                {view.withdraw ? <TextButton onClick={() => choose(f, Object.fromEntries(Object.keys(listNow(status)).map((p) => [p, ""])), here, showHere)}><Say {...view.withdraw} /></TextButton> : null}
                {view.editList ? <TextButton onClick={() => accounts(f, status, { mode: "edit" })}>{a.edit_list}</TextButton> : null}
              </div>
              <Cancel />
            </>
          )}
        </AccountsSection>,
      );
    }
    draw();
  }

  /** A row's field, and the message under the row (null for none). */
  interface Field {
    input: RefObject<HTMLInputElement | null>;
    why: Message | null;
  }

  /** A row with a field (and a preview), its Field from `fields`; or, for a platform the device does not know or on a day with 3 records, the row as it is. */
  function RowView({ r, value, field, onEnter, valid }: { r: AccountRowView; value: string; field: Field | undefined; onEnter: () => void; valid: (platform: string) => string | null }): ReactNode {
    const a = COPY.accounts;
    const lines = (
      <div className="row-lines">
        {r.lines.map((l, i) => <p key={i} data-row-line=""><Say {...l} /></p>)}
      </div>
    );
    if (!r.editable) {
      // A platform the device does not know (kept as the server sent it), or a day with 3 records: the row as it is.
      return (
        <div className="acctrow fixed" data-row={r.platform} data-fixed="">
          <span className="plat-name">{r.name}</span>
          <span className={r.raw ? "acct raw" : "acct"} data-row-account="">{r.current === "" ? "" : r.prefix + r.current}</span>
          {lines}
        </div>
      );
    }
    if (!field) throw new Error(`no field for ${r.platform}`);
    return (
      <div className="acctrow" data-row={r.platform}>
        <label className="plat-name" htmlFor={`account-${r.platform}`}>{r.name}</label>
        <InputGroup>
          {r.prefix ? <InputGroupAddon>{r.prefix}</InputGroupAddon> : null}
          <InputGroupInput
            ref={field.input}
            id={`account-${r.platform}`}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
            data-account-field={r.platform}
            defaultValue={value}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") onEnter();
            }}
          />
        </InputGroup>
        {r.preview ? (
          <Secondary
            className="pv"
            onClick={() => {
              const u = valid(r.platform);
              if (u === null || u === "") return;
              const url = presentationOf(r.platform)!.profileUrl!(u);
              // A new tab with the account's page: nothing of the card proof goes with it.
              window.open(url, "_blank", "noopener,noreferrer");
            }}
          >
            {a.preview}
          </Secondary>
        ) : null}
        {lines}
        <p className="stop" role="alert" data-row-message="">{field.why ? <MessageView m={field.why} /> : null}</p>
      </div>
    );
  }

  /**
   * The fields of a screen, one for each row of `rows` with one, and the account typed on each (tidied,
   * presentationOf), or the format hint under the row. The fields are ones React does not control: what is typed is
   * read from them when it is needed. `draw` draws the screen again once a message changed.
   */
  function fieldSet(status: CardStatus, rows: readonly AccountRowView[], showMessage: (m: Message | null) => void, draw: () => void) {
    const fields = new Map<string, Field>(rows.filter((r) => r.editable).map((r) => [r.platform, { input: createRef<HTMLInputElement>(), why: null }]));
    const showUnder = (platform: string | null, m: Message): void => {
      const field = platform === null ? undefined : fields.get(platform);
      if (field) {
        field.why = m;
        draw();
      } else showMessage(m);
    };
    /** The account typed on a row; "" for none. Shows the format hint under the row and returns null if it is not in the format. */
    const valid = (platform: string): string | null => {
      const field = fields.get(platform)!;
      const slot = status.slots.find((sl) => sl.platform === platform)!;
      const u = presentationOf(platform)!.normalize(field.input.current!.value);
      if (u === "" || slot.row!.format.accepts(u)) {
        if (field.why !== null) {
          field.why = null;
          draw();
        }
        return u;
      }
      pageCounts().retry("username");
      showUnder(platform, stopMessage({ code: "username", platform }));
      return null;
    };
    const focusFirst = (): void => queueMicrotask(() => [...fields.values()][0]?.input.current?.focus());
    return { fields, showUnder, valid, focusFirst };
  }

  /**
   * Rows to fill, one per platform of the server's table that the card's
   * state has an entry for, and a row that cannot be changed for each
   * account on a platform the device does not know: the card declares
   * nothing (a row filled is a new declaration), or after
   * accounts.edit_list (each row changed on its own: filled, changed,
   * emptied). `editList`: opened with accounts.edit_list; common.back goes
   * back to what the card declares.
   */
  function listScreen(f: CardProofFlow, status: CardStatus, view: FillView, o: { typed: Readonly<Record<string, string>> | null; editList: boolean }): void {
    const s = stepScreen(4);
    let message: Message | null = null;
    const showMessage = (m: Message | null): void => {
      message = m;
      draw();
    };
    const { fields, showUnder, valid, focusFirst } = fieldSet(status, view.rows, showMessage, draw);
    const limit = view.dailyLimit ? dailyLimitBody(view.dailyLimit, status) : null;

    function next(): void {
      showMessage(null);
      const entries: Record<string, string> = {};
      let ok = true;
      for (const platform of fields.keys()) {
        const u = valid(platform);
        if (u === null) ok = false;
        else entries[platform] = u;
      }
      if (!ok) return;
      // Back from step 5: the same rows, as they were typed.
      choose(f, entries, (st) => accounts(f, st, { mode: o.editList ? "edit" : "open", typed: entries }), showUnder);
    }

    function draw(): void {
      s.draw(
        <AccountsSection state={view.dailyLimit ? "daily_limit" : view.state} mode={o.editList ? "edit" : "fill"}>
          <h1><Say {...view.title} /></h1>
          {view.lead.map((line, i) =>
            i === 0 ? (
              <p key={i} className="status" data-status="">{line.map((m, j) => <MessageView key={j} m={m} />)}</p>
            ) : (
              <p key={i} data-fact="">{line.map((m, j) => <MessageView key={j} m={m} />)}</p>
            ),
          )}
          <div className="acctlist" data-list="accounts">
            {view.rows.map((r) => <RowView key={r.platform} r={r} value={o.typed?.[r.platform] ?? r.current} field={fields.get(r.platform)} onEnter={next} valid={valid} />)}
          </div>
          {limit ?? (
            <>
              {view.notes.length ? <div className="tips">{view.notes.map((n, i) => <p key={i}>{n.map((x, j) => <Say key={j} {...x} />)}</p>)}</div> : null}
              <MessageArea m={message} />
              {/* Opened with accounts.edit_list: common.back goes back to what the card declares, beside common.next (card-proof.md, step 4). */}
              {o.editList ? (
                <Actions>
                  <Secondary onClick={() => accounts(f, status)}>{COPY.common.back}</Secondary>
                  <Primary onClick={next}>{COPY.common.next}</Primary>
                </Actions>
              ) : (
                <Actions end>
                  <Primary onClick={next}>{COPY.common.next}</Primary>
                </Actions>
              )}
              <Cancel />
            </>
          )}
        </AccountsSection>,
      );
    }
    draw();
    focusFirst();
  }

  /** accounts.switch (one platform): the account now, a field for another, what it does and what it costs; common.back goes back. */
  function switchScreen(f: CardProofFlow, status: CardStatus, typed: Readonly<Record<string, string>> | null, back = () => accounts(f, status)): void {
    const a = COPY.accounts;
    const view = switchView(status);
    const s = stepScreen(4);
    let message: Message | null = null;
    const showMessage = (m: Message | null): void => {
      message = m;
      draw();
    };
    const row = view.row;
    const { fields, showUnder, valid, focusFirst } = fieldSet(status, row ? [row] : [], showMessage, draw);

    function next(): void {
      showMessage(null);
      const u = valid(row!.platform);
      if (u === null) return;
      // Withdrawing is the other action: an empty field goes nowhere.
      if (u === "") {
        pageCounts().retry("blocked_empty");
        return showUnder(row!.platform, stopMessage({ code: "blocked", reason: "empty" }));
      }
      const entries = { ...listNow(status), [row!.platform]: u };
      choose(f, entries, (st) => switchScreen(f, st, entries, back), showUnder);
    }

    function draw(): void {
      s.draw(
        <AccountsSection state="declared" mode="switch">
          <h1><Say {...view.title} /></h1>
          <p className="status" data-status=""><Say {...view.intro} /></p>
          {row ? <h2 className="switch-title">{a.switch}</h2> : null}
          {row ? (
            <div className="acctlist" data-list="accounts">
              <RowView r={row} value={typed?.[row.platform] ?? ""} field={fields.get(row.platform)} onEnter={next} valid={valid} />
            </div>
          ) : null}
          <div className="tips" data-switch-lines="">
            <p>{view.lines.map((l, i) => <Say key={i} {...l} />)}</p>
            {view.previewNote ? <p><Say {...view.previewNote} /></p> : null}
          </div>
          <MessageArea m={message} />
          {/* common.back to what the card declares, beside common.next (none when no switch is left); common.cancel ends the card proof. */}
          <Actions>
            <Secondary onClick={back}>{COPY.common.back}</Secondary>
            {row ? <Primary onClick={next}>{COPY.common.next}</Primary> : null}
          </Actions>
          <Cancel />
        </AccountsSection>,
      );
    }
    draw();
    focusFirst();
  }

  /** Back from step 5: the engine first, then step 4 as it was left. */
  function goBack(f: CardProofFlow, to: (status: CardStatus) => void): void {
    let status: CardStatus;
    try {
      status = f.back();
    } catch (e) {
      if (flow === f) before(stopMessage(stopOf(e)));
      return;
    }
    to(status);
  }

  // Step 5: confirm, then in progress ---------------------------------------------------

  function confirmScreen(f: CardProofFlow, cq: Consequence, back: () => void, why: Message | null = null): void {
    const c = COPY.confirm;
    const words = COPY.display_stop;
    const status = f.cardStatus;
    const single = status === null ? null : onePlatform(status);
    const view = confirmView(cq, single, status?.shortId ?? "");
    const s = stepScreen(5, confirmSteps(cq));
    let message: Message | null = why;
    /** What the account's display setting means for this record, once asked: said above the record, with display_stop.record_intro in place of the intro. */
    let notice: { text: string; replacement: boolean } | null = null;
    const account = cq.accounts.find((a) => a.platform === "threads");
    /** The account's display setting is being asked: the main button waits for it. */
    let asking = account !== undefined && status !== null;

    function go(): void {
      // The component's window for the second signature opens now, in the click. Not after midnight: the engine
      // then signs nothing, and this screen comes again with the new date.
      if (!f.dayIsOver && !card.open()) {
        // Nothing was sent; the PIN stays where it was (the engine, until the wait runs out).
        pageCounts().retry("popup_blocked");
        message = stopMessage({ code: "card", card: "popup_blocked" });
        return void draw();
      }
      progress(f, cq, back, single);
    }

    if (account !== undefined && status !== null) {
      const showNotice = (text: string, replacement: boolean): void => {
        if (s.current) notice = { text, replacement };
      };
      void accountDisplay(account.username).then((setting) => {
        if (setting.selection === "none" || (setting.selection === "only" && setting.visibleCard !== null && setting.visibleCard !== status.scopedId)) {
          showNotice(words.before_hidden, true);
        } else if (setting.selection === "only" && setting.visibleCard === null) {
          showNotice(words.before_selection_unknown, true);
        }
      }, () => showNotice(words.before_unavailable, false)).finally(() => {
        asking = false;
        draw();
      });
    }

    function draw(): void {
      s.draw(
        <section className="step" data-step="confirm">
          <h1>{view.title}</h1>
          <div aria-live="polite" data-before-display-stop="" hidden={notice === null}>
            {notice ? (
              <>
                <p className="stop">{words.record_public}{notice.text}</p>
                {notice.replacement ? <p className="small">{words.before_replacement_card}</p> : null}
              </>
            ) : null}
          </div>
          <p className="lead" data-intro="">{notice ? words.record_intro : view.intro}</p>
          {/* One platform: what is made public, and nothing else, in one frame, as in the apps. The sentence is broken after its comma. */}
          {view.framed ? (
            <div className="framed" data-record="">
              <p className="said" data-sentence="">
                {view.framed.sentence.replace("\uFF0C", "\uFF0C\n").split("\n").map((line, i) => (
                  <Fragment key={i}>
                    {i === 0 ? null : <br />}
                    {line}
                  </Fragment>
                ))}
              </p>
              <OneLine className="who acct" data-framed-account="">{view.framed.account}</OneLine>
              <dl data-framed-facts="">
                {view.framed.facts.map((x, i) => (
                  <div key={i}>
                    <dt>{x.label}</dt>
                    <dd><Say {...x.value} /></dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
            // The whole list to be signed, and each row's consequence, withdrawals included; the platform's ID under its name
            // (README.md, the platform table comes from the server).
            <dl className="sumlist" data-record="">
              {view.rows.map((r) => (
                <div key={r.platform}>
                  <dt data-confirm-row={r.platform}>
                    {r.name}{" "}<code className="plat-id" data-platform-id="">{r.id}</code>
                  </dt>
                  <dd data-confirm-row={r.platform}>
                    <span className={r.raw ? "acct raw" : "acct"} data-account="">{r.account}</span>
                    {r.lines.map((l, i) => <span key={i} className="kind" data-kind=""><Say {...l} /></span>)}
                  </dd>
                </div>
              ))}
              <div>
                <dt>{c.date}</dt>
                <dd><time>{view.date}</time></dd>
              </div>
              <div>
                <dt>{c.short_id_label}</dt>
                <dd><Say template={c.short_id} values={{ short_id: status?.shortId ?? "" }} /></dd>
              </div>
            </dl>
          )}
          {view.withdrawStays ? <p className="small" data-withdraw-stays="">{c.withdraw_stays}</p> : null}
          {/* More than one platform: as plain to see as the list, above the buttons, apart from the points below. With one, the frame above says what is made public. */}
          {view.listedTogether ? <p className="public" data-listed-together="">{c.listed_together}</p> : null}
          {/* The points; the words that no record can be deleted in bold ink (app_sign.cannot_delete). Each point in one element: the list item is a grid of the dot and the words. */}
          <ul className="facts" data-points="">
            {view.points.map((pt, i) => <li key={i}><span><Say {...pt} /></span></li>)}
          </ul>
          {/* The agreement links open in a new tab so the card proof stays here. */}
          <p className="small" data-agree="">
            {parts(view.agree, { terms_of_use: c.terms_of_use, privacy_statement: c.privacy_statement }).map((p, i) =>
              p.placeholder === "terms_of_use" ? (
                <NewTab key={i} href={TERMS_HREF} data-terms="">{p.text}</NewTab>
              ) : p.placeholder === "privacy_statement" ? (
                <NewTab key={i} href={PRIVACY_HREF} data-privacy="">{p.text}</NewTab>
              ) : (
                p.text
              ),
            )}
          </p>
          <MessageArea m={message} />
          <Actions>
            <Secondary onClick={back}>{COPY.common.back}</Secondary>
            <Primary onClick={go} disabled={asking} data-confirm-sign="">{view.button}</Primary>
          </Actions>
          <Cancel />
        </section>,
      );
    }
    draw();
  }

  /** `single`: the one platform's name when the screens speak of one platform (onePlatform, as step 5 decided it); null otherwise. */
  function progress(f: CardProofFlow, cq: Consequence, back: () => void, single: string | null): void {
    const scopedId = f.cardStatus?.scopedId;
    const c = COPY.progress;
    const s = stepScreen(5, confirmSteps(cq));
    const list = taskView("progress", PROGRESS_ITEMS);
    /** The items the bar above the list shows, by their place in the list. */
    const segments = PROGRESS_ITEMS.flatMap(({ key }, index) => (key === "server" || key === "sign" ? [] : [index]));
    let states: ItemState[] = [];
    let expectation = c.expect;
    let expectationHidden = false;
    /** The seconds so far, once the card signed; null before. */
    let elapsed: string | null = null;
    let longer = "";
    let threads: number | undefined;
    /** The buttons under the list once the card proof stopped. */
    let buttons: ReactNode = null;
    const seen = new Set<Progress>();
    const clock = proofProgressClock(() => performance.now());
    let timer: ReturnType<typeof setInterval> | undefined;
    const showElapsed = (): void => {
      const { seconds, announceLonger } = clock.sample();
      elapsed = fill(c.elapsed, { seconds });
      if (announceLonger) {
        expectation = c.longer;
        longer = c.longer;
      }
      draw();
    };
    const stopElapsed = (): void => {
      if (timer !== undefined) {
        clock.pause();
        clearInterval(timer);
        timer = undefined;
        showElapsed();
      }
      expectationHidden = true;
      longer = "";
      draw();
    };
    const renderList = (now: ItemState[], why?: { at: number; message: Message }): void => {
      list.render(now, why);
      states = now;
      draw();
    };
    const renderRunning = (): void => {
      expectationHidden = false;
      renderList(itemStates(PROGRESS_ITEMS, seen, { running: true, stoppedAt: null }));
      if (seen.has("signed")) {
        clock.resume();
        timer ??= setInterval(() => {
          if (flow !== f || !s.current) stopElapsed();
          else showElapsed();
        }, 1000);
        showElapsed();
      }
    };
    const report = (step: Progress): void => {
      if (step === "checking_submission") {
        renderList(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: null }));
        return;
      }
      seen.add(step);
      renderRunning();
    };
    o.prover.ready().then((mode) => {
      threads = mode.threads;
      draw();
    }, () => undefined);

    const finish = (work: Promise<Done>): void => {
      work.then(
        async (done) => {
          stopElapsed();
          if (flow !== f) return;
          renderList(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: null, allDone: true }));
          await card.release();
          if (flow !== f) return;
          onProgress = null;
          doneScreen(done, single);
        },
        async (e) => {
          stopElapsed();
          if (flow !== f) return;
          const stop = stopOf(e);
          const at = firstNotDone(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: null }));
          const renderStopped = (): void => {
            const m = stopMessage(stop, f.phase === "submit_failed");
            renderList(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: at }), { at, message: m });
          };
          const atSubmission = PROGRESS_ITEMS[at]?.key === "submit";
          if (atSubmission) renderStopped();
          await card.release();
          if (flow !== f) return;
          onProgress = null;
          // Midnight passed: nothing was signed or submitted. The same list with the date its record would have now.
          if (e instanceof NewDay) return confirmScreen(f, e.consequence, back, { template: COPY.confirm.new_day, values: {} });
          // At the second signature as at the first. Nothing was submitted.
          if (afterWrongPin(stop)) return;
          // The early-access code refused at the last challenge or the submission: nothing was recorded.
          if (afterRefusedCode(stop)) return;
          if (!atSubmission) renderStopped();
          // The PIN still in the engine (a blocked window: nothing reached the card):
          // back to step 5, the same button again. Otherwise the engine dropped the
          // PIN: the card proof starts again, reading the card in this click.
          if (stop.code === "server" && stop.server === "account_redacted" && scopedId) {
            buttons = <Primary onClick={() => read({ now: true, redactedChoice: { scopedId, action: "switch" } })}>{COPY.read.read_again}</Primary>;
            return void draw();
          }
          const kinds = progressButtons(f.phase, stop);
          const retry = (): void => {
            // Too many people when the challenge was asked (phase "chosen"): asked again, and the card signs;
            // the component's window opens in this click. Otherwise the same submission again.
            const again = f.phase === "chosen";
            if (again && !f.dayIsOver && !card.open()) {
              // Nothing was sent: the same button, once the browser allows the window.
              pageCounts().retry("popup_blocked");
              return void renderList(itemStates(PROGRESS_ITEMS, seen, { running: false, stoppedAt: at }), { at, message: stopMessage({ code: "card", card: "popup_blocked" }) });
            }
            buttons = null;
            renderRunning();
            onProgress = report;
            finish(again ? f.proceed(cq.accounts) : f.resubmit());
          };
          buttons = (
            <>
              {kinds.includes("back") ? <Secondary onClick={() => confirmScreen(f, cq, back)}>{c.back}</Secondary> : null}
              {kinds.includes("read_again") ? <Secondary onClick={() => read({ now: true })}>{COPY.read.read_again}</Secondary> : null}
              {/* The server takes no card proof for now: from the beginning. */}
              {kinds.includes("restart") ? <Secondary onClick={() => before()}>{COPY.accounts.restart}</Secondary> : null}
              {kinds.includes("retry") ? <Primary onClick={retry}>{c.retry}</Primary> : null}
            </>
          );
          draw();
        },
      );
    };

    function draw(): void {
      s.draw(
        <section className="step" data-step="progress">
          <h1>{c.title}</h1>
          <p className="lead" data-progress-expectation="" hidden={expectationHidden}>{expectation}</p>
          <div className="proof-stages" aria-hidden="true">
            {segments.map((index) => <span key={index} data-state={states[index] ?? ""} />)}
          </div>
          <p className="proof-elapsed" data-progress-elapsed="" hidden={elapsed === null}>{elapsed}</p>
          {list.view(false, threads)}
          <div className="task-announcement" role="status">{longer}</div>
          <div className="actions" data-progress-actions="">{buttons}</div>
        </section>,
      );
    }
    renderRunning();
    onProgress = report;
    finish(f.proceed(cq.accounts));
  }

  // After the submission: your island proof and the faces; hang it; the card's page ------------

  /**
   * Where the submission leads (design/copy/card-proof.md, the section on your island proof and the faces
   * and step 6). Everything withdrawn: straight to the card's page, which
   * says it has no account; nothing to show, hang or share. Otherwise your
   * island proof, with the page of faces first when there is a listed face
   * in the entry link. With an account new or changed, hang it. The card
   * proof is over: the engine holds nothing.
   */
  function doneScreen(d: Done, single: string | null): void {
    flow = null;
    const view = doneView(d, single);
    if (!view.withdrawAll) {
      const st = facesOf(d, single);
      if (!linkedFace) return yourCard(st);
      void st.listed.then(async () => {
        const category = st.list === null || st.list === "unavailable" ? null : categoryOfFace(st.list, linkedFace);
        if (st.choosing.stopped) return;
        if (category === null) return yourCard(st);
        await st.cardPage;
        if (st.choosing.stopped) return;
        st.choosing.preview(linkedFace);
        facesPage(st, { linkedCategory: category });
      });
      return;
    }
    // Nothing else is left to say it: the card's page does not know what step 5 said.
    if (view.mismatch) return withdrawnOtherwise(view);
    toCardPage(d.shortId);
  }

  /** Follows a link that is on no screen: `href`, with no Referer; in a new tab when `newTab`. */
  function follow(href: string, newTab = false): void {
    const a = document.createElement("a");
    a.href = href;
    a.rel = newTab ? "noopener noreferrer" : "noreferrer";
    if (newTab) a.target = "_blank";
    a.click();
  }

  /**
   * The card proof is done: the card's own page, in this tab (card-proof.md,
   * step 6, the two buttons at its end). A path, as every link to it here.
   * By a link without a Referer: that page's count would say it was opened
   * from this one, which tells the cardholder's visit from anyone's (ADR-0039:
   * opening a proof page is not joined to a card proof). Asked for again
   * first (renewPage): a cardholder who saw it a minute ago would be shown
   * it as it was before this card proof. Come back to, this page starts
   * over (main.ts).
   */
  function toCardPage(shortId: string): void {
    pageCounts().leave();
    root.inert = true; // Nothing here is pressed any more, the button that came here neither.
    const path = `/${cardPath(shortId)}`;
    void renewPage(path).then(() => follow(path));
  }

  /** Everything withdrawn, and the server recorded otherwise than step 5 said: the sentence, what was recorded, then the card's page. */
  function withdrawnOtherwise(view: DoneView): void {
    const { note, record } = recordParts(view);
    stepScreen(view.steps, view.steps).draw(
      <section className="step" data-step="withdrawn">
        {note}
        <h1>{COPY.done.withdraw_all}</h1>
        {record}
        <Actions end>
          <Primary onClick={() => toCardPage(view.shortId)}>{COPY.common.next}</Primary>
        </Actions>
      </section>,
    );
  }

  /**
   * What the screens of faces hold, in memory only: the card proof's answer,
   * the choosing (the permit, the card's face, the one pressed), the list,
   * the images drawn by the server and the thumbnails.
   */
  interface Faces {
    done: Done;
    single: string | null;
    choosing: FaceChoosing;
    cardPage: Promise<void>;
    lookupState: "unavailable" | null | undefined;
    list: FaceList | "unavailable" | null;
    listed: Promise<void>;
    images: Map<string, Promise<ImageBitmap>>;
    /** The images of `images` that came. */
    drawn: Map<string, ImageBitmap>;
    thumbnails: Map<string, HTMLImageElement>;
  }

  function loadCardDisplay(st: Faces): Promise<void> {
    st.cardPage = st.choosing.load().then((page) => {
      st.lookupState = page === null ? "unavailable" : null;
    });
    return st.cardPage;
  }

  function facesOf(d: Done, single: string | null): Faces {
    const choosing = new FaceChoosing({
      permit: d.facePermit,
      version: d.cardImageVersion,
      choose: (permit, code) => cardFaces.choose(d, permit, code),
      cardPage: () => cardFaces.cardPage(d.shortId, d.ordinal),
      onHidden: (page) => {
        listeners.abort();
        choosing.changed = choosing.notChosen = () => {};
        for (const image of st.drawn.values()) image.close();
        st.drawn.clear();
        st.images.clear();
        stoppedCard(page, d.scopedId, d.shortId, viewOf(st).url);
      },
      faceOf: (code) => faceOf(st, code),
      failureOf,
    });
    // Closed, reloaded, another tab or app in front: not waiting for more presses.
    const listeners = new AbortController();
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && choosing.leaving(), { signal: listeners.signal });
    window.addEventListener("pagehide", () => choosing.leaving(), { signal: listeners.signal });
    const st: Faces = {
      done: d, single, choosing,
      cardPage: Promise.resolve(),
      lookupState: undefined,
      list: null, listed: Promise.resolve(), images: new Map(), drawn: new Map(), thumbnails: new Map(),
    };
    void loadCardDisplay(st);
    st.listed = cardFaces.list().then(
      (list) => void (st.list = list.faces.length > 0 ? list : "unavailable"),
      () => void (st.list = "unavailable"),
    );
    return st;
  }

  /** What the steps after the submission write, with the version of the link preview the card has now. */
  const viewOf = (st: Faces): DoneView => doneView({ ...st.done, cardImageVersion: st.choosing.version }, st.single);

  /** A face by its code: from the list, or the card's own when the list does not have it. */
  function faceOf(st: Faces, code: string | null): CardFace | null {
    if (code === null) return null;
    return listedFace(st, code) ?? (code === st.choosing.current?.code ? st.choosing.current : null);
  }

  function listedFace(st: Faces, code: string | null): FaceItem | undefined {
    return st.list !== null && st.list !== "unavailable" ? st.list.faces.find((f) => f.code === code) : undefined;
  }

  /** Before the card changes away from a face no longer offered: it cannot choose it back (#1690). */
  const stoppedNote = (st: Faces): ReactNode =>
    hasStoppedFace(st.list, st.choosing.current) ? <p className="small" data-face-stopped="">{COPY.faces.current_stopped}</p> : null;

  /**
   * The image of the card with the face `code`, drawn by the server
   * (face-preview, the short ID in the body). Asked once a face.
   */
  function imageOf(st: Faces, code: string): Promise<ImageBitmap> {
    let p = st.images.get(code);
    if (p === undefined) {
      p = cardFaces.preview(st.done.shortId, code).then((blob) => createImageBitmap(blob));
      p.then(
        (image) => st.choosing.stopped ? image.close() : st.drawn.set(code, image),
        // A failure is asked again next time.
        () => st.images.delete(code),
      );
      st.images.set(code, p);
    }
    return p;
  }

  /**
   * The images of the row's faces, one after the other, before any is
   * pressed: pressed, the card is the server's at once (#880). Only the
   * row's: with every face of the list, the images would be most of the 30 a
   * minute the server draws (worker/wrangler.jsonc, RATE_FACE_PREVIEWS).
   * One that does not come ends it: the server has enough to do.
   */
  async function drawRow(st: Faces): Promise<void> {
    if (st.list === null || st.list === "unavailable") return;
    for (const code of st.list.row) {
      if (st.choosing.stopped) return;
      try {
        await imageOf(st, code);
      } catch {
        return;
      }
    }
  }

  const isHere = (img: HTMLImageElement | undefined): boolean => img !== undefined && img.complete && img.naturalWidth > 0;

  /** The face's thumbnail, one that was on the page when there is one. */
  function thumbnailOf(st: Faces, code: string): HTMLImageElement | undefined {
    const shown = st.thumbnails.get(code);
    if (shown !== undefined || st.list === null || st.list === "unavailable") return shown;
    const f = st.list.faces.find((x) => x.code === code);
    if (f === undefined) return undefined;
    const img = new Image();
    img.src = f.thumbnail;
    img.alt = "";
    st.thumbnails.set(code, img);
    return img;
  }

  /**
   * The big card and the line of its face's name and credit under it
   * (card-proof.md, the section on your island proof and the faces). The
   * image is the server's (face-preview), drawn on a canvas: the page's
   * Content-Security-Policy has img-src 'self', and an image of a POST has
   * no address of its own; for a screen reader, the card in one sentence
   * (role="img"). Until the server's image is here, the face's thumbnail at
   * the card's place (interim-card.ts). For the face the server draws itself, which face-preview
   * has no code for, or while card-page has not told the face, the small
   * card the page draws itself: asking for the card's own link preview would
   * put the short ID in an address (#736, point 25).
   *
   * `view` is what the screen draws; `paint`, called after each draw, puts the image on the canvas. What is on the
   * canvas is marked on it (data-face, data-drawn) by `paint` alone: React draws the canvas, not those marks.
   */
  function bigCard(st: Faces): { view: () => ReactNode; paint: () => void } {
    const view = viewOf(st);
    const at = createRef<HTMLCanvasElement>();
    /** The server's image of the face `code`, unless another face is shown by now. */
    const lay = (code: string, image: ImageBitmap): void => {
      const canvas = at.current;
      if (st.choosing.stopped || canvas === null || canvas.dataset.face !== code || canvas.dataset.drawn === code) return;
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.dataset.drawn = code;
    };
    /** Until it comes, or when it does not, the face's thumbnail: never another face's card under this one's name. */
    const layMeanwhile = (canvas: HTMLCanvasElement, code: string): void => {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      const thumbnail = thumbnailOf(st, code);
      if (ctx === null || thumbnail === undefined) return;
      const interim = (): void => {
        if (canvas.dataset.face === code && canvas.dataset.drawn !== code) drawInterimCard(ctx, thumbnail);
      };
      if (isHere(thumbnail)) return interim();
      thumbnail.decode().then(interim, () => undefined);
    };
    return {
      view() {
        const code = st.choosing.shown;
        const f = faceOf(st, code);
        return (
          <>
            <div className="face-card-box" hidden={code === null}>
              <canvas ref={at} className="face-card" width={IMAGE.width} height={IMAGE.height} role="img" aria-label={view.said} data-face-card="" />
            </div>
            <CertCard view={view} hidden={code !== null} />
            {/* The face's name and credit, a full-width space between them, as the card page writes them (proof-page.md, the credit); none for the face the server draws itself. */}
            <p className="face-credit" data-face-credit="">
              {f === null ? null : (
                <>
                  <span data-face-name="">{f.name}</span>
                  {"\u3000"}
                  {f.creditUrl ? <NewTab href={f.creditUrl} data-face-credit-link="">{f.credit}</NewTab> : f.credit}
                </>
              )}
            </p>
            <p className="face-credit" data-face-designer-notice="" hidden={listedFace(st, code)?.designerSeesUse !== true}>{COPY.faces.designer_notice}</p>
          </>
        );
      },
      paint() {
        const canvas = at.current;
        if (canvas === null) return;
        const code = st.choosing.shown;
        // What is on the canvas stays as long as the face does.
        if (canvas.dataset.face !== (code ?? "")) {
          canvas.dataset.face = code ?? "";
          // Set once the image of `face` is drawn, or the small card shown in its place (for the tests).
          delete canvas.dataset.drawn;
          if (code !== null && !st.drawn.has(code)) layMeanwhile(canvas, code);
        }
        if (code === null && st.choosing.current !== undefined) canvas.dataset.drawn = "";
        if (code !== null && canvas.dataset.drawn !== code) {
          const image = st.drawn.get(code);
          if (image !== undefined) lay(code, image);
          else
            imageOf(st, code).then(
              (came) => lay(code, came),
              () => undefined,
            );
        }
      },
    };
  }

  /**
   * A face's thumbnail, to press; marked while it is the one shown. `inUse` (the page of faces): whether the card has it
   * as the server has it, with the small tag faces.in_use, told to a screen reader too.
   */
  function thumb(st: Faces, f: FaceItem, onPick: (code: string) => void, inUse = false): ReactNode {
    return (
      <button key={f.code} type="button" className="face-thumb" data-face={f.code} aria-label={inUse ? `${f.name} ${COPY.faces.in_use}` : f.name} aria-pressed={f.code === st.choosing.shown} onClick={() => onPick(f.code)}>
        <img
          src={f.thumbnail}
          alt=""
          width="360"
          height="227"
          loading="lazy"
          ref={(img) => {
            // One that is here already stays the one laid on the card: this one may still be on its way.
            if (img !== null && !isHere(st.thumbnails.get(f.code))) st.thumbnails.set(f.code, img);
          }}
        />
        <span className="face-tag" data-face-tag="">{inUse ? COPY.faces.in_use : ""}</span>
      </button>
    );
  }

  /** What a screen of faces says (under it, why a face is not the card's), and which of its buttons waits for the server (common.working on it). */
  interface FacesScreen {
    message: Message | null;
    at: RefObject<HTMLParagraphElement | null>;
    working: string | null;
    draw: () => void;
  }

  /**
   * What a thumbnail of the screen that is up does when pressed: `press`, after
   * what was said is cleared. From now on
   * the choosing tells this screen what changed, and why the face pressed is
   * not the card's: brought into view, as it comes on its own.
   */
  function pressesOf(st: Faces, sc: FacesScreen, press: (code: string) => void): (code: string) => void {
    st.choosing.changed = sc.draw;
    st.choosing.notChosen = (why) => {
      sc.message = why === "expired" ? facesExpired() : faceFailure(why.code, why.requestId);
      sc.draw();
      sc.at.current?.scrollIntoView({ block: "nearest" });
    };
    return (code) => {
      sc.message = null;
      press(code);
      sc.draw();
    };
  }

  /**
   * Waits until the server has the face shown, when it does not yet
   * (FaceChoosing.settle), with nothing on the page to press meanwhile, and
   * common.working on what was pressed (`key`; on the page of faces, opened with
   * one not sent yet, on its main button). False
   * when the face did not become the card's: the screen says why, the card is
   * as it was, and what was pressed goes on with it when pressed again.
   */
  async function waitUntilChosen(st: Faces, sc: FacesScreen, key: string, pressed: RefObject<HTMLElement | null>): Promise<boolean> {
    sc.message = null;
    root.inert = true;
    sc.working = key;
    sc.draw();
    const ok = await st.choosing.settle();
    sc.working = null;
    sc.draw();
    root.inert = false;
    // Not scrolled to: the reason it was not chosen is in view.
    pressed.current?.focus({ preventScroll: true });
    return ok;
  }

  /**
   * A new tab whose page is not known yet, opened now, in the click, which is
   * when a browser lets a page open one: common.working until `go` sends it
   * to its page, as a link of NewTab would (with no Referer, and no way back
   * to this page). Null when the browser opened none.
   */
  function tabToCome(): { go: (href: string) => void; close: () => void } | null {
    const w = window.open("about:blank", "_blank");
    if (w === null) return null;
    w.document.title = COPY.common.working;
    w.document.body.textContent = COPY.common.working;
    return {
      go: (href) => {
        if (w.closed) return;
        const a = w.document.createElement("a");
        a.href = href;
        a.rel = "noreferrer";
        w.document.body.append(a);
        w.opener = null;
        a.click();
      },
      close: () => w.close(),
    };
  }

  /**
   * done.share for each platform the card has an account on: a link to the
   * platform's page to post from, with the card's link as it is drawn now.
   * Pressed before the server has the face shown, it waits for it
   * in the tab it opened, so that the preview the platform fetches is the
   * card the cardholder sees; the face not chosen, that tab is closed.
   * Threads' once card-page said the card is shown (lookupState).
   */
  function shareButtons(st: Faces, sc: FacesScreen): () => ReactNode {
    const at = new Map(viewOf(st).shares.map((sh) => [sh.platform, createRef<HTMLAnchorElement>()]));
    const hrefOf = (platform: string): string => viewOf(st).shares.find((sh) => sh.platform === platform)!.url;
    const pressed = (platform: string, ev: ReactMouseEvent<HTMLAnchorElement>): void => {
      // Pressed is counted, not posted: nothing of the platform is read (ADR-0003).
      const count = SHARE_COUNTS[platform];
      if (count !== undefined) pageCounts().action(count);
      if (st.choosing.settled) return;
      ev.preventDefault();
      const tab = tabToCome();
      void waitUntilChosen(st, sc, `share:${platform}`, at.get(platform)!).then((ok) => {
        if (!ok) return tab?.close();
        if (tab !== null) return tab.go(hrefOf(platform));
        // No tab could be opened before its page was known: a link pressed opens one, if the click is not too long ago.
        // If it is, the link on the page is the right one now, to press again.
        follow(hrefOf(platform), true);
      });
    };
    return () => {
      const shares = viewOf(st).shares.filter((sh) => sh.platform !== "threads" || st.lookupState === null);
      return (
        <div className="share" hidden={shares.length === 0}>
          {shares.map((sh) => (
            // A secondary button: common.next is the screen's one main button (design/DESIGN.md, the buttons).
            <a
              key={sh.platform}
              ref={at.get(sh.platform)}
              href={sh.url}
              target="_blank"
              rel="noopener noreferrer"
              className={wide(buttonVariants({ variant: "secondary", size: "xl" }))}
              data-share=""
              onClick={(ev) => pressed(sh.platform, ev)}
              // The middle button opens the link too, and is no click.
              onAuxClick={(ev) => ev.button === 1 && pressed(sh.platform, ev)}
            >
              {sc.working === `share:${sh.platform}` ? COPY.common.working : <Say {...sh.button} />}
            </a>
          ))}
        </div>
      );
    };
  }

  /** Replace the whole result, including the local card, its accessible name and any share URLs. */
  function stoppedCard(page: CardPage, scopedId: string, shortId: string, url: string): void {
    if (page.displayStop === "redacted") {
      if (page.switchesLeft !== undefined) return redactedCurrent(scopedId, page.switchesLeft);
      stepScreen(4).draw(
        <AccountsSection state="redacted" mode="open">
          <h1>{COPY.display_stop.redacted}</h1>
          <Primary onClick={() => read({ now: true })}>{COPY.read.read_again}</Primary>
        </AccountsSection>,
      );
      return;
    }
    const words = COPY.display_stop;
    const s = stepScreen(YOUR_CARD_STEP, YOUR_CARD_STEP);
    let copied = false;
    let feedback = "";
    const copy = async (): Promise<void> => {
      pageCounts().action("done_copy_link");
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
        feedback = "";
      } catch {
        feedback = words.copy_failed;
      }
      draw();
    };
    function draw(): void {
      s.draw(
        <section className="step" data-step="your-card">
          <h1>{COPY.faces.title}</h1>
          <div data-display-stop="" data-display-ready="">
            {page.displayStop === "account_owner" ? (
              <>
                <p className="stop">{words.owner_hidden}</p>
                <p className="small">{words.replacement_card}</p>
                <p className="linkbox"><NewTab href={url} className="id" data-owner-proof-link="">{url}</NewTab></p>
                <Secondary onClick={() => void copy()} data-owner-proof-copy="">{copied ? COPY.done.copied : COPY.hang.copy}</Secondary>
                <p className="small" aria-live="polite">{feedback}</p>
              </>
            ) : page.displayStop === "other" ? (
              <>
                <p className="stop">{words.other_hidden}</p>
                <p className="small"><NewTab href={`${TERMS_HREF}#display`}>{words.terms}</NewTab></p>
              </>
            ) : null}
          </div>
          <Actions end>
            <Primary onClick={() => toCardPage(shortId)}>{COPY.common.done}</Primary>
          </Actions>
        </section>,
      );
    }
    draw();
  }

  /**
   * Your island proof (card-proof.md, the section on your island proof and the faces): the card as the
   * server draws it, its face's name and credit, the row of faces and
   * faces.all, done.share and when to come back. A face pressed is the one
   * chosen (face-choosing.ts). For a card that had an account before, only
   * faces.change in place of the row (#1002). common.next goes on, once the
   * server has the face shown: to hang it, or, with no account new or changed,
   * to the card's page, and is common.done then. It is the first screen
   * after the submission, so what is rare about the record is said here, on
   * top: that it differs from what step 5 said, that its kinds could not be
   * read.
   */
  function yourCard(st: Faces): void {
    const f = COPY.faces;
    const t = COPY.done;
    const view = viewOf(st);
    const s = stepScreen(YOUR_CARD_STEP, view.steps);
    const card = bigCard(st);
    const sc: FacesScreen = { message: null, at: createRef(), working: null, draw };
    const { note, record } = recordParts(view);
    const shares = shareButtons(st, sc);
    const nextAt = createRef<HTMLButtonElement>();
    /** The list of faces as the screen shows it: as it was when the screen came, then once card-page and the list are in. */
    let list = st.list;
    /** card-page answered: whether the card is shown is said (display_stop.after_unavailable when it could not be asked). */
    let displayDrawn = false;
    let retrying = false;
    const pick = pressesOf(st, sc, (code) => st.choosing.pick(code));

    const retryDisplay = (): void => {
      retrying = true;
      draw();
      void loadCardDisplay(st).then(() => {
        if (s.current) displayDrawn = true;
      }).finally(() => {
        retrying = false;
        draw();
      });
    };

    const next = async (): Promise<void> => {
      await st.cardPage;
      if (st.choosing.pending && !(await waitUntilChosen(st, sc, "next", nextAt))) return;
      if (st.choosing.stopped) return;
      if (view.hangs) hangScreen(viewOf(st));
      else toCardPage(st.done.shortId);
    };

    const faces = (): ReactNode => {
      // There from the start; pressed once the page it opens has its faces.
      if (view.hadAccount) return <Secondary onClick={() => facesPage(st)} disabled={list === null} data-faces-change="">{f.change}</Secondary>;
      if (list === null) return null;
      if (list === "unavailable") return <p className="small" data-faces-unavailable="">{f.unavailable}</p>;
      const all = list;
      return (
        <>
          <div className="face-head">
            <h2>{f.pick}</h2>
            <TextButton onClick={() => facesPage(st)}>{f.all}</TextButton>
          </div>
          <div className="face-row" data-face-row="">
            {all.row.map((code) => all.faces.find((x) => x.code === code)!).map((x) =>
              thumb(st, x, (code) => {
                if (x.designerSeesUse) facesPage(st, { preview: code });
                else pick(code);
              }),
            )}
          </div>
        </>
      );
    };

    function draw(): void {
      if (!s.current) return;
      s.draw(
        <section className="step" data-step="your-card">
          {note}
          {view.kindsUnreadable ? <p className="small" data-kinds-unreadable="">{t.kinds_unreadable}</p> : null}
          <h1>{f.title}</h1>
          {card.view()}
          <div aria-live="polite" data-display-stop="" data-display-ready={displayDrawn ? "" : undefined} hidden={!displayDrawn || st.lookupState === null}>
            {displayDrawn && st.lookupState === "unavailable" ? (
              <>
                <p className="stop">{COPY.display_stop.after_unavailable}</p>
                <Secondary onClick={retryDisplay} disabled={retrying}>{COPY.progress.retry}</Secondary>
              </>
            ) : null}
          </div>
          <div className="faces" data-faces="">{faces()}</div>
          {shares()}
          {/* The web has no reminder: when to come back, in words. */}
          <div className="return" data-return="">
            <h3>{t.return_title}</h3>
            <p>{t.return_note}</p>
          </div>
          {/* With no hang it after this one, the other cards that declare an account are said here. */}
          {view.hangs ? null : otherCards(view)}
          {record}
          <MessageArea m={sc.message} at={sc.at} />
          <Actions end>
            <Primary ref={nextAt} onClick={() => void next()}>{sc.working === "next" ? COPY.common.working : view.hangs ? COPY.common.next : COPY.common.done}</Primary>
          </Actions>
        </section>,
      );
      card.paint();
    }

    draw();
    void st.cardPage.then(() => {
      if (!s.current) return;
      displayDrawn = true;
      draw();
    });
    Promise.all([st.cardPage, st.listed]).then(() => {
      if (!s.current) return;
      list = st.list;
      draw();
      if (!view.hadAccount) void drawRow(st);
    });
  }

  /**
   * The page of faces (faces.all, faces.change): the card at the top, staying
   * there; the categories, one shown at a time, as the server orders them; the
   * faces of the one shown, the card's own tagged faces.in_use. A face pressed
   * is only previewed (#1001): common.back goes back to your island proof with
   * the card as it was; faces.use sends it, and goes back once the server has
   * it. Not chosen, the page stays and says why. A face of the row not sent
   * yet is sent first, as the page opens.
   */
  function facesPage(st: Faces, { linkedCategory, preview }: { linkedCategory?: number; preview?: string } = {}): void {
    const f = COPY.faces;
    // Opened once the list came or could not be had.
    const list = st.list === null || st.list === "unavailable" ? { faces: [], categories: [], row: [] } : st.list;
    let category = linkedCategory ?? (preview === undefined ? null : categoryOfFace(list, preview)) ?? 0;
    const view = viewOf(st);
    const s = stepScreen(YOUR_CARD_STEP, view.steps);
    const { note, record } = linkedCategory === undefined ? { note: null, record: null } : recordParts(view);
    const card = bigCard(st);
    const sc: FacesScreen = { message: null, at: createRef(), working: null, draw };
    const useAt = createRef<HTMLButtonElement>();
    const backAt = createRef<HTMLButtonElement>();
    const pick = pressesOf(st, sc, (code) => st.choosing.preview(code));

    const use = async (): Promise<void> => {
      if (st.choosing.use() && (await waitUntilChosen(st, sc, "use", useAt))) yourCard(st);
      // Nothing is previewed any more, and the button cannot be pressed.
      else backAt.current?.focus({ preventScroll: true });
    };
    const back = (): void => {
      st.choosing.preview(null);
      yourCard(st);
    };

    function draw(): void {
      if (!s.current) return;
      const shown = list.categories[category] ?? list.categories[0];
      s.draw(
        <section className="step" data-step="faces">
          {note}
          {linkedCategory !== undefined && view.kindsUnreadable ? <p className="small" data-kinds-unreadable="">{COPY.done.kinds_unreadable}</p> : null}
          <h1>{f.page_title}</h1>
          <div className="face-top">{card.view()}</div>
          {st.list === "unavailable" ? <p className="small" data-faces-unavailable="">{f.unavailable}</p> : stoppedNote(st)}
          <div className="face-tabs" data-face-tabs="">
            {list.categories.map((c, i) => (
              <button
                key={c.code}
                type="button"
                className="face-tab"
                data-category={c.code}
                aria-pressed={c === shown}
                onClick={() => {
                  category = i;
                  draw();
                }}
              >
                {c.name}
              </button>
            ))}
          </div>
          <div className="face-grid" data-face-grid="">
            {(shown?.faces ?? []).map((code) => thumb(st, list.faces.find((x) => x.code === code)!, pick, code === st.choosing.current?.code))}
          </div>
          {record}
          <MessageArea m={sc.message} at={sc.at} />
          <Actions>
            <Secondary ref={backAt} onClick={back}>{COPY.common.back}</Secondary>
            <Primary ref={useAt} onClick={() => void use()} disabled={st.choosing.previewed === null}>{sc.working === "use" ? COPY.common.working : f.use}</Primary>
          </Actions>
        </section>,
      );
      card.paint();
    }

    draw();
    const ready = st.choosing.pending ? waitUntilChosen(st, sc, "use", useAt) : Promise.resolve(true);
    if (preview !== undefined) void ready.then(() => {
      if (s.current) st.choosing.preview(preview);
    });
  }

  /** The accounts of the list that other cards declare too, one sentence each. */
  const otherCards = (view: DoneView): ReactNode => view.otherCards.map((oc, i) => <p key={i} className="small" data-other-cards=""><Say {...oc} /></p>);

  /** What the server recorded is not what step 5 said: the sentence first of all, and the record (only then). */
  function recordParts(view: DoneView): { note: ReactNode; record: ReactNode } {
    const t = COPY.done;
    const note = view.mismatch ? <p className="stop" role="alert" data-mismatch-note=""><Say {...view.mismatch} /></p> : null;
    if (!view.showRecord) return { note, record: null };
    return {
      note,
      record: (
        <>
          <h2 className="record-title">{t.recorded}</h2>
          <div className="rec6" data-record="">
            <p><time>{view.date}</time></p>
            {view.record ? <p><Say {...view.record} /></p> : null}
            {view.rows.length ? (
              <dl className="list">
                {view.rows.map((r) => (
                  <Fragment key={r.platform}>
                    <dt data-done-row={r.platform}>{r.name}</dt>
                    <dd data-done-row={r.platform} data-mismatch={r.mismatch ? "" : undefined}>
                      <span className={r.raw ? "acct raw" : "acct"}>{r.account}</span>
                      {r.kind ? <span className="kind" data-kind=""><Say {...r.kind} /></span> : null}
                      {r.expected ? <span className="kind" data-expected=""><Say {...r.expected} /></span> : null}
                      {r.switchUsed ? <span className="kind" data-switch-used="">{t.mismatch_switch_used}</span> : null}
                      {/* What the server recorded is not what step 5 said: no sentence in the copy, the code. */}
                      {r.mismatch ? <code className="kind" data-code="">kind_mismatch</code> : null}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            ) : null}
            <p><Say {...view.shortIdLine} /></p>
          </div>
        </>
      ),
    };
  }

  /**
   * Step 7 (card-proof.md, step 6; hang.md, part 1): put the link on the profile, two things: copy the link, and paste
   * it on the platform. A phone that scans the QR code does both on the page it opens. Only when an account is new or
   * changed (DoneView.hangs). Then the card's page.
   */
  function hangScreen(view: DoneView): void {
    const t = COPY.done;
    const h = COPY.hang;
    const s = stepScreen(HANG_STEP);
    let copied = false;
    // One main button a screen (design/DESIGN.md): common.done. Copying is the first of the two things, a second button.
    const copy = (): void => {
      // Pressed is counted, whether or not the clipboard took it.
      pageCounts().action("done_copy_link");
      // The whole https:// address, so that a profile turns it into a link.
      navigator.clipboard.writeText(view.url).then(
        () => {
          copied = true;
          draw();
        },
        () => undefined,
      );
    };
    const part = (n: number, title: ReactNode): ReactNode => (
      <h4 className="hang-part">
        <span className="n">{n}</span>
        {title}
      </h4>
    );
    function draw(): void {
      s.draw(
        <section className="step" data-step="hang">
          <h1 className="hang-title"><Say {...view.hangTitle} /></h1>
          <p className="why" data-why-hang=""><Say {...view.why} /></p>
          <div className="hang">
            <div className="hang-phone">
              <h3>{t.by_phone}</h3>
              {/* The link is written beside it, in the other column: the code is not read out (Qr). */}
              <div className="qr" data-qr={view.hangUrl}><Qr text={view.hangUrl} /></div>
              <p className="small">{t.by_phone_scan}</p>
            </div>
            <div className="hang-computer">
              <h3>{t.on_computer}</h3>
              <div className="hang-thing" data-hang-copy="">
                {part(1, h.copy)}
                <div className="linkbox"><span className="id" data-link="">{view.link}</span></div>
                <Secondary onClick={copy}>{copied ? t.copied : h.copy}</Secondary>
              </div>
              <div className="hang-thing" data-hang-paste="">
                {part(2, <Say {...view.pasteTitle} />)}
                {/* No demonstration in the card proof's page (it is on the page the QR code opens): the steps in one sentence. */}
                <p className="small" data-paste-steps="">{h.paste_steps}</p>
                {/* The short words on the button; a screen reader is told whose profile it opens. */}
                {view.profiles.map((pr, i) => (
                  <ButtonLink key={i} href={pr.url} secondary newTab data-profile="" aria-label={fill(pr.told.template, pr.told.values)}><Say {...pr.label} /></ButtonLink>
                ))}
              </div>
            </div>
          </div>
          {/* The rare cases, under the two things: a withdrawn account's link, the other cards that declare an account. */}
          {view.withdrawnLink ? <p className="small" data-withdrawn-link="">{t.withdrawn_link}</p> : null}
          {otherCards(view)}
          {/* Nothing checks that the link is on the profile (ADR-0003). */}
          <Actions end>
            <Primary onClick={() => toCardPage(view.shortId)}>{COPY.common.done}</Primary>
          </Actions>
        </section>,
      );
    }
    draw();
  }

  if (o.mobile) {
    const c = COPY.choose;
    const link = o.appLink;
    open(true).draw(
      <section className="step" data-step="mobile">
        <h1>{link === null ? c.mobile_reader_title : c.mobile_title}</h1>
        {link === null ? null : <ButtonLink href={link} data-app-link="">{c.use_app}</ButtonLink>}
        <p className="lead"><Say {...chooseView().readerOnComputer} /></p>
      </section>,
    );
    return;
  }
  if (o.appLink === null) before();
  else chooseWay(o.appLink);
}

/** The small card the page draws itself: the list after this record and the short ID. */
function CertCard({ view, hidden }: { view: DoneView; hidden: boolean }): ReactNode {
  return (
    <div className="cert" data-proof="" hidden={hidden}>
      <div className="cert-top">
        <Logo animated />
        <span>{COPY.done.proof}</span>
      </div>
      {view.card.map((r, i) => (
        <p key={i} className="cert-row" data-card-row="">
          {r.name === null ? null : <span className="cert-platform" data-card-platform="">{r.name}</span>}
          <span className={r.raw ? "acct raw" : "acct"} data-card-account="">{r.account}</span>
        </p>
      ))}
      <p className="cert-id">
        {COPY.confirm.short_id_label}{" "}<Say template={COPY.confirm.short_id} values={{ short_id: view.shortId }} />
      </p>
    </div>
  );
}
