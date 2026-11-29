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
    Then I see an expand control on the calendar/widgets divider (desktop) or widget stack top (mobile)
    And expanding shows every widget in a multi-column scrolling layout
    And the same control collapses back to the board column

  Scenario: Settings widget configures model, night mode, and theme
    Then the "Settings" widget is present (collapsed by default)
    And GET "/api/settings" returns settings, geminiModels, and themes
    And choosing a theme sets html[data-theme] and persists across reload
    And turning Night mode off removes the greyscale filter at night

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
    Then the "<title>" widget shows setup or link/pair copy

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

  Scenario: Indoor when Nest is not ready
    Given auth status has nestConfigured false or googleLinked false
    Then the "Indoor" widget shows Link Google or Nest setup copy

  Scenario: Hue brightness (manual, needs a paired bridge)
    Given Hue is paired
    When I ask the agent "dim the living room to 40%"
    Then control_lights is called with brightness 40 and the room is on at about 40%
    And "turn the living room to 0%" turns it off

  # Default QA does NOT cover:
  # - Control POSTs (/api/*/control, Hue toggles, Spotify transport, CatLink Clean/…)
  # - Visual regression / screenshots
  # - Full OAuth link flows (unless the user asks)
