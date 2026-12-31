import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "iamreal-ui/button.tsx";
import { taiwanDay } from "iamreal-protocol/date.ts";
import { HipkiCard } from "../card/hipki.ts";
import { certificateReport } from "../certificate-format.ts";
import copy from "../certificate-format.json";
import { COMPONENT_ORIGIN, ISSUERS } from "../target.ts";
import "./certificate-format.css";

const card = new HipkiCard(COMPONENT_ORIGIN);

function FormatPage() {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");

  async function read() {
    setBusy(true);
    setText("");
    setStatus(copy.reading);
    try {
      const certificates = await card.readCertificates();
      const today = taiwanDay(Date.now());
      const reports = await Promise.all(certificates.map((der) => certificateReport(der, today, ISSUERS)));
      setText(reports.join("\n\n"));
      setStatus(reports.length ? "" : copy.empty);
    } catch {
      setStatus(copy.failed);
    } finally {
      await card.release();
      setBusy(false);
    }
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(copy.copied);
    } catch {
      setStatus(copy.copyFailed);
    }
  }

  return (
    <section className="certificate-format">
      <h1>{copy.title}</h1>
      <p>{copy.intro}</p>
      <p>{copy.local}</p>
      <p>{copy.included}</p>
      <p>{copy.hidden}</p>
      <p>{copy.choice}</p>
      <Button size="xl" disabled={busy} onClick={read}>{copy.read}</Button>
      {text && <Button size="xl" variant="secondary" onClick={copyText}>{copy.copy}</Button>}
      <p role="status">{status}</p>
      {text && <pre>{text}</pre>}
    </section>
  );
}

document.title = copy.title;
createRoot(document.getElementById("app")!).render(<FormatPage />);
