"use client";

import { useState, type CSSProperties } from "react";
import { ANIMALS, COUNTRIES } from "@/state/countries";
import { quickPlayUrl } from "@/state/quickPlay";
import { Crest } from "@/scene/hud/Crest";
import { Icon } from "@/scene/hud/icons";
import { inkOn } from "@/scene/hud/teams";

const FIRST = COUNTRIES.findIndex(({ name }) => name === "Australia");
const BY_NAME = COUNTRIES.map((nation, id) => ({ ...nation, id })).sort((a, b) => a.name.localeCompare(b.name));

export function NationPicker() {
  const [chosen, setChosen] = useState(FIRST);
  const { name, kit, lineup } = COUNTRIES[chosen];
  const animals = lineup.map((key) => ANIMALS[key].name);

  return (
    <section id="nations" className="site-nations" style={{ "--shirt": kit.jersey, "--ink": inkOn(kit.jersey) } as CSSProperties} aria-labelledby="nations-title">
      <div className="site-wide">
        <header className="site-heading">
          <h2 id="nations-title">Every nation brings its own animals</h2>
          <p>48 nations and 214 animals, each with its own shape, coat and run. Tap a badge to meet the squad.</p>
        </header>

        <div className="site-badges" role="group" aria-label="Choose a nation">
          {BY_NAME.map(({ name: nation, id, kit: colours }) => (
            <button key={id} type="button" aria-pressed={id === chosen} aria-label={nation} title={nation} onClick={() => setChosen(id)}>
              <Crest kit={colours} size={40} />
            </button>
          ))}
        </div>

        <div className="site-squad">
          <div className="site-squad-name">
            <Crest kit={kit} size={92} />
            <h3 aria-live="polite">{name}</h3>
            <a className="site-cta" href={quickPlayUrl(chosen)}><Icon name="ball" size={26} />Play as {name}</a>
          </div>
          <ul>
            {lineup.map((key, slot) => (
              <li key={key}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/portraits/large/${key}.webp`} alt="" width={256} height={256} loading="lazy" decoding="async" />
                <span>{animals[slot]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
