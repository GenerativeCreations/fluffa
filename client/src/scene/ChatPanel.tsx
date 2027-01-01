"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import { cancelActions, sendChat } from "@/net/spacetime";
import { isTouchLayout, useTouchLayout } from "@/scene/TouchControls";
import { Icon } from "./hud/icons";
import { constrainChatViewport, naturalChatBounds, type ViewportBounds } from "./chatViewport";

// Simulates the live-chat firehose that steers the crowd-controlled 👑 bot.
// In a real deployment a chat-ingestion service would call the same `chat`
// reducer; here anyone watching can type/click directions.
const DIRECTIONS = [
  { glyph: "▲", command: "up", label: "Steer up" },
  { glyph: "▼", command: "down", label: "Steer down" },
  { glyph: "◀", command: "left", label: "Steer left" },
  { glyph: "▶", command: "right", label: "Steer right" },
] as const;

export function ChatPanel({
  avoidActionPad = false,
  onOpenChange,
}: {
  avoidActionPad?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  // Start collapsed for anyone playing (the open bar covers midfield) and on touch/narrow layouts.
  // Desktop spectators, who steer the crowd player from here, still get it open.
  const [open, setOpen] = useState(() => !avoidActionPad && !isTouchLayout());
  const touch = useTouchLayout();
  const [text, setText] = useState("");
  const [viewportBounds, setViewportBounds] = useState<ViewportBounds | null>(null);
  const panel = useRef<HTMLElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const focusCloseOnOpen = useRef(false);
  const focusOpenOnClose = useRef(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    const updateBounds = () => {
      const bounds = { left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
        width: viewport?.width ?? window.innerWidth, height: viewport?.height ?? window.innerHeight };
      const rect = panel.current ? naturalChatBounds(panel.current) : null;
      setViewportBounds(constrainChatViewport(bounds, rect));
    };
    updateBounds();
    viewport?.addEventListener("resize", updateBounds);
    viewport?.addEventListener("scroll", updateBounds);
    window.addEventListener("resize", updateBounds);
    return () => {
      viewport?.removeEventListener("resize", updateBounds);
      viewport?.removeEventListener("scroll", updateBounds);
      window.removeEventListener("resize", updateBounds);
    };
  }, [open]);

  useEffect(() => {
    if (open) cancelActions();
    onOpenChange?.(open);
    if (open && focusCloseOnOpen.current) {
      focusCloseOnOpen.current = false;
      closeButton.current?.focus();
    } else if (!open && focusOpenOnClose.current) {
      focusOpenOnClose.current = false;
      openButton.current?.focus();
    }
  }, [open, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  const send = (value: string): boolean => {
    const command = value.trim();
    if (!command) return false;
    sendChat(command);
    return true;
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (send(text)) setText("");
  };

  // The collapsed desktop button is narrow enough to sit beside the pad, just above the radar.
  const bottom = avoidActionPad && !open && !touch
    ? "calc(var(--fluffa-safe-bottom) + var(--fluffa-chat-rest))"
    : avoidActionPad
    ? "calc(var(--fluffa-safe-bottom) + var(--fluffa-actions-clearance))"
    : "calc(var(--fluffa-safe-bottom) + 1rem)";
  const position: CSSProperties = viewportBounds && open ? {
    // Inline geometry intentionally overrides landscape's top/bottom CSS. The
    // visual viewport describes keyboard occlusion and pinch-zoom/pan alike.
    top: `calc(${viewportBounds.top}px + max(12px, var(--fluffa-safe-top)))`,
    left: `calc(${viewportBounds.left}px + max(12px, var(--fluffa-safe-left)))`,
    right: "auto", bottom: "auto",
    width: `max(1px, calc(${viewportBounds.width}px - max(12px, var(--fluffa-safe-left)) - max(12px, var(--fluffa-safe-right))))`,
    maxHeight: `max(1px, calc(${viewportBounds.height}px - max(12px, var(--fluffa-safe-top)) - max(12px, var(--fluffa-safe-bottom))))`,
    overflow: "auto",
    ...({ "--fluffa-chat-bottom": bottom } as CSSProperties),
  } : { "--fluffa-chat-bottom": bottom } as CSSProperties;
  const close = () => {
    focusOpenOnClose.current = true;
    setOpen(false);
  };
  const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };

  if (!open) {
    return (
      <button
        ref={openButton}
        type="button"
        onClick={() => {
          cancelActions();
          focusCloseOnOpen.current = true;
          setOpen(true);
        }}
        aria-controls="fluffa-chat-controls"
        aria-expanded="false"
        className="fluffa-chat-position fixed z-20 mx-auto flex min-h-11 w-fit items-center gap-2 fluffa-glass rounded-full px-5 py-2 text-xs font-bold text-white transition"
        data-beside-radar={(avoidActionPad && !touch) || undefined}
        style={position}
      >
        <Icon name="chat" size={18} /> <span>Open chat controls</span>
      </button>
    );
  }

  return (
    <section
      ref={panel}
      id="fluffa-chat-controls"
      data-visual-viewport-constrained={viewportBounds != null || undefined}
      aria-labelledby="fluffa-chat-title"
      onKeyDown={onPanelKeyDown}
      className="fluffa-chat-position fluffa-chat-panel fixed z-20 mx-auto w-auto max-w-2xl fluffa-menu fluffa-panel p-3"
      style={position}
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="fluffa-chat-title" className="flex items-center gap-2 text-base font-extrabold"><Icon name="crown" size={20} /> Steer with chat</h2>
        <button
          ref={closeButton}
          type="button"
          onClick={close}
          className="min-h-11 min-w-11 rounded-lg text-lg transition hover:bg-white/15"
          aria-label="Close chat controls"
        >
          ✕
        </button>
      </div>

      <div className="fluffa-chat-body">
        <div className="fluffa-chat-directions grid grid-cols-4 gap-2" role="group" aria-label="Steer the crowd-controlled player">
          {DIRECTIONS.map(({ glyph, command, label }) => (
            <button
              key={command}
              type="button"
              onClick={() => send(command)}
              className="min-h-11 min-w-11 rounded-lg bg-white/15 text-lg transition hover:bg-white/20"
              aria-label={label}
            >
              {glyph}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="fluffa-chat-form mt-2 flex gap-2">
          <label htmlFor="fluffa-chat-command" className="sr-only">Chat command</label>
          <input
            id="fluffa-chat-command"
            name="chatCommand"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onFocus={cancelActions}
            placeholder="up / down / left / right"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={80}
            className="fluffa-field flex-1"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="min-h-11 rounded-xl bg-[#ffd93b] px-4 text-sm font-extrabold text-[#141b2b] transition hover:bg-[#ffe56c] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
