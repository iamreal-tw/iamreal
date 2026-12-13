import { FACE_MOST_BYTES, faceKey } from "../../worker/src/face-list.ts";
import type { AskedByStudio, CopyPictureQuery } from "../../worker/src/studio-listing.ts";
import { takePicture } from "./picture.ts";
import { hex } from "./terms.ts";

/** Verify the bytes received across the service boundary before using the upload checks. */
export async function takePublicCopy(backend: AskedByStudio, query: CopyPictureQuery, expected: string) {
  const copy = await backend.copyPicture(query);
  if (copy.result === "refused") return "refused";
  if (copy.result !== "ready" || !(copy.picture instanceof Uint8Array) || copy.picture.length > FACE_MOST_BYTES ||
      !/^[0-9a-f]{64}$/.test(copy.sha256) || faceKey(copy.sha256) !== expected ||
      hex(await crypto.subtle.digest("SHA-256", copy.picture as Uint8Array<ArrayBuffer>)) !== copy.sha256) return "unavailable";
  const checked = await takePicture(copy.picture);
  if (typeof checked === "string") return "unavailable";
  // The byte-for-byte public original has already passed the upload checks.
  // Keep its content address if this draft is published without replacing the image.
  return { ...checked, pictures: { ...checked.pictures, whole: copy.picture } };
}
