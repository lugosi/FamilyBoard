/**
 * Pure Spotify poll/error helpers (no fs / env). Maps dropped cloud calls
 * onto a short Board notice instead of raw fetch/timeout text.
 */

export const SPOTIFY_UNREACHABLE_NOTICE = "Spotify unreachable";

/**
 * How long a last successful now-playing snapshot may stay on the widget
 * after Spotify polls start failing. Covers a couple of idle polls (30s)
 * plus the 15s request timeout, without leaving a finished track up.
 */
export const SPOTIFY_NOW_PLAYING_FRESH_MS = 90_000;

const NETWORK_FAILURE_RE =
  /fetch failed|failed to fetch|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|socket hang up|network|aborted due to timeout/i;

export function isSpotifyNetworkFailureMessage(message: string): boolean {
  const raw = message.trim();
  if (!raw) return false;
  if (raw === SPOTIFY_UNREACHABLE_NOTICE) return true;
  return NETWORK_FAILURE_RE.test(raw);
}

export function isSpotifyNetworkFailure(err: unknown): boolean {
  if (err == null) return false;
  if (typeof err === "string") return isSpotifyNetworkFailureMessage(err);
  if (typeof err !== "object") return false;

  const name = "name" in err ? String((err as { name?: unknown }).name ?? "") : "";
  if (name === "TimeoutError") return true;
  // Board poll AbortController uses AbortError; only treat timeout-shaped aborts as unreachable.
  if (name === "AbortError") {
    const abortMessage =
      err instanceof Error
        ? err.message
        : "message" in err
          ? String((err as { message?: unknown }).message ?? "")
          : "";
    return /timeout/i.test(abortMessage);
  }

  const message =
    err instanceof Error
      ? err.message
      : "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : "";
  if (isSpotifyNetworkFailureMessage(message)) return true;

  const cause = "cause" in err ? (err as { cause?: unknown }).cause : undefined;
  if (cause && cause !== err) return isSpotifyNetworkFailure(cause);

  const code = "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  return Boolean(code) && isSpotifyNetworkFailureMessage(code);
}

/** Map a thrown Spotify/cloud error onto Board-safe copy. Auth text is unchanged. */
export function spotifyUserFacingError(
  err: unknown,
  fallback = "spotify_error",
): string {
  if (isSpotifyNetworkFailure(err)) return SPOTIFY_UNREACHABLE_NOTICE;
  if (typeof err === "string" && err.trim()) {
    return isSpotifyNetworkFailureMessage(err) ? SPOTIFY_UNREACHABLE_NOTICE : err;
  }
  if (err instanceof Error && err.message.trim()) {
    return isSpotifyNetworkFailureMessage(err.message)
      ? SPOTIFY_UNREACHABLE_NOTICE
      : err.message;
  }
  return fallback;
}

export function isSpotifyUnreachableNotice(notice: string | null | undefined): boolean {
  if (!notice) return false;
  return notice === SPOTIFY_UNREACHABLE_NOTICE || isSpotifyNetworkFailureMessage(notice);
}

export function isSpotifyNowPlayingFresh(
  fetchedAtMs: number | null | undefined,
  nowMs: number,
  freshMs: number = SPOTIFY_NOW_PLAYING_FRESH_MS,
): boolean {
  if (fetchedAtMs == null || !Number.isFinite(fetchedAtMs)) return false;
  return nowMs - fetchedAtMs <= freshMs;
}

/** Keep the last now-playing snapshot only while it is still fresh. */
export function spotifyPlaybackAfterPollFailure<T>(
  playback: T | null,
  fetchedAtMs: number | null | undefined,
  nowMs: number,
  freshMs: number = SPOTIFY_NOW_PLAYING_FRESH_MS,
): T | null {
  if (playback == null) return null;
  return isSpotifyNowPlayingFresh(fetchedAtMs, nowMs, freshMs) ? playback : null;
}
