"use client";

import { FormEvent, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function errorCopy(key: string, codeUnlock: boolean): string {
  const fallbackCode = codeUnlock
    ? " Or use the optional access code below."
    : "";
  const map: Record<string, string> = {
    not_allowlisted: `That Google account is not on the family allowlist. Ask Caroline to add your email.${fallbackCode}`,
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
  codeUnlock: boolean;
  googleSignIn: boolean;
};

export function UnlockForm({ codeUnlock, googleSignIn }: UnlockFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nextPath = useMemo(() => {
    const value = searchParams.get("next");
    if (!value || !value.startsWith("/") || value.startsWith("//")) {
      return "/";
    }
    return value;
  }, [searchParams]);

  const oauthErrorKey = searchParams.get("error")?.trim() || "";
  const displayError =
    error || (oauthErrorKey ? errorCopy(oauthErrorKey, codeUnlock) : "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        setError(data?.error ?? "Could not unlock board.");
        return;
      }
      router.replace(nextPath);
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  const googleHref = `/api/auth/google/signin?next=${encodeURIComponent(nextPath)}`;
  const both = codeUnlock && googleSignIn;
  const neither = !codeUnlock && !googleSignIn;

  return (
    <main className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-slate-950 p-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900/90 p-6 shadow-xl">
        <h1 className="text-xl font-semibold tracking-tight">Unlock Family Board</h1>
        <p className="mt-2 text-sm text-slate-300">
          {neither
            ? "No unlock methods are configured on the server."
            : googleSignIn
              ? both
                ? "Sign in with an allowlisted Google account (phones, wall screen, and personal installs). The access code below is optional backup only."
                : "Sign in with an allowlisted Google account to continue — including the shared wall-screen account."
              : "Enter your access code to continue."}
        </p>

        {displayError ? (
          <p className="mt-3 text-sm text-rose-300" role="alert">
            {displayError}
          </p>
        ) : null}

        {googleSignIn ? (
          <a
            href={googleHref}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-500 bg-white px-4 py-3 text-base font-medium text-slate-900 transition hover:bg-slate-100"
          >
            <GoogleMark />
            Sign in with Google
          </a>
        ) : null}

        {both ? (
          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-slate-500">
            <div className="h-px flex-1 bg-slate-700" />
            <span>optional backup</span>
            <div className="h-px flex-1 bg-slate-700" />
          </div>
        ) : null}

        {codeUnlock ? (
          <form onSubmit={onSubmit} className={both ? "" : "mt-5"}>
            <label className="block text-sm font-medium text-slate-200" htmlFor="code">
              {both ? "Access code (optional)" : "Access code"}
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="code"
                type={showCode ? "text" : "password"}
                autoComplete="current-password"
                enterKeyHint="go"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-950 px-3 py-2.5 text-base text-slate-100 outline-none ring-cyan-500 transition focus:ring-2"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
              />
              <button
                type="button"
                className="shrink-0 rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
                aria-pressed={showCode}
                aria-label={showCode ? "Hide access code" : "Show access code"}
                onClick={() => setShowCode((v) => !v)}
              >
                {showCode ? "Hide" : "Show"}
              </button>
            </div>
            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-5 w-full rounded-lg bg-cyan-600 px-4 py-3 text-base font-medium text-white transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? "Unlocking..." : "Unlock"}
            </button>
          </form>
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
