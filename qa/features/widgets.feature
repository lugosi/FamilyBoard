Feature: Right-column widgets
  As a family member
  I want each widget to match configuration from auth status
  So the board never looks broken or contradictory

  Background:
    Given the board server is running at BASE_URL
    And I have fetched GET "/api/auth/status"
    And I open "/"
    # Each widget: <h2> title visible, or Expand/Collapse control present

  Scenario: Board widgets can be arranged
    Then I see an "Arrange" control for board widgets
    And GET "/api/board/widgets" returns widget order and enabled flags

  Scenario: All widgets can expand over the calendar
    Then I see a Calendar↔Widgets rail control on the desktop divider (labeled "Widgets" / "Calendar") or a compact chip in the tablet nav
    And choosing Widgets shows every widget (full catalog, including ones hidden on the Board column) in a multi-column scrolling layout
    And Arrange mode can still list enable checkboxes / reorder for the Board column
    And choosing Calendar returns to the board column
    # Expanded page polls disabled widgets so none stick on "Loading…"

  Scenario: Settings pane configures model, night mode, theme, and who's-home IPs
    Then the top nav has a Settings gear control
    And opening Settings shows a full Settings pane (not a board widget)
    And Settings shows separate "Your settings" / "Wall display settings" and "Household settings" sections
    And Your/Wall settings show Night mode (toggle + start/end hours) and Privacy (away screensaver toggle)
    And when the device timezone is not Pacific, Your/Wall settings show a "My time" / "Pacific" switch for clock and calendar
    And GET "/api/settings" returns settings (including nightMode fields, privacyAwayScreensaver, and geminiThinkingLevel), geminiModels (including Gemini Helium, not Hydrogen), geminiThinkingLevels, themes, and settingsScope
    And Household settings show Gemini thinking (Auto plus Minimal / Low / Medium / High / Extra high)
    And GET "/api/presence/devices" returns people from people/members.md with IP or null
    And choosing a theme sets html[data-theme] and persists across reload (personal or wall scope)
    And Gemini model and Who's-home IP maps stay household-shared
    And turning Night mode off removes the greyscale filter at night

  Scenario: Privacy away screensaver when nobody is home (desktop)
    Given the viewport is desktop width (min-width 768px)
    And Privacy is enabled in Settings (privacyAwayScreensaver true)
    And Who's home is configured with mapped phones
    And GET "/api/presence" returns homeCount 0
    Then a full-screen multi-cat screensaver covers the board
    And typing "0000" unlocks until someone is home again
    When homeCount becomes greater than 0
    Then the screensaver dismisses (and a prior manual unlock clears)

  Scenario: Privacy away screensaver stays off on a phone viewport
    Given Privacy is enabled in Settings (privacyAwayScreensaver true)
    And Who's home is configured with mapped phones
    And GET "/api/presence" returns homeCount 0
    And the viewport is phone width (max-width 767px), including a desktop window narrowed to phone width or an installed phone PWA
    Then the multi-cat privacy screensaver does not cover the board
    When the viewport is widened or rotated back to desktop width while still away
    Then the screensaver may cover the board again

  Scenario: Settings Sign out clears unlock session
    Given Google Sign-In unlock is configured
    When I open Settings from the top nav gear and tap "Sign out"
    Then POST "/api/auth/signout" clears the fb_user cookie for this browser
    And I am sent to "/unlock"
    And household Link Google tokens stay linked

  Scenario: Who's home widget renders
    Then the "Who's home" widget section is present
    And GET "/api/presence" returns configured, people, homeCount

  Scenario: Clock widget renders
    Then the "Clock" widget section is present

  Scenario Outline: Configured widgets show live or empty UI
    Given auth status has <flag> true
    Then the "<title>" widget shows live UI or an empty-data state
    And it does not show only setup/link copy for that integration

    Examples:
      | title    | flag               |
      | Weather  | weatherConfigured  |
      | Catlink  | catlinkLinked      |
      | Petlibro | petlibroLinked     |
      | Spotify  | spotifyLinked      |
      | Hue      | hueReady           |

  Scenario Outline: Unconfigured widgets show setup
    Given auth status has <flag> false
    Then the "<title>" widget shows plain-language setup or link/pair copy (no env KEY names)

    Examples:
      | title    | flag               |
      | Weather  | weatherConfigured  |
      | Catlink  | catlinkLinked      |
      | Petlibro | petlibroLinked     |
      | Spotify  | spotifyLinked      |
      | Hue      | hueReady           |

  Scenario: Indoor when Nest is ready
    Given auth status has nestConfigured true
    And auth status has googleLinked true
    Then the "Indoor" widget shows climate UI or an empty-data state

  Scenario: Indoor thermostat controls (manual only, mutates the device)
    Given auth status has nestConfigured true
    And GET "/api/nest/indoor" returns a "thermostats" array with mode, targetF, availableModes, and eco
    Then the "Indoor" widget shows a mode selector and a target stepper per thermostat
    And POST "/api/nest/thermostat" with targetF 49 or 91 returns 400 and does not change the device
    And Eco mode shows locked controls and POST returns 409 with an Eco message

  Scenario: Indoor presence-heat rules editor (board knobs primary)
    Given GET "/api/nest/presence-heat" returns rules, night temps, quietPeriodMinutes, and overridePauseMinutes
    Then the "Indoor" widget shows a collapsible Heat rules block (collapsed by default with a short night/quiet peek)
    And expanding it shows day-bucket and night home/empty steppers plus quiet/override timing
    And PATCH "/api/nest/presence-heat" updates those fields within soft band 55–72
    And Add to chat still clips the rules for nest_presence_heat when expanded

  Scenario: Indoor temperature chart logs heat setpoint
    Given GET "/api/nest/indoor" returns history samples with temperatureF and heatSetpointF
    Then the Indoor temperature chart plots ambient and a heat-setpoint line when heating

  Scenario: Indoor when Nest is not ready
    Given auth status has nestConfigured false or googleLinked false
    Then the "Indoor" widget shows Link Google or plain-language Nest setup copy (no env KEY names)

  Scenario: Hue brightness (manual, needs a paired bridge)
    Given Hue is paired
    When I ask the agent "dim the living room to 40%"
    Then control_lights is called with brightness 40 and the room is on at about 40%
    And "turn the living room to 0%" turns it off

  # Default QA does NOT cover:
  # - Control POSTs (/api/*/control, /api/nest/thermostat, Hue toggles, Spotify transport, CatLink Clean/…)
  # - Visual regression / screenshots
  # - Full OAuth link flows (unless the user asks)
