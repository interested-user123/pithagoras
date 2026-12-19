import { useCallback, useEffect, useState } from "react";
import { local } from "./safe-storage";

const WIDTH = "pithagoras.promptNavWidth";
const ONE = "pithagoras.promptNavOne";
const CHANGED = "pithagoras:prompt-nav-look";
export const NAV_WIDTH = { min: 120, max: 320, step: 10, start: 180 };

const readWidth = () => {
  const n = Number(local.get(WIDTH));
  return Number.isFinite(n) && n >= NAV_WIDTH.min && n <= NAV_WIDTH.max ? n : NAV_WIDTH.start;
};

/**
 * How the strip of your messages (PromptNav) opens on a screen with a pointer: how wide its list is, and
 * whether pointing at a mark shows only that message (one) or the list of all of them. Kept in this browser.
 */
export function usePromptNavLook(): { width: number; one: boolean; setWidth: (n: number) => void; setOne: (on: boolean) => void } {
  const [width, setW] = useState(readWidth);
  const [one, setO] = useState(() => local.get(ONE) === "1");
  useEffect(() => {
    const heard = () => { setW(readWidth()); setO(local.get(ONE) === "1"); };
    window.addEventListener(CHANGED, heard);
    return () => window.removeEventListener(CHANGED, heard);
  }, []);
  const setWidth = useCallback((n: number) => { local.set(WIDTH, String(n)); window.dispatchEvent(new Event(CHANGED)); }, []);
  const setOne = useCallback((on: boolean) => { local.set(ONE, on ? "1" : "0"); window.dispatchEvent(new Event(CHANGED)); }, []);
  return { width, one, setWidth, setOne };
}
