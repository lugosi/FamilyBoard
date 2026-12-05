Feature: Board shell and access gate
  As a family member
  I want the board to load (or unlock cleanly)
  So I can see the dashboard

  Background:
    Given the board server is running at BASE_URL
    And I have fetched GET "/api/auth/status"

  Scenario: Board loads when the gate is disabled
    Given BOARD_ACCESS_CODE and BOARD_ACCESS_SECRET are not both set
    When I open "/"
    Then I am not redirected to "/unlock"
    And the board shell is visible
    And I see tab controls for Board and AI
    And there is no floating bottom-right robot FAB (Ask lives in the nav)

  Scenario: Locked root shows public FamilyBoard landing
    Given BOARD_ACCESS_CODE and BOARD_ACCESS_SECRET are both set
    And I do not have a valid fb_gate cookie
    When I open "/"
    Then I am redirected to "/familyboard"
    And I see the brand name "FamilyBoard"
    And I see a link to open the board at "/unlock"
    And I see links to "/familyboard/privacy" and "/familyboard/terms"

  Scenario: Unlock page when the gate is enabled
    Given BOARD_ACCESS_CODE and BOARD_ACCESS_SECRET are both set
    And I do not have a valid fb_gate cookie
    When I open "/unlock"
    Then I see the heading "Unlock Family Board"
    And I see the access code field "#code"
    When I open a gated path such as "/nosuch-gated-page"
    Then I am redirected to "/unlock"

  Scenario: Board loads after unlock
    Given BOARD_ACCESS_CODE and BOARD_ACCESS_SECRET are both set
    When I unlock via POST "/api/unlock" with a valid code
    And I open "/"
    Then the board shell is visible

  Scenario: Sign out returns to unlock
    Given the board is unlocked (fb_user and/or fb_gate)
    When I POST "/api/auth/signout"
    Then fb_user and fb_gate cookies are cleared
    And opening "/" redirects to "/unlock"

  Scenario: OAuth policy pages stay public when the board is locked
    Given the board lock is enabled (Google Sign-In and/or BOARD_ACCESS)
    And I do not have a valid unlock cookie
    When I open "/familyboard"
    Then I am not redirected to "/unlock"
    And I see the heading describing the private household dashboard
    And the FamilyBoard pixel-art cat-calendar logo is served at "/familyboard/logo.png"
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
