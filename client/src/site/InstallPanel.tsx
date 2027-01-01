"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import { Icon } from "@/scene/hud/icons";
import { installState, requestInstall, serverInstallState, subscribeInstall, type Device } from "@/state/install";

const WAYS: { device: Device; name: string; steps: string }[] = [
  { device: "ios", name: "iPhone and iPad", steps: "In Safari, tap Share (newer iPhones keep it behind the three dots), then Add to Home Screen." },
  { device: "android", name: "Android", steps: "In Chrome, open the menu, then tap Add to Home screen or Install app." },
  { device: "computer", name: "Mac, Windows and Linux", steps: "In Chrome or Edge, click Install at the right of the address bar. In Safari on a Mac, choose File, then Add to Dock." },
];

export function InstallPanel() {
  const { device, installed, canPrompt } = useSyncExternalStore(subscribeInstall, installState, serverInstallState);
  const [message, setMessage] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    QRCode.toDataURL(`${window.location.origin}/#app`, { width: 320, margin: 1, color: { dark: "#141b2b", light: "#ffffff" } })
      .then((image) => { if (!gone) setCode(image); }).catch(() => {});
    return () => { gone = true; };
  }, []);

  const install = async () => {
    const outcome = await requestInstall();
    setMessage(outcome === "accepted" ? "FLUFFA is on its way to your apps." : outcome === "dismissed" ? "No problem. You can install it any time." : "Use the steps for your device below.");
  };

  return (
    <section id="app" className="site-app" aria-labelledby="app-title">
      <div className="site-wide">
        <div className="site-app-lead">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-512.png" alt="The FLUFFA app icon" width={512} height={512} />
          <div>
            <h2 id="app-title">Keep it on your home screen</h2>
            <p>Install FLUFFA and it opens full screen from its own icon, on your phone or your computer. It updates itself, and matches need an internet connection.</p>
            {installed ? <p role="status"><strong>FLUFFA is installed here.</strong></p>
              : canPrompt && <button type="button" className="site-cta" onClick={() => void install()}><Icon name="star" size={24} />Install FLUFFA</button>}
            {message && <p role="status"><strong>{message}</strong></p>}
          </div>
        </div>
        <ul className="site-ways">
          {WAYS.map((way) => (
            <li key={way.device} data-here={way.device === device || undefined}>
              <h3>{way.name}</h3>
              <p>{way.steps}</p>
            </li>
          ))}
        </ul>
        {code && <figure className="site-code">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={code} alt="QR code for this page" width={320} height={320} />
          <figcaption>Scan to open this page on your phone</figcaption>
        </figure>}
      </div>
    </section>
  );
}
