"use client";

import { sendEmote } from "@/net/spacetime";
import { EMOTE_ICONS, Icon } from "./hud/icons";

const LABELS = ["", "Thumbs up", "Football", "Celebrate", "Angry", "On fire"];

export function EmoteBar() {
  return (
    <div className="absolute fluffa-emotes z-20 flex flex-col gap-1.5">
      {[1, 2, 3, 4, 5].map((id) => (
        <button
          key={id}
          type="button"
          aria-label={LABELS[id]}
          onClick={() => sendEmote(id)}
          className="fluffa-glass flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95"
        >
          <Icon name={EMOTE_ICONS[id]!} size={26} />
        </button>
      ))}
    </div>
  );
}
