import { getBackgroundGoogleRedirectUri } from "./app-url";
import { isGeminiConfigured, type GeminiMessage } from "./gemini";
import { resolvePendingApproval, runFamilyAgent } from "./agent";
import { findPendingForConversation } from "./agent-pending-writes";
import { formatPendingSummary } from "./agent-pending-writes-format";
import {
  AttachmentError,
  attachmentsToPrompt,
  fileToAttachment,
  imageAttachments,
  imagePromptNote,
  MAX_ATTACHMENTS,
  type ChatAttachment,
} from "./attachments";
import {
  extractChatChartsFromText,
  stripChatChartFences,
  type ChatChartSpec,
} from "./chat-chart";
import {
  IMAGE_REPLY_SCRUBBED,
  imageReadingScope,
  readingsPrompt,
} from "./image-extraction-format";
import { cacheImageReadings, listReadings } from "./image-extractions";
import { clearChatHistory, getChatHistory, saveChatHistory } from "./chat-memory";
import { isPureAcknowledgment } from "./agent-topic-focus";
import {
  clipSlackText,
  downloadSlackFile,
  getSlackConfig,
  getSlackUserName,
  openSlackSocketUrl,
  pendingApprovalBlocks,
  postSlackMessage,
  postSlackText,
  setSlackReaction,
  slackAuthTest,
  slackMessageAfterApproval,
  slackPlainMessage,
  slackTextToPlain,
  splitSlackText,
  updateSlackMessage,
  uploadSlackFile,
  SLACK_SAFE_TEXT_CHARS,
  SLACK_SECTION_TEXT_CHARS,
} from "./slack";
import { getDefaultTimeZone } from "./google";
import { markdownForSlack } from "./markdown-slack";

/** Prose in the Approve message section — leave room for the review blocks. */
const SLACK_APPROVAL_LEAD_CHARS = Math.min(SLACK_SECTION_TEXT_CHARS, 2400);

const SLACK_ACTION_FOOTER_MAX = 12;
const SLACK_APPROVAL_BULLETS = 15;

function slackActionFooter(
  actions: { ok: boolean; label: string }[],
): string {
  if (!actions.length) return "";
  const head = actions.slice(0, SLACK_ACTION_FOOTER_MAX);
  const lines = head.map((a) => `${a.ok ? "✅" : "⚠️"} ${a.label}`);
  const rest = actions.length - head.length;
  if (rest > 0) lines.push(`…and ${rest} more`);
  return `\n${lines.join("\n")}`;
}

const MAX_BACKOFF_MS = 60_000;
const WORKING_REACTION = "eyes";
const RESET_WORDS = new Set(["reset", "/reset", "new", "/new"]);
const APPROVE_WORDS = new Set(["approve", "yes", "confirm", "ok", "lgtm"]);
const REJECT_WORDS = new Set(["cancel", "reject", "no", "nope", "deny", "denied"]);
const READ_ONLY_TOOLS = new Set([
  "find_events",
  "list_todos",
  "list_calendars",
  "search_wiki",
  "read_wiki_page",
  "read_google_sheet",
  "search_web",
  "fetch_url",
  "list_lights",
  "house_dashboard",
  "board_observability_logs",
  "strava_athlete",
  "strava_recent_activities",
  "strava_training_summary",
]);
const LINK_STRAVA_WORDS = new Set(["link strava", "/strava", "connect strava"]);
const MORNING_ON_WORDS = new Set([
  "morning on",
  "subscribe morning",
  "morning brief on",
  "/morning on",
]);
const MORNING_OFF_WORDS = new Set([
  "morning off",
  "unsubscribe morning",
  "morning brief off",
  "/morning off",
]);

export type SlackBotState = {
  running: boolean;
  connected: boolean;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  handled: number;
  team: string | null;
  botUserId: string | null;
  botName: string | null;
};

type SlackFile = {
  id?: string;
  name?: string;
  title?: string;
  mimetype?: string;
  size?: number;
  url_private_download?: string;
  url_private?: string;
};

type SlackMessageEvent = {
  files?: SlackFile[];
  type?: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  channel?: string;
  channel_type?: string;
};

type SlackAction = {
  action_id?: string;
  value?: string;
};

