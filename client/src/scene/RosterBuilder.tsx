"use client";

import { useEffect, useRef, useState } from "react";
import { Portrait } from "./hud/Portrait";
import { ANIMAL_KEYS, ANIMALS, KIT_PRESETS } from "@/state/countries";
import { setTeamRoster } from "@/net/spacetime";
import { useGameStore } from "@/state/gameStore";
import { openModalDialog } from "./modalDialog";

// Draft the active match format; saved larger squads keep their reserves server-side.
export function RosterBuilder({
  initial,
  onClose,
}: {
  initial?: { animals: number[]; kit: number; name: string };
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (dialog.current && closeButton.current) return openModalDialog(dialog.current, closeButton.current);
  }, []);
  const teamSize = useGameStore((s) => s.teamSize);
  const [picks, setPicks] = useState<number[]>((initial?.animals ?? []).slice(0, teamSize));
  const [kit, setKit] = useState(initial?.kit ?? 0);
  const [name, setName] = useState(initial?.name ?? "");
  const [saving, setSaving] = useState(false);
  const error = useGameStore((s) => s.actionError);

  const toggle = (i: number) =>
    setPicks((prev) =>
      prev.includes(i) ? prev.filter((x) => x !== i) : prev.length < teamSize ? [...prev, i] : prev,
    );

  const save = async () => {
    if (!saving && picks.length === teamSize) {
      setSaving(true);
      const accepted = await setTeamRoster(picks, kit, name.trim() || "Custom XI");
      setSaving(false);
      if (accepted) onClose();
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="squad-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="fluffa-menu fluffa-panel fluffa-builder m-auto space-y-3 overflow-y-auto p-5 backdrop:bg-[#0b1322]/70"
      style={{
        width: "min(720px, calc(100vw - var(--fluffa-safe-left) - var(--fluffa-safe-right) - 24px))",
        maxHeight: "calc(100dvh - var(--fluffa-safe-top) - var(--fluffa-safe-bottom) - 24px)",
      }}
    >
        <div className="flex items-center justify-between">
          <h2 id="squad-title" className="text-2xl font-black italic">Build your squad</h2>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            className="fluffa-ghost"
            aria-label="close"
          >
            ✕
          </button>
        </div>
        <p className="text-sm text-white/75">
          Name your team, draft {teamSize} animals ({picks.length}/{teamSize}) from any nation, and pick a kit.
        </p>

        {/* team name */}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Team name"
          aria-label="Team name"
          maxLength={16}
          className="fluffa-field w-full"
        />

        {/* selected lineup */}
        <div className="flex min-h-[28px] flex-wrap gap-1.5">
          {picks.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => toggle(i)}
              className="flex items-center gap-1.5 rounded-full bg-[#ffd93b] py-0.5 pl-0.5 pr-3 text-xs font-bold text-[#141b2b] hover:bg-[#ffe677]"
            >
              <Portrait animal={ANIMALS[ANIMAL_KEYS[i]]} color={KIT_PRESETS[kit].kit.jersey} size={32} />
              {ANIMALS[ANIMAL_KEYS[i]].name} ✕
            </button>
          ))}
          {picks.length === 0 && <span className="text-xs text-white/60">no animals picked yet</span>}
        </div>

        {/* kit presets */}
        <div className="flex flex-wrap gap-1.5">
          {KIT_PRESETS.map((k, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setKit(i)}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] text-white transition ${
                kit === i ? "border-[#ffd93b] bg-white/15" : "border-white/15 hover:bg-white/5"
              }`}
            >
              <span className="h-3 w-3 rounded-full" style={{ background: k.kit.jersey }} />
              {k.name}
            </button>
          ))}
        </div>

        {/* animal grid */}
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          {ANIMAL_KEYS.map((key, i) => {
            const sel = picks.includes(i);
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggle(i)}
                className={`flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 pb-1.5 pt-2 text-center text-[11px] leading-tight transition ${
                  sel
                    ? "bg-[#ffd93b] font-bold text-[#141b2b]"
                    : "bg-white/10 text-white hover:bg-white/20"
                }`}
              >
                <Portrait animal={ANIMALS[key]} color={sel ? KIT_PRESETS[kit].kit.jersey : "#3a4a6b"} size={60} lazy />
                {ANIMALS[key].name}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={saving || picks.length !== teamSize}
          onClick={save}
          className="fluffa-cta w-full"
        >
          {saving ? "Saving squad…" : `Save & field this squad (${picks.length}/${teamSize})`}
        </button>
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    </dialog>
  );
}
