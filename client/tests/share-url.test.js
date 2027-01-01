import { describe, expect, test } from "bun:test";
import { MAX_MATCH_ID } from "../src/state/matchSelection";
import { canonicalShareUrl } from "../src/state/shareUrl";

describe("canonical match share URL", () => {
  test("uses the exact selected u64 match rather than a stale URL value", () => {
    expect(canonicalShareUrl(
      "https://play.fluffa.example/watch?match=7&quality=high#score",
      "9007199254740993",
    )).toBe("https://play.fluffa.example/watch?match=9007199254740993&quality=high#score");
    expect(canonicalShareUrl("https://play.fluffa.example/", MAX_MATCH_ID.toString())).toBe(
      `https://play.fluffa.example/?match=${MAX_MATCH_ID}`,
    );
  });

  test("rejects absent, malformed, and overflowing store IDs", () => {
    for (const id of [null, "", "01", "+1", (MAX_MATCH_ID + 1n).toString()]) {
      expect(canonicalShareUrl("https://play.fluffa.example/?match=5", id)).toBeNull();
    }
    expect(canonicalShareUrl("not a URL", "5")).toBeNull();
  });
});