type SlackInteractivePayload = {
  type?: string;
  user?: { id?: string };
  channel?: { id?: string };
  message?: {
    ts?: string;
    text?: string;
    blocks?: Record<string, unknown>[];
  };
  container?: { channel_id?: string; message_ts?: string; thread_ts?: string };
  actions?: SlackAction[];
};

type SocketFrame = {
  type?: string;
  reason?: string;
  envelope_id?: string;
  payload?:
    | { event_id?: string; event?: SlackMessageEvent }
    | SlackInteractivePayload
    | string;
};

type BotGlobal = {
  state: SlackBotState;
  socket: WebSocket | null;
  attempts: number;
  queue: Promise<void>;
  seenEvents: string[];
};

/** Pending ids whose Approve/Deny is already running. Slack retries the click if the ack is late. */
const approvalInFlight = new Set<string>();

const g = globalThis as typeof globalThis & { __familyboardSlackBot?: BotGlobal };

function bot(): BotGlobal {
  g.__familyboardSlackBot ??= {
    state: {
      running: false,
      connected: false,
      connectedAt: null,
      lastEventAt: null,
      lastError: null,
      handled: 0,
      team: null,
      botUserId: null,
      botName: null,
    },
    socket: null,
    attempts: 0,
    queue: Promise.resolve(),
    seenEvents: [],
  };
  return g.__familyboardSlackBot;
}

export function getSlackBotState(): SlackBotState {
  return { ...bot().state };
}

type Incoming = {
  user: string;
  channel: string;
  ts: string;
  /** Set for channel mentions: replies (and memory) live in this thread. */
  threadTs?: string;
  text: string;
  files: SlackFile[];
};

/** DMs to the bot, and @mentions in channels it was invited to. Everything else is ignored. */
export function toIncoming(
  event: SlackMessageEvent | undefined,
  botUserId: string | null,
): Incoming | null {
  if (!event?.user || !event.channel || !event.ts || event.bot_id) return null;
  if (event.user === botUserId) return null;
  const text = slackTextToPlain(event.text ?? "", botUserId ?? undefined);
  const files = (event.files ?? []).filter((f) => f.url_private_download || f.url_private);
  if (!text && !files.length) return null;
  const isDm =
    event.type === "message" &&
    event.channel_type === "im" &&
    (!event.subtype || event.subtype === "file_share");
  if (isDm) {
    return { user: event.user, channel: event.channel, ts: event.ts, text, files };
  }
  if (event.type === "app_mention") {
    return {
      user: event.user,
      channel: event.channel,
      ts: event.ts,
      threadTs: event.thread_ts ?? event.ts,
      text,
      files,
    };
  }
  return null;
}

async function readSlackFiles(
  files: SlackFile[],
  scope: string,
): Promise<{ attachments: ChatAttachment[]; problems: string[] }> {
  const attachments: ChatAttachment[] = [];
  const problems: string[] = [];
  for (const file of files.slice(0, MAX_ATTACHMENTS)) {
    const name = file.name || file.title || "file";
    try {
      const data = await downloadSlackFile(file.url_private_download ?? file.url_private!);
      attachments.push(await fileToAttachment(name, file.mimetype ?? "", data));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      problems.push(
        message === "missing_files_read_scope"
          ? `I can't open ${name} yet: add the files:read scope to the Slack app and reinstall it.`
          : e instanceof AttachmentError
            ? message
            : `I couldn't download ${name} (${message}).`,
      );
    }
  }
  if (files.length > MAX_ATTACHMENTS) problems.push(`I only read the first ${MAX_ATTACHMENTS} files.`);
  await cacheImageReadings(scope, attachments);
  return { attachments, problems };
}

