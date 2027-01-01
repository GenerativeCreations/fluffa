import { expect, test } from "bun:test";
import { joinWithMembershipRecovery } from "../src/state/membershipRecovery";
function setup(member = 3n, target = 4n) {
  let current = true;
  let membership = member;
  let owner = "old connection";
  const actions = [];
  const options = {
    targetMatchId: target,
    membershipMatchId: member,
    isCurrent: () => current,
    claim: async (id) => {
      actions.push(`claim ${id}`);
      if (membership !== id)
        throw Error("membership changed");
      owner = "new connection";
    },
    leave: async (id) => {
      actions.push(`leave ${id}`);
      if (membership !== id || owner !== "new connection")
        throw Error("not owner");
      membership = null;
    },
    join: async (id) => {
      actions.push(`join ${id}`);
      if (membership != null && membership !== id)
        throw Error("Leave your current match before joining another");
      membership = id;
      owner = "new connection";
    }
  };
  return { options, actions, cancel: () => {
    current = false;
  }, membership: () => membership, owner: () => owner };
}
test("direct invite recovers another connection's membership before joining the selected world", async () => {
  const s = setup();
  expect(await joinWithMembershipRecovery(s.options)).toBe(true);
  expect(s.actions).toEqual(["claim 3", "leave 3", "join 4"]);
  expect(s.membership()).toBe(4n);
});
test("same-match reconnect reclaims directly and does not release the athlete", async () => {
  const s = setup(3n, 3n);
  expect(await joinWithMembershipRecovery(s.options)).toBe(true);
  expect(s.actions).toEqual(["join 3"]);
});
test("fresh identity joins directly and u64 match IDs stay exact", async () => {
  const s = setup(null, 18446744073709551615n);
  expect(await joinWithMembershipRecovery(s.options)).toBe(true);
  expect(s.actions).toEqual(["join 18446744073709551615"]);
});
test("loading membership projection, stale selection or disconnected socket cannot start recovery", async () => {
  const s = setup();
  s.cancel();
  expect(await joinWithMembershipRecovery(s.options)).toBe(false);
  expect(s.actions).toEqual([]);
  expect(s.owner()).toBe("old connection");
});
test("failed reclaim does not release or join any world", async () => {
  const s = setup();
  s.options.claim = async () => {
    throw Error("old match unavailable");
  };
  await expect(joinWithMembershipRecovery(s.options)).rejects.toThrow("old match unavailable");
  expect(s.membership()).toBe(3n);
  expect(s.actions).toEqual([]);
});
test("failed leave preserves the old membership and never attempts the target join", async () => {
  const s = setup();
  s.options.leave = async () => {
    throw Error("leave denied");
  };
  await expect(joinWithMembershipRecovery(s.options)).rejects.toThrow("leave denied");
  expect(s.actions).toEqual(["claim 3"]);
  expect(s.membership()).toBe(3n);
  expect(s.owner()).toBe("new connection");
});
for (const stage of ["claim", "leave", "join"]) {
  test(`a navigation/disconnect during ${stage} cancels later reducers`, async () => {
    const s = setup();
    const original = s.options[stage];
    s.options[stage] = async (id) => {
      await original(id);
      s.cancel();
    };
    expect(await joinWithMembershipRecovery(s.options)).toBe(false);
    expect(s.actions).toEqual(stage === "claim" ? ["claim 3"] : stage === "leave" ? ["claim 3", "leave 3"] : ["claim 3", "leave 3", "join 4"]);
  });
}
test("target refusal is preserved after a successful release, without joining a different match", async () => {
  const s = setup();
  s.options.join = async () => {
    throw Error("No playable slot is available; watch until the next lobby");
  };
  await expect(joinWithMembershipRecovery(s.options)).rejects.toThrow("No playable slot");
  expect(s.membership()).toBeNull();
  expect(s.actions).toEqual(["claim 3", "leave 3"]);
});
