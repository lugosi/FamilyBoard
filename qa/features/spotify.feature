Feature: Spotify Connect, now-playing, and Web Player

  The wall Spotify widget uses household `DATA_DIR/spotify-tokens.json`.
  After PR #156, enabled widget polls run in parallel (Hue cannot starve Spotify).

  Scenario: Expired Spotify refresh unlinks instead of silent empty player
    Given SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are set
    And spotify-tokens.json has a refresh_token Spotify rejects with invalid_grant
    When the board polls /api/spotify/now-playing or /api/spotify/devices
    Then the server clears spotify-tokens.json
    And the API returns 401
    And the Spotify widget shows Link Spotify (not an empty now-playing panel)

  Scenario: Missing streaming scope blocks only the in-board Web Player token
    Given Spotify is linked with scopes that omit streaming
    When the Web Playback SDK requests /api/spotify/sdk-token
    Then the API returns 401 with a re-link message
    And auth status exposes spotifyHasStreamingScope=false

  Scenario: Wrong client secret does not wipe a good refresh token
    Given Spotify is linked
    And SPOTIFY_CLIENT_SECRET is wrong (invalid_client)
    When token refresh fails
    Then spotify-tokens.json is kept so fixing the env can recover without re-OAuth
