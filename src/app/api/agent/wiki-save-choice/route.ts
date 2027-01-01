import { NextResponse } from "next/server";
import { getGoogleRedirectUri } from "@/lib/app-url";
import { resolveUnsureWikiSave } from "@/lib/agent";

type Body = {
  id?: string;
  subjectId?: string;
  skip?: boolean;
};

export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const skip = body.skip === true;
  const subjectId = typeof body.subjectId === "string" ? body.subjectId.trim() : "";
  if (!id || (!skip && !subjectId)) {
    return NextResponse.json(
      { error: "id and subjectId, or skip, are required" },
      { status: 400 },
    );
  }

  try {
    const result = await resolveUnsureWikiSave({
      id,
      subjectId: subjectId || undefined,
      skip,
      redirectUri: getGoogleRedirectUri(request),
    });
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "wiki_save_choice_error";
    const status = /expired|already|No unsure|Pick a subject/i.test(message) ? 409 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
