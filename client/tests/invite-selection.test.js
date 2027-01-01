import { describe, expect, test } from "bun:test";
import { MAX_MATCH_ID } from "../src/state/matchSelection";
import { parseInviteInput } from "../src/state/inviteSelection";

const ORIGIN = "https://play.fluffa.example";

describe("landing invitation input", () => {
  test("preserves exact canonical u64 match numbers", () => {
    expect(parseInviteInput("0", ORIGIN)).toEqual({ ok: true, matchId: 0n });
    expect(parseInviteInput(MAX_MATCH_ID.toString(), ORIGIN)).toEqual({ ok: true, matchId: MAX_MATCH_ID });
    expect(parseInviteInput(" 9007199254740993 ", ORIGIN)).toEqual({ ok: true, matchId: 9007199254740993n });
  });

  test("accepts absolute and relative same-origin invitation URLs", () => {
    expect(parseInviteInput(`${ORIGIN}/?match=9007199254740993`, ORIGIN)).toEqual({
      ok: true,
      matchId: 9007199254740993n,
    });
    expect(parseInviteInput("/?match=42", `${ORIGIN}/`)).toEqual({ ok: true, matchId: 42n });
    expect(parseInviteInput("?match=7", ORIGIN)).toEqual({ ok: true, matchId: 7n });
  });

  test("rejects foreign origins, including scheme and port changes", () => {
    for (const value of [
      "https://other.example/?match=1",
      "http://play.fluffa.example/?match=1",
      "https://play.fluffa.example:8443/?match=1",
      "https://user@play.fluffa.example/?match=1",
    ]) {
      expect(parseInviteInput(value, ORIGIN)).toMatchObject({ ok: false, code: "foreign-origin" });
    }
  });

  test("rejects absent, duplicate, and noncanonical match values", () => {
    expect(parseInviteInput("", ORIGIN)).toMatchObject({ ok: false, code: "empty" });
    expect(parseInviteInput(`${ORIGIN}/play`, ORIGIN)).toMatchObject({ ok: false, code: "missing-match" });
    expect(parseInviteInput(`${ORIGIN}/?match=1&match=2`, ORIGIN)).toMatchObject({ ok: false, code: "invalid-match" });
    for (const value of ["01", "+1", "-1", "1.0", (MAX_MATCH_ID + 1n).toString(), `${ORIGIN}/?match=01`]) {
      expect(parseInviteInput(value, ORIGIN), value).toMatchObject({ ok: false, code: "invalid-match" });
    }
  });
});
