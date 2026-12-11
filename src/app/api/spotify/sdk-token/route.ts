import { NextResponse } from "next/server";
import {
  getSpotifyAccessToken,
  readSpotifyTokens,
  requireSpotifyOAuthEnv,
  spotifyHttpStatusForError,
  spotifyTokenHasScope,
} from "@/lib/spotify";

export async function GET() {
  try {
    requireSpotifyOAuthEnv();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Spotify OAuth not configured" },
      { status: 501 },
    );
  }

  const stored = await readSpotifyTokens();
  if (!stored?.refresh_token) {
    return NextResponse.json({ error: "Spotify account not linked" }, { status: 401 });
  }

  const hasStreaming = spotifyTokenHasScope(stored.scope, "streaming");
  if (hasStreaming === false) {
    return NextResponse.json(
      {
        error:
          "Spotify link is missing the streaming scope. Re-link Spotify for the FamilyBoard Web Player.",
      },
      { status: 401 },
    );
  }

  try {
    const accessToken = await getSpotifyAccessToken();
    return NextResponse.json({ accessToken });
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Failed to fetch Spotify access token";
    return NextResponse.json(
      { error: message },
      { status: spotifyHttpStatusForError(message) },
    );
  }
}
