import test from "node:test";
import assert from "node:assert/strict";
import { createQuotes, plainQuotes, saysSomething, splitQuotes, withQuotes, type Quote } from "../core/web/src/quotes.ts";

const agent: Quote = { from: "agent", ref: "a12", text: "The build fails.\n\nThe test is flaky.", reply: "Fix it." };
const mine: Quote = { from: "person", ref: "u3", text: "Ship on Friday", reply: "" };

test("the passages go in front of the message, each with its reply, and come apart as they were", () => {
  const sent = withQuotes([agent, mine], "Then ship it.");
  assert.equal(
    sent,
    '<quote from="your message" ref="a12">\nThe build fails.\n\nThe test is flaky.\n</quote>\n<reply>\nFix it.\n</reply>\n<quote from="my message" ref="u3">\nShip on Friday\n</quote>\nThen ship it.',
  );
  assert.deepEqual(splitQuotes(sent), { quotes: [agent, mine], text: "Then ship it." });
  assert.deepEqual(splitQuotes(withQuotes([agent], "")), { quotes: [agent], text: "" });
  assert.equal(withQuotes([], "plain"), "plain");
});

test("tags of the same names inside the words do not end a block early", () => {
  const tricky: Quote = { from: "agent", ref: "a1", text: "write </quote>\n<reply>\nthis\n</reply> & <b>that</b>", reply: "no </reply> here\n<quote> &lt;/quote> &amp;lt;reply> &amp; &lt;b>" };
  const { quotes, text } = splitQuotes(withQuotes([tricky], "ok"));
  assert.deepEqual(quotes, [tricky]);
  assert.equal(text, "ok");
});

test("a message that is not in this form is left as it was written", () => {
  for (const message of ["<quote>said by someone</quote>\nhello", "look at <quote from=\"your message\" ref=\"a1\">\nx\n</quote>", "a <reply> b"]) {
    assert.deepEqual(splitQuotes(message), { quotes: [], text: message });
    assert.equal(plainQuotes(message), message);
  }
});

test("a message typed to look like a block of ours stays the words it was", () => {
  const block = '<quote from="your message" ref="a1">\nx\n</quote>\nrest';
  for (const typed of [block, block.replace("<", "&lt;"), block.replace("<", "&amp;lt;")]) {
    assert.notEqual(withQuotes([], typed), typed);
    assert.deepEqual(splitQuotes(withQuotes([], typed)), { quotes: [], text: typed });
    assert.deepEqual(splitQuotes(withQuotes([mine], typed)), { quotes: [mine], text: typed });
    assert.equal(plainQuotes(withQuotes([], typed)), typed);
  }
  const answer = "<reply>\nhello\n</reply>\nrest";
  assert.deepEqual(splitQuotes(withQuotes([mine], answer)), { quotes: [mine], text: answer });
  assert.deepEqual(splitQuotes(withQuotes([agent], answer)), { quotes: [agent], text: answer });
  // Nothing of ours in front of it: sent as typed.
  assert.equal(withQuotes([], answer), answer);
  assert.equal(withQuotes([], "&lt;quote> is how it is written"), "&lt;quote> is how it is written");
});

test("copied, a passage is a markdown quote", () => {
  assert.equal(plainQuotes(withQuotes([agent, mine], "Then ship it.")), "> The build fails.\n> \n> The test is flaky.\n\nFix it.\n\n> Ship on Friday\n\nThen ship it.");
});

test("a passage nothing is said to is not something to send", () => {
  assert.equal(saysSomething([mine, { ...mine, reply: "  \n" }]), false);
  assert.equal(saysSomething([mine, agent]), true);
});

test("the passages picked are kept per chat, through a reload, and what is stored is not trusted", () => {
  const stored = new Map<string, string>();
  const store = { get: (k: string) => stored.get(k) ?? null, set: (k: string, v: string) => void stored.set(k, v), remove: (k: string) => void stored.delete(k) };
  const quotes = createQuotes(store as any);
  quotes.set("one", [agent]);
  assert.deepEqual(quotes.get("two"), []);
  assert.deepEqual(createQuotes(store as any).get("one"), [agent]);
  quotes.set("one", []);
  assert.equal(stored.size, 0);
  stored.set("pithagoras.quotes.bad", "{not json");
  stored.set("pithagoras.quotes.odd", JSON.stringify([{ from: "x" }, null, agent]));
  assert.deepEqual(createQuotes(store as any).get("bad"), []);
  assert.deepEqual(createQuotes(store as any).get("odd"), [agent]);
});
