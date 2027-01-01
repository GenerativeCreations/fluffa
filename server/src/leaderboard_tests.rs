use super::*;
use std::collections::BTreeMap;

fn profile(id: u16) -> Profile {
    let mut bytes = [0; 32];
    bytes[..2].copy_from_slice(&id.to_le_bytes());
    Profile { identity: Identity::from_byte_array(bytes), name: format!("player{id}"), goals: 0, matches: 0, wins: 0 }
}

// Independent complete sort: tuple ordering rather than the production comparator.
fn oracle(rows: &BTreeMap<Identity, Profile>) -> Vec<LeaderboardEntry> {
    let mut all: Vec<_> = rows.values().collect();
    all.sort_by_key(|row| (std::cmp::Reverse(row.wins), std::cmp::Reverse(row.goals), row.identity));
    all.into_iter().take(5).enumerate().map(|(rank, row)| LeaderboardEntry {
        rank: rank as u8, identity: row.identity, name: row.name.clone(), goals: row.goals, matches: row.matches, wins: row.wins,
    }).collect()
}

#[test]
fn every_monotone_writer_prefix_matches_full_sort() {
    let mut rows = BTreeMap::new();
    let mut top = Vec::new();
    let mut rng = 20261024u64;
    for step in 0..4096 {
        rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1);
        let id = ((rng >> 32) % 64) as u16;
        let seed = profile(id);
        let row = rows.remove(&seed.identity).unwrap_or(seed);
        let name = format!("name{step}");
        let updated = if step % 3 == 0 { profile_goal(row, name) }
            else { profile_finish(row, name, step % 4 == 0) };
        consider_leaderboard(&mut top, leaderboard_candidate(&updated));
        rows.insert(updated.identity, updated);
        assert_eq!(top, oracle(&rows), "prefix {step}");
        assert!(top.len() <= 5);
    }
}

#[test]
fn numeric_identity_ties_do_not_use_little_endian_lexical_order() {
    let mut top = Vec::new();
    for id in [256, 257, 2, 1, 258, 3] { consider_leaderboard(&mut top, leaderboard_candidate(&profile(id))); }
    let expected: Vec<_> = [1, 2, 3, 256, 257].map(|id| profile(id).identity).into();
    assert_eq!(top.iter().map(|row| row.identity).collect::<Vec<_>>(), expected);
}

#[test]
fn saturation_and_nonranking_fields_remain_current() {
    let mut row = profile(1);
    row.goals = u32::MAX; row.matches = u32::MAX; row.wins = u32::MAX;
    let row = profile_finish(profile_goal(row, "goal".into()), "final".into(), true);
    assert_eq!((row.goals, row.matches, row.wins), (u32::MAX, u32::MAX, u32::MAX));
    assert_eq!(row.name, "final");
    let mut top = Vec::new();
    consider_leaderboard(&mut top, leaderboard_candidate(&row));
    let row = profile_finish(row, "renamed".into(), false);
    consider_leaderboard(&mut top, leaderboard_candidate(&row));
    assert_eq!(top.len(), 1);
    assert_eq!(top[0].name, "renamed");
}

#[test]
fn outsider_does_not_change_projection_and_incumbent_refreshes_without_reordering() {
    let mut top = Vec::new();
    for id in 1..=5 { let mut row = profile(id); row.wins = 10; consider_leaderboard(&mut top, leaderboard_candidate(&row)); }
    let original = top.clone();
    consider_leaderboard(&mut top, leaderboard_candidate(&profile(6)));
    assert_eq!(top, original); // publisher compares full rows and emits no writes
    let mut incumbent = profile(3); incumbent.wins = 10;
    incumbent = profile_finish(incumbent, "display only".into(), false);
    consider_leaderboard(&mut top, leaderboard_candidate(&incumbent));
    assert_eq!(top[2].matches, 1);
    assert_eq!(top[2].name, "display only");
    assert_eq!(top.iter().map(|r| r.identity).collect::<Vec<_>>(), original.iter().map(|r| r.identity).collect::<Vec<_>>());
}

#[test]
fn multiwrite_goal_then_fulltime_batch_matches_bootstrap() {
    let mut rows = BTreeMap::new(); let mut top = Vec::new();
    for id in 0..22 {
        let row = profile_goal(profile(id), format!("goal{id}"));
        consider_leaderboard(&mut top, leaderboard_candidate(&row));
        rows.insert(row.identity, row);
    }
    for id in 0..22 {
        let identity = profile(id).identity;
        let row = profile_finish(rows.remove(&identity).unwrap(), format!("final{id}"), id % 2 == 0);
        consider_leaderboard(&mut top, leaderboard_candidate(&row)); rows.insert(identity, row);
        assert_eq!(top, oracle(&rows));
    }
    let mut bootstrap = Vec::new();
    // Different scan order must produce the same result.
    for row in rows.values().rev() { consider_leaderboard(&mut bootstrap, leaderboard_candidate(row)); }
    assert_eq!(top, bootstrap);
}
