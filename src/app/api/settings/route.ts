import { NextRequest, NextResponse } from "next/server";
import { isGeminiConfigured } from "@/lib/gemini";
import {
  BOARD_THEMES,
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  GEMINI_THINKING_LEVEL_OPTIONS,
  geminiThinkingLevelsForModel,
  resolveGeminiModelId,
  resolveGeminiThinkingLevelId,
} from "@/lib/board-settings";
import {
  isSharedBoardPrefsOwner,
  resolveBoardPrefsOwner,
} from "@/lib/board-prefs-scope";
import {
  readBoardSettings,
  updateBoardSettings,
} from "@/lib/board-settings-store";
import { signedInEmailFromRequest } from "@/lib/request-signin-email";

async function snapshot(
  email: string | null,
  settings?: Awaited<ReturnType<typeof readBoardSettings>>,
) {
  const current = settings ?? (await readBoardSettings(email));
  const envModel = process.env.GEMINI_MODEL?.trim() || null;
  const envThinking = process.env.GEMINI_THINKING_LEVEL?.trim() || null;
  const owner = resolveBoardPrefsOwner(email);
  const effectiveGeminiModel = resolveGeminiModelId(current, envModel);
  return {
    settings: current,
    effectiveGeminiModel,
    envGeminiModel: envModel,
    defaultGeminiModel: DEFAULT_GEMINI_MODEL,
    effectiveGeminiThinkingLevel: resolveGeminiThinkingLevelId(
      current,
      envThinking,
      effectiveGeminiModel,
    ),
    envGeminiThinkingLevel: envThinking,
    geminiThinkingLevels: GEMINI_THINKING_LEVEL_OPTIONS,
    supportedGeminiThinkingLevels: geminiThinkingLevelsForModel(
      effectiveGeminiModel,
    ),
    geminiConfigured: isGeminiConfigured(),
    geminiModels: GEMINI_MODEL_OPTIONS,
    themes: BOARD_THEMES,
    /** shared = wall/unlocked household file; personal = this Google user. */
    settingsScope: isSharedBoardPrefsOwner(owner) ? "shared" : "personal",
  };
}

export async function GET(request: NextRequest) {
  const email = await signedInEmailFromRequest(request);
  return NextResponse.json(await snapshot(email));
}

export async function PUT(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const email = await signedInEmailFromRequest(request);
  const settings = await updateBoardSettings(body, email);
  return NextResponse.json(await snapshot(email, settings));
}
