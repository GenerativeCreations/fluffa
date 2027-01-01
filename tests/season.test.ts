import { describe, expect, test } from "bun:test";
import { SEASONS, seasonOn } from "../client/src/state/season";
import { LED_SETS, ledPanels } from "../client/src/scene/match/ledBoards";

describe("holiday dressing", () => {
  test("each holiday starts and ends on its own days, New Year across the year's end", () => {
    const on = (month: number, day: number) => seasonOn(new Date(2027, month - 1, day, 12))?.id ?? null;
    expect([on(12, 30), on(12, 31), on(1, 1), on(1, 2), on(1, 3)]).toEqual([null, "new-year", "new-year", "new-year", null]);
    expect([on(12, 17), on(12, 18), on(12, 26), on(12, 27)]).toEqual([null, "winter", "winter", null]);
    expect([on(2, 12), on(2, 14), on(2, 15), on(10, 24), on(10, 31), on(11, 1), on(7, 1)]).toEqual([null, "valentines", null, null, "halloween", null, null]);
  });
  test("holiday boards replace sponsors without changing how many there are", () => {
    const look = { home: "#ffffff", accent: "#000000", name: "Brazil" }, usual = ledPanels(look);
    for (const season of SEASONS) {
      const dressed = ledPanels(look, season), texts = dressed.map(panel => panel.text);
      expect(dressed).toHaveLength(usual.length);
      expect(dressed.length % LED_SETS).toBe(0);
      for (const board of season.boards) expect(texts).toContain(board.text);
    }
    expect(ledPanels(look)).toEqual(usual);
  });
});
