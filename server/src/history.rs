//! What is kept about every finished match, for match history and leaderboards later on. Both
//! result tables are private: nothing here reaches a client until a feature decides who may see it.
//! Practice and Scrimmage are never recorded.
use super::*;

pub const LOST: u8 = 0;
pub const WON: u8 = 1;
pub const DREW: u8 = 2;

/// Looking in on a match for less than this, without scoring, is not taking part in it.
const BRIEF_S: u32 = 10;

/// One finished match.
#[spacetimedb::table(accessor = match_result_v1)]
#[derive(Clone)]
pub struct MatchResultV1 {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub match_id: u64, // the lobby it was played in; a rematch there is another result
    pub ended_ms: i64,
    pub played_s: u32,
    pub team_size: u8,
    pub level: u8, // computer opponents: 0 easy, 1 normal, 2 hard, 3 legend
    pub cup: bool,
    pub overtime: bool,
    pub country0: u8,
    pub country1: u8,
    pub name0: String, // custom team's name; empty when the side played as its nation
    pub name1: String,
    pub score0: u32,
    pub score1: u32,
}

/// One person's part in a finished match. Computer players are not listed. Someone who left one side
/// and came back on the other has a row for each.
#[spacetimedb::table(accessor = match_result_player_v1)]
#[derive(Clone)]
pub struct MatchResultPlayerV1 {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    #[index(btree)]
    pub result_id: u64,
    #[index(btree)]
    pub identity: Identity,
    pub name: String,
    pub team: u8,
    pub goals: u32,
    pub played_s: u32, // how much of the match they were there for
    pub outcome: u8, // how their side finished, even if they left before the end
    pub left_early: bool,
}

/// Notes on the match being played, for what its player rows cannot say at the end: who scored, who
/// arrived late and who has gone. One per person and side, dropped when the match finishes or closes.
#[spacetimedb::table(accessor = match_part_v1)]
#[derive(Clone)]
pub struct MatchPartV1 {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    #[index(btree)]
    pub match_id: u64,
    pub identity: Identity,
    pub name: String,
    pub team: u8,
    pub goals: u32,
    pub played_s: u32, // before they last left
    pub since_s: u32,  // when they last arrived, in match time
}

/// Match time gone so far.
fn elapsed_s(game: &Game) -> u32 {
    let before = if game.overtime { 2 * HALF_MS } else if game.half == 2 { HALF_MS } else { 0 };
    ((before + game.clock_ms).max(0) / 1000) as u32
}

/// Match time gone, once it has kicked off and until its result is in.
fn under_way(ctx: &ReducerContext, match_id: u64) -> Option<u32> {
    let game = ctx.db.game().id().find(match_id)?;
    matches!(game.phase, PHASE_PLAYING | PHASE_CELEBRATION | PHASE_HALFTIME).then(|| elapsed_s(&game))
}

/// Their note for this side. Without one they have been here, without scoring, since kick-off.
fn part_of(ctx: &ReducerContext, match_id: u64, identity: Identity, name: &str, team: u8) -> MatchPartV1 {
    let mut part = ctx.db.match_part_v1().match_id().filter(match_id).find(|part| part.identity == identity && part.team == team)
        .unwrap_or_else(|| ctx.db.match_part_v1().insert(MatchPartV1 { id: 0, match_id, identity, name: String::new(), team, goals: 0, played_s: 0, since_s: 0 }));
    part.name = name.into();
    part
}

pub fn scored(ctx: &ReducerContext, match_id: u64, identity: Identity, name: &str, team: u8) {
    let mut part = part_of(ctx, match_id, identity, name, team);
    part.goals += 1;
    ctx.db.match_part_v1().id().update(part);
}

/// Someone new has taken over this player during a match.
pub fn arrived(ctx: &ReducerContext, match_id: u64, identity: Identity, name: &str, team: u8) {
    let Some(now_s) = under_way(ctx, match_id) else { return };
    let mut part = part_of(ctx, match_id, identity, name, team);
    part.since_s = now_s;
    ctx.db.match_part_v1().id().update(part);
}

/// Someone is going.
pub fn left(ctx: &ReducerContext, player: &Player, identity: Identity) {
    let Some(now_s) = under_way(ctx, player.match_id) else { return };
    let mut part = part_of(ctx, player.match_id, identity, &player.name, player.team);
    part.played_s += now_s.saturating_sub(part.since_s);
    part.since_s = now_s;
    if part.goals == 0 && part.played_s < BRIEF_S { ctx.db.match_part_v1().id().delete(part.id); }
    else { ctx.db.match_part_v1().id().update(part); }
}

pub fn forget(ctx: &ReducerContext, match_id: u64) {
    for part in ctx.db.match_part_v1().match_id().filter(match_id).collect::<Vec<_>>() {
        ctx.db.match_part_v1().id().delete(part.id);
    }
}

fn outcome(winner: Option<u8>, team: u8) -> u8 {
    match winner { None => DREW, Some(side) if side == team => WON, Some(_) => LOST }
}

