import { NextResponse } from "next/server";
import { ingestPresenceReport, presenceReportAuthorized } from "@/lib/presence";

export async function POST(request: Request) {
  if (!presenceReportAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const result = await ingestPresenceReport(body);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(result.snapshot);
}
