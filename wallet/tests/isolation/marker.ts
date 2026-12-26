import { createHash, randomBytes } from "node:crypto";

/**
 * Synthetic text in the places where a wallet would keep secrets. It opens nothing. A report never contains a marker, only
 * whether the probe has found it.
 */
const pattern = /YOUKNOW-MARKER-[a-z]+-[0-9a-f]{32}/g;

export const createMarker = (place: string): string =>
  `YOUKNOW-MARKER-${place}-${randomBytes(16).toString("hex")}`;

export const hashMarker = (marker: string): string =>
  createHash("sha256").update(marker).digest("hex");

/** Compares hashes, so the probe needs no marker to recognise one. Markers of other runs do not count. */
export const holdsMarker = (text: string, hash: string): boolean =>
  (text.match(pattern) ?? []).some((marker) => hashMarker(marker) === hash);
