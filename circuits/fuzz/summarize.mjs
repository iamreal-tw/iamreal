// Summarizes results/<seed>/*.jsonl: counts per family and mutation, verdicts
// per circuit, expected-vs-got, findings grouped, reject reasons.
//   node summarize.mjs SEED [SEED...]
//   FUZZ_OUT=DIR node summarize.mjs SEED     results written with `run.mjs --out DIR`
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { FUZZ } from "./lib/common.mjs";
import { findings, resolve, tally } from "./lib/summary.mjs";

const seeds = process.argv.slice(2);
const lines = [];
let first = Infinity, last = 0;
for (const seed of seeds) {
  const dir = join(process.env.FUZZ_OUT ?? FUZZ, "results", seed);
  for (const f of readdirSync(dir)) {
    const st = statSync(join(dir, f));
    first = Math.min(first, st.birthtimeMs);
    last = Math.max(last, st.mtimeMs);
    for (const l of readFileSync(join(dir, f), "utf8").trim().split("\n")) if (l) lines.push({ ...JSON.parse(l), seed });
  }
}
// Every count below is over the record that counts for each case (lib/summary.mjs).
const resolved = resolve(lines);
const t = tally(resolved);
const records = [...resolved.latest.values()];
const inc = (o, k, n = 1) => (o[k] = (o[k] ?? 0) + n);
const fam = {}, mut = {}, verdicts = {}, confusion = {}, ms = {}, errs = {}, reasons = {};
const groups = new Map();
for (const l of records) {
  inc(fam, l.family);
  inc(mut, `${l.family} ${l.mutation.split(" ")[0]}${l.family === "chain" && /^(time|smt|key|serial|names|keyusage|holder|sig)$/.test(l.mutation.split(" ")[0]) ? " " + l.mutation.split(" ")[1] : ""}`);
  inc(ms, l.family, l.ms);
  inc(reasons, `${l.family}: ${(l.ref?.reason ?? "?").replace(/; cert: .*/, "")}${l.ref?.cert ? " / cert " + l.ref.cert : ""}`);
  for (const r of l.rows) {
    if (r.circuit === "note") { inc(verdicts, "note: " + r.verdict); continue; }
    const c = r.circuit.replace(/^circom$/, "circom (not expressible)");
    inc(verdicts, `${c} ${r.verdict}`);
    inc(confusion, `${c} expected ${r.expected} got ${r.verdict}`);
    if (r.verdict === "reject" && r.error) {
      const e = /brillig/i.test(r.error) ? "brillig (unconstrained) failure" : /Assert Failed/.test(r.error) ? "circom Assert Failed" : r.error.replace(/Circuit execution failed: /, "").slice(0, 60);
      inc(errs, `${c.replace(/_rs\d+|RS\d+/, "")} | expected ${r.expected} | ${e}`);
    }
  }
}
// Findings also of every record of a pending case (lib/summary.mjs).
const found = findings(resolved);
for (const { record: l, issue } of found) {
  const key = issue.replace(/\[.*?\]/g, "[..]").replace(/\d{4,}/g, "N");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(`${l.index}:${l.mutation}`);
}
const show = (title, o) => {
  console.log(`\n## ${title}\n`);
  for (const [k, v] of Object.entries(o).sort()) console.log(`${String(v).padStart(7)}  ${k}`);
};
const list = (keys) => (keys.length ? ": " + keys.map((k) => k.split(":")[1]).join(", ") : "");
console.log(`# ${seeds.join(", ")}: ${lines.length} records, wall ${((last - first) / 60000).toFixed(1)} min`);
console.log(`\n${t.distinct} distinct cases; ${t.compared.length} compared (both circuits judged the same inputs, and every other run of the case was judged);`);
console.log(`${t.disagree.length} where one circuit accepts and the other rejects${list(t.disagree)};`);
console.log(`${t.unresolved.length} with an executor error or a reject the fuzzer has no reason to cause, to run again${list(t.unresolved)};`);
console.log(`${t.pending.length} pending: records of the same latest time differ, their findings all listed below${list(t.pending)}.`);
show("families", fam);
show("mean ms per case (one worker)", Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, Math.round(v / fam[k])])));
show("mutations", mut);
show("verdicts", verdicts);
show("expected vs got", confusion);
show("reject reasons", errs);
show("reference verdict reasons (first failing check; ok = accept)", reasons);
console.log(`\n## findings (${found.length} issues in ${new Set(found.map((f) => f.key)).size} cases)\n`);
for (const [k, v] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`${String(v.length).padStart(6)}  ${k}\n        e.g. ${v.slice(0, 4).join(", ")}`);
}