async function handle(msg: Incoming): Promise<void> {
  const state = bot().state;
  const key = msg.threadTs ? `slack:${msg.channel}:${msg.threadTs}` : `slack:dm:${msg.user}`;
  const reply = (text: string) =>
    postSlackText({ channel: msg.channel, text, threadTs: msg.threadTs });

  if (RESET_WORDS.has(msg.text.toLowerCase())) {
    await clearChatHistory(key);
    await reply("Fresh start. What do you need?");
    state.handled += 1;
    return;
  }

  if (LINK_STRAVA_WORDS.has(msg.text.trim().toLowerCase())) {
    const {
      boardCandidateIdsForPerson,
      buildStravaAuthorizeUrl,
      ensureEmailCanonicalStravaAccount,
      isStravaConfigured,
      slackAccountKey,
    } = await import("./strava");
    if (!isStravaConfigured()) {
      await reply("Strava isn't set up on FamilyBoard yet (STRAVA_CLIENT_ID / SECRET).");
      state.handled += 1;
      return;
    }
    const name = await getSlackUserName(msg.user);
    let accountKey = slackAccountKey(msg.user);
    // Prefer email: canonical when the people page has Google email (shared with web).
    try {
      const { isWikilmGithubConfigured, loadWikiPages } = await import("./wikilm-github");
      if (isWikilmGithubConfigured()) {
        const { findPeopleIdentityBySlack } = await import("./wiki-format");
        const row = findPeopleIdentityBySlack(
          await loadWikiPages({ bypassCache: true }),
          msg.user,
        );
        if (row?.email) {
          const ensured = await ensureEmailCanonicalStravaAccount({
            email: row.email,
            displayName: name || row.title,
            slackUserId: msg.user,
            boardCandidates: boardCandidateIdsForPerson({
              email: row.email,
              title: row.title,
              peoplePath: row.peoplePath,
            }),
          });
          accountKey = ensured.accountKey;
        }
      }
    } catch {
      /* keep slack: key */
    }
    const url = buildStravaAuthorizeUrl({
      accountKey,
      displayName: name || undefined,
      returnPath: "/?tab=ai",
    });
    await reply(`Connect *your* Strava here (opens browser): ${url}`);
    state.handled += 1;
    return;
  }

  {
    const word = msg.text.trim().toLowerCase();
    if (MORNING_ON_WORDS.has(word) || MORNING_OFF_WORDS.has(word)) {
      const { setSlackDailyBriefOptIn } = await import("./daily-brief-store");
      const on = MORNING_ON_WORDS.has(word);
      const store = await setSlackDailyBriefOptIn(msg.user, on);
      const hh = String(store.hour).padStart(2, "0");
      const mm = String(store.minute).padStart(2, "0");
      await reply(
        on
          ? `You're on the morning brief list (${hh}:${mm} ${store.timeZone}). I'll DM you calendar + weather + todos.`
          : `Okay — no more morning brief DMs. Say *morning on* anytime to opt back in.`,
      );
      state.handled += 1;
      return;
    }
  }

  // Resolve a staged calendar/wiki review without calling the model.
  const decisionWord = msg.text.trim().toLowerCase();
  if (APPROVE_WORDS.has(decisionWord) || REJECT_WORDS.has(decisionWord)) {
    const pending = await findPendingForConversation(key);
    if (pending) {
      await setSlackReaction({ channel: msg.channel, ts: msg.ts, name: WORKING_REACTION, on: true });
      try {
        const result = await resolvePendingApproval({
          id: pending.id,
          decision: APPROVE_WORDS.has(decisionWord) ? "approve" : "reject",
          redirectUri: getBackgroundGoogleRedirectUri(),
        });
        const footer = slackActionFooter(result.actions);
        await reply(`${result.reply}${footer}`);
        state.handled += 1;
      } catch (e) {
        await reply(e instanceof Error ? e.message : "Could not resolve that review.");
      } finally {
        await setSlackReaction({
          channel: msg.channel,
          ts: msg.ts,
          name: WORKING_REACTION,
          on: false,
        });
      }
      return;
    }
  }

  if (!isGeminiConfigured()) {
    await reply("FamilyBoard's assistant isn't set up yet (GEMINI_API_KEY is missing).");
    return;
  }

  await setSlackReaction({ channel: msg.channel, ts: msg.ts, name: WORKING_REACTION, on: true });
  try {
    // Anyone who DMs the bot is registered for the 7am Pacific morning brief (unless opted out).
    if (!msg.threadTs) {
      const { registerSlackDailyBriefUser } = await import("./daily-brief-store");
      await registerSlackDailyBriefUser(msg.user);
    }
    const { attachments, problems } = await readSlackFiles(msg.files, imageReadingScope("slack", key));
    if (!msg.text && !attachments.length) {
      await reply(problems.join("\n") || "I couldn't read that file.");
      return;
    }
    const name = await getSlackUserName(msg.user);
    // Threads are shared by the family, so label who said what.
    const said = msg.text || "(see attached)";
    let content = msg.threadTs && name ? `${name}: ${said}` : said;
    const filePrompt = attachmentsToPrompt(attachments);
    const note = imagePromptNote(attachments);
    const extras = [filePrompt, note].filter(Boolean).join("\n\n");
    if (extras) content += `\n\n${extras}`;
    const images = imageAttachments(attachments).map(({ mimeType, data }) => ({ mimeType, data }));
    const userTurn: GeminiMessage = {
      role: "user",
      content,
      ...(images.length ? { images } : {}),
    };
    const turns: GeminiMessage[] = [...(await getChatHistory(key)), userTurn];

    const {
      boardCandidateIdsForPerson,
      ensureEmailCanonicalStravaAccount,
      isStravaConfigured,
      slackAccountKey,
    } = await import("./strava");
    // Layer A.5: `.context/<SlackUserId>/` wiki folder for continuity past chat TTL.
    let personalContext: {
      slackUserId: string;
      folder: string;
      depth: "dm" | "channel";
      index: string;
    } | null = null;
    try {
      const { preparePersonalContextForSlack } = await import("./personal-context");
      const { isWikilmGithubConfigured, loadWikiPages } = await import("./wikilm-github");
      if (isWikilmGithubConfigured()) {
        const prepared = await preparePersonalContextForSlack({
          slackUserId: msg.user,
          displayName: name,
          depth: msg.threadTs ? "channel" : "dm",
          ensureStrava: isStravaConfigured(),
          ensurePets: true,
        });
        if (prepared) {
          personalContext = {
            slackUserId: prepared.slackUserId,
            folder: prepared.folder,
            depth: prepared.depth,
            index: prepared.index,
          };
          if (prepared.seeded.length) {
            console.log(
              `[personal-context] seeded for ${prepared.slackUserId}: ${prepared.seeded.join(", ")}`,
            );
          }
        }
        // Share Strava tokens with web: alias slack: ↔ email: when people page has email.
        if (isStravaConfigured()) {
          try {
            const { findPeopleIdentityBySlack } = await import("./wiki-format");
            const row = findPeopleIdentityBySlack(
              await loadWikiPages({ bypassCache: true }),
              msg.user,
            );
            if (row?.email) {
              const ensured = await ensureEmailCanonicalStravaAccount({
                email: row.email,
                displayName: name || row.title,
                slackUserId: msg.user,
                boardCandidates: boardCandidateIdsForPerson({
                  email: row.email,
                  title: row.title,
                  peoplePath: row.peoplePath,
                }),
              });
              if (ensured.migratedFrom.length) {
                console.log(
                  `[strava-identity] slack aliased ${ensured.migratedFrom.join(", ")} → ${ensured.accountKey}`,
                );
              }
            }
          } catch (e) {
            console.warn(
              "[strava-identity] slack alias skipped:",
              e instanceof Error ? e.message : e,
            );
          }
        }
      }
    } catch (e) {
      console.warn(
        "[personal-context] skipped:",
        e instanceof Error ? e.message : e,
      );
    }
    // Cool/Thanks: reinforce the previous reply into personal praised-answers (server-side;
    // ack turns still skip tools + personal-context injection in runFamilyAgent).
    if (personalContext && isPureAcknowledgment(turns)) {
      try {
        const { recordPraisedAnswerOnAck } = await import("./personal-context");
        const recorded = await recordPraisedAnswerOnAck({
          slackUserId: personalContext.slackUserId,
          displayName: name,
          messages: turns,
          isAckText: (latest) =>
            isPureAcknowledgment([{ role: "user", content: latest }]),
        });
        if (recorded.status === "recorded" && recorded.action !== "unchanged") {
          console.log(
            `[personal-context] praised-answer ${recorded.action} for ${personalContext.slackUserId}: ${recorded.gist}`,
          );
        }
      } catch (e) {
        console.warn(
          "[personal-context] praised-answer skipped:",
          e instanceof Error ? e.message : e,
        );
      }
    }
    // Cached photo readings stand in for image bytes from earlier turns; never saved to history.
    const readingBlock = readingsPrompt(await listReadings(imageReadingScope("slack", key)));
    const agentTurns = readingBlock
      ? [...turns.slice(0, -1), { ...userTurn, content: `${userTurn.content}\n\n${readingBlock}` }]
      : turns;
    const result = await runFamilyAgent({
      messages: agentTurns,
      redirectUri: getBackgroundGoogleRedirectUri(),
      channel: "slack",
      senderName: name,
      conversationKey: key,
      actor: {
        accountKey: slackAccountKey(msg.user),
        displayName: name || undefined,
      },
      personalContext,
    });
    // Don't keep image bytes in the 30‑minute chat memory.
    await saveChatHistory(key, [
      ...turns.map(({ role, content }) => ({ role, content })),
      { role: "model", content: images.length ? IMAGE_REPLY_SCRUBBED : result.reply },
    ]);
    const changed = result.actions.filter((a) => !a.ok || !READ_ONLY_TOOLS.has(a.tool));
    const footer = slackActionFooter(changed);
    const quick =
      result.quickActions?.length &&
      !result.reply.toLowerCase().includes("reply with")
        ? `\n\n*Actions — reply with one:*\n${result.quickActions.map((a) => `• ${a.label}`).join("\n")}`
        : "";
    const fileNotes = problems.length ? `\n${problems.map((p) => `⚠️ ${p}`).join("\n")}` : "";
    const unsure =
      result.unsureWikiSave?.subjects.length
        ? `\n\n*Which note should I save?* Reply with one subject from this chat:\n${result.unsureWikiSave.subjects.map((s) => `• ${s.label}`).join("\n")}`
        : "";
    const raw = `${result.reply}${footer}${quick}${unsure}${fileNotes}`;
    const charts: ChatChartSpec[] = [
      ...(result.charts ?? []),
      ...extractChatChartsFromText(result.reply),
    ].filter((c, i, arr) => arr.findIndex((x) => x.title === c.title) === i);
    // Same ```chart payload as the AI tab — upload PNGs, strip fences from text.
    // Slack can't render GFM tables → mobile bullets (+ Cal day link when date known).
    const body = markdownForSlack(
      stripChatChartFences(raw, charts.length ? "remove" : "caption"),
      { timeZone: getDefaultTimeZone() },
    );
    // Thread parent for follow-ups (charts, long overflow). Top-level DMs use the
    // first bot message ts so details hang under the main reply.
    let followUpTs = msg.threadTs ?? null;
    if (result.pendingApproval) {
      // Compact bullet list for Slack — 100+ calendar proposals used to blow msg_too_long.
      const approvalSummary = formatPendingSummary(
        result.pendingApproval.items.map((i) => ({
          tool: i.tool,
          args: {},
          label: i.label,
        })),
        { maxBullets: SLACK_APPROVAL_BULLETS },
      );
      const n = result.pendingApproval.items.length;
      // Put the full reply in the main message until near Slack's section cap;
      // only spill overflow into thread replies (not a stub + everything threaded).
      const prose =
        body.trim() ||
        `I staged *${n}* change${n === 1 ? "" : "s"}. Tap Approve to apply.`;
      const chunks = splitSlackText(prose, SLACK_APPROVAL_LEAD_CHARS);
      const lead = clipSlackText(chunks[0]!, SLACK_APPROVAL_LEAD_CHARS);
      const main = await postSlackMessage({
        channel: msg.channel,
        text: clipSlackText(
          `⏸ ${n} change${n === 1 ? "" : "s"} staged — tap Approve / Deny (or reply *approve* / *deny*)\n\n${lead}`,
          SLACK_SAFE_TEXT_CHARS,
        ),
        threadTs: msg.threadTs,
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: lead } },
          ...pendingApprovalBlocks(result.pendingApproval.id, approvalSummary),
        ],
      });
      followUpTs = msg.threadTs || main.ts;
      if (chunks.length > 1) {
        await postSlackText({
          channel: msg.channel,
          text: chunks.slice(1).join("\n\n"),
          threadTs: followUpTs,
        });
      }
    } else {
      const posted = await reply(body || " ");
      followUpTs = msg.threadTs || posted.ts;
    }
    if (charts.length) {
      try {
        const { renderChatChartPng } = await import("./chat-chart-png");
        for (const [i, spec] of charts.entries()) {
          const png = await renderChatChartPng(spec, { theme: "light" });
          const slug = (spec.title || `chart-${i + 1}`)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40);
          await uploadSlackFile({
            channel: msg.channel,
            threadTs: followUpTs ?? undefined,
            filename: `${slug || "chart"}.png`,
            title: spec.title || `Chart ${i + 1}`,
            data: png,
            mimeType: "image/png",
          });
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        state.lastError = `Chart upload: ${message}`;
        const scopeHint = /missing_scope|not_allowed_token_type|invalid_auth/i.test(message)
          ? " Add *files:write*, reinstall the Slack app, and update `SLACK_BOT_TOKEN`."
          : "";
        const clipped = message.replace(/\s+/g, " ").slice(0, 160);
        await postSlackText({
          channel: msg.channel,
          text: `_Couldn't attach chart images: \`${clipped}\`.${scopeHint}_`,
          threadTs: followUpTs ?? undefined,
        });
      }
    }
    state.handled += 1;
  } catch (e) {
    state.lastError = `Agent: ${e instanceof Error ? e.message : String(e)}`;
    await reply("Sorry, I hit a snag talking to the assistant. Try again in a minute.");
  } finally {
    await setSlackReaction({ channel: msg.channel, ts: msg.ts, name: WORKING_REACTION, on: false });
  }
}

