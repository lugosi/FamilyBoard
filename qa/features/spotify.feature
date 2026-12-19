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

  Scenario: Dropped Spotify player call shows a short unreachable notice
    Given Spotify is linked
    And GET "/api/spotify/now-playing" recently returned a now-playing snapshot
    When the Spotify cloud call fails with a network error or timeout
    Then the API returns 502 with error "Spotify unreachable"
    And the Spotify widget amber notice says "Spotify unreachable"
    And the widget does not paint raw text such as "fetch failed"
    And the last now-playing stays visible while that snapshot is still fresh
    And a later successful poll clears the unreachable notice
    And a dead refresh token still shows Link Spotify
    And a missing streaming scope still shows the amber re-link notice
