import { useEffect, useState, type RefObject } from "react";
import { t } from "../i18n";
import { usePromptNavSmall } from "../use-prompt-nav-small";

export interface NavPrompt {
  id: string;
  text: string;
}

/** The row a prompt is drawn as in the chat (TranscriptRow gives each a `data-key`). */
const rowOf = (box: HTMLElement, id: string) => box.querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`);

/**
 * A strip at the side of a long chat, one mark per message you sent: the one you are reading under is lit.
 * Pointing at it (or tapping it, on a phone) opens the list of those messages; picking one scrolls the chat to it.
 * Drawn from two messages on; scrolling there is a scroll of your own, so the chat stops following the end.
 * Below the `md` width only when turned on in Settings (usePromptNavSmall): there it sits over the messages.
 */
export function PromptNav({ prompts, box }: { prompts: NavPrompt[]; box: RefObject<HTMLElement | null> }) {
  const [at, setAt] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [small] = usePromptNavSmall();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => {
      // The message whose row starts above the upper third of the window is the one being read.
      const line = el.getBoundingClientRect().top + el.clientHeight / 3;
      let current: string | null = null;
      for (const p of prompts) {
        const row = rowOf(el, p.id);
        if (row && row.getBoundingClientRect().top <= line) current = p.id;
      }
      setAt(current ?? prompts[0]?.id ?? null);
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    return () => el.removeEventListener("scroll", look);
  }, [box, prompts]);

  if (prompts.length < 2) return null;

  const go = (id: string) => {
    const el = box.current;
    const row = el && rowOf(el, id);
    if (!el || !row) return;
    el.scrollTo({ top: el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - 12, behavior: "smooth" });
    setOpen(false);
  };

  return (
    <nav
      aria-label={t("Your messages")}
      data-prompt-nav=""
      className={`absolute right-1 top-1/2 z-20 -translate-y-1/2${small ? "" : " hidden md:block"}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {open ? (
        <ul className="max-h-[60vh] w-64 max-w-[75vw] overflow-y-auto rounded-xl border border-line bg-surface p-1 text-xs shadow-lg">
          {prompts.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => go(p.id)}
                aria-current={p.id === at ? "location" : undefined}
                className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left transition hover:bg-fg/5 ${p.id === at ? "font-medium text-accent" : "text-fg-muted"}`}
              >
                {p.text}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          aria-label={t("Your messages")}
          className="flex flex-col items-end gap-1.5 rounded-lg px-1.5 py-2 transition hover:bg-fg/5"
        >
          {prompts.map((p) => (
            <span key={p.id} className={`block h-[2px] rounded-full transition-all ${p.id === at ? "w-4 bg-accent" : "w-2.5 bg-fg/25"}`} />
          ))}
        </button>
      )}
    </nav>
  );
}
