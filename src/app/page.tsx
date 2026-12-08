import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";

export default function Home() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
          {/* Static Oneko frame — matches Board boot cue before AppShell hydrates. */}
          <div
            aria-hidden
            className="h-8 w-8"
            style={{
              imageRendering: "pixelated",
              backgroundImage: "url(/oneko.gif)",
              backgroundRepeat: "no-repeat",
              backgroundPosition: "-96px 0px",
            }}
          />
          <p>Loading board…</p>
        </div>
      }
    >
      <AppShell />
    </Suspense>
  );
}
