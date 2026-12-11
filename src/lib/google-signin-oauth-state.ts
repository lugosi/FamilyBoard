import { createHmac, randomBytes, timingSafeEqual } from "crypto";

const STATE_COOKIE = "fb_gsi_state";
const STATE_MAX_AGE_SECONDS = 10 * 60;

type SignInOAuthState = {
  /** CSRF nonce (also stored in httpOnly cookie). */
  n: string;
  /** Safe in-app path to return to after Sign-In. */
  next: string;
  /** Epoch ms. */
  ts: number;
};

function stateHmacSecret(): string {
  return (
    process.env.BOARD_GOOGLE_SIGNIN_STATE_SECRET?.trim() ||
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    "familyboard-google-signin"
  );
}

export function getGoogleSignInStateCookieName(): string {
  return STATE_COOKIE;
}

export function getGoogleSignInStateMaxAgeSeconds(): number {
  return STATE_MAX_AGE_SECONDS;
}

export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/";
  }
  return value;
}

export function mintGoogleSignInOAuthState(nextPath: string): {
  stateParam: string;
  cookieValue: string;
} {
  const nonce = randomBytes(16).toString("base64url");
  const payload: SignInOAuthState = {
    n: nonce,
    next: safeNextPath(nextPath),
    ts: Date.now(),
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", stateHmacSecret())
    .update(body)
    .digest("base64url");
  const stateParam = `${body}.${sig}`;
  return { stateParam, cookieValue: nonce };
}

export function parseGoogleSignInOAuthState(
  stateParam: string | null,
  cookieNonce: string | undefined,
): { next: string } | null {
  if (!stateParam || !cookieNonce) return null;
  const dot = stateParam.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = stateParam.slice(0, dot);
  const sig = stateParam.slice(dot + 1);
  const expected = createHmac("sha256", stateHmacSecret())
    .update(body)
    .digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  let payload: SignInOAuthState;
  try {
    payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as SignInOAuthState;
  } catch {
    return null;
  }
  if (
    typeof payload?.n !== "string" ||
    typeof payload.next !== "string" ||
    typeof payload.ts !== "number"
  ) {
    return null;
  }
  if (Date.now() - payload.ts > STATE_MAX_AGE_SECONDS * 1000) return null;

  try {
    const a = Buffer.from(payload.n);
    const b = Buffer.from(cookieNonce);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  return { next: safeNextPath(payload.next) };
}
