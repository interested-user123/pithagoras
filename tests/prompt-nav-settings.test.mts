import { test } from "node:test";
import assert from "node:assert/strict";

// The settings of the strip of your messages (PromptNav), where storage keeps the old values and refuses to
// change or remove them: what is set in the page, or heard from another tab, counts there.

test("the strip's settings count in this page where storage keeps the old values and refuses every change", async () => {
  const stored: Record<string, string> = { "pithagoras.promptNavSmall": "1", "pithagoras.promptNavWidth": "300", "pithagoras.promptNavOne": "1" };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => stored[k] ?? null,
      setItem: () => { throw new Error("blocked"); },
      removeItem: () => { throw new Error("blocked"); },
    },
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  const small = await import("../core/web/src/use-prompt-nav-small");
  const look = await import("../core/web/src/use-prompt-nav-look");

  assert.equal(small.promptNavSmall(), true);
  assert.equal(look.promptNavWidth(), 300);
  assert.equal(look.promptNavOne(), true);

  small.setPromptNavSmall(false);
  look.setPromptNavWidth(200);
  look.setPromptNavOne(false);
  assert.equal(small.promptNavSmall(), false);
  assert.equal(look.promptNavWidth(), 200);
  assert.equal(look.promptNavOne(), false);

  // A width outside the slider's ends is kept within them.
  look.setPromptNavWidth(5000);
  assert.equal(look.promptNavWidth(), 320);

  // Changed in another tab, with no hook mounted: heard by the page itself.
  const storage = (key: string, newValue: string | null) => window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
  storage("pithagoras.promptNavSmall", "1");
  storage("pithagoras.promptNavWidth", "140");
  storage("pithagoras.promptNavOne", "1");
  assert.equal(small.promptNavSmall(), true);
  assert.equal(look.promptNavWidth(), 140);
  assert.equal(look.promptNavOne(), true);
  // Another key changes none of them.
  storage("another.key", "0");
  assert.equal(small.promptNavSmall(), true);
  assert.equal(look.promptNavOne(), true);
});
