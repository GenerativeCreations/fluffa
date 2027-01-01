"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { parseInviteInput } from "@/state/inviteSelection";
import { GAME_NAME } from "@/state/brand";
import { actionKey, moveKeys, shapingKeys, useBindings } from "@/state/bindings";
import { padLabel, usePad } from "@/state/gamepad";
import { useSeason } from "@/state/season";
import { openControls } from "./controlsOpen";
import { InstallGuide } from "./InstallGuide";
import { TrainingChoices } from "./TrainingChoices";
import { Icon } from "./hud/icons";
import { Logo } from "./hud/Logo";

export interface LandingOnboardingProps {
  onPlayNow: () => void;
  onPlayWithFriend: () => void;
  onBrowse: () => void;
  onJoin: (matchId: bigint) => void;
  initialInvite?: string;
  connectionNotice?: ReactNode;
}

export function LandingOnboarding({
  onPlayNow,
  onPlayWithFriend,
  onBrowse,
  onJoin,
  initialInvite = "",
  connectionNotice,
}: LandingOnboardingProps) {
  const [invite, setInvite] = useState(initialInvite);
  const [error, setError] = useState<string | null>(null);
  const season = useSeason();
  const keys = useBindings(), { pad } = keys, { make, standard } = usePad(), shaping = shapingKeys(keys);
  const button = (index: number) => padLabel(index, make, standard);
  const inviteId = useId();
  const inviteHintId = useId();
  const inviteErrorId = useId();

  const submitInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = parseInviteInput(invite, window.location.origin);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setError(null);
    onJoin(result.matchId);
  };

  return (
    <section aria-labelledby="fluffa-landing-title" className="fluffa-menu fluffa-front absolute inset-0 z-30 overflow-y-auto">
      <div className="fluffa-front-column">
        <header>
          <Logo id="fluffa-landing-title" size={88} />
          {season && <p className="fluffa-front-season">{season.greeting}</p>}
          <p className="fluffa-front-pitch">Pick a nation, field its wildest animals, and play live football with your friends.</p>
        </header>

        <div className="fluffa-front-go">
          <button type="button" data-fluffa-ui-entry onClick={onPlayNow} className="fluffa-cta fluffa-cta-big">
            <Icon name="ball" size={34} />
            <span>Play now<small>Kick off against the computer</small></span>
          </button>
          <button type="button" onClick={onPlayWithFriend} className="fluffa-cta fluffa-cta-big fluffa-cta-friend">
            <Icon name="party" size={30} />
            <span>Play with a friend<small>Get a link to send them</small></span>
          </button>
        </div>

        <TrainingChoices />

        <form onSubmit={submitInvite} className="fluffa-panel fluffa-front-invite">
          <label htmlFor={inviteId}>Got an invite?</label>
          <p id={inviteHintId}>Paste a {GAME_NAME} link or enter its match number.</p>
          <div>
            <input
              id={inviteId}
              name="invite"
              value={invite}
              onChange={(event) => {
                setInvite(event.target.value);
                if (error) setError(null);
              }}
              aria-describedby={`${inviteHintId}${error ? ` ${inviteErrorId}` : ""}`}
              aria-invalid={error ? true : undefined}
              autoComplete="off"
              enterKeyHint="go"
              spellCheck={false}
              className="fluffa-field"
              placeholder="Match number or link"
            />
            <button type="submit" className="fluffa-ghost">Join</button>
          </div>
          {error && <p id={inviteErrorId} className="fluffa-warning" role="alert">{error}</p>}
        </form>

        {connectionNotice}

        <div className="fluffa-front-more">
        <button type="button" onClick={onBrowse} className="fluffa-front-browse">Browse open matches</button>
        <details className="fluffa-panel fluffa-front-help">
          <summary>How to play</summary>
          <h2>Keyboard</h2>
          <p>Move with {[0, 1].map(set => moveKeys(set as 0 | 1, keys)).filter(Boolean).join(" or ")}. Hold {actionKey("sprint", keys)} to sprint and press {actionKey("pass", keys)} to pass. Hold {actionKey("kick", keys)} to shoot: before you let go, press {shaping.spin} for spin and {shaping.lift} for lift. On the focused pitch, {actionKey("switch", keys)} switches players and Escape moves to the on-screen buttons.</p>
          <h2>Touch</h2>
          <p>Move with the left stick and use the action buttons on the right. Hold Spin, Kick or Lift to charge a shot; sliding your thumb sideways adds spin, and up adds lift. Drag the field to rotate your view.</p>
          <h2>Controller</h2>
          <p>Connect it and press any button. Hold {button(pad.kick)} to shoot, then press {button(pad.dash)} for spin or {button(pad.switch)} for lift before you let go. The right stick turns the camera.</p>
          <button type="button" className="fluffa-ghost" onClick={() => openControls()}>Change keys and buttons</button>
          <InstallGuide />
        </details>
        </div>
      </div>
    </section>
  );
}

/** Asked once, before the first match with a friend, so their screen can say who is waiting. */
export function FriendNameStep({ onName, onBack, connectionNotice }: { onName: (name: string) => void; onBack: () => void; connectionNotice?: ReactNode }) {
  const [name, setName] = useState("");
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className="fluffa-menu fluffa-front absolute inset-0 z-30 overflow-y-auto">
      <div className="fluffa-front-column">
        <button type="button" data-fluffa-ui-entry data-fluffa-back onClick={onBack} className="fluffa-ghost self-start">← Home</button>
        <h1 id={`${id}-title`} className="fluffa-front-heading">Play with a friend</h1>
        <form onSubmit={(event) => { event.preventDefault(); onName(name.trim() || "Player"); }} className="fluffa-panel fluffa-front-invite">
          <label htmlFor={id}>What should we call you?</label>
          <p>Your friend sees this name when they open your link.</p>
          <div>
            <input id={id} name="playerName" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name"
              autoComplete="nickname" enterKeyHint="go" maxLength={20} autoFocus className="fluffa-field" />
            <button type="submit" className="fluffa-ghost">Get my link</button>
          </div>
        </form>
        {connectionNotice}
      </div>
    </section>
  );
}
