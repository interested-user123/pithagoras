import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { LuArrowDown } from "react-icons/lu";
import { fancy } from "../motion";
import { t } from "../i18n";
import { usePromptNavSmall } from "../use-prompt-nav-small";
import { usePromptNavLook } from "../use-prompt-nav-look";

/** Where a finger holds the strip: how far down it (px), the nearest mark, and where each mark's middle is. */
interface Held {
  y: number;
  i: number;
  marks: number[];
}

export interface NavPrompt {
  id: string;
  text: string;
}

/** The row a prompt is drawn as in the chat (TranscriptRow gives each a `data-key`). */
const rowOf = (box: HTMLElement, id: string) => box.querySelector<HTMLElement>(`[data-key="${CSS.escape(id)}"]`);

/**
 * Where the chat starts to be seen. Mostly its own top; but where a phone's keyboard is up and the page is
 * panned under it rather than made shorter, the top of the chat can be above the screen, and what is seen of
 * it starts at the top of the screen instead.
 */
const seenTop = (el: HTMLElement) => Math.max(el.getBoundingClientRect().top, window.visualViewport?.offsetTop ?? 0);

/** Whether the screen's main pointer is a finger: the strip then takes a finger a little left of its marks too. */
const fingerFirst = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/**
 * A strip at the side of a long chat, one mark per message you sent: the one you are reading under is lit.
 *
 * What it does goes by what touches it, not by the device, as a tablet can have a finger and a trackpad both:
 * - a mouse or a pen pointing at it opens the list of those messages beside it, as wide as Settings says, or,
 *   if Settings says so, pointing at a mark shows only that message. A click scrolls the chat to it.
 * - a finger held on it brings up a loupe beside it, a round glass that shows the strip under the finger
 *   three times as big, with the message of the mark nearest to it; letting go scrolls the chat there.
 *   Off the strip the loupe goes, and letting go there jumps nowhere; back on it, it comes back.
 * Below the `md` width only when turned on in Settings (usePromptNavSmall).
 */
