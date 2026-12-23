import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LuReply, LuX } from "react-icons/lu";
import { t } from "../i18n";
import type { Quote } from "../quotes";
import { isEnter, isEscape } from "../shortcuts";

/** Whose words a passage is, over it. */
const whose = (from: Quote["from"]) => (from === "agent" ? t("From the agent's message") : t("From your message"));

/** Without its blanks: a selection has line breaks between blocks, the text on the page has none. */
const squeezed = (text: string) => text.replace(/\s+/g, "");

/** Where `text` starts in what `row` says. */
function findWords(row: HTMLElement, text: string): Element | null {
  const wanted = squeezed(text);
  const nodes: { from: number; node: Node }[] = [];
  let all = "";
  for (const words of row.querySelectorAll("[data-words]")) {
    const walk = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      nodes.push({ from: all.length, node });
      all += squeezed(node.textContent!);
    }
  }
  const at = wanted ? all.indexOf(wanted) : -1;
  return at < 0 ? null : (nodes.filter(({ from }) => from <= at).at(-1)?.node.parentElement ?? null);
}

/** The passage where it was picked, brought into view; false when its entry is not drawn. */
function showEntry({ ref, text }: Quote): boolean {
  const row = [...document.querySelectorAll<HTMLElement>("[data-transcript] [data-key]")].find((el) => el.dataset.key === ref);
  const view = row?.closest("[data-transcript]");
  if (!row || !view) return false;
  const place = findWords(row, text) ?? row;
  // At once, not smoothly: the chat reads the steps of a smooth scroll as the person's own (see use-follow-bottom.ts).
  place.scrollIntoView({ block: place.getBoundingClientRect().height > view.clientHeight ? "start" : "center" });
  return true;
}

/** A passage: whose it is and its first lines. Pressed, it shows where it is from, or all of it where that is not drawn. */
function Passage({ quote, id }: { quote: Quote; id?: string }) {
  const [whole, setWhole] = useState(false);
  return (
    <button
      type="button"
      title={t("Show where this is from")}
      aria-expanded={whole || undefined}
      onClick={() => setWhole(!showEntry(quote) && !whole)}
      className="block w-full min-w-0 text-left text-xs text-fg-muted transition hover:text-fg"
    >
      <span className="block text-[11px] text-fg-subtle">{whose(quote.from)}</span>
      <span id={id} className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${whole ? "block max-h-60 overflow-y-auto" : "line-clamp-3"}`}>{quote.text}</span>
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
function ReplyBox({ about, value, onChange, onEnter, onEscape }: { /** The id of the passage it answers. */ about: string; value: string; onChange: (value: string) => void; onEnter: () => void; onEscape?: () => void }) {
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
      aria-describedby={about}
      placeholder={t("Reply to this passage…")}
      className="mt-1.5 block w-full resize-none rounded-md bg-surface px-2 py-1 text-sm text-fg outline-none ring-1 ring-inset ring-line focus:ring-accent/60"
    />
  );
}

type QuoteEditorProps = {
  quotes: readonly Quote[];
  onChange: (quotes: readonly Quote[]) => void;
  onEnter: () => void;
  onEscape?: () => void;
  /** The last one was left out by keyboard: the cursor needs somewhere to go. */
  onEmptied: () => void;
};

/** The passages a message will answer, each with a box for what is said to it and a way to leave it out. */
export function QuoteEditor({ quotes, onChange, onEnter, onEscape, onEmptied }: QuoteEditorProps) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const leaveOut = (i: number, byKeyboard: boolean) => {
    onChange(quotes.filter((_, j) => j !== i));
    // The button pressed is gone with its passage. Not after a tap, which would open a phone's keyboard.
    if (!byKeyboard) return;
    if (quotes.length === 1) onEmptied();
    else requestAnimationFrame(() => list.current?.querySelectorAll("textarea")[Math.min(i, quotes.length - 2)]?.focus());
  };
  if (!quotes.length) return null;
  return (
    // Of the height a phone's keyboard leaves, so that the message box and Send stay above it.
    <div ref={list} className="mb-1.5 max-h-[calc((100dvh-var(--keyboard,0px))*0.3)] space-y-1.5 overflow-y-auto p-0.5">
      {quotes.map((quote, i) => (
        <div key={`${i}:${quote.ref}`} data-quote="" className={CARD}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Passage quote={quote} id={`${id}-${i}`} />
            </div>
            <button
              type="button"
              aria-label={t("Remove this passage")}
              title={t("Remove this passage")}
              onClick={(e) => leaveOut(i, e.detail === 0)}
              className="shrink-0 rounded p-1 text-fg-faint transition hover:text-danger"
            >
              <LuX aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
          <ReplyBox about={`${id}-${i}`} value={quote.reply} onChange={(reply) => onChange(quotes.map((q, j) => (j === i ? { ...q, reply } : q)))} onEnter={onEnter} onEscape={onEscape} />
        </div>
      ))}
    </div>
  );
}

type Picked = { text: string; ref: string; x: number; y: number };

/**
 * What is selected, when all of it is what one entry of the conversation says: not what the portal shows around the words,
 * nor a passage quoted in them, which are somebody else's. Three clicks on the last paragraph select it up to the start of
 * the next entry, with nothing of that one in it: it is still a selection in the first.
 */
function picked(): Picked | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const within = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest("[data-transcript] [data-words]") ?? null;
  const words = within(range.startContainer);
  const row = words?.closest<HTMLElement>("[data-key]");
  const text = selection.toString().trim();
  if (!words || !row || !text) return null;
  if (within(range.endContainer) !== words) {
    const inside = range.cloneRange();
    inside.setEnd(words, words.childNodes.length);
    // What cannot be selected, such as how long the answer took, is in the range but not in the selection.
    if (!squeezed(inside.toString()).endsWith(squeezed(text))) return null;
  }
  const view = row.closest("[data-transcript]")!.getBoundingClientRect();
  // Beside the last line of it that is in view: with none, there is nothing to stand beside.
  const end = [...range.getClientRects()].filter((r) => r.width > 0 && r.bottom > view.top && r.top < view.bottom).at(-1);
  return end ? { text, ref: row.dataset.key!, x: end.right, y: Math.min(end.bottom, view.bottom) } : null;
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
