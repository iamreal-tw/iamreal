// The forms of signing up, logging in and the account's settings, drawn
// with the three sites' shared components (design/ui) on the server: no
// script runs them. Each is a native form, sent as it was before. The words
// are design/copy/studio.md's, line for line (test/copy.test.ts); the pages
// around them (pages.ts, account-pages.ts) hand in what a form says when
// something is wrong with it. React escapes every value a designer typed.
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { cn } from "iamreal-ui/cn.ts";
import { InputGroup, InputGroupInput } from "iamreal-ui/input-group.tsx";
import { Label } from "iamreal-ui/label.tsx";
import { Textarea } from "iamreal-ui/textarea.tsx";
import type { ComponentProps, ReactNode } from "react";
import type { Html } from "../../worker/src/pages/html.ts";
import { fromReact } from "../../worker/src/pages/react.ts";
import type { AccountProblem } from "./account-pages.ts";
import type { Problem as EntryProblemKey } from "./pages.ts";

/** What is wrong with a form, above it: focusable, so that the fields can point to it. */
export function Problem({ id, children }: { id: string; children: ReactNode }) {
  return <Alert id={id} tabIndex={0} className="mb-4 bg-background font-bold">
    <AlertDescription className="text-sm text-foreground">{children}</AlertDescription>
  </Alert>;
}

/** The widths of the fields: as wide as what is typed in them. */
const WIDTH = { email: "max-w-[360px]", threads: "max-w-[290px]", code: "max-w-[12rem]" } as const;

/** A labelled field of one line, its frame and focus the shared components', and its note under it. */
export function TextField({ label, id, width, note, invalid, describedBy, ...input }:
  ComponentProps<"input"> & { label: string; id: string; width: keyof typeof WIDTH; note?: ReactNode; invalid?: boolean; describedBy?: string }) {
  return <>
    <Label htmlFor={id} className="mt-6 mb-1.5 block text-[length:inherit] leading-[inherit] text-foreground">{label}</Label>
    <InputGroup className={cn("min-h-9 px-1.5 max-narrow:min-h-(--min-target)", WIDTH[width])}>
      <InputGroupInput id={id} className="py-1 text-[length:inherit]" aria-invalid={invalid || undefined} aria-describedby={describedBy || undefined} {...input} />
    </InputGroup>
    {note}
  </>;
}

/** The button that sends a form. */
export function Submit({ children, quiet = false, className, ...props }: ComponentProps<"button"> & { quiet?: boolean }) {
  return <Button type="submit" size="sm" variant={quiet ? "outline" : "default"} {...props}
    className={cn("text-[length:inherit]", quiet ? "" : "mt-3 min-h-9 max-narrow:min-h-(--min-target)", className)}>{children}</Button>;
}

/** The button that asks for another code: in a sentence, drawn as a link. */
export function Again({ children }: { children: ReactNode }) {
  return <Button type="submit" variant="link" size="text" className="min-h-0 align-baseline text-[length:inherit] text-primary hover:text-primary-hover">{children}</Button>;
}

/** The form that logs out: a quiet button. */
export function Logout() {
  return <form method="post" action="/logout"><Submit quiet>登出</Submit></form>;
}

/** The message to send from Threads, with the button that copies it (copy-registration.js shows it). */
export function ThreadsMessage({ threads, code, message }: { threads: string; code: string; message: string }) {
  return <>
    <p>{`請用 Threads 帳號 @${threads} 把下面這句話私訊給 `}<a href="https://www.threads.com/@iamreal.tw" target="_blank" rel="noopener noreferrer">@iamreal.tw</a>。代碼在 7 天內有效。</p>
    <Label htmlFor="registration-message" className="mt-6 mb-1.5 block text-[length:inherit] leading-[inherit] text-foreground">私訊內容</Label>
    <Textarea id="registration-message" rows={2} readOnly className="min-h-0 bg-background px-2.5 text-[length:inherit]" value={`${message}，代碼：${code}`} />
    <Button id="copy-registration" type="button" size="sm" className="mt-3 min-h-9 text-[length:inherit] max-narrow:min-h-(--min-target)" hidden data-copied="已複製。" data-failed="無法自動複製，請手動複製。">複製私訊內容</Button>
    <span id="registration-copy-status" role="status"></span>
  </>;
}

