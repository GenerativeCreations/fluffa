import { parseMatchId } from "./matchSelection";

export type InviteInputError = "empty" | "foreign-origin" | "missing-match" | "invalid-match";

export type InviteInputResult =
  | { ok: true; matchId: bigint }
  | { ok: false; code: InviteInputError; message: string };

const INVITE_ERRORS: Record<InviteInputError, string> = {
  empty: "Enter a match number or invitation link.",
  "foreign-origin": "Use a FLUFFA invitation link from this site.",
  "missing-match": "That link does not include a match number.",
  "invalid-match": "Enter a valid match number or FLUFFA invitation link.",
};

function failure(code: InviteInputError): InviteInputResult {
  return { ok: false, code, message: INVITE_ERRORS[code] };
}

/** Parse a canonical u64 match number or a same-origin invitation URL. */
export function parseInviteInput(value: string, currentOrigin: string): InviteInputResult {
  const input = value.trim();
  if (!input) return failure("empty");

  const numericId = parseMatchId(input);
  if (numericId != null) return { ok: true, matchId: numericId };

  if (!/^(?:https?:\/\/|\/|\?)/i.test(input)) {
    return failure("invalid-match");
  }

  let origin: string;
  let invite: URL;
  try {
    origin = new URL(currentOrigin).origin;
    invite = new URL(input, `${origin}/`);
  } catch {
    return failure("invalid-match");
  }

  if (invite.origin !== origin || invite.username || invite.password) {
    return failure("foreign-origin");
  }

  const matchValues = invite.searchParams.getAll("match");
  if (matchValues.length === 0) return failure("missing-match");
  if (matchValues.length !== 1) return failure("invalid-match");

  const matchId = parseMatchId(matchValues[0]);
  return matchId == null ? failure("invalid-match") : { ok: true, matchId };
}
