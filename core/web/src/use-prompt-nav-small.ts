import { useCallback, useEffect, useState } from "react";
import { local } from "./safe-storage";

const KEY = "pithagoras.promptNavSmall";
const CHANGED = "pithagoras:prompt-nav-small";

/**
 * Whether the strip of your messages (PromptNav) is shown on a narrow screen too. Below the `md` width it sits
 * over the messages and there is no pointer to open it with, so it is off there until turned on in Settings;
 * kept in this browser. Every user of it hears a change at once (the chat is open while Settings is).
 */
export function usePromptNavSmall(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => local.get(KEY) === "1");
  useEffect(() => {
    const heard = () => setOn(local.get(KEY) === "1");
    window.addEventListener(CHANGED, heard);
    return () => window.removeEventListener(CHANGED, heard);
  }, []);
  const change = useCallback((yes: boolean) => {
    local.set(KEY, yes ? "1" : "0");
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [on, change];
}