/** A piece of a page made with React, to put in a page made with `html`. */
export const piece = (node: ReactNode): Promise<Html> => fromReact(node);

export const CONTACT_NOTICE = "島民證明可能透過你的 Threads 帳號，與你聯繫作品相關事宜，包括作品管理、創作邀請及授權合作。任何超出原授權範圍的商業利用，皆須另行取得你的同意。";
const ContactNotice = () => <p id="contact-notice">{CONTACT_NOTICE}</p>;
const ContactNoticeField = () => <input type="hidden" name="contact_notice" value="shown" />;
const ENTRY_PROBLEM = "entry-problem";

/** The ids a field points to: its note, and what is wrong with the form if it is the field's fault. */
const described = (invalid: boolean, note?: string): string => [note, invalid ? ENTRY_PROBLEM : undefined].filter(Boolean).join(" ");

function EmailField({ typed, invalid, note }: { typed: string; invalid: boolean; note?: string }) {
  return <TextField label="Email" id="email" name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={typed} width="email"
    invalid={invalid} describedBy={described(invalid, note ? "email-note" : undefined)}
    note={note ? <p className="note" id="email-note">{note}</p> : undefined} />;
}

/** The problems of a form that are the Threads field's fault. */
const THREADS_PROBLEMS: readonly WrongKey[] = ["threads", "no_proof", "threads_taken"];

function ThreadsField({ typed, problem }: { typed: string; problem: WrongKey | null }) {
  const invalid = problem !== null && THREADS_PROBLEMS.includes(problem);
  return <TextField label="Threads 帳號" id="threads" name="threads" type="text" required autoComplete="off" defaultValue={typed} width="threads"
    invalid={invalid} describedBy={described(invalid, "threads-note")}
    note={<p className="note" id="threads-note">請填寫島民證明上列出的 Threads 帳號。作品上架時，這個帳號會公開顯示為署名。</p>} />;
}

/** What is wrong, as a page hands it in: its key, and its words. */
type WrongKey = EntryProblemKey | AccountProblem;
export interface Wrong { readonly key: WrongKey; readonly text: string }

const EntryProblem = ({ problem }: { problem: Wrong | null }) => problem === null ? null : <Problem id={ENTRY_PROBLEM}>{problem.text}</Problem>;

// The address as the setting names it: the deploy build's check reads it as written (scripts/deploy-build-checks.ts, ADDRESSES).
const PrivacyNote = ({ setting }: { setting: { site: string } }) => <p className="note">這些資料如何保存、誰看得到，請見<a href={`https://${setting.site}/privacy#designers`}>隱私權說明</a>。</p>;

export function SignupPanel({ site, email, threads, problem }: { site: string; email: string; threads: string; problem: Wrong | null }) {
  return <>
    <EntryProblem problem={problem} />
    <form method="post" action="/signup">
      <ContactNoticeField />
      <EmailField typed={email} invalid={problem?.key === "email"} note="驗證碼會寄到這個信箱。" />
      <ThreadsField typed={threads} problem={problem?.key ?? null} />
      <ContactNotice />
      <Submit>寄送驗證碼</Submit>
    </form>
    <p>已經有帳號？<a href="/login">登入</a></p>
    <PrivacyNote setting={{ site }} />
  </>;
}

export function LoginPanel({ email, problem }: { email: string; problem: Wrong | null }) {
  return <>
    <EntryProblem problem={problem} />
    <form method="post" action="/login">
      <EmailField typed={email} invalid={problem?.key === "email"} />
      <Submit>寄送驗證碼</Submit>
    </form>
  </>;
}

/** The fields a sign-up carries to the next form, so that nothing is typed twice. */
const Carried = ({ threads }: { threads: string | null }) => threads === null ? null : <><input type="hidden" name="threads" value={threads} /><ContactNoticeField /></>;

const CodeField = ({ invalid, describedBy }: { invalid: boolean; describedBy?: string }) =>
  <TextField label="驗證碼" id="code" name="code" type="text" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" width="code"
    invalid={invalid} describedBy={describedBy} />;

