Feature: WikiLLM AI tab
  As a family member
  I want one assistant prompt that can update the calendar, plus an inbox drop-box, todos, and Slack
  So we can ask questions and turn messages and forwarded mail into calendar events

  Background:
    Given the board server is running at BASE_URL
    And I open "/"

  Scenario: Board and AI tabs exist
    Then I see main navigation with "Board" and "AI"
    When I select the "AI" tab
    Then I see Chat / Wiki controls on the AI tab

  Scenario: Assistant setup when Gemini is missing
    Given auth status has geminiConfigured false
    When I open the AI tab
    Then the assistant panel shows plain-language setup copy that the assistant isn't set up on this server yet
    And I do not see the env KEY name GEMINI_API_KEY

  Scenario: Single assistant prompt
    Given auth status has geminiConfigured true
    When I open the AI tab
    Then I see one prompt input labelled "Ask the family assistant" and a "Send" button
    And I see action chips such as "House dashboard" (only real actions, no fake example appointments)
    And Inbox / Slack / Todos live under Tools (not a second column on the chat)

  Scenario: Steer while the assistant is thinking
    Given auth status has geminiConfigured true
    When I open the AI tab
    And I send "Find a gym class this week"
    And before the reply returns I type "add HIIT" and press Enter (or Add)
    Then the in-flight request is aborted and retried with both lines in one user turn
    And I get a single combined assistant reply (not two parallel answers)
    And while thinking the prompt placeholder invites adding to the reply
    And Stop / Escape cancels and puts the combined draft back in the input

  Scenario: Cool / Thanks after a reply still sends and clears the composer
    Given auth status has geminiConfigured true
    And the chat already has an assistant reply
    When the reply just landed and I type "cool" (or "thanks") and press Enter
    Then the message sends as a new user turn (not a no-op steer)
    And the composer clears
    And a soft-ack reply comes back (tools blocked; praised-answers may record server-side)

  Scenario: Board opens Ask overlay without a floating robot FAB
    When I am on the Board tab
    Then I do not see a floating bottom-right robot button
    And I can open assistant chat from the nav "Ask" control (or the AI tab)

  Scenario: House dashboard from chat or Slack
    Given auth status has geminiConfigured true
    When I send "House dashboard" (AI tab) or message the Slack bot the same
    Then the assistant calls house_dashboard and shows lights / litter / music / weather when linked
    And the reply includes tappable quick-action chips (web) or a "reply with one" action list (Slack)
    And on web the reply shows a compact "Skill · House dashboard" name tag (same shape as file attachment chips; tap clips it into chat)

  Scenario: Skill clip tags when a wiki skill is used
    Given auth status has wikilmGithubConfigured true and geminiConfigured true
    And a skill exists under skills/ (e.g. shopping-lists.md)
    When I send a prompt that matches that skill
    Then the assistant reads the skill page and the web reply shows a "Skill" name tag with the skill title (not a step-by-step rundown)
    And the skill tag is persisted on wall chat sessions like attachments
    When I tap the Skill tag
    Then the skill is clipped into the composer as an attachment (same path as wiki Add to chat)
    And I can ask the assistant to update that skill in conversation (not open a hand-edit wiki view)

  Scenario: Assistant plays an album or mood on the active speaker
    Given auth status has spotifyLinked true and geminiConfigured true
    And a Spotify speaker is active
    When I send "Play Abbey Road" or "Play something chill for cooking" (AI tab or Slack)
    Then the assistant calls spotify_control with play_album or play_mood
    And the reply names the album or playlist and the speaker, and music starts
    And with no active speaker the reply asks to open Spotify on a speaker instead of failing silently

  Scenario: Assistant updates the calendar
    Given auth status has googleLinked true and geminiConfigured true
    When I send "Add dentist next Tuesday at 3pm"
    Then the reply shows a Review before writing card with Approve / Deny
    And an action chip starting with "Proposed:"
    When I click Approve
    Then the reply confirms the add and the event appears on the Board calendar after refresh

  Scenario: Reminder choice is one tap
    Given auth status has geminiConfigured true
    When I send a reminder that is not yet a clear todo or calendar request (for example "That won't remind me")
    And the assistant offers the family todo list or the calendar
    Then the board chat shows tappable "To-do" and "Calendar" chips
    When I tap "To-do" (or type To-do / Todo)
    Then the todo is added in that turn without a second "say yes"
    When instead I tap "Calendar"
    Then the event is staged and the existing Approve / Deny card appears
    And a passing mention still does not create a todo

  Scenario: Wiki section approval uses human add labels
    Given auth status has wikilmGithubConfigured true and geminiConfigured true
    When I send "Add a vinyl turntable to Rose's wishlist"
    Then the Review before writing card lists a human label like Add “vinyl turntable” to “Rose's Wishlist” (not Replace-section jargon)
    And Approve / Deny are only on that in-chat card (no sticky bottom approval banner)

  Scenario: Wiki section removal approval is labeled as a removal
    Given auth status has wikilmGithubConfigured true and geminiConfigured true
    When I send "Remove the last item from Hugo's wishlist"
    Then the Review before writing card lists a human label like Remove item from “Hugo's Wishlist” (not Add “(No items currently)”)

  Scenario: Inbox drop-box and scan
    Given auth status has gmailReady true
    And auth status has geminiConfigured true
    When I open the AI tab
    Then I open Tools and see an Inbox section and a "Scan" control
    And Tools links to Todos in the Wiki tab (mentioning they are only added when asked)
    And the scan note reports suggested task(s) (not auto-added) and calendar event(s)

  Scenario: Interactive Todos in the Wiki tab
    When I open the AI tab and switch to "Todos" (desktop Chat/Todos/Wiki tabs) or tap Todos in the phone bottom bar
    Then I see the interactive checklist immediately (not only the wiki folder list)
    And I can add a todo or a named checklist list (shopping / packing) with line items, optional links, owner(s), and due date
    And list line items check off in one tap (no Complete confirm); chores and whole lists still confirm before Complete
    And Tips help and long checklist sublists are collapsed by default (expand to show)
    And there is no Markdown / todos/list.md breadcrumb chrome on the checklist (Add + Refresh only)
    And the checklist fills the same full-height shell as Calendar / AI Chat (no inset wiki page card)
    And shopping-style notes that are comma dumps become real checklist items (not a duplicate description)
    And I can filter open todos by owner
    And I can check a todo off as completed (large tap target / row title), reopen it, edit its owner or due date, or delete it
    And wiki shopping-list pages with `- [ ]` items show tappable checkboxes (sections with lists auto-expand)

  Scenario: Slack setup when not configured
    Given auth status has slackConfigured false
    When I open the AI tab
    Then the Slack panel mentions SLACK_BOT_TOKEN and SLACK_APP_TOKEN

  Scenario: Slack connected
    Given GET /api/slack returns bot.connected true
    When I open the AI tab
    Then the Slack panel shows the workspace, the bot name, and "Connected: yes"

  Scenario: Wiki setup when GitHub is not configured
    Given auth status has wikilmGithubConfigured false
    When I open the AI tab and switch to "Wiki"
    Then the wiki view mentions WIKILM_GITHUB_TOKEN

  Scenario: Browse and search the wiki
    Given auth status has wikilmGithubConfigured true
    When I open the AI tab and switch to "Wiki"
    Then I see pages grouped by folder (People, House, Recipes, …; top-level pages under "Unfiled") with counts
    And opening a page shows its title, path, updated date, tags, summary, and rendered markdown
    And relative links between pages open inside the Wiki view
    When I type a search such as "guest password"
    Then matching pages show with a text snippet

  Scenario: Edit, create, move, delete in the Wiki view
    Given auth status has wikilmGithubConfigured true
    When I edit a page's markdown and Save
    Then I see "Saved." and the page's updated date is today
    And saving a page that changed elsewhere shows a conflict with "Reload latest" instead of overwriting
    When I create a page with "New" (folder, title, summary, tags, body)
    Then it opens and appears under its folder
    And Move and Delete (with confirmation) work and the list updates

  Scenario: Assistant remembers and looks things up
    Given auth status has wikilmGithubConfigured true and geminiConfigured true
    When I send "Remember that Maya's shoe size is 3"
    Then the reply shows action chips "Read wiki page" and "Updated “Sizes” in “Maya”"
    And only that section of the page changed
    When I send "What's the Wi-Fi password?"
    Then the reply cites the Wi-Fi page after "Searched the wiki" / "Read wiki page" chips

  Scenario: Scheduled checks for everyday watching (price, etc.)
    Given auth status has geminiConfigured true
    When I open the AI tab and open Tools
    Then I see "Scheduled checks" (not raw crontab jargon by default)
    And I can pick how often from plain choices like "Every morning"
    And I can start from a price-tracking example prompt
    And saving creates a check that appends to a chat (and optionally Slack)

  Scenario: Signed-in Strava uses email key (Slack alias, no board picker)
    Given auth status has stravaConfigured true
    And I am signed in with Google as caroline.hurabielle@gmail.com
    And people/caroline.md has email: caroline.hurabielle@gmail.com and slack: U0CGGU1HMC0
    And Strava tokens already exist under slack:U0CGGU1HMC0
    When I open the AI tab and open Tools → Strava
    Then I see my key as email:caroline.hurabielle@gmail.com with status linked (aliased from slack:…)
    And I do not see the "Who am I?" board-member picker
    And chat requests do not send actorMember from localStorage

  # Knowledge base lives only in the private GitHub repo (not DATA_DIR). QA against a real repo
  # creates commits; prefer a scratch repo or the local mock (WIKILM_GITHUB_API_BASE_URL).
  # Todos live on wiki todos/list.md when the wiki is configured; otherwise DATA_DIR/todos.json.
  # Default QA does not send email, create real calendar events, or message Slack.
