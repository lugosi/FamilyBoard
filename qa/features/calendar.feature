Feature: Calendar column
  As a family member
  I want the calendar column to reflect Google link state
  So I know today’s schedule or how to connect

  Background:
    Given the board server is running at BASE_URL
    And I have fetched GET "/api/auth/status"
    And I open "/"

  Scenario: Calendar chrome is present
    Then I see calendar chrome labeled "Calendar" or "Today"

  Scenario: Traveling clock can switch My time and Pacific
    Given the device timezone is not Pacific
    Then the Clock widget shows a "My time" / "Pacific" switch
    And Settings shows the same Clock and calendar time switch
    When I choose Pacific
    Then the Clock zone label is PST or PDT
    And the calendar day keys follow Pacific
    When I choose My time
    Then the Clock zone label matches this device’s zone
    And the other zone’s current time stays visible under the switch
    And Clock sunrise/sunset follow the chosen zone (Pacific wall clock when Pacific is selected)

  Scenario: New event and edit dialogs show the active time zone
    When I open the new event form
    Then I see a zone label such as "Times are" plus the short zone name or GMT offset
    Given the device timezone is not Pacific
    Then the new event form shows the same "My time" / "Pacific" switch as the Clock
    When I choose Pacific on that form
    Then the form times rewrite to the Pacific clock for the same instant
    When I choose My time
    Then the form times rewrite back to this device’s local clock
    And editing an existing timed event shows the same zone label and switch

  Scenario: Linked Google shows events or empty state
    Given auth status has googleLinked true
    Then I see an events list or empty-state copy containing "No events"
    And I am not stuck on "Link Google" only

  Scenario: Unlinked Google shows setup
    Given auth status has googleLinked false
    Then I see plain-language setup or "Link Google" copy (no env KEY names)

  Scenario: Event detail can clip into chat
    Given auth status has googleLinked true
    And the calendar shows at least one event
    When I open that event's detail
    Then I see an "Add to chat" action
    And choosing it attaches an Event chip in the AI composer (desktop Ask overlay or phone AI tab)
    And the clip includes title, when, calendar, and eventId/calendarId for edit/reschedule/cancel
    And timed clip start/end use the board display zone wall-clock (Pacific at home; My time when traveling on that switch)

  Scenario: Desktop grid overflow opens Agenda for that day
    Given auth status has googleLinked true
    And the viewport is desktop width
    And the calendar Grid shows a day with more timed events than fit, or extra all-day events
    When I tap that day's "N more" or "N more all-day" overflow label
    Then the calendar switches to Agenda
    And Agenda selects that day and lists its events
    And the phone Agenda default (day strip + dense list) is unchanged

  Scenario: Today strip overflow opens today's Agenda
    Given auth status has googleLinked true
    And the viewport is desktop width
    And the Today strip shows "+N more" for extra all-day events
    When I tap "+N more"
    Then the calendar switches to Agenda for today
    And today's events, including the hidden all-day items, are listed
