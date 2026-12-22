Feature: Board shell and access gate
  As a family member
  I want the board to load (or unlock cleanly)
  So I can see the dashboard

  Background:
    Given the board server is running at BASE_URL
    And I have fetched GET "/api/auth/status"

  Scenario: Board loads when Sign-In unlock is disabled
    Given BOARD_GOOGLE_ALLOWLIST is empty or unset (googleSignInConfigured is false)
    When I open "/"
    Then I am not redirected to "/unlock"
    And the board shell is visible
    And I see tab controls for Board and AI
    And there is no floating bottom-right robot FAB (Ask lives in the nav)

  Scenario: Slow Board polls show a Oneko loading cue
    Given the board shell is visible on the Board tab
    When a Board poll (fetchBoard) takes longer than the show-delay (~280ms)
    Then a Oneko-themed loading cue appears (centered "Loading board…" on empty first paint; corner "Updating…" once status/content has painted)
    And the cue is pointer-events-none (does not trap taps)
    And the free-roaming OnekoCat park/idle / no-wander-until-pointer behavior is unchanged
    When the poll finishes
    Then the cue dismisses promptly (with a short min-visible so fast polls do not flicker)

  Scenario: Cold board load does not flash env KEY setup copy
    Given the board shell is visible on the Board tab
    And GET "/api/auth/status" has not returned yet (status is still null)
    When widgets render their body (Weather / Spotify / Nest / Hue / Catlink / Petlibro / calendar Google setup)
    Then I do not see env KEY placeholders such as WEATHER_LAT, SPOTIFY_CLIENT_ID, GOOGLE_CLIENT_ID, or CATLINK_PHONE
    And the Oneko boot cue stays active (boardPollBusy) until the first status poll finishes
    And after a successful status poll, sessionStorage soft-caches the flags (familyboard_auth_status_v1)
    When the Board remounts in the same tab session before the next status response
    Then useSyncExternalStore restores the cached flags so configured widgets skip setup copy
    And a live status poll still refreshes the cache (equality-skipped when unchanged)

  Scenario: Family board setup copy stays in plain language
    Given the board shell is visible on the Board tab
    And GET "/api/auth/status" has returned
    When a widget or the calendar is unconfigured on this server
    Then I see plain-language setup copy such as "isn't set up" or "isn't connected"
    And I do not see env KEY names such as WEATHER_LAT, GOOGLE_CLIENT_ID, SPOTIFY_CLIENT_ID, CATLINK_PHONE, PETLIBRO_EMAIL, HUE_BRIDGE_IP, or GOOGLE_NEST_PROJECT_ID
    And Settings may still name those server env vars for the operator

  Scenario: Reload paints the last board snapshot then refreshes
    Given the Board tab has already loaded live calendar and widget payloads
    And localStorage holds familyboard_board_snapshot_v1 for this wall or signed-in scope
    When I reload "/" in the same browser
    Then the Board paints the cached calendar / widget snapshot before the next poll finishes
    And calendar events restore only when the cached range and selected calendar match
    And a live Board poll still refreshes those payloads (equality-skipped when unchanged)
    And the snapshot cache does not store passwords or link-form drafts

  Scenario: Locked root shows public FamilyBoard landing
    Given Google Sign-In unlock is configured (BOARD_GOOGLE_ALLOWLIST is set)
    And I do not have a valid fb_user cookie
    When I open "/"
    Then I am redirected to "/familyboard"
    And I see the brand name "FamilyBoard"
    And I see a link to open the board at "/unlock"
    And I see links to "/familyboard/privacy" and "/familyboard/terms"

  Scenario: Unlock page when Sign-In is enabled
    Given Google Sign-In unlock is configured (BOARD_GOOGLE_ALLOWLIST is set)
    And I do not have a valid fb_user cookie
    When I open "/unlock"
    Then I see the heading "Unlock Family Board"
    And I see "Sign in with Google"
    And I do not see an access code field
    When I open a gated path such as "/nosuch-gated-page"
    Then I am redirected to "/unlock"

  Scenario: Browser Back stays in-app and does not restart Google Sign-In
    Given the board is unlocked with a valid fb_user session
    When I open "/" and switch Board ↔ AI (or phone bottom-bar destinations)
    Then each switch updates the query via history.pushState (not a full navigation)
    And browser Back restores the prior tab or destination
    And Back does not open Google accounts or /api/auth/google/signin
    And "Sign in with Google" on /unlock uses location.replace so OAuth does not sit under the board in history

  Scenario: Sign out returns to unlock
    Given the board is unlocked with a valid fb_user session
    When I POST "/api/auth/signout"
    Then the fb_user cookie is cleared (and any leftover legacy fb_gate)
    And opening "/" redirects to "/unlock" when Sign-In is configured

  Scenario: OAuth policy pages stay public when the board is locked
    Given Google Sign-In unlock is configured
    And I do not have a valid unlock cookie
    When I open "/familyboard"
    Then I am not redirected to "/unlock"
    And I see the heading describing the private household dashboard
    And the FamilyBoard cat-and-gear logo is served at "/familyboard/logo.png"
    When I open "/about"
    Then I am not redirected to "/unlock"
    And I see the same public FamilyBoard landing
    When I open "/familyboard/privacy"
    Then I am not redirected to "/unlock"
    And I see the heading "FamilyBoard Privacy Policy"
    And I see sections covering Google scopes, DATA_DIR, Slack, and Limited Use
    When I open "/familyboard/terms"
    Then I am not redirected to "/unlock"
    And I see the heading "FamilyBoard Terms of Service"
    When I open "/google58e5344c7c1b7fdc.html"
    Then I am not redirected to "/unlock"
    And the response body is exactly "google-site-verification: google58e5344c7c1b7fdc.html"