async function handleInteractive(payload: SlackInteractivePayload): Promise<void> {
  if (payload.type !== "block_actions") return;
  const action = payload.actions?.[0];
  if (!action?.action_id || !action.value) return;
  const approve = action.action_id === "familyboard_approve";
  const deny = action.action_id === "familyboard_deny";
  if (!approve && !deny) return;

  const channel = payload.channel?.id || payload.container?.channel_id;
  const messageTs = payload.message?.ts || payload.container?.message_ts;
  if (!channel || !messageTs) return;

  const pendingId = action.value;
  if (approvalInFlight.has(pendingId)) return;
  approvalInFlight.add(pendingId);

  const state = bot().state;
  const originalText = payload.message?.text;
  const originalBlocks = payload.message?.blocks;
  // Slack greys the whole message until the app answers. The ack is not enough
  // on its own when the write is slow or chat.update of the original blocks
  // fails: the overlay stays. Replace the message immediately, then again with
  // the result (or the error) so it cannot sit grey.
  const progress = slackPlainMessage(approve ? "Applying…" : "Denying…");
  await updateSlackMessage({
    channel,
    ts: messageTs,
    text: progress.text,
    blocks: progress.blocks,
  }).catch(() => undefined);

  try {
    const result = await resolvePendingApproval({
      id: pendingId,
      decision: approve ? "approve" : "reject",
      redirectUri: getBackgroundGoogleRedirectUri(),
    });
    const footer = slackActionFooter(result.actions);
    const detail = markdownForSlack(`${result.reply}${footer}`, {
      timeZone: getDefaultTimeZone(),
    }).trim();
    const statusLine = approve
      ? "✅ *Approved* — changes applied."
      : "🚫 *Denied* — nothing was written.";
    // Keep the conversation that was already on the message. chat.update replaces
    // the whole body, so swapping in only the short result made people lose it.
    await replaceApprovalMessage({
      channel,
      ts: messageTs,
      originalText,
      originalBlocks,
      statusLine,
    });
    if (detail) {
      await postSlackText({
        channel,
        text: detail,
        threadTs: payload.container?.thread_ts || messageTs,
      });
    }
    state.handled += 1;
  } catch (e) {
    const err = e instanceof Error ? e.message : "Could not resolve that review.";
    await replaceApprovalMessage({
      channel,
      ts: messageTs,
      originalText,
      originalBlocks,
      statusLine: `⚠️ ${err}`,
    }).catch(() => undefined);
  } finally {
    approvalInFlight.delete(pendingId);
  }
}

