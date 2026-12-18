import assert from "node:assert/strict";
import { test } from "node:test";
import { spotifyHttpStatusForError } from "../src/lib/spotify-auth-format.ts";
import {
  isSpotifyNetworkFailure,
  isSpotifyNowPlayingFresh,
  isSpotifyUnreachableNotice,
  SPOTIFY_NOW_PLAYING_FRESH_MS,
  SPOTIFY_UNREACHABLE_NOTICE,
  spotifyPlaybackAfterPollFailure,
  spotifyUserFacingError,
} from "../src/lib/spotify-error-format.ts";

test("maps fetch failed and timeouts to Spotify unreachable", () => {
  assert.equal(spotifyUserFacingError(new Error("fetch failed")), SPOTIFY_UNREACHABLE_NOTICE);
  assert.equal(
    spotifyUserFacingError(
      Object.assign(new Error("The operation was aborted due to timeout"), {
        name: "TimeoutError",
      }),
    ),
    SPOTIFY_UNREACHABLE_NOTICE,
  );
  assert.equal(spotifyUserFacingError("fetch failed"), SPOTIFY_UNREACHABLE_NOTICE);
  assert.equal(
    isSpotifyNetworkFailure(Object.assign(new Error("fetch failed"), { name: "TypeError" })),
    true,
  );
  assert.equal(
    isSpotifyNetworkFailure(
      Object.assign(new Error("This operation was aborted"), { name: "AbortError" }),
    ),
    false,
  );
  const wrapped = new Error("fetch failed");
  wrapped.cause = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  assert.equal(isSpotifyNetworkFailure(wrapped), true);
});

test("leaves Spotify link and scope messages unchanged", () => {
  assert.equal(
    spotifyUserFacingError("Spotify link expired. Re-link Spotify on the board."),
    "Spotify link expired. Re-link Spotify on the board.",
  );
  assert.equal(
    spotifyUserFacingError(
      "Spotify link is missing the streaming scope. Re-link Spotify for the FamilyBoard Web Player.",
    ),
    "Spotify link is missing the streaming scope. Re-link Spotify for the FamilyBoard Web Player.",
  );
  assert.equal(spotifyUserFacingError("Spotify account not linked"), "Spotify account not linked");
  assert.equal(isSpotifyNetworkFailure(new Error("Spotify account not linked")), false);
});

test("keeps last now-playing only while the snapshot is fresh", () => {
  const playback = { is_playing: true, item: { name: "Song" } };
  const now = 1_000_000;
  assert.equal(isSpotifyNowPlayingFresh(now - 10_000, now), true);
  assert.equal(
    isSpotifyNowPlayingFresh(now - SPOTIFY_NOW_PLAYING_FRESH_MS - 1, now),
    false,
  );
  assert.deepEqual(
    spotifyPlaybackAfterPollFailure(playback, now - 5_000, now),
    playback,
  );
  assert.equal(
    spotifyPlaybackAfterPollFailure(playback, now - SPOTIFY_NOW_PLAYING_FRESH_MS - 1, now),
    null,
  );
  assert.equal(spotifyPlaybackAfterPollFailure(playback, null, now), null);
});

test("unreachable notice detection and HTTP status", () => {
  assert.equal(isSpotifyUnreachableNotice(SPOTIFY_UNREACHABLE_NOTICE), true);
  assert.equal(isSpotifyUnreachableNotice("fetch failed"), true);
  assert.equal(
    isSpotifyUnreachableNotice(
      "Spotify link is missing the streaming scope. Re-link Spotify for the FamilyBoard Web Player.",
    ),
    false,
  );
  assert.equal(spotifyHttpStatusForError(SPOTIFY_UNREACHABLE_NOTICE), 502);
  assert.equal(spotifyHttpStatusForError("fetch failed"), 502);
  assert.equal(
    spotifyHttpStatusForError("Spotify link expired. Re-link Spotify on the board."),
    401,
  );
});
