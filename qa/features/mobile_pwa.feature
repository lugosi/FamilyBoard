Feature: Mobile web experience and installable PWA
  As a family member using a phone
  I want FamilyBoard to install and feel like a native mobile app
  So I can check schedules, home controls, todos, wiki, and AI comfortably on the go

  Scenario: Web app manifest and service worker are publicly reachable
    When I fetch GET "/manifest.webmanifest"
    Then it returns 200 with display "standalone" and icons for 192x192 and 512x512
    And it exposes shortcuts for Calendar, Home controls, Todos, and Assistant
    And theme_color / background_color stay slate dark (#020617) for the OS launch screen
    When I fetch GET "/sw.js"
    Then it returns 200 with JavaScript content
    And it precaches the FamilyBoard logo used by the installed-phone splash

  Scenario: Installed phone PWA shows a brief logo splash on cold start
    Given the app was added to the home screen and opens in standalone display-mode
    And the viewport is phone-width (max-width 767px)
    When I cold-launch the PWA
    Then a short FamilyBoard logo splash appears before first content
    And it dismisses after the shell is ready (min beat ~480ms, hard max ~1.4s)
    And desktop / wall browser windows do not get the splash

  Scenario: Phone viewport uses bottom navigation and separated panes
    Given the viewport is 390x844
    When I open "/"
    Then I see the mobile bottom navigation bar with AI, Calendar, Home, Todos, and Wiki (AI first)
    And the bottom nav sits flush to the screen bottom (shell uses fixed inset-0; bar background extends into the iOS home-indicator safe-area — no empty strip under the tabs)
    And the Assistant / AI tab is the default on first visit
    And there is no horizontal page overflow
    And the Privacy away screensaver does not cover the board even if Privacy is on and Who's home reports nobody present
    When I tap "Home" in the mobile navigation bar
    Then I see the home widgets without scrolling past the calendar
    And the address bar reflects ?tab=board&mobile=home via history.pushState
    When I tap "Todos" in the mobile navigation bar
    Then I see the interactive Todos checklist directly (items + checkboxes), not only the wiki folder sidebar
    When I tap "AI" in the mobile navigation bar
    Then I see the assistant chat with a readable Slack-like mobile composer (~15px body text)
    When I tap "Wiki" in the mobile navigation bar
    Then I see the full-screen wiki browser index
    When I press the browser / PWA Back control
    Then I return to the previous bottom-bar destination without leaving the SPA or starting Google Sign-In

  Scenario: Desktop viewport preserves the wall-display layout
    Given the viewport is 1440x960
    When I open "/"
    Then I see the top Board and AI tab controls and the Ask button
    And the mobile bottom navigation bar is hidden
