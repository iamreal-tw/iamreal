// What a maintainer sees of a page of the feedback workspace: the Worker
// sends the workspace's data (src/admin/pages.ts, `data-workspace`) and the
// admin's script draws it with the elements of
// src/admin/feedback-workspace.tsx. This draws it with the same elements,
// into the page where the script does, so that a test reads the page as it
// is shown. What the script does in a browser is web/test/worker-admin.ts's
// to check.
import { createElement } from "react";
import type { WorkspaceData } from "../src/admin/feedback-data.ts";
import { FeedbackWorkspace } from "../src/admin/feedback-workspace.tsx";
import { fromReact } from "../src/pages/react.ts";

const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&#34;": '"', "&#39;": "'" };
const WORKSPACE = /(<div id="feedback-workspace"[^>]* data-workspace="([^"]*)">)(<\/div>)/;

/** The data a page of the workspace carries, or null if it is no such page. */
export function workspaceData(body: string): WorkspaceData | null {
  const found = WORKSPACE.exec(body);
  return found === null ? null : JSON.parse(found[2]!.replace(/&(amp|lt|gt|#34|#39);/g, (e) => ENTITIES[e]!)) as WorkspaceData;
}

/** The page with its workspace drawn; any other page as it is. */
export async function drawn(body: string): Promise<string> {
  const data = workspaceData(body);
  if (data === null) return body;
  const elements = await fromReact(createElement(FeedbackWorkspace, { data, onDraft: () => {} }));
  return body.replace(WORKSPACE, (_, open: string, _data: string, close: string) => open + elements.text + close);
}
