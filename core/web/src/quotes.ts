import { session, type SafeStorage } from "./safe-storage";

/**
 * Passages of the conversation a message answers, each with what the person says to it alone.
 *
 * They go in front of the message as `<quote>` blocks, each followed by a `<reply>` where the person wrote one, so the
 * agent reads which words are about what. A person sees cards instead: over the message box until the message is sent,
 * and in the bubble afterwards.
 */
export interface Quote {
  /** Whose words they are: the agent's, or the person's own. */
  from: "agent" | "person";
  /** The entry of the conversation they were picked from (Item's id), to go back to. */
  ref: string;
  text: string;
  reply: string;
}

const FROM: Record<Quote["from"], string> = { agent: "your message", person: "my message" };

// A tag of ours inside the words would end the block early: its bracket is written as an entity, and read back. One that
// was written as an entity already gets one "amp;" more, so that it is read back as it was.
const shut = (text: string) => text.replace(/&(?=(?:amp;)*lt;\/?(?:quote|reply)\b)/g, "&amp;").replace(/<(?=\/?(?:quote|reply)\b)/g, "&lt;");
const open = (text: string) => text.replace(/&lt;(?=\/?(?:quote|reply)\b)/g, "<").replace(/&amp;(?=(?:amp;)*lt;\/?(?:quote|reply)\b)/g, "&");

const LEADING = new RegExp(`^<quote from="(${FROM.agent}|${FROM.person})" ref="([^"<>]*)">\\n([\\s\\S]*?)\\n</quote>(?:\\n<reply>\\n([\\s\\S]*?)\\n</reply>)?(?:\\n|$)`);
const REPLY = /^<reply>\n[\s\S]*?\n<\/reply>(?:\n|$)/;

/** Whether `text`, right after `quotes`, starts as a block of ours: as one, or with its bracket written as an entity. */
const looksOurs = (quotes: readonly Quote[], text: string): boolean => {
  const bare = text.replace(/^&(?:amp;)*lt;/, "<");
  const last = quotes.at(-1);
  return LEADING.test(bare) || (!!last && !last.reply.trim() && REPLY.test(bare));
};

/**
 * `message` with the passages it answers in front of it, as it is sent. A message that itself starts with a block, typed
 * by hand or by somebody else on a channel, has its bracket written as an entity, so that it stays the words it was.
 */
export function withQuotes(quotes: readonly Quote[], message: string): string {
  const blocks = quotes.map(({ from, ref, text, reply }) => {
    const quote = `<quote from="${FROM[from]}" ref="${ref.replace(/["<>]/g, "")}">\n${shut(text)}\n</quote>`;
    return reply.trim() ? `${quote}\n<reply>\n${shut(reply.trim())}\n</reply>` : quote;
  });
  const words = looksOurs(quotes, message) ? message.replace(/^[<&]/, (c) => (c === "<" ? "&lt;" : "&amp;")) : message;
  return [...blocks, words].filter(Boolean).join("\n");
}

/** The passages in front of a sent message, and the message without them: `withQuotes` taken apart. */
export function splitQuotes(message: string): { quotes: Quote[]; text: string } {
  const quotes: Quote[] = [];
  let text = message;
  for (let m = LEADING.exec(text); m; m = LEADING.exec(text)) {
    quotes.push({ from: m[1] === FROM.agent ? "agent" : "person", ref: m[2], text: open(m[3]), reply: open(m[4] ?? "") });
    text = text.slice(m[0].length);
  }
  if (looksOurs(quotes, text)) text = text.replace(/^&(?:lt|amp);/, (c) => (c === "&lt;" ? "<" : "&"));
  return { quotes, text };
}

/** A sent message as text to copy: each passage as a markdown quote, then what was said to it. */
export function plainQuotes(message: string): string {
  const { quotes, text } = splitQuotes(message);
  if (!quotes.length) return text;
  return [...quotes.flatMap((q) => [q.text.replace(/^/gm, "> "), q.reply]), text].filter(Boolean).join("\n\n");
}

/** Whether there is something to send: a passage with nothing said to it is no message. */
export const saysSomething = (quotes: readonly Quote[]): boolean => quotes.some((q) => q.reply.trim() !== "");

const PREFIX = "pithagoras.quotes.";

const isQuote = (q: any): q is Quote =>
  (q?.from === "agent" || q?.from === "person") && typeof q.ref === "string" && typeof q.text === "string" && typeof q.reply === "string";

/** The passages picked in each chat and not yet sent, kept as what is typed in its box is (see drafts.ts). */
export function createQuotes(store: SafeStorage = session) {
  const memory = new Map<string, readonly Quote[]>();
  return {
    get(id: string): readonly Quote[] {
      const kept = memory.get(id);
      if (kept) return kept;
      let stored: unknown;
      try {
        stored = JSON.parse(store.get(PREFIX + id) ?? "[]");
      } catch {
        // Not ours, or cut short: nothing picked.
      }
      const quotes = Array.isArray(stored) ? stored.filter(isQuote) : [];
      memory.set(id, quotes);
      return quotes;
    },
    set(id: string, quotes: readonly Quote[]): void {
      memory.set(id, quotes);
      if (quotes.length) store.set(PREFIX + id, JSON.stringify(quotes));
      else store.remove(PREFIX + id);
    },
  };
}

export const quoteDrafts = createQuotes();