export function CodePanel({ email, threads, problem, showContactNotice }: { email: string; threads: string | null; problem: Wrong | null; showContactNotice: boolean }) {
  return <>
    <EntryProblem problem={problem} />
    <form method="post" action="/login/code">
      <input type="hidden" name="email" value={email} />
      <Carried threads={threads} />
      <CodeField invalid={problem?.key === "code"} describedBy={problem?.key === "code" ? ENTRY_PROBLEM : undefined} />
      {showContactNotice ? <ContactNotice /> : null}
      <Submit>登入</Submit>
    </form>
    <form method="post" action={threads === null ? "/login" : "/signup"} className="again">
      <input type="hidden" name="email" value={email} />
      <Carried threads={threads} />
      <p>沒收到信？<Again>重新寄送驗證碼</Again></p>
    </form>
  </>;
}

export function CompleteThreadsPanel({ site, threads, problem }: { site: string; threads: string; problem: Wrong | null }) {
  return <>
    <EntryProblem problem={problem} />
    <form method="post" action="/threads">
      <ThreadsField typed={threads} problem={problem?.key ?? null} />
      <Submit>儲存帳號</Submit>
    </form>
    <div className="entry-actions">
      <Logout />
      <a href="/account/delete">刪除帳號</a>
    </div>
    <PrivacyNote setting={{ site }} />
  </>;
}

export function RegistrationPanel({ threads, code, status }: { threads: string; code: string; status: "waiting" | "expired" | "taken" | "rejected" | "reserved" }) {
  return <>
    {status === "waiting" ? <div className="entry-message"><ThreadsMessage threads={threads} code={code} message="我申請成為島民證明設計師" /></div> : null}
    <div className="entry-actions">
      {status === "waiting" || status === "expired" ? <form method="post" action="/threads/code"><Submit quiet={status === "waiting"} className={status === "waiting" ? undefined : "mt-0"}>取得新代碼</Submit></form> : null}
      <Logout />
      <a href="/account/delete">刪除帳號</a>
    </div>
    <p className="entry-resources"><a href="/guidelines#template-downloads">卡面樣板</a></p>
  </>;
}

const ACCOUNT_PROBLEM = "account-problem";
const AccountProblem = ({ text }: { text?: string }) => text === undefined ? null : <Problem id={ACCOUNT_PROBLEM}>{text}</Problem>;
export const BackToAccount = () => <p><a href="/account">返回帳號頁</a></p>;

/** A page's problem alone, for a page whose other parts are made with `html`. */
export const accountProblem = (text?: string): Promise<Html> => piece(<AccountProblem text={text} />);

export function EmailChangeBody({ typed, problem }: { typed: string; problem?: Wrong }) {
  const invalid = problem?.key === "email" || problem?.key === "email_taken";
  return <div className="account-flow">
    <AccountProblem text={problem?.text} />
    <form method="post" action="/account/email">
      <TextField label="新的 Email" id="email" name="email" type="email" required autoComplete="email" defaultValue={typed} width="email"
        invalid={invalid} describedBy={invalid ? ACCOUNT_PROBLEM : "email-note"}
        note={<p className="note" id="email-note">如果新的 Email 可以使用，後台會寄出驗證碼。更換完成後，後台會寄通知到原本的 Email。</p>} />
      <Submit>寄送驗證碼</Submit>
    </form>
    <BackToAccount />
  </div>;
}

export function EmailCodeBody({ email, problem }: { email: string; problem?: Wrong }) {
  return <div className="account-flow">
    <AccountProblem text={problem?.text} />
    <p>{`如果這個 Email 可以使用，你會在 ${email} 收到驗證碼。`}</p>
    <form method="post" action="/account/email/code">
      <input type="hidden" name="email" value={email} />
      <CodeField invalid={problem?.key === "code"} describedBy={problem?.key === "code" ? ACCOUNT_PROBLEM : undefined} />
      <Submit>更換 Email</Submit>
    </form>
    <form method="post" action="/account/email">
      <input type="hidden" name="email" value={email} />
      <p>沒收到信？<Again>重新寄送驗證碼</Again></p>
    </form>
    <BackToAccount />
  </div>;
}

