// The forms that list a face of this project's own and list one again
// (#1545), drawn with the shared components (design/ui) from what the server
// hands the page (src/admin/faces-page.ts, `ListingStart`, `RelistStart`).
// A face is checked with the server before it is listed, and the form is
// kept, hidden, while its preview is read: going back to it keeps what was
// typed and the picture. A confirmation whose answer is lost is not sent
// again before the list is read (`outcome`).
import { Alert, AlertDescription } from "iamreal-ui/alert.tsx";
import { Button } from "iamreal-ui/button.tsx";
import { Checkbox } from "iamreal-ui/checkbox.tsx";
import { Field, FieldLabel, FieldLegend, FieldSet } from "iamreal-ui/field.tsx";
import { Input } from "iamreal-ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "iamreal-ui/native-select.tsx";
import { RadioGroup, RadioGroupItem } from "iamreal-ui/radio-group.tsx";
import { MAX_FACE_ID_LENGTH } from "iamreal-protocol/face-id.ts";
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Category, ListingStart, RelistStart } from "../src/admin/faces-page.ts";
import { CONTRAST_LEAST } from "../src/face-check.ts";
import { CREDIT_MOST, FACE_HEIGHT, FACE_MOST_BYTES, FACE_WIDTH, NAME_MOST } from "../src/face-list.ts";
import { SHADE_LEVELS, SHADE_ORDER } from "../src/face-shade.ts";
import { WAITING } from "./owner-request.tsx";

/** A text box or a select of the admin: 34 pixels high, as large as a finger in the narrow layout (accounts.tsx). */
const TOOL = "h-[34px] text-sm max-narrow:h-(--min-target) max-narrow:text-base";
/** What a field is called, above it: small and grey, as the admin's forms have it (style.ts, `.field > span`). */
const CAPTION = "w-full text-xs font-normal leading-normal text-muted-foreground";
/** A button that saves nothing: the shared Button's quiet one in an ink frame, as the admin's links to a page with a form are (style.ts, `.press`). */
const PRESS = "border-foreground font-bold";

/** The categories to tick: at least one, which the server checks. */
function CategoryBoxes({ categories, chosen, invalid }: { categories: readonly Category[]; chosen: readonly string[]; invalid?: boolean }) {
  return <FieldSet className="gap-0">
    <FieldLegend>分類（至少一個）</FieldLegend>
    {categories.length === 0 ? <p className="none">目前沒有可加入的分類。請先到「<a href="/admin/face-settings">分類和排列</a>」新增分類。</p>
      : categories.map(c => <Field key={c.code} orientation="horizontal" className="mb-2 min-h-[34px] gap-2 max-narrow:min-h-(--min-target)">
        <Checkbox id={"category-" + c.code} name="category" value={c.code} defaultChecked={chosen.includes(c.code)} aria-invalid={invalid || undefined} />
        <FieldLabel htmlFor={"category-" + c.code} className="font-normal">{c.name}</FieldLabel>
      </Field>)}
  </FieldSet>;
}

/** One of a few choices, as a frame that is pressed whole: shadcn's choice card, as owner-request.tsx has it. */
function Choice({ id, value, children, invalid }: { id: string; value: string; children: ReactNode; invalid?: boolean }) {
  return <FieldLabel htmlFor={id}
    className="cursor-pointer font-normal has-data-[state=checked]:border-foreground has-data-[state=checked]:bg-accent has-data-[state=checked]:font-bold has-data-disabled:cursor-default has-data-disabled:text-muted-foreground [&>*]:data-[slot=field]:px-2.5 [&>*]:data-[slot=field]:py-0">
    <Field orientation="horizontal" className="min-h-[34px] items-center gap-1.5 max-narrow:min-h-(--min-target)">
      <RadioGroupItem id={id} value={value} aria-invalid={invalid || undefined} />
      {children}
    </Field>
  </FieldLabel>;
}

/** A text box with what it is called above it. */
function Text({ name, label, value, invalid, ...props }: {
  name: string; label: string; value: string; invalid: boolean; required?: boolean; maxLength?: number; inputMode?: "url";
}) {
  return <Field className="field gap-1">
    <FieldLabel htmlFor={"listing-" + name} className={CAPTION}>{label}</FieldLabel>
    <Input id={"listing-" + name} type="text" name={name} defaultValue={value} autoComplete="off" aria-invalid={invalid || undefined} className={TOOL} {...props} />
  </Field>;
}

/** What is said above the form: why the face was not listed, or what became of it. */
type Notice = { lines: ReactNode };
/** What is known of a confirmation whose answer was lost: being read, read with no answer, or what the list says. */
type Outcome = "reading" | "unknown" | "absent" | "partial" | "listed";

