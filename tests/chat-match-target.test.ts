import { expect, test } from "bun:test";
import { parseChatMatchId, validateChatMatchId } from "../services/chat-ingestion/match-target";

test("chat destination preserves exact u64 IDs including the legacy world", () => {
  for (const text of ["0", "1", "9007199254740993", "18446744073709551615"]) {
    expect(parseChatMatchId(text).toString()).toBe(text);
    expect(validateChatMatchId(BigInt(text))).toBe(BigInt(text));
  }
});

test("chat destination rejects missing, ambiguous and oversized operator settings", () => {
  for (const text of [undefined, "", "01", "-1", "+1", "1.0", "1e3", " 1", "1 ",
    "1; DROP TABLE game", "18446744073709551616", "9".repeat(10000)]) {
    expect(() => parseChatMatchId(text)).toThrow();
  }
  for (const id of [-1n, 18446744073709551616n, 1 as unknown as bigint]) {
    expect(() => validateChatMatchId(id)).toThrow();
  }
});
