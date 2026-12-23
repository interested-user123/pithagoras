import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LuReply, LuX } from "react-icons/lu";
import { t } from "../i18n";
import type { Quote } from "../quotes";
import { isEnter, isEscape } from "../shortcuts";

/** Whose words a passage is, over it. */
const whose = (from: Quote["from"]) => (from === "agent" ? t("From the agent's message") : t("From your message"));

/** The entry of the conversation a passage was picked from, brought into view; false when it is not drawn. */
function showEntry(ref: string): boolean {
  const row = [...document.querySelectorAll<HTMLElement>("[data-transcript] [data-key]")].find((el) => el.dataset.key === ref);
  // At once, not smoothly: the chat reads the steps of a smooth scroll as the person's own (see use-follow-bottom.ts).
  row?.scrollIntoView({ block: "center" });
  return !!row;
}

/** A passage: whose it is and its first lines. Pressed, it shows where it is from, or all of it where that is not drawn. */
function Passage({ quote }: { quote: Quote }) {
  const [whole, setWhole] = useState(false);
  return (
    <button
      type="button"
      title={t("Show where this is from")}
      onClick={() => setWhole(!showEntry(quote.ref) && !whole)}
      className="block w-full min-w-0 text-left text-xs text-fg-muted transition hover:text-fg"
    >
      <span className="block text-[11px] text-fg-subtle">{whose(quote.from)}</span>
      <span className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${whole ? "block max-h-60 overflow-y-auto" : "line-clamp-3"}`}>{quote.text}</span>
      {whole && <span className="mt-0.5 block text-[11px] text-fg-subtle">{t("It is not on the page: further up, or no longer in the conversation.")}</span>}
    </button>
  );
}

const CARD = "rounded-lg border-l-2 border-accent/60 bg-fg/5 px-2.5 py-1.5";

/** The passage a sent message answers, in its bubble. */
export function QuoteCard({ quote }: { quote: Quote }) {
  return (
    <div data-quote="" className={CARD}>
      <Passage quote={quote} />
    </div>
  );
}

/** What is said to one passage: a box that grows with its text. Enter sends, as in the message box. */
function ReplyBox({ value, onChange, onEnter, onEscape }: { value: string; onChange: (value: string) => void; onEnter: () => void; onEscape?: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);
  return (
    <textarea
      ref={box}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (isEscape(e)) onEscape?.();
        if (isEnter(e) && !e.shiftKey) {
          e.preventDefault();
          onEnter();
        }
      }}
      aria-label={t("Reply to this passage")}
      placeholder={t("Reply to this passage…")}
      className="mt-1.5 block w-full resize-none rounded-md bg-surface px-2 py-1 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-accent/60"
    />
  );
}

/** The passages a message will answer, each with a box for what is said to it and a way to leave it out. */
export function QuoteEditor({ quotes, onChange, onEnter, onEscape }: { quotes: readonly Quote[]; onChange: (quotes: readonly Quote[]) => void; onEnter: () => void; onEscape?: () => void }) {
  if (!quotes.length) return null;
  return (
    <div className="mb-1.5 max-h-[40vh] space-y-1.5 overflow-y-auto p-0.5">
      {quotes.map((quote, i) => (
        <div key={`${i}:${quote.ref}`} data-quote="" className={CARD}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Passage quote={quote} />
            </div>
            <button
              type="button"
              aria-label={t("Remove this passage")}
              title={t("Remove this passage")}
              onClick={() => onChange(quotes.filter((_, j) => j !== i))}
              className="shrink-0 rounded p-1 text-fg-faint transition hover:text-danger"
            >
              <LuX aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
          <ReplyBox value={quote.reply} onChange={(reply) => onChange(quotes.map((q, j) => (j === i ? { ...q, reply } : q)))} onEnter={onEnter} onEscape={onEscape} />
        </div>
      ))}
    </div>
  );
}

type Picked = { text: string; ref: string; x: number; y: number };

/** What an entry's row has after its words, such as how long the answer took: not part of what was said. */
function afterWords(row: Element, words: Element): string {
  const rest = document.createRange();
  rest.setStartAfter(words);
  rest.setEnd(row, row.childNodes.length);
  return rest.toString().trim();
}

/**
 * The entry a selection is in, and its words. Three clicks on an entry's last paragraph select it up to the start of the
 * next entry, with nothing of that one in it: it is still a selection in the first.
 */
function selectedIn(selection: Selection, range: Range): { row: HTMLElement; text: string } | null {
  const within = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-transcript] [data-key]") ?? null;
  const text = selection.toString().trim();
  const row = within(range.commonAncestorContainer);
  if (row) return { row, text };
  const first = within(range.startContainer);
  if (!first) return null;
  const beyond = range.cloneRange();
  beyond.setStartAfter(first);
  if (beyond.toString().trim()) return null;
  const words = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)!.closest(".md");
  const rest = words && first.contains(words) ? afterWords(first, words) : "";
  return { row: first, text: rest && text.endsWith(rest) ? text.slice(0, -rest.length).trim() : text };
}

/** What is selected, when all of it is in one entry of the conversation and none of it in a box that is typed in. */
function picked(): Picked | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const found = selectedIn(selection, range);
  if (!found?.text) return null;
  const { row, text } = found;
  // A box in the conversation, where a message is edited: what is selected in it is being written.
  if (row.contains(document.activeElement) && document.activeElement!.matches("textarea, input")) return null;
  const rects = [...range.getClientRects()].filter((r) => r.width > 0);
  const end = rects.at(-1) ?? range.getBoundingClientRect();
  const view = row.closest("[data-transcript]")!.getBoundingClientRect();
  // Scrolled out of view, there is nothing to stand beside.
  if (end.bottom < view.top || end.top > view.bottom) return null;
  return { text, ref: row.dataset.key!, x: end.right, y: end.bottom };
}

/** Beside a selection in the conversation: puts it over the message box, to be answered. `from` says whose an entry is; one that is nobody's words has no button. */
export function ReplyToSelection({ from, onPick }: { from: (ref: string) => Quote["from"] | null; onPick: (quote: Quote) => void }) {
  const [at, setAt] = useState<Picked | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Once it rests: while it is dragged, each letter is another selection.
    const look = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setAt(picked()), 150);
    };
    document.addEventListener("selectionchange", look);
    window.addEventListener("scroll", look, true);
    window.addEventListener("resize", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", look);
      window.removeEventListener("scroll", look, true);
      window.removeEventListener("resize", look);
    };
  }, []);
  const who = at && from(at.ref);
  if (!at || !who) return null;
  // Under a finger's selection handles, which hang below its end.
  const below = matchMedia("(pointer: coarse)").matches ? 40 : 8;
  return createPortal(
    <button
      type="button"
      // The selection stays until the click has read it.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        setAt(null);
        window.getSelection()?.removeAllRanges();
        onPick({ from: who, ref: at.ref, text: at.text, reply: "" });
      }}
      style={{ left: Math.max(8, Math.min(at.x - 40, window.innerWidth - 120)), top: Math.max(8, Math.min(at.y + below, window.innerHeight - 44)) }}
      className="float-in fixed z-30 flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-fg-muted shadow-pop transition hover:text-fg"
    >
      <LuReply aria-hidden className="h-3.5 w-3.5 text-accent" />
      {t("Reply")}
    </button>,
    document.body,
  );
}
