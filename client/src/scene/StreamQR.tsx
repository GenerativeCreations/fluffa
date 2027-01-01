"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { useGameStore } from "@/state/gameStore";
import { canonicalShareUrl } from "@/state/shareUrl";
import { browserHref, serverHref, subscribeBrowserLocation } from "@/state/browserLocation";

// Persistent join QR for the streamable spectator view — a viewer scans to play.
export function StreamQR() {
  const selectedMatchId = useGameStore((state) => state.selectedMatchId);
  const href = useSyncExternalStore(subscribeBrowserLocation, browserHref, serverHref);
  const url = canonicalShareUrl(href, selectedMatchId);
  const [qrResult, setQrResult] = useState<{ url: string; image: string } | null>(null);
  const [qrFailure, setQrFailure] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!url) return () => { cancelled = true; };
    void QRCode.toDataURL(url, { width: 120, margin: 1, color: { dark: "#0c3b1d", light: "#ffffff" } })
      .then((image) => {
        if (!cancelled) setQrResult({ url, image });
      })
      .catch(() => {
        if (!cancelled) setQrFailure(url);
      });
    return () => { cancelled = true; };
  }, [url]);

  const qr = qrResult?.url === url ? qrResult.image : null;
  const error = url == null || qrFailure === url ? "Join QR unavailable" : null;

  if (!qr && !error) return null;
  return (
    <div
      className="fluffa-stream-qr pointer-events-none absolute z-20 rounded-xl bg-black/55 p-2 text-center backdrop-blur"
    >
      {qr ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Scan this invitation to join the match" className="h-20 w-20 rounded bg-white p-1" />
          <div className="mt-1 text-[10px] font-bold tracking-wide text-emerald-100">scan to join</div>
        </>
      ) : (
        <p role="alert" className="max-w-24 text-xs font-semibold text-amber-100">{error}</p>
      )}
    </div>
  );
}
