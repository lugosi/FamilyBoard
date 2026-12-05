/**
 * Household vs personal board prefs.
 *
 * - Shared (wall / unlocked): `board-settings.json`, `board-widget-layout.json`
 * - Personal (other Google Sign-In): per-email files under `*.users/`
 * - Presence device↔IP maps stay household-shared (not here)
 * - Gemini model stays household-shared (agent cost / one brain)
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
