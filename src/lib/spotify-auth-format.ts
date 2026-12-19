/**
 * Pure Spotify auth helpers (no fs / env). Keep Nest/Google-style
 * invalid_grant clearing decisions testable without DATA_DIR.
 */

/** Spotify refresh/token responses that mean the stored link is dead. */
export function isPermanentSpotifyRefreshFailure(
  status: number,
  bodyText: string,
): boolean {
  if (status !== 400 && status !== 401) return false;
  const raw = bodyText.trim();
  if (!raw) return status === 401;
  let error = "";
  try {
    const j = JSON.parse(raw) as { error?: unknown; error_description?: unknown };
    if (typeof j.error === "string") error = j.error;
  } catch {
    error = "";
  }
  const hay = `${error} ${raw}`.toLowerCase();
  // invalid_client = wrong SPOTIFY_CLIENT_* env — keep tokens so fixing env recovers.
  if (hay.includes("invalid_client")) return false;
  return (
    hay.includes("invalid_grant") ||
    hay.includes("invalid_token") ||
    hay.includes("refresh token revoked") ||
    hay.includes("invalid refresh token")
  );
}

/**
 * Whether stored OAuth `scope` includes a needed scope.
 * `null` = scope string missing (legacy token file) — treat as unknown.
 */
export function spotifyTokenHasScope(
  scope: string | undefined | null,
  needed: string,
): boolean | null {
  if (!scope || !scope.trim()) return null;
  const parts = scope.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  return parts.includes(needed);
}

/** Map thrown Spotify auth / network errors onto Board HTTP status codes. */
export function spotifyHttpStatusForError(message: string): number {
  const m = message.toLowerCase();
  if (
    m.includes("not linked") ||
    m.includes("link expired") ||
    m.includes("re-link") ||
    m.includes("invalid_grant")
  ) {
    return 401;
  }
  if (
    m === "spotify unreachable" ||
    m.includes("fetch failed") ||
    m.includes("failed to fetch") ||
    m.includes("aborted due to timeout")
  ) {
    return 502;
  }
  return 500;
}