/// Everyone who took part: those still playing, then those who left that side and never came back to it.
fn people(players: &[Player], parts: &[MatchPartV1], winner: Option<u8>, total_s: u32) -> Vec<MatchResultPlayerV1> {
    let mut rows: Vec<MatchResultPlayerV1> = Vec::new();
    for player in players {
        let Some(identity) = player.controller else { continue };
        let part = parts.iter().find(|part| part.identity == identity && part.team == player.team);
        let (goals, played_s) = part.map_or((0, total_s), |part| (part.goals, part.played_s + total_s.saturating_sub(part.since_s)));
        rows.push(MatchResultPlayerV1 { id: 0, result_id: 0, identity, name: player.name.clone(), team: player.team,
            goals, played_s, outcome: outcome(winner, player.team), left_early: false });
    }
    for part in parts {
        if rows.iter().any(|row| row.identity == part.identity && row.team == part.team) { continue; }
        rows.push(MatchResultPlayerV1 { id: 0, result_id: 0, identity: part.identity, name: part.name.clone(), team: part.team,
            goals: part.goals, played_s: part.played_s, outcome: outcome(winner, part.team), left_early: true });
    }
    rows
}

fn total_s(game: &Game) -> u32 { if game.overtime { elapsed_s(game) } else { (2 * HALF_MS / 1000) as u32 } }

fn result(game: &Game, now: i64) -> MatchResultV1 {
    let named = |custom: bool, name: &str| if custom { name.to_string() } else { String::new() };
    MatchResultV1 {
        id: 0, match_id: game.id, ended_ms: now,
        played_s: total_s(game),
        team_size: game.team_size, level: game.level, cup: game.cup_side != 0, overtime: game.overtime,
        country0: game.team0_country, country1: game.team1_country,
        name0: named(game.team0_custom, &game.team0_name), name1: named(game.team1_custom, &game.team1_name),
        score0: game.score0, score1: game.score1,
    }
}

/// Keep the result at the final whistle. A match nobody took part in leaves nothing behind.
pub fn record(ctx: &ReducerContext, match_id: u64, winner: Option<u8>) {
    let parts: Vec<MatchPartV1> = ctx.db.match_part_v1().match_id().filter(match_id).collect();
    forget(ctx, match_id);
    let Some(game) = ctx.db.game().id().find(match_id) else { return };
    let rows = people(&players_in(ctx, match_id), &parts, winner, total_s(&game));
    if rows.is_empty() { return; }
    let saved = ctx.db.match_result_v1().insert(result(&game, now_ms(ctx)));
    for row in rows { ctx.db.match_result_player_v1().insert(MatchResultPlayerV1 { result_id: saved.id, ..row }); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn who(byte: u8) -> Identity { Identity::from_byte_array([byte; 32]) }

    fn part(byte: u8, team: u8, goals: u32, played_s: u32, since_s: u32) -> MatchPartV1 {
        MatchPartV1 { id: 0, match_id: 1, identity: who(byte), name: format!("P{byte}"), team, goals, played_s, since_s }
    }

    fn player(byte: Option<u8>, team: u8) -> Player {
        // Whatever the athlete's own tally says, a person is only credited with what they scored.
        Player { controller: byte.map(who), team, goals: 9, name: "Now".into(), ..new_player(None, String::new(), 0, 1, 0.0, 0.0, 1_000, 0) }
    }

    fn brief(rows: &[MatchResultPlayerV1]) -> Vec<(Identity, u8, u32, u32, u8, bool)> {
        rows.iter().map(|r| (r.identity, r.team, r.goals, r.played_s, r.outcome, r.left_early)).collect()
    }

    #[test]
    fn everyone_who_took_part_is_listed() {
        let rows = people(&[player(Some(1), 0), player(None, 0), player(Some(2), 1), player(Some(4), 1)],
            &[part(1, 0, 2, 0, 0), part(3, 1, 1, 50, 50), part(4, 1, 0, 30, 200)], Some(0), 240);
        assert_eq!(brief(&rows), [(who(1), 0, 2, 240, WON, false), (who(2), 1, 0, 240, LOST, false),
            (who(4), 1, 0, 70, LOST, false), (who(3), 1, 1, 50, LOST, true)]);
        assert_eq!((rows[0].name.as_str(), rows[3].name.as_str()), ("Now", "P3"));
    }

    #[test]
    fn changing_sides_keeps_each_sides_goals_and_result_apart() {
        let rows = people(&[player(Some(1), 1)], &[part(1, 0, 2, 100, 100), part(1, 1, 0, 0, 110)], Some(1), 240);
        assert_eq!(brief(&rows), [(who(1), 1, 0, 130, WON, false), (who(1), 0, 2, 100, LOST, true)]);
    }

    #[test]
    fn a_draw_is_nobodys_win_and_an_empty_match_lists_nobody() {
        let rows = people(&[player(Some(1), 0)], &[part(2, 1, 0, 60, 60)], None, 240);
        assert!(rows.iter().all(|row| row.outcome == DREW));
        assert!(people(&[player(None, 0)], &[], Some(0), 240).is_empty());
    }
}
