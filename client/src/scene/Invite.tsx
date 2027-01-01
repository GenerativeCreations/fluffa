"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { useGameStore } from "@/state/gameStore";
import { canonicalShareUrl } from "@/state/shareUrl";
import { browserHref, serverHref, subscribeBrowserLocation } from "@/state/browserLocation";
import { FULL_NAME, GAME_NAME } from "@/state/brand";

const UNAVAILABLE = "An invitation link is unavailable for this match.";

function currentShareUrl(): string | null {
  if (typeof window === "undefined") return null;
  return canonicalShareUrl(window.location.href, useGameStore.getState().selectedMatchId);
}

/** The link to this match, and the two ways of sending it. */
export function useInvite() {
  const selectedMatchId = useGameStore((s) => s.selectedMatchId);
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const url = canonicalShareUrl(href, selectedMatchId);
  const [said, setSaid] = useState<{ url: string | null; message: string; sent: boolean } | null>(null);
  const say = (to: string | null, message: string, sent = false) => setSaid({ url: to, message, sent });
  const current = said?.url === url ? said : null;

  const copy = async () => {
    setSaid(null);
    const to = currentShareUrl();
    if (!to) return say(to, UNAVAILABLE);
    if (!navigator.clipboard?.writeText) return say(to, "Copy is unavailable here. Select the invitation link and copy it manually.");
    try {
      await navigator.clipboard.writeText(to);
      say(to, "Link copied. Now paste it to your friend.", true);
    } catch {
      say(to, "Copy failed. Select the invitation link and copy it manually.");
    }
  };

  const share = async () => {
    setSaid(null);
    const to = currentShareUrl();
    if (!to) return say(to, UNAVAILABLE);
    try {
      await navigator.share({ title: FULL_NAME, text: `Join my ${GAME_NAME} match`, url: to });
      say(to, "Invitation sent.", true);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      say(to, "Sharing failed. Use Copy link or select the invitation link manually.");
    }
  };

  const canShare = href !== "" && typeof navigator.share === "function";
  // A phone's own share sheet reaches the friend directly. On a computer, a link to paste is quicker.
  const shareFirst = canShare && window.matchMedia("(pointer: coarse)").matches;
  return { url, canShare, shareFirst, copy, share, message: current?.message ?? null, sent: current?.sent ?? false };
}

function useQr(url: string | null) {
  const [made, setMade] = useState<{ url: string; image: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!url) return;
    void QRCode.toDataURL(url, { width: 168, margin: 1, color: { dark: "#121b2e", light: "#ffffff" } })
      .catch(() => null)
      .then((image) => { if (!cancelled) setMade({ url, image }); });
    return () => { cancelled = true; };
  }, [url]);
  return made?.url === url ? made : null;
}

/** `lead` is the lobby with nobody else in it, where sending the link is the next thing to do. */
export function InvitePanel({ lead = false }: { lead?: boolean }) {
  const { url, canShare, shareFirst, copy, share, message, sent } = useInvite();
  const qr = useQr(url);
  const problem = url == null ? UNAVAILABLE
    : qr?.image === null ? "The invitation QR could not be created. Use Share or Copy link instead." : null;
  const main = lead ? "fluffa-cta" : "fluffa-ghost";
  const copyButton = <button key="copy" type="button" onClick={() => void copy()} className={shareFirst ? "fluffa-ghost" : main}>{lead && !shareFirst ? "Copy invite link" : "Copy link"}</button>;
  const shareButton = canShare && <button key="share" type="button" onClick={() => void share()} className={shareFirst ? main : "fluffa-ghost"}>{lead && shareFirst ? "Send invite" : "Share invite"}</button>;

  return (
    <section className={`fluffa-invite ${lead ? "" : "fluffa-panel"}`} data-lead={lead || undefined} aria-label="Invite a friend">
      {qr?.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qr.image} alt="Scan this invitation to join the match" />
      )}
      <div className="min-w-0 flex-1">
        <h2>{lead ? "Invite a friend" : "Invite another friend"}</h2>
        {lead && <p>They open the link on a phone or computer, type a name and they&rsquo;re in. The match waits for them.</p>}
        <div className="flex flex-wrap gap-2">{shareFirst ? [shareButton, copyButton] : [copyButton, shareButton]}</div>
        {message && <p role="status" className="fluffa-invite-said" data-sent={sent || undefined}>{message}</p>}
        {url && <details>
          <summary>Show the link</summary>
          <input aria-label="Invitation link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} className="fluffa-field" />
        </details>}
        {problem && <p role="alert" className="fluffa-warning">{problem}</p>}
      </div>
    </section>
  );
}

/** During a match: friends can come straight on in place of a computer player. */
export function InviteButton({ className }: { className: string }) {
  const { url, shareFirst, copy, share, message } = useInvite();
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 4000);
    return () => clearTimeout(timer);
  }, [shown]);
  if (!url) return null;
  return <>
    <button type="button" onClick={() => { setShown(url); void (shareFirst ? share() : copy()); }} className={className}>Invite</button>
    {shown && message && <p role="status" className="fluffa-invite-toast fluffa-glass">{message}</p>}
  </>;
}
