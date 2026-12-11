import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPermanentSpotifyRefreshFailure,
  spotifyHttpStatusForError,
  spotifyTokenHasScope,
} from "../src/lib/spotify-auth-format.ts";

test("permanent refresh failures clear-worthy codes", () => {
  assert.equal(
    isPermanentSpotifyRefreshFailure(
      400,
      JSON.stringify({
        error: "invalid_grant",
        error_description: "Refresh token revoked",
      }),
    ),
    true,
  );
  assert.equal(
    isPermanentSpotifyRefreshFailure(
      400,
      JSON.stringify({ error: "invalid_grant", error_description: "Invalid refresh token" }),
    ),
    true,
  );
  assert.equal(isPermanentSpotifyRefreshFailure(401, ""), true);
  assert.equal(
    isPermanentSpotifyRefreshFailure(
      400,
      JSON.stringify({ error: "invalid_client" }),
    ),
    false,
  );
  assert.equal(
    isPermanentSpotifyRefreshFailure(500, "upstream boom"),
    false,
  );
  assert.equal(
    isPermanentSpotifyRefreshFailure(
      400,
      JSON.stringify({ error: "invalid_request" }),
    ),
    false,
  );
});

test("spotifyTokenHasScope treats missing scope as unknown", () => {
  assert.equal(spotifyTokenHasScope(undefined, "streaming"), null);
  assert.equal(spotifyTokenHasScope("", "streaming"), null);
  assert.equal(spotifyTokenHasScope("user-read-email streaming", "streaming"), true);
  assert.equal(
    spotifyTokenHasScope("user-read-email,user-read-private", "streaming"),
    false,
  );
});

test("spotifyHttpStatusForError maps re-link messages to 401", () => {
  assert.equal(
    spotifyHttpStatusForError("Spotify link expired. Re-link Spotify on the board."),
    401,
  );
  assert.equal(spotifyHttpStatusForError("Spotify account not linked"), 401);
  assert.equal(spotifyHttpStatusForError("spotify_refresh_failed:500:nope"), 500);
});
