import { NextRequest, NextResponse } from "next/server";
import { getGoogleRedirectUri } from "@/lib/app-url";
import { isGeminiConfigured, type GeminiMessage } from "@/lib/gemini";
import { runFamilyAgent } from "@/lib/agent";
import { isPureAcknowledgment } from "@/lib/agent-topic-focus";
import {
  attachmentsToPrompt,
  imageAttachments,
  imagePromptNote,
  sanitizeAttachments,
} from "@/lib/attachments";
import { findReading, hashImageData, readingsPrompt } from "@/lib/image-extraction-format";
import { listReadings } from "@/lib/image-extractions";
import { resolveBoardChatTimeZone } from "@/lib/display-timezone";
import { getDefaultTimeZone } from "@/lib/google";
import { getGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";
import { boardAccountKey, isStravaConfigured, normalizeBoardMemberId } from "@/lib/strava";
import { isWikilmGithubConfigured } from "@/lib/wikilm-github";
import type { StravaAccountKey } from "@/lib/strava";

type ChatMessage = {
  role?: "user" | "model" | "assistant" | "system";
  content?: string;
  /** Files converted by POST /api/agent/attachments, echoed back with each turn. */
  attachments?: unknown;
};

type ChatBody = {
  messages?: ChatMessage[];
  /** Board: which family member is chatting (for per-user Strava, etc.). */
  actorMember?: string;
  actorName?: string;
  /** Board Clock / Settings display zone. Ignored by Slack. */
  displayTimeZone?: string;
};

const MAX_HISTORY = 20;

export async function POST(request: NextRequest) {
  if (!isGeminiConfigured()) {
    return NextResponse.json({ error: "Set GEMINI_API_KEY" }, { status: 501 });
  }

  let body: ChatBody;
  try {
    body = (await request.json()) as ChatBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const readings = await listReadings("board");
  const incoming = (body.messages ?? []).filter((m) => m.role !== "system");
  const messages: GeminiMessage[] = incoming
    .map((m, idx) => {
      const role =
        m.role === "model" || m.role === "assistant" ? ("model" as const) : ("user" as const);
      const files = role === "user" ? sanitizeAttachments(m.attachments) : [];
      const text = m.content?.trim() ?? "";
      const note = imagePromptNote(files);
      const filePrompt = attachmentsToPrompt(files);
      const cached = new Set<string>();
      const known = files.flatMap((f) => {
        const hit = f.kind === "image" && f.data ? findReading(readings, "board", hashImageData(f.data), Date.now()) : null;
        if (hit && f.data) cached.add(f.data);
        return hit ? [hit] : [];
      });
      const extras = [filePrompt, note, readingsPrompt(known)].filter(Boolean).join("\n\n");
      const content = extras ? `${text || "(see attached)"}\n\n${extras}` : text;
      const isLast = idx === incoming.length - 1;
      // Once an image has a cached reading, only the newest turn carries the bytes.
      const images = imageAttachments(files)
        .filter(({ data }) => isLast || !cached.has(data))
        .map(({ mimeType, data }) => ({ mimeType, data }));
      return {
        role,
        content,
        ...(images.length ? { images } : {}),
      };
    })
    .filter((m) => m.content || m.images?.length)
    .slice(-MAX_HISTORY);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return NextResponse.json(
      { error: "messages must end with a user message" },
      { status: 400 },
    );
  }

  const signIn = await getGoogleSignInSession(
    request.cookies.get(getUserSessionCookieName())?.value,
  );

  const memberId = body.actorMember ? normalizeBoardMemberId(body.actorMember) : "";
  let actor:
    | {
        accountKey: StravaAccountKey;
        displayName: string;
        google?: { sub: string; email: string };
      }
    | undefined;

  if (signIn) {
    // Canonical web actor = Google email; alias/migrate legacy slack:/board: Strava tokens.
    try {
      const { resolveStravaActorForGoogleEmail } = await import("@/lib/personal-context");
      const resolved = await resolveStravaActorForGoogleEmail({
        email: signIn.email,
        displayName: signIn.name || signIn.email,
      });
      actor = {
        accountKey: resolved.accountKey,
        displayName: resolved.displayName,
        google: { sub: signIn.sub, email: signIn.email },
      };
    } catch (e) {
      console.warn(
        "[strava-identity] board actor fallback:",
        e instanceof Error ? e.message : e,
      );
      const { emailAccountKey } = await import("@/lib/strava");
      actor = {
        accountKey: emailAccountKey(signIn.email),
        displayName: signIn.name || signIn.email,
        google: { sub: signIn.sub, email: signIn.email },
      };
    }
  } else if (memberId.length > 0) {
    // Unlocked / no Sign-In: legacy Tools “Who am I?” board: key.
    actor = {
      accountKey: boardAccountKey(memberId),
      displayName: body.actorName?.trim() || memberId,
    };
  }

  // Phase 2: reuse Slack `.context/<U…>/` when people page has email: + slack: U…
  let personalContext: {
    slackUserId: string;
    folder: string;
    depth: "dm" | "channel";
    index: string;
  } | null = null;
  if (signIn && isWikilmGithubConfigured()) {
    try {
      const { preparePersonalContextForBoard, recordPraisedAnswerOnAck } = await import(
        "@/lib/personal-context"
      );
      const prepared = await preparePersonalContextForBoard({
        email: signIn.email,
        displayName: signIn.name || signIn.email,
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
            `[personal-context] board seeded for ${prepared.slackUserId}: ${prepared.seeded.join(", ")}`,
          );
        }
      }
      if (personalContext && isPureAcknowledgment(messages)) {
        const recorded = await recordPraisedAnswerOnAck({
          slackUserId: personalContext.slackUserId,
          displayName: signIn.name || signIn.email,
          messages,
          isAckText: (latest) =>
            isPureAcknowledgment([{ role: "user", content: latest }]),
        });
        if (recorded.status === "recorded" && recorded.action !== "unchanged") {
          console.log(
            `[personal-context] board praised-answer ${recorded.action} for ${personalContext.slackUserId}: ${recorded.gist}`,
          );
        }
      }
    } catch (e) {
      console.warn(
        "[personal-context] board skipped:",
        e instanceof Error ? e.message : e,
      );
    }
  }

  try {
    const result = await runFamilyAgent({
      messages,
      redirectUri: getGoogleRedirectUri(request),
      channel: "board",
      displayTimeZone: resolveBoardChatTimeZone(
        body.displayTimeZone,
        getDefaultTimeZone(),
      ),
      actor,
      senderName: actor?.displayName,
      personalContext,
      signal: request.signal,
    });
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "agent_error";
    const status = message.includes("not_configured") ? 501 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
