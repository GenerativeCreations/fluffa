import type { Metadata } from "next";
import { Crest } from "@/scene/hud/Crest";
import { Icon } from "@/scene/hud/icons";
import { Logo } from "@/scene/hud/Logo";
import { Clip } from "@/site/Clip";
import { InstallPanel } from "@/site/InstallPanel";
import { NationPicker } from "@/site/NationPicker";
import { OLD_ADDRESSES } from "@/site/address";
import { COUNTRIES } from "@/state/countries";
import { FRIEND_PLAY_URL, quickPlayUrl } from "@/state/quickPlay";
import "@/site/site.css";

const DESCRIPTION = "Animal football you play in the browser. Pick from 48 nations, field their wildest animals and play live with friends. No download and no sign-up.";

export const metadata: Metadata = {
  title: "FLUFFA: animal football, live in your browser",
  description: DESCRIPTION,
  openGraph: { title: "FLUFFA World Cup", description: DESCRIPTION, type: "website", url: "/", images: [{ url: "/site/share.jpg", width: 1200, height: 630, alt: "Animals playing football in a packed stadium" }] },
  twitter: { card: "summary_large_image" },
};

/** The same invented sponsors that run around the pitch; see scene/match/ledBoards. */
const BOARDS: [string, string, string][] = [
  ["Fluffa World Cup", "#14213d", "#ffd23f"], ["Who's a good keeper?", "#ff7a1a", "#2a1200"], ["No diving, except otters", "#0b6fa8", "#ffffff"],
  ["Very Adorable Replay", "#0f1a2c", "#7dffb0"], ["Leaf It To Us Movers", "#2b7a3d", "#ffffff"], ["Nap Time Savings Bank", "#4b2f83", "#f4ecff"],
  ["Please do not chew the ball", "#c4282d", "#ffffff"], ["Official snack of snacks", "#ffd23f", "#14213d"], ["Hibernation Holidays", "#1c4f63", "#e8fbff"],
  ["Belly rubs at half-time", "#0b7259", "#ffffff"],
];

const CUP = ["Morocco", "Japan", "Netherlands", "Brazil"].map((name) => COUNTRIES.find((nation) => nation.name === name)!);
const CUP_ROUNDS = ["Round of 16", "Quarter-final", "Semi-final", "Final"];

const CONTROLS: [string, string][] = [
  ["Phone or tablet", "A stick under your left thumb and big buttons under your right. Hold kick and slide sideways for spin, up for lift."],
  ["Keyboard", "WASD or arrows to run, F to pass, hold Space to shoot. While you hold it, tap ← or → for spin and ↑ for lift, or on a Mac just hold Control or Option."],
  ["Controller", "Connect an Xbox, PlayStation or Switch pad by cable or Bluetooth and press a button. Every key and button can be changed under Controls."],
];

function Boards() {
  return <div className="site-boards" aria-hidden="true"><div>{[0, 1].map((copy) => <ul key={copy}>
    {BOARDS.map(([text, background, color]) => <li key={text} style={{ background, color }}>{text}</li>)}
  </ul>)}</div></div>;
}

export default function Site() {
  return (
    <div className="site">
      <script dangerouslySetInnerHTML={{ __html: OLD_ADDRESSES }} />
      <header className="site-hero">
        <Clip name="hero" label="A FLUFFA match in play" className="site-hero-film" eager />
        <nav aria-label="Main">
          <a href="#nations">Nations</a>
          <a href="#friends">Friends</a>
          <a href="#app">Get the app</a>
        </nav>
        <div className="site-hero-words">
          <Logo size={112} />
          <p>Football, but everyone is an animal. Pick a nation, take the pitch and play live with your friends.</p>
          <div className="site-hero-go">
            <a className="site-cta site-cta-big" href={quickPlayUrl()}><Icon name="ball" size={36} /><span>Play now<small>Straight to kick-off, no sign-up</small></span></a>
            <a className="site-cta site-cta-friend" href={FRIEND_PLAY_URL}><Icon name="party" size={26} />Play with a friend</a>
            <a className="site-plain" href="/play">Join or browse matches</a>
          </div>
        </div>
      </header>

      <main>
        <Boards />
        <NationPicker />

        <section className="site-action" aria-labelledby="action-title">
          <div className="site-wide">
            <h2 id="action-title">Crunching tackles, soft paws</h2>
            <div className="site-reel">
              <figure>
                <Clip name="goal" label="A goal and the celebration" />
                <figcaption><strong>Score, then show off</strong>Every goal gets a celebration and a replay.</figcaption>
              </figure>
              <figure>
                <Clip name="slide" label="A sliding challenge that ends in a goal" />
                <figcaption><strong>Win it back</strong>Slide, dash or shoulder them off the ball, then go and score.</figcaption>
              </figure>
            </div>
          </div>
        </section>

        <section id="friends" className="site-friends" aria-labelledby="friends-title">
          <div className="site-wide">
            <div className="site-friends-words">
              <h2 id="friends-title">Send a link, share the pitch</h2>
              <p>Press Play with a friend and send the link you get. Your friend opens it on a phone or a computer, types a name and is in. The computer fills any empty places, so two of you is enough.</p>
              <a className="site-cta site-friends-go" href={FRIEND_PLAY_URL}><Icon name="party" size={26} />Play with a friend</a>
              <ul className="site-sizes" aria-label="Match sizes"><li>5v5</li><li>7v7</li><li>11v11</li></ul>
              <dl>{CONTROLS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
            </div>
            <div className="site-phone">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/site/phone.jpg" alt="FLUFFA on a phone, with the stick on the left and the action buttons on the right" width={1688} height={780} loading="lazy" />
            </div>
          </div>
        </section>

        <section className="site-cup" aria-labelledby="cup-title">
          <div className="site-wide">
            <div>
              <h2 id="cup-title">Four matches from the trophy</h2>
              <p>Take your nation through the knockout rounds, alone or with friends beside you. Lose once and you&rsquo;re out.</p>
            </div>
            <ol>{CUP.map((nation, round) => <li key={nation.name}><Crest kit={nation.kit} size={64} /><strong>{CUP_ROUNDS[round]}</strong></li>)}
              <li className="site-cup-prize"><Icon name="trophy" size={92} /><strong>Champions</strong></li></ol>
          </div>
        </section>

        <InstallPanel />
      </main>

      <footer className="site-end">
        <div className="site-wide">
          <h2>The whistle&rsquo;s about to go</h2>
          <a className="site-cta site-cta-big" href={quickPlayUrl()}><Icon name="ball" size={36} /><span>Play now<small>Straight to kick-off, no sign-up</small></span></a>
          <p>FLUFFA is an independent game. It isn&apos;t linked to any football association, and its squads and sponsors are invented.</p>
        </div>
      </footer>
    </div>
  );
}