export function OfficialListing({ start }: { start: ListingStart }) {
  const { copy, form: typed } = start;
  const form = useRef<HTMLFormElement>(null);
  const check = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  /** What was checked, and is sent again to confirm it. */
  const checked = useRef<FormData>(null);
  /** Whether the list has been read since a confirmation's answer was lost: a code that is taken may then be this one. */
  const reading = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(start.problem === null ? null
    : { lines: <><p><strong>沒有上架。</strong>{start.problem}</p><p>請核對其他欄位，並重新選擇圖檔。</p></> });
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState<"checking" | "publishing" | null>(null);
  const [preview, setPreview] = useState<{ html: string; picture: File } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [licence, setLicence] = useState(typed.licence);
  const action = "/admin/faces/list";

  // Each notice takes the focus, so that it is read at once.
  useLayoutEffect(() => { if (notice) alert.current?.focus(); }, [notice]);
  // The preview the server drew, with the picture that was chosen in it.
  useLayoutEffect(() => {
    if (!preview) return;
    const template = document.createElement("template");
    template.innerHTML = preview.html;
    const url = URL.createObjectURL(preview.picture);
    template.content.querySelector("img")!.src = url;
    template.content.querySelector("[data-picture-name]")!.textContent = preview.picture.name;
    const node = content.current!;
    node.replaceChildren(template.content);
    node.querySelector("h2")!.focus();
    return () => { URL.revokeObjectURL(url); node.replaceChildren(); };
  }, [preview]);

  function problem(message: string, field = "") {
    setNotice({ lines: <p>{message}</p> });
    setInvalid(field.split(" ").filter(Boolean));
  }
  function edit() {
    checked.current = null;
    reading.current = false;
    setPreview(null);
    setOutcome(null);
  }

  async function readOutcome() {
    const body = checked.current;
    if (!body) return;
    reading.current = true;
    const code = String(body.get("code"));
    problem(copy.uncertain);
    setOutcome("reading");
    let known: Outcome = "unknown";
    try {
      const response = await fetch(action + "?code=" + encodeURIComponent(code), { mode: "same-origin", redirect: "error" });
      if (response.ok) {
        const { state } = await response.json();
        if (state === "recorded") {
          setNotice({ lines: <p>{copy.checkedListed} <a href={"/admin/faces#face-" + code}>{code}</a></p> });
          known = "listed";
        } else if (state === "absent" || state === "public_only") {
          problem(state === "absent" ? copy.checkedAbsent : copy.checkedPartial);
          known = state === "absent" ? "absent" : "partial";
        }
      }
    } catch {
      // Keep the checked form available for another status read.
    }
    setOutcome(known);
  }

  async function send(body: FormData, confirming: boolean) {
    setNotice(null);
    setInvalid([]);
    setBusy(confirming ? "publishing" : "checking");
    try {
      const response = await fetch(action, { method: "POST", body, headers: { Accept: "application/json" }, mode: "same-origin", redirect: "error" });
      const result = await response.json();
      if (!response.ok) {
        if (confirming && (response.status >= 500 || reading.current && result.field === "code")) return await readOutcome();
        edit();
        return problem(result.message ?? copy.checkFailed, result.field);
      }
      if (confirming) {
        setLeaving(true);
        location.assign(result.location);
        return;
      }
      body.set("code", result.code);
      body.set("confirm", result.confirm);
      form.current!.querySelector<HTMLInputElement>("[name=code]")!.value = result.code;
      checked.current = body;
      setPreview({ html: result.preview, picture: body.get("picture") as File });
    } catch {
      if (confirming) return await readOutcome();
      edit();
      problem(copy.checkFailed);
    } finally {
      setBusy(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(new FormData(event.currentTarget), false);
  }

  const wrong = (name: string) => invalid.includes(name);
  const resend = outcome === "absent" || outcome === "partial";
  return <>
    {notice && <Alert ref={alert} tabIndex={-1} className="wrong"><AlertDescription>{notice.lines}</AlertDescription></Alert>}
    <p role="status">{busy === "checking" ? copy.checking : busy === "publishing" ? copy.publishing : ""}</p>
    <form ref={form} className="sections" method="post" action={action} encType="multipart/form-data" hidden={preview !== null} inert={busy !== null} onSubmit={submit}>
      <section className="panel">
        <h2>上架後還能改</h2>
        <CategoryBoxes categories={start.categories} chosen={typed.categories} invalid={wrong("category")} />
      </section>
      <section className="panel">
        <h2>上架後不能改</h2>
        <p>這一段的每一項，包括圖檔，上架後都不能改。填錯了只能下架，用另一個代號重新上架一張。</p>
        <Text name="name" label={`名稱（最多 ${NAME_MOST} 個字）`} value={typed.name} invalid={wrong("name")} required maxLength={NAME_MOST} />
        <Text name="code" label={`代號（小寫英文、數字、連字號，最多 ${MAX_FACE_ID_LENGTH} 個字元；留空時，伺服器會在檢查時產生代號）`} value={typed.code} invalid={wrong("code")} maxLength={MAX_FACE_ID_LENGTH} />
        <p className="field"><span>設計師</span>島民證明提供</p>
        <Field className="field gap-1">
          <FieldLabel htmlFor="listing-series" className={CAPTION}>系列（限島民證明提供的系列）</FieldLabel>
          <NativeSelect id="listing-series" name="series" defaultValue={typed.series} aria-invalid={wrong("series") || undefined} className={TOOL}>
            <NativeSelectOption value="">不屬於任何系列</NativeSelectOption>
            {start.series.map(s => <NativeSelectOption key={s.code} value={s.code}>{s.name}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <Text name="credit" label={`署名（最多 ${CREDIT_MOST} 個字）`} value={typed.credit} invalid={wrong("credit")} required maxLength={CREDIT_MOST} />
        <Text name="credit_url" label="署名的連結（https:// 開頭，可以留空）" value={typed.creditUrl} invalid={wrong("credit_url")} inputMode="url" />
        <FieldSet className="gap-0">
          <FieldLegend>字的顏色</FieldLegend>
          <RadioGroup name="ink" required defaultValue={typed.ink || undefined} className="grid-cols-2 gap-1.5">
            <Choice id="ink-light" value="light" invalid={wrong("ink")}>白色</Choice>
            <Choice id="ink-dark" value="dark" invalid={wrong("ink")}>墨色</Choice>
          </RadioGroup>
        </FieldSet>
        <Field className="field gap-1">
          <FieldLabel htmlFor="listing-shade" className={CAPTION}>字後面的漸層（只在字色為白色時套用）</FieldLabel>
          <NativeSelect id="listing-shade" name="shade" required defaultValue={typed.shade} aria-invalid={wrong("shade") || undefined} className={TOOL}>
            {SHADE_ORDER.map(level => <NativeSelectOption key={level} value={level}>{SHADE_LEVELS[level].label}</NativeSelectOption>)}
          </NativeSelect>
        </Field>
        <FieldSet className="licence gap-0">
          <FieldLegend>授權</FieldLegend>
          <p>島民證明提供的新卡面選「{start.licences["iamreal-only"]}」；同一張圖已經以 Apache License 2.0 公開過的，選「{start.licences.repository}」。上架後不能改。</p>
          <RadioGroup name="licence" required defaultValue={typed.licence || undefined} onValueChange={setLicence} className="grid-cols-2 gap-1.5">
            {(["iamreal-only", "repository", "face-terms"] as const).map(value =>
              <Choice key={value} id={"licence-" + value} value={value} invalid={wrong("licence")}>{start.licences[value]}</Choice>)}
          </RadioGroup>
          <p className="another" hidden={licence === "iamreal-only"}>現在選的不是「{start.licences["iamreal-only"]}」。授權上架後不能改，送出前再看一次。</p>
        </FieldSet>
        <Field className="field gap-1">
          <FieldLabel htmlFor="listing-picture" className={CAPTION}>圖檔：PNG，{FACE_WIDTH} × {FACE_HEIGHT} 像素，最大 {FACE_MOST_BYTES / 1024 / 1024} MB</FieldLabel>
          <Input id="listing-picture" type="file" name="picture" accept="image/png" required aria-invalid={wrong("picture") || undefined} className={TOOL} />
        </Field>
      </section>
      <section className="panel">
        <p className="due">檢查圖檔的格式和大小，並核對代號是否用過。短帳號名稱和 30 個字元的帳號名稱各量一次，每一塊字和記號的對比都須達 {CONTRAST_LEAST}:1。下架卡面用過的代號也不能再用。卡面未通過檢查時，畫面會標出需修正的項目。</p>
        <p><Button ref={check} type="submit" size="sm">{copy.check}</Button></p>
      </section>
    </form>
    <section className="panel official-confirmation" hidden={preview === null}>
      <div ref={content} className="review-content" />
      <p className="listing-actions">
        <Button type="button" size="sm" className={WAITING} data-publish disabled={busy !== null || leaving || outcome !== null && !resend}
          onClick={() => { if (checked.current) void send(checked.current, true); }}>{resend ? copy.resend : copy.confirm}</Button>
        <Button type="button" variant="outline" size="sm" className={PRESS + " " + WAITING} data-edit disabled={busy !== null || leaving || outcome !== null}
          onClick={() => { flushSync(edit); check.current!.focus(); }}>{copy.edit}</Button>
        {outcome !== null && outcome !== "listed" && <Button type="button" variant="outline" size="sm" className={PRESS + " " + WAITING} data-recheck
          disabled={outcome === "reading"} onClick={() => { void readOutcome(); }}>{copy.recheck}</Button>}
      </p>
    </section>
  </>;
}

/** The form that lists a face again: into the categories it is in still, or into those that are ticked. */
export function Relist({ start }: { start: RelistStart }) {
  const alert = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { alert.current?.focus(); }, []);
  const choose = start.current.length === 0;
  return <form className="sections" method="post" action={`/admin/faces/${start.code}/relist`}>
    {start.message && <Alert ref={alert} tabIndex={-1} className="wrong"><AlertDescription><p>{start.message}</p></AlertDescription></Alert>}
    <section className="panel">
      {choose ? <CategoryBoxes categories={start.categories} chosen={start.chosen} /> : <p>分類：{start.current.join("、")}</p>}
      <p><Button type="submit" size="sm" disabled={choose && start.categories.length === 0}>重新上架</Button></p>
    </section>
  </form>;
}
