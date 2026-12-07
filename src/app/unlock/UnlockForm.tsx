"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { trackUx } from "@/lib/ux-client";

function errorCopy(key: string): string {
  const map: Record<string, string> = {
    not_allowlisted:
      "That Google account is not on the family allowlist. Ask someone who manages the board to add your email.",
    access_denied: "Google Sign-In was cancelled.",
    oauth_error: "Google Sign-In failed. Try again.",
    invalid_state: "Sign-In expired. Start again from this page.",
    missing_code: "Google did not return a Sign-In code. Try again.",
    email_unverified: "That Google account’s email is not verified.",
    missing_profile: "Google did not return an email for that account.",
    token_exchange_failed: "Could not finish Google Sign-In. Try again.",
    signin_disabled:
      "Google Sign-In is not enabled on this board (empty or missing allowlist).",
  };
  return map[key] ?? "Could not unlock board.";
}

type UnlockFormProps = {
  googleSignIn: boolean;
};

export function UnlockForm({ googleSignIn }: UnlockFormProps) {
  const searchParams = useSearchParams();
  const [starting, setStarting] = useState(false);

  const nextPath = useMemo(() => {
    const value = searchParams.get("next");
    if (!value || !value.startsWith("/") || value.startsWith("//")) {
      return "/";
    }
    return value;
  }, [searchParams]);

  const oauthErrorKey = searchParams.get("error")?.trim() || "";
  const displayError = oauthErrorKey ? errorCopy(oauthErrorKey) : "";

  const googleHref = `/api/auth/google/signin?next=${encodeURIComponent(nextPath)}`;

  // Already unlocked (e.g. browser Back landed on /unlock): skip the form.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { signedIn?: boolean } | null) => {
        if (cancelled || !json?.signedIn) return;
        window.location.replace(nextPath);
      })
      .catch(() => {
        /* stay on unlock */
      });
    return () => {
      cancelled = true;
    };
  }, [nextPath]);

  const startGoogleSignIn = () => {
    // Replace /unlock in history so Back after Sign-In does not re-hit OAuth.
    trackUx("auth.signin_start", {});
    setStarting(true);
    window.location.replace(googleHref);
  };

  return (
    <main className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-slate-950 p-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900/90 p-6 shadow-xl">
        <h1 className="text-xl font-semibold tracking-tight">Unlock Family Board</h1>
        <p className="mt-2 text-sm text-slate-300">
          {googleSignIn
            ? "Sign in with an allowlisted Google account to continue — including the shared wall-screen account."
            : "Google Sign-In is not configured on this server (set BOARD_GOOGLE_ALLOWLIST with family emails)."}
        </p>

        {displayError ? (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {displayError}
          </p>
        ) : null}

        {googleSignIn ? (
          <button
            type="button"
            onClick={startGoogleSignIn}
            disabled={starting}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-3 text-base font-medium text-slate-900 transition hover:bg-slate-100 disabled:opacity-70"
          >
            <GoogleMark />
            {starting ? "Redirecting…" : "Sign in with Google"}
          </button>
        ) : null}
      </div>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden className="h-5 w-5" viewBox="0 0 48 48">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 8 3l5.7-5.7C34.2 6.1 29.4 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.5-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 16.1 19 13 24 13c3.1 0 5.8 1.1 8 3l5.7-5.7C34.2 6.1 29.4 4 24 4 16.3 4 9.6 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.2C29.2 35.3 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.5l.1.1 6.3 5.2C39.5 36.1 44 31 44 24c0-1.3-.1-2.5-.4-3.5z"
      />
    </svg>
  );
}
