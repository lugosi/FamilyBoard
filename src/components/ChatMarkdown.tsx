"use client";

import { Children, isValidElement, useMemo, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChatChart } from "@/components/ChatChart";
import { parseChatChart } from "@/lib/chat-chart";

const linkClass = "text-sky-300 underline underline-offset-2 hover:text-sky-200";

function codeText(children: ReactNode): string {
  return Children.toArray(children)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : ""))
    .join("")
    .replace(/\n$/, "");
}

const components: Components = {
  p: ({ children }) => (
    <p className="my-3 first:mt-0 last:mb-0 leading-[inherit] text-slate-50">{children}</p>
  ),
  h1: ({ children }) => (
    <h2 className="mb-3 mt-6 text-[1.35em] font-semibold tracking-tight text-white first:mt-0">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h3 className="mb-2.5 mt-5 text-[1.2em] font-semibold tracking-tight text-slate-50 first:mt-0">
      {children}
    </h3>
  ),
  h3: ({ children }) => (
    <h4 className="mb-2 mt-4 text-[1.08em] font-semibold text-slate-100 first:mt-0">{children}</h4>
  ),
  h4: ({ children }) => (
    <h5 className="mb-1.5 mt-3 text-[0.95em] font-semibold uppercase tracking-wide text-slate-300 first:mt-0">
      {children}
    </h5>
  ),
  strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
  em: ({ children }) => <em className="italic text-slate-100">{children}</em>,
  del: ({ children }) => <del className="text-slate-500">{children}</del>,
  ul: ({ className, children }) => (
    <ul
      className={`my-3 space-y-2 ${
        className?.includes("contains-task-list")
          ? "list-none pl-0.5"
          : "list-disc pl-5 marker:text-slate-400"
      }`}
    >
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 list-decimal space-y-2 pl-5 marker:text-slate-400">{children}</ol>
  ),
  li: ({ children }) => <li className="pl-0.5 leading-[inherit] text-slate-50">{children}</li>,
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-slate-600 pl-3.5 text-slate-300">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-slate-700" />,
  code: ({ className, children }) =>
    className ? (
      <code className={`${className} font-mono text-[0.9em]`}>{children}</code>
    ) : (
      <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[0.9em] text-slate-100">
        {children}
      </code>
    ),
  pre: ({ children }) => {
    const only = Children.toArray(children)[0];
    if (isValidElement<{ className?: string; children?: ReactNode }>(only)) {
      const className = only.props.className ?? "";
      const lang = /language-([\w-]+)/.exec(className)?.[1]?.toLowerCase();
      if (lang === "chart") {
        const spec = parseChatChart(codeText(only.props.children));
        if (spec) return <ChatChart spec={spec} />;
      }
    }
    return (
      <pre className="board-scrollbar my-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900 p-3.5 text-[0.9em] leading-relaxed">
        {children}
      </pre>
    );
  },
  table: ({ children }) => (
    <div className="board-scrollbar my-3 overflow-x-auto rounded-lg border border-slate-700/80 bg-slate-900/40">
      <table className="w-full min-w-[16rem] border-collapse text-left text-[0.95em] tabular-nums">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-slate-800/80">{children}</thead>,
  th: ({ children }) => (
    <th className="border-b border-slate-600 px-3 py-2.5 font-semibold text-slate-100">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-b border-slate-800 px-3 py-2.5 align-top text-slate-50">{children}</td>
  ),
  tr: ({ children }) => <tr className="even:bg-slate-950/30">{children}</tr>,
  input: ({ checked }) => (
    <input type="checkbox" checked={Boolean(checked)} readOnly disabled className="mr-1.5 align-middle" />
  ),
};

/**
 * GitHub-flavored Markdown with no raw HTML. `onRelativeLink` receives links
 * without a scheme (e.g. wiki cross-links like `../people/maya.md`).
 * Fenced ` ```chart ` JSON blocks render as inline SVG charts.
 * When `onToggleChecklist` is set (wiki view), GFM task-list boxes are tappable.
 */
export function ChatMarkdown({
  children,
  onRelativeLink,
  onToggleChecklist,
  checklistBaseIndex = 0,
  /** Wiki pages read larger than chat bubbles. */
  size = "chat",
}: {
  children: string;
  onRelativeLink?: (href: string) => void;
  /** Absolute checklist index in the page body (0-based). */
  onToggleChecklist?: (index: number, nextChecked: boolean) => void;
  /** Offset so preamble + section renders share one index space. */
  checklistBaseIndex?: number;
  size?: "chat" | "wiki";
}) {
  const merged = useMemo<Components>(() => {
    let localIndex = 0;
    const inputComponent: Components["input"] = onToggleChecklist
      ? ({ checked }) => {
          const absoluteIndex = checklistBaseIndex + localIndex;
          localIndex += 1;
          const isChecked = Boolean(checked);
          return (
            <button
              type="button"
              role="checkbox"
              aria-checked={isChecked}
              aria-label={isChecked ? "Mark item incomplete" : "Mark item complete"}
              className={`mr-2 inline-flex h-7 w-7 shrink-0 translate-y-0.5 items-center justify-center rounded-md border-2 align-middle transition-colors ${
                isChecked
                  ? "border-emerald-600/80 bg-emerald-600/25 text-emerald-300"
                  : "border-slate-500 bg-slate-950/70 text-transparent hover:border-emerald-400"
              }`}
              onClick={(e) => {
                e.preventDefault();
                onToggleChecklist(absoluteIndex, !isChecked);
              }}
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
              </svg>
            </button>
          );
        }
      : components.input;

    return {
      ...components,
      input: inputComponent,
      a: ({ href, children: label }) =>
        href && !/^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href) && onRelativeLink ? (
          <button
            type="button"
            className={`${linkClass} cursor-pointer`}
            onClick={() => onRelativeLink(href)}
          >
            {label}
          </button>
        ) : (
          <a href={href} target="_blank" rel="noreferrer" className={linkClass}>
            {label}
          </a>
        ),
    };
  }, [onRelativeLink, onToggleChecklist, checklistBaseIndex]);

  // Chat: Slack-like ~15px body (not wall-display xl). Wiki pages stay larger.
  const sizeClass =
    size === "wiki"
      ? "text-[1.5rem] leading-[1.75]"
      : "font-sans text-[15px] leading-[1.55] sm:text-[15.5px]";

  return (
    <div className={`break-words text-slate-50 ${sizeClass}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={merged}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
