import { Suspense } from "react";
import { isGoogleSignInConfigured } from "@/lib/google-signin";
import { UnlockForm } from "./UnlockForm";

export default function UnlockPage() {
  const googleSignIn = isGoogleSignInConfigured();

  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-slate-950 text-slate-300">
          Loading…
        </div>
      }
    >
      <UnlockForm googleSignIn={googleSignIn} />
    </Suspense>
  );
}
