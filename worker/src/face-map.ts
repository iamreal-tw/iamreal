// One snapshot across three objects. Check the two display settings on
// both sides of the local SQL copy. A concurrent change means a fresh try.
import { now } from "#target";
import { type ProofLog as ProofLogKind, scopeOf } from "iamreal-protocol/scope.ts";
import { displayStopsOf, hiddenOn } from "./display-stops.ts";
import { facesOf } from "./faces.ts";
import { shownFace } from "./face-list.ts";
import { PLATFORM } from "./pages/proof.ts";

export function dropFaceMap(sql: SqlStorage): void {
  sql.exec("DROP TABLE IF EXISTS face_map_snapshot");
}

/** Freeze live choices and declarations before yielding between batches, as for the card state file. */
export async function faceMap(sql: SqlStorage, env: Env, kind: ProofLogKind) {
  const stops = displayStopsOf(env);
  const faces = facesOf(env);
  const [ownerVersion, faceVersion] = await Promise.all([stops.displayVersion(), faces.displayVersion()]);
  const as_of = now().toISOString();
  sql.exec(`CREATE TABLE face_map_snapshot AS
    SELECT s.scoped_id, s.current AS username, f.face FROM view_slots s
    LEFT JOIN card_faces f USING (scope_string, scoped_id)
    WHERE s.scope_string = ? AND s.platform = ? AND s.current <> ''
    ORDER BY s.scoped_id`, scopeOf(kind), PLATFORM);
  const [choices, catalog] = await Promise.all([stops.displayChoices(), faces.displayCodes()]);
  if (ownerVersion !== choices.version || faceVersion !== catalog.version) throw new Error("display settings changed");
  const owners = new Map(choices.owners.map(row => [row.username, row]));
  const listed = new Set(catalog.listed);
  const listedCode = (code: string) => listed.has(code) ? code : null;
  const encoder = new TextEncoder();
  return async function* chunks() {
    yield encoder.encode(JSON.stringify({ as_of }) + "\n");
    type Row = { id: number; scoped_id: string; username: string; face: string | null };
    let after = 0;
    for (;;) {
      const rows = sql.exec<Row>("SELECT rowid AS id, * FROM face_map_snapshot WHERE rowid > ? ORDER BY rowid LIMIT 1000", after).toArray();
      if (!rows.length) return;
      let text = "";
      for (const { scoped_id, username, face } of rows) {
        if (hiddenOn(scoped_id, owners.get(username))) continue;
        text += JSON.stringify({ scoped_id, face: shownFace(face, catalog.defaultFace, listedCode) }) + "\n";
      }
      if (text) yield encoder.encode(text);
      after = rows.at(-1)!.id;
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  };
}