export function PromptNav({ prompts, box, reveal, end }: {
  prompts: NavPrompt[];
  box: RefObject<HTMLElement | null>;
  /** Draws the chat from this message on, where it is not drawn yet (a long chat draws only its end at first). */
  reveal?: (id: string) => void;
  /**
   * The way back to the end of the chat, as the button above the composer offers it: under the last message, in
   * the strip and its list too. `away` while the end is out of sight; `label` what that button says.
   */
  end?: { away: boolean; label: string; go: () => void };
}) {
  const [at, setAt] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [showing, setShowing] = useState(0);
  const [leaving, setLeaving] = useState<Held | null>(null);
  const strip = useRef<HTMLElement | null>(null);
  // A message to jump to once it is drawn (see go), and whether the last press on the strip was a finger's.
  const wanted = useRef<string | null>(null);
  const tapped = useRef(false);
  // A finger on the strip, and the loupe it shows (see hold).
  const touching = useRef<{ marks: number[]; x: number; y: number; frame: number } | null>(null);
  const shown = useRef<Held | null>(null);
  const [small] = usePromptNavSmall();
  const { width, one } = usePromptNavLook();
  const wide = fingerFirst();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = () => {
      // The message being read is the one whose part of the chat is at the top of what is seen: the last to
      // start above it (a jump puts a message's row just below it). At the end of the chat, the last one in
      // sight, which may start lower down and can be scrolled no higher.
      const end = el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
      const line = seenTop(el) + (end ? el.clientHeight : 24);
      let current: string | null = null;
      for (const p of prompts) {
        const row = rowOf(el, p.id);
        // Not drawn: above what is drawn of a long chat (only its end is, at first), so above the line too. A
        // long run after the last message can leave none of them drawn.
        if (!row || row.getBoundingClientRect().top <= line) current = p.id;
      }
      setAt(current ?? prompts[0]?.id ?? null);
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    // Also when the chat changes size: shown again after voice mode hid it, or the window made wider.
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(look) : null;
    sized?.observe(el);
    return () => {
      el.removeEventListener("scroll", look);
      sized?.disconnect();
    };
  }, [box, prompts]);

  // The mark moving on by more than one: those it passes light up in turn, briefly, so that none looks skipped.
  const atWas = useRef<string | null>(null);
  useEffect(() => {
    const was = atWas.current;
    atWas.current = at;
    const marks = strip.current?.querySelectorAll<HTMLElement>("[data-mark]");
    if (!was || !at || !marks || !fancy()) return;
    const from = prompts.findIndex((p) => p.id === was);
    const to = prompts.findIndex((p) => p.id === at);
    if (from < 0 || to < 0 || Math.abs(to - from) < 2) return;
    const accent = `rgb(${getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()})`;
    const passed = Math.abs(to - from) - 1;
    // However far it goes, the sweep is over in about a third of a second.
    const step = Math.min(45, 300 / passed);
    for (let k = 1; k <= passed; k++) {
      const m = marks[from + Math.sign(to - from) * k];
      m?.animate([{ backgroundColor: accent, width: "14px", offset: 0.3 }], { duration: 260, delay: (k - 1) * step, easing: "ease-out" });
    }
  }, [at, prompts]);

  // The chat scrolled to a message's row: at the top of what is seen of it.
  const jump = (id: string, smooth = true) => {
    const el = box.current;
    const row = el && rowOf(el, id);
    if (!el || !row) return;
    el.scrollTo({ top: el.scrollTop + row.getBoundingClientRect().top - seenTop(el) - 12, behavior: smooth ? "smooth" : "instant" });
  };

  // A message asked for before it was drawn: jumped to once it is, after the chat has placed what it drew above.
  useLayoutEffect(() => {
    const id = wanted.current;
    const el = box.current;
    if (!id || !el || !rowOf(el, id)) return;
    wanted.current = null;
    // At once: a smooth scroll over what was just drawn is taken back by the chat staying at its end.
    requestAnimationFrame(() => jump(id, false));
  });

  if (prompts.length < 2) return null;

  const go = (id: string) => {
    setOpen(false);
    setHover(null);
    const el = box.current;
    if (el && rowOf(el, id)) return jump(id);
    // Above what is drawn of a long chat: drawn first, then jumped to.
    wanted.current = id;
    reveal?.(id);
  };

  // A finger: where it is along the strip, and which mark is nearest to it.
  const marksOf = () => {
    const r = strip.current!.getBoundingClientRect();
    return [...strip.current!.querySelectorAll<HTMLElement>("[data-mark]")].map((m) => {
      const b = m.getBoundingClientRect();
      return b.top + b.height / 2 - r.top;
    });
  };
  /** Whether a finger is still over the strip: a little above or below its ends, or a little left of it, counts. */
  const over = (x: number, y: number) => {
    const r = strip.current!.getBoundingClientRect();
    return y >= r.top - 16 && y <= r.bottom + 16 && x >= r.left - 60;
  };
  const finger = (e: ReactPointerEvent) => e.pointerType === "touch";
  const pointing = (e: ReactPointerEvent) => e.pointerType === "mouse" || e.pointerType === "pen";

  // One look at the finger per frame, however many moves the screen reports.
  shown.current = held;
  const show = (next: Held | null) => {
    const was = shown.current;
    if (next && was && next.i === was.i && Math.abs(next.y - was.y) < 0.5) return;
    if (!next) {
      if (was) setLeaving(fancy() ? was : null);
    } else {
      if (!was) { setLeaving(null); setShowing((n) => n + 1); }
      else if (next.i !== was.i && typeof navigator.vibrate === "function") navigator.vibrate(4);
    }
    shown.current = next;
    setHeld(next);
  };
  const look = () => {
    const t = touching.current;
    if (!t) return;
    t.frame = 0;
    if (!over(t.x, t.y)) return show(null);
    const top = strip.current!.getBoundingClientRect().top;
    const y = t.y - top;
    let i = 0;
    t.marks.forEach((c, k) => { if (Math.abs(c - y) < Math.abs(t.marks[i] - y)) i = k; });
    show({ y: Math.min(Math.max(y, t.marks[0]), t.marks[t.marks.length - 1]), i, marks: t.marks });
  };

  const hold = (e: ReactPointerEvent) => {
    if (!finger(e)) return;
    tapped.current = true;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setOpen(false);
    touching.current = { marks: marksOf(), x: e.clientX, y: e.clientY, frame: 0 };
    look();
  };
  const slide = (e: ReactPointerEvent) => {
    const t = touching.current;
    if (!t || !finger(e)) return;
    t.x = e.clientX;
    t.y = e.clientY;
    if (!t.frame) t.frame = requestAnimationFrame(look);
  };
  const letGo = (e: ReactPointerEvent) => {
    const t = touching.current;
    if (!t) return;
    if (t.frame) cancelAnimationFrame(t.frame);
    touching.current = null;
    // The click a finger's press may still bring is the loupe's; one that does not come forgets it.
    setTimeout(() => (tapped.current = false), 400);
    const was = shown.current;
    if (was && e.type === "pointerup" && over(e.clientX, e.clientY)) go(prompts[was.i].id);
    show(null);
  };

  const loupe = (held ?? leaving) && (
    <Loupe
      key={showing}
      held={(held ?? leaving)!}
      prompts={prompts}
      at={at}
      width={width}
      leaving={!held}
      onGone={() => setLeaving(null)}
    />
  );

  const pos = `absolute right-1 top-1/2 z-20 -translate-y-1/2 touch-none select-none${small ? "" : " hidden md:block"}`;
  const mark = (lit: boolean) => `block h-[2px] rounded-full transition-all ${lit ? "w-4 bg-accent" : "w-2.5 bg-fg/25"}`;

  // Under the marks: the end of the chat, one click away, as from the button above the composer. There always,
  // so the strip does not move; only while the end is out of sight can it be pressed.
  const toEnd = end && (
    <button
      type="button"
      data-prompt-nav-end=""
      disabled={!end.away}
      onClick={() => {
        setOpen(false);
        end.go();
      }}
      aria-label={end.label}
      title={end.label}
      className="mt-0.5 flex h-5 w-5 items-center justify-center self-end rounded-full text-fg-muted transition enabled:hover:bg-fg/5 enabled:hover:text-fg disabled:opacity-25"
    >
      <LuArrowDown aria-hidden className="h-3 w-3" />
    </button>
  );

  const entry = (p: NavPrompt) => (
    <li key={p.id}>
      <button
        type="button"
        onClick={() => go(p.id)}
        aria-current={p.id === at ? "location" : undefined}
        className={`block w-full truncate rounded px-2 py-1 text-left transition hover:bg-fg/5 ${p.id === at ? "font-medium text-accent" : "text-fg-muted"}`}
      >
        {p.text}
      </button>
    </li>
  );

  // Pointing (mouse or pen) at a mark shows only that message beside it.
  if (one) {
    return (
      <nav aria-label={t("Your messages")} data-prompt-nav="" className={pos} onPointerLeave={() => setHover(null)}
        onPointerMove={slide} onPointerUp={letGo} onPointerCancel={letGo}>
        {loupe}
        <div ref={(el) => void (strip.current = el)} onPointerDown={hold}>
          <ul className={`flex flex-col items-end py-1 ${wide ? "pl-3" : ""}`}>
            {prompts.map((p) => (
              <li key={p.id} className="relative">
                <button
                  type="button"
                  onClick={() => (tapped.current ? (tapped.current = false) : go(p.id))}
                  onPointerEnter={(e) => pointing(e) && setHover(p.id)}
                  onFocus={() => setHover(p.id)}
                  onBlur={() => setHover(null)}
                  aria-label={p.text}
                  aria-current={p.id === at ? "location" : undefined}
                  className="flex h-3 items-center justify-end px-1.5"
                >
                  <span data-mark="" className={mark(p.id === at || p.id === hover || held?.i === prompts.indexOf(p))} />
                </button>
                {hover === p.id && (
                  <span
                    style={{ maxWidth: width }}
                    className="pointer-events-none absolute right-full top-1/2 mr-1 -translate-y-1/2 truncate whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-[11px] text-fg shadow"
                  >
                    {p.text}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        {toEnd}
      </nav>
    );
  }

  // Pointing at the strip opens all of them beside it; the strip stays, so where you are stays in sight.
  return (
    <nav aria-label={t("Your messages")} data-prompt-nav="" className={pos}
      onPointerEnter={(e) => pointing(e) && setOpen(true)} onPointerLeave={(e) => pointing(e) && setOpen(false)}
      onPointerMove={slide} onPointerUp={letGo} onPointerCancel={letGo}>
      {loupe}
      <div className="flex items-center gap-1">
        {open && (
          <ul style={{ width }} className="max-h-[45vh] overflow-y-auto rounded-lg bg-surface/85 p-0.5 text-[11px] leading-tight shadow-sm backdrop-blur">
            {prompts.map(entry)}
            {end?.away && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    end.go();
                  }}
                  className="flex w-full items-center gap-1 rounded px-2 py-1 text-left text-fg-muted transition hover:bg-fg/5 hover:text-fg"
                >
                  <LuArrowDown aria-hidden className="h-3 w-3 shrink-0" />
                  {end.label}
                </button>
              </li>
            )}
          </ul>
        )}
        {/* A button, so that the keyboard opens the list too; a finger's press is the loupe's, not a click. */}
        <button
          type="button"
          ref={(el) => void (strip.current = el)}
          onPointerDown={hold}
          onClick={() => (tapped.current ? (tapped.current = false) : setOpen(true))}
          aria-expanded={open}
          aria-label={t("Your messages")}
          className={`flex flex-col items-end gap-1.5 rounded-lg py-2 pr-1.5 transition hover:bg-fg/5 ${wide ? "pl-4" : "pl-1.5"}`}
        >
          {prompts.map((p, k) => <span key={p.id} data-mark="" className={mark(p.id === at || held?.i === k)} />)}
        </button>
      </div>
      {toEnd}
    </nav>
  );
}

const SPRING = "cubic-bezier(.34, 1.56, .64, 1)";
const IN = "cubic-bezier(.5, 0, .75, 0)";
const LOUPE = 112;
const ZOOM = 3;
const R = LOUPE / 2;
/** A lens bulges: what is near its rim is drawn closer to the middle, and smaller, than flat glass would show it. */
const bulge = (d: number) => (R * Math.tanh((d / R) * 1.15)) / Math.tanh(1.15);

/**
 * The loupe a finger brings up over the strip: a round glass beside the finger that shows the marks under it
 * three times as big, bent a little towards its rim, with a shine on the glass and the message of the nearest
 * mark under it. It springs out of the strip when held and sinks back into it when let go, when the extra
 * animations play (motion.ts); otherwise it is simply there and gone.
 */
function Loupe({ held, prompts, at, width, leaving, onGone }: {
  held: Held; prompts: NavPrompt[]; at: string | null; width: number; leaving: boolean; onGone: () => void;
}) {
  const glass = useRef<HTMLDivElement>(null);
  const gone = useRef(onGone);
  gone.current = onGone;
  useLayoutEffect(() => {
    const el = glass.current;
    if (!el || !fancy()) return;
    el.animate([{ transform: "scale(.3)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 260, easing: SPRING });
  }, []);
  useLayoutEffect(() => {
    const el = glass.current;
    if (!leaving) return;
    if (!el || !fancy()) return gone.current();
    const a = el.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(.25)", opacity: 0 }], { duration: 160, easing: IN, fill: "forwards" });
    a.onfinish = () => gone.current();
    return () => a.cancel();
  }, [leaving]);

  return (
    <div
      data-prompt-nav-loupe=""
      ref={glass}
      style={{ width: LOUPE, top: held.y - R, transformOrigin: "calc(100% + 24px) 50%", transition: "top 70ms ease-out" }}
      className="pointer-events-none absolute right-full mr-6 flex flex-col items-center gap-1.5"
    >
      <div
        style={{
          width: LOUPE,
          height: LOUPE,
          boxShadow:
            "0 12px 32px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.3), 0 0 0 1.5px rgba(255,255,255,.22), 0 0 0 5px rgba(255,255,255,.04)",
        }}
        className="relative overflow-hidden rounded-full bg-surface"
      >
        {held.marks.map((c, k) => {
          const d = bulge((c - held.y) * ZOOM);
          const edge = Math.min(1, Math.abs(d) / R);
          const lit = k === held.i;
          return (
            <span
              key={prompts[k].id}
              style={{
                top: R + d - ZOOM * (1 - 0.3 * edge * edge),
                height: 2 * ZOOM * (1 - 0.3 * edge * edge),
                width: (lit || prompts[k].id === at ? 16 : 10) * ZOOM * (1 - 0.35 * edge * edge),
                right: LOUPE * 0.22 + 6 * edge * edge,
                opacity: 1 - 0.55 * edge * edge,
                transition: "width 140ms ease-out, background-color 140ms",
              }}
              className={`absolute rounded-full ${lit ? "bg-accent shadow-[0_0_10px_rgb(var(--accent)/0.6)]" : prompts[k].id === at ? "bg-accent/50" : "bg-fg/30"}`}
            />
          );
        })}
        {/* The glass: darker towards its rim, a shine where the light falls on it, and a hint of colour at the edge. */}
        <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle at 50% 50%, transparent 52%, rgba(0,0,0,.42) 100%)" }} />
        <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(ellipse 55% 38% at 32% 20%, rgba(255,255,255,.22), rgba(255,255,255,.04) 60%, transparent 70%)" }} />
        <span
          className="absolute inset-0 rounded-full"
          style={{ boxShadow: "inset 0 3px 8px rgba(0,0,0,.55), inset 0 -2px 5px rgba(255,255,255,.07), inset 1.5px 0 0 rgba(255,90,90,.16), inset -1.5px 0 0 rgba(90,170,255,.16)" }}
        />
      </div>
      <span style={{ maxWidth: `min(${Math.max(width, 200)}px, 70vw)` }} className="line-clamp-2 w-max rounded-lg border border-line bg-surface px-2 py-1 text-center text-xs text-fg shadow">
        {prompts[held.i].text}
      </span>
    </div>
  );
}
