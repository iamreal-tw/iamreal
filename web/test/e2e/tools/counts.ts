// How many requests the component and the Worker got.

import { component, COMPONENT, worker, site } from "./server.ts";
import { browser } from "./browser.ts";

export const componentCount = (func?: string) => component.requests.filter((r) => func === undefined || r.func === func).length;
export const popupCount = () => new Set(browser.requests.filter((r) => r.url.startsWith(COMPONENT + "/popupForm")).map((r) => r.sessionId)).size;
export const cardStateCount = () => browser.requests.filter((r) => r.url.endsWith("/api/v1/card-state")).length;
export const challengeCount = () => browser.requests.filter((r) => r.url.endsWith("/api/v1/challenges")).length;
/** How many records the proof log has: the Worker has no route that says it between publications, so the test build's door is asked. */
export const recordCount = async (): Promise<number> => (await worker.proofLog.stored()).proofLog.count;
/** Whether the Worker answered a request with that error code and that request ID (worker-site.ts). */
export const refused = (error: string, requestId?: string): boolean => site.refusals.some((r) => r.error === error && (requestId === undefined || r.requestId === requestId));
