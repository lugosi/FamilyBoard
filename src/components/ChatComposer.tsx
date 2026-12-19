"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

export type ChatComposerHandle = {
  focus: (opts?: { force?: boolean }) => void;
  blur: () => void;
  clear: () => void;
  setValue: (value: string) => void;
  getValue: () => string;
};

type ChatComposerProps = {
  busy: string | null;
  pendingCount: number;
  /** Mirror of the draft for non-chat surfaces (e.g. monitors "use current prompt"). */
  draftRef: MutableRefObject<string>;
  onAttachClick: () => void;
  onSend: () => void;
  onStop: () => void;
  /** When false, skip auto-focus on coarse pointers (phones). */
  allowAutoFocus?: boolean;
  isOverlay?: boolean;
};

/**
 * Owns chat textarea state so keystrokes do not re-render WikiLlm's chat history,
 * markdown, monitors, or wiki panes.
 */
export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(
  function ChatComposer(
    {
      busy,
      pendingCount,
      draftRef,
      onAttachClick,
      onSend,
      onStop,
      allowAutoFocus = true,
      isOverlay = false,
    },
    ref,
  ) {
    const [input, setInput] = useState(() => draftRef.current);
    const promptRef = useRef<HTMLTextAreaElement | null>(null);
    const inputRef = useRef(input);
    inputRef.current = input;

    const resize = useCallback(() => {
      const el = promptRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }, []);

    const setDraft = useCallback(
      (value: string) => {
        draftRef.current = value;
        setInput(value);
        requestAnimationFrame(resize);
      },
      [draftRef, resize],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: (opts) => {
          if (
            !opts?.force &&
            typeof window !== "undefined" &&
            window.matchMedia("(pointer: coarse)").matches
          ) {
            return;
          }
          requestAnimationFrame(() => promptRef.current?.focus());
        },
        blur: () => promptRef.current?.blur(),
        clear: () => setDraft(""),
        setValue: (value) => setDraft(value),
        getValue: () => inputRef.current,
      }),
      [setDraft],
    );

    useEffect(() => {
      if (!allowAutoFocus || busy === "chat") return;
      if (
        typeof window !== "undefined" &&
        window.matchMedia("(pointer: coarse)").matches
      ) {
        return;
      }
      requestAnimationFrame(() => promptRef.current?.focus());
    }, [allowAutoFocus, busy]);

    return (
      <form
        className={`flex shrink-0 items-end gap-1.5 border-t border-slate-800 bg-slate-950/95 px-2 py-2 sm:gap-2.5 sm:px-4 sm:py-3 ${
          isOverlay ? "pb-safe" : ""
        }`}
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
      >
        <button
          type="button"
          className="mb-0.5 rounded-full p-2.5 text-slate-400 hover:bg-slate-900 hover:text-slate-200 disabled:opacity-50"
          disabled={Boolean(busy) || pendingCount >= 3}
          onClick={onAttachClick}
          aria-label="Attach a file"
          title={busy === "attach" ? "Uploading…" : "Attach"}
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="M21.4 11.6l-8.5 8.5a5 5 0 0 1-7.1-7.1l9.2-9.2a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a1.4 1.4 0 1 1-2-2l8.1-8.1" />
          </svg>
        </button>
        <textarea
          ref={promptRef}
          rows={1}
          className="max-h-36 min-h-[2.5rem] min-w-0 flex-1 resize-none rounded-2xl border border-slate-600 bg-slate-900 px-3.5 py-2.5 text-base leading-snug text-white outline-none placeholder:text-slate-500 focus:border-sky-500/60 sm:min-h-[2.75rem]"
          placeholder={
            busy === "chat"
              ? "Add to this reply…"
              : pendingCount
                ? "What should I do with it?"
                : "Message FamilyBoard"
          }
          value={input}
          onChange={(e) => {
            const next = e.target.value;
            draftRef.current = next;
            setInput(next);
            const el = e.currentTarget;
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && busy === "chat") {
              e.preventDefault();
              onStop();
              return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (busy && busy !== "chat") return;
              onSend();
            }
          }}
          aria-label="Ask the family assistant"
        />
        {busy === "chat" ? (
          <button
            type="button"
            className="mb-0.5 rounded-full border border-amber-600/70 bg-amber-950/40 px-3.5 py-2.5 text-[15px] font-semibold text-amber-50 hover:border-amber-500 hover:bg-amber-950/70"
            onClick={onStop}
            aria-label="Stop generating"
          >
            Stop
          </button>
        ) : null}
        <button
          type="submit"
          className="mb-0.5 rounded-full bg-sky-500 px-4 py-2.5 text-[15px] font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
          disabled={
            (!input.trim() && pendingCount < 1) ||
            (Boolean(busy) && busy !== "chat")
          }
        >
          {busy === "chat" ? "Add" : "Send"}
        </button>
      </form>
    );
  },
);