/** `listed`: the names of the account's listed works, which stop being offered with it (#1691). */
export function DeleteAccountBody({ confirmed, listed, problem }: { confirmed: boolean; listed: readonly string[]; problem?: Wrong }) {
  const invalid = problem?.key === "confirm";
  return <div className="account-flow">
    <AccountProblem text={problem?.text} />
    <p>刪除帳號後，你無法再登入設計師後台。你不能用同一個 Email 重新註冊。草稿會一併刪除，你無法自行復原。</p>
    <p>你上架的卡面都會停止提供，其他持卡人不能再選用。已下架或被禁止使用的卡面維持原狀，其他卡面在已經選用的島民證明上照常顯示。仍在架的卡面會繼續列在公開清單上，顯示你的設計師編號和目前的署名。即使另開帳號，你也無法再管理這些作品。</p>
    {listed.length === 0 ? null : <>
      <p>會停止提供的作品：</p>
      <ul>{listed.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </>}
    <form method="post" action="/account/delete">
      {/* A native box: no script runs these pages, and the shared Checkbox needs one. */}
      <label className="check"><input type="checkbox" name="confirm" value="yes" required aria-invalid={invalid || undefined} aria-describedby={invalid ? ACCOUNT_PROBLEM : undefined} /> 確定刪除帳號</label>
      <Submit>刪除帳號</Submit>
    </form>
    {confirmed ? <BackToAccount /> : <p><a href="/">返回後台</a></p>}
  </div>;
}

export interface ChangeThreads {
  readonly current: string;
  readonly revision: number;
  readonly typed: string;
  /** A change asked for and not confirmed to be in the public list; `confirmed` once the studio confirmed it. */
  readonly pending?: { readonly threads: string; readonly confirmed: boolean };
  /** The change that waits for its message: its name and how its confirmation stands. */
  readonly change?: { readonly threads: string; readonly status: "waiting" | "expired" | "taken" | "reserved" | "rejected"; readonly code: string };
  readonly problem: Wrong | null;
  readonly notice?: string;
}

export function ChangeThreadsBody({ site, current, revision, typed, pending, change, problem, notice }: ChangeThreads & { site: string }) {
  const invalid = problem !== null && THREADS_PROBLEMS.includes(problem.key);
  const Revision = () => <input type="hidden" name="revision" value={revision} />;
  return <div className="account-flow">
    <p>{`目前的 Threads 帳號：@${current}`}</p>
    <AccountProblem text={problem?.text} />
    {pending !== undefined && !pending.confirmed && change === undefined ? <p>先前更換的結果尚未確認。請用同一個 Threads 帳號取得代碼。</p> : null}
    {change === undefined ? <form method="post" action="/threads/change">
      <Revision />
      <TextField label="新的 Threads 帳號" id="threads" name="threads" type="text" required autoComplete="off" width="threads"
        defaultValue={pending === undefined ? typed : `@${pending.threads}`} readOnly={pending !== undefined}
        invalid={invalid} describedBy={invalid ? `threads-note ${ACCOUNT_PROBLEM}` : "threads-note"}
        note={<div className="note" id="threads-note">
          <p>請填寫有效島民證明上列出的 Threads 帳號。我們會先核對私訊的傳訊帳號和代碼。</p>
          <p>更換完成後，使用同一個設計師編號的卡面都會改用新帳號署名。公開清單只顯示目前上架卡面的署名。別人先前下載的清單可能仍有你的舊帳號。</p>
        </div>} />
      <Submit>{pending?.confirmed ? "重試更換" : "取得代碼"}</Submit>
    </form> : <>
      <p>{`新的 Threads 帳號：@${change.threads}`}</p>
      {change.status === "waiting"
        ? <ThreadsMessage threads={change.threads} code={change.code} message="我申請更換島民證明設計師的 Threads 帳號" />
        : <p>{notice}</p>}
      <p>{pending === undefined
        ? "確認前，你的卡面仍以目前的 Threads 帳號署名。"
        : "取消後，只有這次的代碼會失效。先前已完成的署名變更不受影響。"}</p>
      <form className="account-actions" method="post" action="/threads/change">
        <Revision />
        <input type="hidden" name="threads" value={change.threads} />
        {change.status === "waiting" || change.status === "expired" ? <Submit name="action" value="renew">取得新代碼</Submit> : null}
        <Submit name="action" value="cancel" quiet>取消這次更換</Submit>
      </form>
    </>}
    <BackToAccount />
    <PrivacyNote setting={{ site }} />
  </div>;
}
