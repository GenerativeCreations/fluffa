const MAX_MATCH_ID = 18_446_744_073_709_551_615n;

/** Operator configuration only; chat messages never select the destination. */
export function parseChatMatchId(value: string | undefined): bigint {
  if (value == null || value.length > 20 || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new Error("Set FLUFFA_CHAT_MATCH_ID to one canonical decimal match ID");
  }
  const id = BigInt(value);
  if (id > MAX_MATCH_ID) throw new Error("FLUFFA_CHAT_MATCH_ID must fit u64");
  return id;
}

export function validateChatMatchId(id: bigint): bigint {
  if (typeof id !== "bigint" || id < 0n || id > MAX_MATCH_ID) {
    throw new Error("The configured match ID must be a u64 bigint");
  }
  return id;
}
