import { Suspense } from "react";
import { isGoogleSignInConfigured } from "@/lib/google-signin";
import { getGateConfig } from "@/lib/security-gate";
import { UnlockForm } from "./UnlockForm";

export default function UnlockPage() {
  const codeUnlock = getGateConfig() != null;
  const googleSignIn = isGoogleSignInConfigured();

  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-slate-950 text-slate-300">
          Loading…
        </div>
      }
    >
      <UnlockForm codeUnlock={codeUnlock} googleSignIn={googleSignIn} />
    </Suspense>
  );
}
