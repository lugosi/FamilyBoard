/**
 * Household vs personal board prefs.
 *
 * Personal (non-wall Google Sign-In) — per email under `*.users/`:
 *   theme, night mode schedule, widget layout
 *
 * Household (always shared files, never keyed only to the signed-in viewer):
 *   Gemini model → `board-settings.json`
 *   Who’s-home person↔IP maps → `presence-devices.json` (see presence-store)
 *   Wall / unlocked theme+night+widgets → `board-settings.json` /
 *     `board-widget-layout.json` (defaults for the shared wall account)
 */

import { isSharedWallGoogleEmail } from "./board-wall-google";

export type BoardPrefsOwner = "shared" | { email: string; slug: string };

export function emailToPrefsSlug(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, "_at_")
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

/**
 * Wall account and unsigned (local/dev) use the shared household prefs.
 * Other signed-in emails get their own settings + widget layout.
 */
export function resolveBoardPrefsOwner(
  signedInEmail: string | null | undefined,
): BoardPrefsOwner {
  if (!signedInEmail?.trim()) return "shared";
  if (isSharedWallGoogleEmail(signedInEmail)) return "shared";
  const email = signedInEmail.trim().toLowerCase();
  return { email, slug: emailToPrefsSlug(email) };
}

export function isSharedBoardPrefsOwner(
  owner: BoardPrefsOwner,
): owner is "shared" {
  return owner === "shared";
}
