/**
 * A Join click may follow a reload or an invite while another socket still owns
 * this identity's membership. Recover through the ordinary authorized reducers;
 * viewing a world must never call this or take membership away from another tab.
 */
export async function joinWithMembershipRecovery(options: {
  targetMatchId: bigint;
  membershipMatchId: bigint | null;
  isCurrent: () => boolean;
  claim: (matchId: bigint) => Promise<void>;
  leave: (matchId: bigint) => Promise<void>;
  join: (matchId: bigint) => Promise<void>;
}): Promise<boolean> {
  const { targetMatchId, membershipMatchId, isCurrent, claim, leave, join } = options;
  if (!isCurrent()) return false;
  if (membershipMatchId != null && membershipMatchId !== targetMatchId) {
    // The view deliberately exposes no connection ID. Rejoining the old match
    // claims it for this connection before leaveMatch's ownership check. It is
    // also safe when this socket already owns that membership.
    await claim(membershipMatchId);
    if (!isCurrent()) return false;
    await leave(membershipMatchId);
    if (!isCurrent()) return false;
  }
  await join(targetMatchId);
  return isCurrent();
}
