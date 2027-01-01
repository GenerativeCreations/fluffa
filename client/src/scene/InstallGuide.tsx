"use client";

import { useState, useSyncExternalStore } from "react";
import { installState, requestInstall, serverInstallState, subscribeInstall } from "@/state/install";

export function InstallGuide() {
  const { device, installed, canPrompt } = useSyncExternalStore(subscribeInstall, installState, serverInstallState);
  const [installStatus, setInstallStatus] = useState<string | null>(null);

  const install = async () => {
    setInstallStatus(null);
    const outcome = await requestInstall();
    setInstallStatus(outcome === "accepted" ? "Installation started."
      : outcome === "dismissed" ? "Installation was not completed."
      : "Open your browser menu and choose Install app or Add to Home Screen.");
  };

  if (installed) return null;

  return (
    <aside className="fluffa-install" aria-labelledby="install-guide-title">
      <h2 id="install-guide-title">Play from your home screen</h2>
      <p>FLUFFA plays live and needs an internet connection.</p>

      <div>
        {canPrompt ? (
          <button type="button" onClick={() => void install()} className="fluffa-ghost">Install FLUFFA</button>
        ) : (
          <p>
            {device === "ios"
              ? "On iPhone or iPad, tap Share, then Add to Home Screen."
              : "Use your browser menu and choose Install app or Add to Home Screen."}
          </p>
        )}
      </div>

      {installStatus && <p className="fluffa-warning" role="status">{installStatus}</p>}
    </aside>
  );
}
