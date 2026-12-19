import { useEffect, useState } from "react";
import { local } from "./safe-storage";

const KEY = "pithagoras.promptNavSmall";
const CHANGED = "pithagoras:prompt-nav-small";
/**
 * What was switched in this page, or heard from another tab. It counts before storage, which can refuse a change
 * (and a removal) and keep answering with the old value.
 */
let switched: boolean | undefined;

/**
 * Whether the strip of your messages (PromptNav) is shown on a narrow screen too. Below the `md` width it sits
 * over the messages, so it is off there until turned on in Settings; kept in this browser.
 */
export const promptNavSmall = (): boolean => switched ?? local.get(KEY) === "1";

export function setPromptNavSmall(on: boolean): void {
  switched = on;
  local.set(KEY, on ? "1" : "0");
  window.dispatchEvent(new Event(CHANGED));
}

/** A change of storage, made in another tab: what was switched there holds here too. */
export function heardPromptNavSmall(key: string | null, value: string | null): void {
  if (key !== KEY && key !== null) return;
  switched = value === null ? undefined : value === "1";
  window.dispatchEvent(new Event(CHANGED));
}

// Heard for as long as the page is open, with Settings shut too: the chat behind it reads the switch.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => heardPromptNavSmall((e as StorageEvent).key, (e as StorageEvent).newValue));
}

/** The switch, and a change of it, for every user of it at once (the chat is open while Settings is). */
export function usePromptNavSmall(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(promptNavSmall);
  useEffect(() => {
    const heard = () => setOn(promptNavSmall());
    window.addEventListener(CHANGED, heard);
    return () => window.removeEventListener(CHANGED, heard);
  }, []);
  return [on, setPromptNavSmall];
}
