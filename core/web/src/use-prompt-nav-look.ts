import { useEffect, useState } from "react";
import { local } from "./safe-storage";

const WIDTH = "pithagoras.promptNavWidth";
const ONE = "pithagoras.promptNavOne";
const CHANGED = "pithagoras:prompt-nav-look";
export const NAV_WIDTH = { min: 120, max: 320, step: 10, start: 180 };

/**
 * What was set in this page, or heard from another tab. It counts before storage, which can refuse a change
 * (and a removal) and keep answering with the old value.
 */
const here: { width?: number; one?: boolean } = {};

/** A width as stored: a number within the slider's ends, or none. */
const widthOf = (stored: string | null): number | undefined => {
  const n = Number(stored);
  return stored !== null && Number.isFinite(n) && n >= NAV_WIDTH.min && n <= NAV_WIDTH.max ? n : undefined;
};

/** How wide the list of your messages opens beside the strip (PromptNav), in px. */
export const promptNavWidth = (): number => here.width ?? widthOf(local.get(WIDTH)) ?? NAV_WIDTH.start;
/** Whether pointing at a mark of the strip shows only that message, rather than the list of all of them. */
export const promptNavOne = (): boolean => here.one ?? local.get(ONE) === "1";

export function setPromptNavWidth(n: number): void {
  here.width = Math.min(NAV_WIDTH.max, Math.max(NAV_WIDTH.min, n));
  local.set(WIDTH, String(here.width));
  window.dispatchEvent(new Event(CHANGED));
}

export function setPromptNavOne(on: boolean): void {
  here.one = on;
  local.set(ONE, on ? "1" : "0");
  window.dispatchEvent(new Event(CHANGED));
}

/** A change of storage, made in another tab: what was set there holds here too. */
export function heardPromptNavLook(key: string | null, value: string | null): void {
  if (key === WIDTH || key === null) here.width = widthOf(value);
  if (key === ONE || key === null) here.one = value === null ? undefined : value === "1";
  if (key === WIDTH || key === ONE || key === null) window.dispatchEvent(new Event(CHANGED));
}

// Heard for as long as the page is open, with Settings shut too: the chat behind it reads these.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => heardPromptNavLook((e as StorageEvent).key, (e as StorageEvent).newValue));
}

/**
 * How the strip of your messages (PromptNav) opens where there is a mouse or a pen: how wide its list is, and
 * whether pointing at a mark shows only that message or the list of all of them. Kept in this browser.
 */
export function usePromptNavLook(): { width: number; one: boolean; setWidth: (n: number) => void; setOne: (on: boolean) => void } {
  const [width, setW] = useState(promptNavWidth);
  const [one, setO] = useState(promptNavOne);
  useEffect(() => {
    const heard = () => {
      setW(promptNavWidth());
      setO(promptNavOne());
    };
    window.addEventListener(CHANGED, heard);
    return () => window.removeEventListener(CHANGED, heard);
  }, []);
  return { width, one, setWidth: setPromptNavWidth, setOne: setPromptNavOne };
}
