import { expect, test } from "bun:test";
import { canChooseFormation, formationName, formationsFor } from "../client/src/state/formations";
import { useGameStore } from "../client/src/state/gameStore";

test("format names include only the authoritative supported shapes", () => {
  expect(formationsFor(5).map(f => f.name)).toEqual(["2-2"]);
  expect(formationsFor(7).map(f => f.name)).toEqual(["2-3-1"]);
  expect(formationsFor(11).map(f => f.name)).toEqual(["4-3-3", "4-4-2", "4-2-3-1"]);
  expect(formationsFor(6)).toEqual([]);
  expect(formationName(5, 2)).toBe("Unavailable");
  expect(formationName(11, 2)).toBe("4-2-3-1");
});

test("only the connected own side in a loaded lobby can choose", () => {
  for (const team of [0,1]) {
    expect(canChooseFormation("connected", "ready", 0, team, team)).toBe(true);
    expect(canChooseFormation("connected", "ready", 0, team, 1-team)).toBe(false);
    for (const phase of [1,2,3,4,5]) expect(canChooseFormation("connected", "ready", phase, team, team)).toBe(false);
    for (const status of ["connecting","disconnected","error"]) expect(canChooseFormation(status, "ready", 0, team, team)).toBe(false);
    for (const world of ["idle","loading"]) expect(canChooseFormation("connected", world, 0, team, team)).toBe(false);
  }
  expect(canChooseFormation("connected", "ready", 0, null, 0)).toBe(false);
});

test("formation snapshots reset between matches and reconnects", () => {
  for (const reset of ["resetMatchWorld","resetConnection","resetWorld"] as const) {
    useGameStore.setState({teamSize:11,team0Formation:1,team1Formation:2});
    useGameStore.getState()[reset]();
    expect(useGameStore.getState().teamSize).toBe(5);
    expect(useGameStore.getState().team0Formation).toBe(0);
    expect(useGameStore.getState().team1Formation).toBe(0);
  }
});