async function replaceApprovalMessage(input: {
  channel: string;
  ts: string;
  originalText?: string;
  originalBlocks?: Record<string, unknown>[];
  statusLine: string;
}): Promise<void> {
  const updated = slackMessageAfterApproval({
    originalText: input.originalText,
    originalBlocks: input.originalBlocks,
    statusLine: input.statusLine,
  });
  try {
    await updateSlackMessage({
      channel: input.channel,
      ts: input.ts,
      text: updated.text,
      blocks: updated.blocks,
    });
  } catch {
    const plain = slackPlainMessage(input.statusLine);
    await updateSlackMessage({
      channel: input.channel,
      ts: input.ts,
      text: plain.text,
      blocks: plain.blocks,
    });
  }
}

function parseInteractivePayload(
  payload: SocketFrame["payload"],
): SlackInteractivePayload | null {
  if (!payload) return null;
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload) as SlackInteractivePayload;
    } catch {
      return null;
    }
  }
  if ("actions" in payload) {
    return payload as SlackInteractivePayload;
  }
  if (
    typeof payload === "object" &&
    payload !== null &&
    "type" in payload &&
    (payload as { type?: string }).type === "block_actions"
  ) {
    return payload as SlackInteractivePayload;
  }
  return null;
}

function onFrame(b: BotGlobal, ws: WebSocket, raw: string): void {
  let frame: SocketFrame;
  try {
    frame = JSON.parse(raw) as SocketFrame;
  } catch {
    return;
  }
  if (frame.envelope_id) {
    try {
      ws.send(JSON.stringify({ envelope_id: frame.envelope_id }));
    } catch (e) {
      b.state.lastError = `Socket ack: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  if (frame.type === "hello") {
    b.attempts = 0;
    b.state.connected = true;
    b.state.connectedAt = new Date().toISOString();
    if (b.state.lastError?.startsWith("Socket:")) b.state.lastError = null;
    return;
  }
  if (frame.type === "disconnect") {
    ws.close();
    return;
  }
  if (frame.type === "interactive") {
    const payload = parseInteractivePayload(frame.payload);
    if (!payload) return;
    b.state.lastEventAt = new Date().toISOString();
    // Do not wait behind an agent turn or a chart upload. Those can outlast
    // Slack's click timeout and leave the message grey.
    void handleInteractive(payload).catch((e) => {
      b.state.lastError = e instanceof Error ? e.message : String(e);
    });
    return;
  }
  if (frame.type !== "events_api") return;

  const eventPayload = frame.payload as { event_id?: string; event?: SlackMessageEvent } | undefined;
  const eventId = eventPayload?.event_id;
  if (eventId) {
    if (b.seenEvents.includes(eventId)) return;
    b.seenEvents.push(eventId);
    if (b.seenEvents.length > 500) b.seenEvents.splice(0, 250);
  }
  const msg = toIncoming(eventPayload?.event, b.state.botUserId);
  if (!msg) return;
  b.state.lastEventAt = new Date().toISOString();
  b.queue = b.queue
    .then(() => handle(msg))
    .catch((e) => {
      b.state.lastError = e instanceof Error ? e.message : String(e);
    });
}

async function connect(): Promise<void> {
  const b = bot();
  try {
    if (!b.state.botUserId) {
      const auth = await slackAuthTest();
      b.state.team = auth.team;
      b.state.botUserId = auth.botUserId;
      b.state.botName = auth.botName;
    }
    const url = await openSlackSocketUrl();
    const ws = new WebSocket(url);
    b.socket = ws;
    ws.onmessage = (ev) => onFrame(b, ws, typeof ev.data === "string" ? ev.data : String(ev.data));
    ws.onerror = () => {
      b.state.lastError = "Socket: connection error";
    };
    ws.onclose = () => {
      const wasConnected = b.state.connected;
      b.state.connected = false;
      if (b.socket === ws) b.socket = null;
      scheduleReconnect(wasConnected ? 500 : undefined);
    };
  } catch (e) {
    b.state.lastError = `Socket: ${e instanceof Error ? e.message : String(e)}`;
    scheduleReconnect();
  }
}

function scheduleReconnect(delayMs?: number): void {
  const b = bot();
  b.attempts += 1;
  const delay = delayMs ?? Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(b.attempts, 5));
  setTimeout(() => void connect(), delay);
}

export function startSlackBot(): boolean {
  const b = bot();
  if (b.state.running || !getSlackConfig()) return b.state.running;
  b.state.running = true;
  void connect();
  console.log("[slack] Socket Mode bot starting");
  return true;
}
