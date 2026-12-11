import { NextRequest, NextResponse } from "next/server";
import {
  isSharedBoardPrefsOwner,
  resolveBoardPrefsOwner,
} from "@/lib/board-prefs-scope";
import { normalizeBoardWidgetLayout } from "@/lib/board-widget-layout";
import {
  readBoardWidgetLayout,
  writeBoardWidgetLayout,
} from "@/lib/board-widget-layout-store";
import { signedInEmailFromRequest } from "@/lib/request-signin-email";

export async function GET(request: NextRequest) {
  const email = await signedInEmailFromRequest(request);
  const layout = await readBoardWidgetLayout(email);
  const owner = resolveBoardPrefsOwner(email);
  return NextResponse.json({
    ...layout,
    layoutScope: isSharedBoardPrefsOwner(owner) ? "shared" : "personal",
  });
}

export async function PUT(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const email = await signedInEmailFromRequest(request);
  const layout = await writeBoardWidgetLayout(
    normalizeBoardWidgetLayout(body),
    email,
  );
  const owner = resolveBoardPrefsOwner(email);
  return NextResponse.json({
    ...layout,
    layoutScope: isSharedBoardPrefsOwner(owner) ? "shared" : "personal",
  });
}
