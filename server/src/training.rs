//! Solo matches that teach the game: Practice (nobody plays against you) and Scrimmage (a gentle
//! live game with one lesson after another). Both are ordinary worlds with a `training_v1` row, so
//! every rule here is a small exception to the normal tick rather than a second simulation.
use super::*;

pub const PRACTICE: u8 = 0;
pub const SCRIMMAGE: u8 = 1;

/// Lesson bits, in the order Scrimmage teaches them. The client's list in state/lessons.ts matches.
pub const MOVE: u32 = 1;
pub const SPRINT: u32 = 1 << 1;
pub const PASS: u32 = 1 << 2;
pub const KICK: u32 = 1 << 3;
pub const SUPER: u32 = 1 << 4;
pub const SPIN: u32 = 1 << 5;
pub const LIFT: u32 = 1 << 6;
pub const THROUGH: u32 = 1 << 7;
pub const LOB: u32 = 1 << 8;
pub const DASH: u32 = 1 << 9;
pub const SWITCH: u32 = 1 << 10;
pub const SLIDE: u32 = 1 << 11;
pub const FOUL: u32 = 1 << 12;
pub const N_LESSONS: u8 = 13;
pub const ALL: u32 = (1 << N_LESSONS) - 1;

/// Worlds kept free for real matches, however many people are practising.
const RESERVED_WORLDS: u64 = 8;
/// A solo world nobody has touched for this long gives its place back.
const IDLE_MS: i64 = 10 * 60_000;
/// Reading a lesson is not being away, so the computer never takes the person's athlete over.
const AWAKE_MS: i64 = AFK_MS - 5_000;
const PRACTICE_GOAL_MS: i64 = 2_200;
/// How long a keeper or team-mate, and how long a standing opponent, keeps the ball in Practice.
const RETURN_MS: i64 = 500;
const DUMMY_HOLD_MS: i64 = 5_000;

/// Opponents while lessons are still going: slower and shyer than the easiest real level.
pub const GENTLE: Handicap = Handicap { pace: 0.68, bite: 0.12, wayward: 6.0, misread: 4.0 };

/// A solo teaching match. It lives exactly as long as its one player is in it.
#[spacetimedb::table(accessor = training_v1, public)]
#[derive(Clone)]
pub struct TrainingV1 {
    #[primary_key]
    pub match_id: u64,
    pub owner: Identity,
    pub mode: u8, // 0 practice, 1 scrimmage
    pub done: u32, // lesson bits the player has shown they can do
    pub active_ms: i64, // last real input, to the nearest half minute
}

pub fn of(ctx: &ReducerContext, match_id: u64) -> Option<TrainingV1> {
    ctx.db.training_v1().match_id().find(match_id)
}

/// Lessons a struck ball ticks off.
fn lessons_in(kick: &Kick) -> u32 {
    match kick.shot {
        Some(spin) => KICK | if kick.is_super { SUPER } else { 0 } | if spin != 0.0 { SPIN } else { 0 } | if kick.lofted { LIFT } else { 0 },
        None if kick.to_teammate => PASS,
        None if kick.lofted => LOB,
        None => KICK,
    }
}

pub fn learn_kick(ctx: &ReducerContext, match_id: u64, kick: &Kick) { learn(ctx, match_id, lessons_in(kick)); }

/// Tick lessons off. The last one turns a scrimmage into "next goal wins".
/// Writes the game row, so the tick must call it only after saving its own copy.
pub fn learn(ctx: &ReducerContext, match_id: u64, lessons: u32) {
    let Some(mut row) = of(ctx, match_id) else { return };
    if row.done & lessons == lessons { return; }
    row.done |= lessons;
    let finished = row.mode == SCRIMMAGE && row.done == ALL;
    ctx.db.training_v1().match_id().update(row);
    if !finished { return; }
    if let Some(mut game) = ctx.db.game().id().find(match_id) {
        game.overtime = true;
        ctx.db.game().id().update(game);
    }
}

/// What a person's running shows they know.
pub fn learned_running(players: &[Player], now: i64) -> u32 {
    let Some(me) = players.iter().find(|p| p.controller.is_some()) else { return 0 };
    let steering = vlen(me.in_x, me.in_z) > 0.3 && now >= me.slide_until_ms && now >= me.dash_until_ms;
    let pace = vlen(me.vx, me.vz);
    if !steering || pace < BASE_SPEED * 0.6 { 0 }
    else if me.sprint && me.stamina > 0.05 && pace > BASE_SPEED * 1.15 { MOVE | SPRINT } else { MOVE }
}

/// Note real input, and keep the athlete theirs while they stand and read. True once nobody has been here for ages.
pub fn keep_awake(ctx: &ReducerContext, mut row: TrainingV1, players: &mut [Player], now: i64) {
    for p in players.iter_mut().filter(|p| p.controller.is_some()) {
        if p.last_input_ms > now - AWAKE_MS {
            if p.last_input_ms > row.active_ms + 30_000 {
                row.active_ms = p.last_input_ms;
                ctx.db.training_v1().match_id().update(row.clone());
            }
        } else { p.last_input_ms = now - AWAKE_MS; }
    }
}

pub fn abandoned(row: &TrainingV1, now: i64) -> bool { now - row.active_ms > IDLE_MS }

/// Put a still ball at somebody's feet, always inside the lines: a ball served over one would go straight out again.
pub fn place_at_feet(pitch: Pitch, ball: &mut Ball, p: &Player, now: i64) {
    ball.x = clampf(p.x + p.facing.cos() * DRIBBLE_DIST, -pitch.half_x + 2.0, pitch.half_x - 2.0);
    ball.z = clampf(p.z + p.facing.sin() * DRIBBLE_DIST, -pitch.half_z + 2.0, pitch.half_z - 2.0);
    (ball.y, ball.vx, ball.vy, ball.vz) = (0.0, 0.0, 0.0, 0.0);
    ball.super_shot = false;
    ball.kill_spin();
    ball.owner = Some(p.id);
    ball.last_touch = Some(p.id);
    ball.last_touch_ms = now - RETOUCH_MS;
    ball.lock_until_ms = now + RESTART_LOCK_MS;
    ball.server_time_ms = now;
}

/// Start play with the ball at the person's feet, and room to turn: a goal may have left them in the net.
pub fn serve(ctx: &ReducerContext, match_id: u64, now: i64) {
    let Ok(pitch) = require_game_geometry(ctx, match_id) else { return };
    let Some(mut me) = players_in(ctx, match_id).into_iter().find(|p| p.controller.is_some()) else { return };
    let Some(mut ball) = ctx.db.ball().id().find(match_id) else { return };
    step_infield(pitch, &mut me);
    place_at_feet(pitch, &mut ball, &me, now);
    me.server_time_ms = now;
    persist_player(ctx, me);
    ctx.db.ball().id().update(ball);
}

fn step_infield(pitch: Pitch, p: &mut Player) {
    p.x = clampf(p.x, -pitch.half_x + 14.0, pitch.half_x - 14.0);
    p.z = clampf(p.z, -pitch.half_z + 4.0, pitch.half_z - 4.0);
    (p.vx, p.vz) = (0.0, 0.0);
}

/// How long a goal is celebrated before play goes on.
pub fn goal_pause(row: Option<&TrainingV1>) -> i64 {
    if row.is_some_and(|row| row.mode == PRACTICE) { PRACTICE_GOAL_MS } else { CELEBRATION_MS }
}

/// Practice: team-mates keep the person company, so a pass is always on. Opponents stand where they are.
pub fn stand_in(pitch: Pitch, p: &Player, players: &[Player]) -> (f32, f32, bool) {
    let Some(me) = players.iter().find(|q| q.controller.is_some() && q.team == p.team) else { return (0.0, 0.0, false) };
    let sgn = attack_goal_x(pitch, p.team).signum();
    let (ahead, across) = [(13.0, 0.0), (9.0, 13.0), (9.0, -13.0), (-11.0, 4.0)][p.slot as usize % 4];
    let x = clampf(me.x + sgn * ahead, -pitch.half_x + 6.0, pitch.half_x - 6.0);
    let z = clampf(me.z + across, -pitch.half_z + 4.0, pitch.half_z - 4.0);
    let away = dist(p.x, p.z, x, z);
    if away < 4.0 { return (0.0, 0.0, false); }
    let (dx, dz) = vnorm(x - p.x, z - p.z);
    (dx, dz, away > 16.0)
}

/// Practice: whoever else has the ball rolls it back to the person after a moment.
pub fn roll_back(ball: &mut Ball, holder: &Player, players: &[Player], now: i64) -> bool {
    let Some(me) = players.iter().find(|q| q.controller.is_some() && q.id != holder.id && available(q, now)) else { return false };
    let patience = if holder.slot != 0 && holder.team != me.team { DUMMY_HOLD_MS } else { RETURN_MS };
    if now < ball.lock_until_ms + patience || now - holder.last_kick_ms < KICK_COOLDOWN_MS { return false; }
    let (dx, dz) = vnorm(me.x - holder.x, me.z - holder.z);
    let power = pass_power(dist(holder.x, holder.z, me.x, me.z));
    (ball.vx, ball.vz) = (dx * power, dz * power);
    ball.owner = None;
    ball.last_touch = Some(holder.id);
    ball.last_touch_ms = now;
    ball.lock_until_ms = 0;
    true
}

/// A through ball always has somebody to run onto it here, or the lesson could not be learned.
pub fn runner(pitch: Pitch, passer: &Player, players: &[Player], now: i64) -> Option<ThroughBallTarget> {
    let sgn = attack_goal_x(pitch, passer.team).signum();
    players.iter().filter(|t| t.team == passer.team && t.id != passer.id && t.slot != 0 && !t.chat && available(t, now))
        .map(|t| {
            let x = clampf(t.x + sgn * THROUGH_LEAD_AHEAD, -pitch.half_x + 5.0, pitch.half_x - 5.0);
            let ahead = (t.x - passer.x) * sgn;
            (ahead - dist(passer.x, passer.z, t.x, t.z) * 0.4, ThroughBallTarget { id: t.id, x, z: t.z, openness: 0.0, ahead, line_margin: 0.0 })
        })
        .max_by(|(a, _), (b, _)| a.total_cmp(b)).map(|(_, target)| target)
}

/// Open a solo world and put the caller straight on the pitch.
#[spacetimedb::reducer]
pub fn start_training(ctx: &ReducerContext, mode: u8, name: String) -> Result<(), String> {
    if mode > SCRIMMAGE { return Err("Unknown training mode".into()); }
    let name = bounded_name(&name, "Player", 20)?;
    let connection_id = ctx.connection_id().ok_or("A live connection is required to play")?;
    if !rollout_enabled(ctx) { return Err("Training is unavailable on this server".into()); }
    let now = now_ms(ctx);
    if ctx.db.training_v1().iter().any(|row| row.owner == ctx.sender() && now - row.active_ms < 1_000) {
        return Err("Give it a second, then try again".into());
    }
    // The newest place a person presses play wins, as it does when they rejoin a match.
    if let Some(member) = ctx.db.match_member().identity().find(ctx.sender()) { release_member(ctx, &member, now); }
    if ctx.db.game().count() + RESERVED_WORLDS >= MAX_ACTIVE_WORLDS {
        return Err("Every training pitch is busy. Try again in a minute.".into());
    }
    let match_id = take_match_id(ctx)?;
    // First, so that the listing is never seen as an open match.
    ctx.db.training_v1().insert(TrainingV1 { match_id, owner: ctx.sender(), mode, done: 0, active_ms: now });
    insert_match_world(ctx, match_id, now)?;
    let mut player_id = 0;
    for mut p in players_in(ctx, match_id) {
        if p.chat { p.chat = false; p.name = format!("CPU {}", p.slot + 1); }
        if p.team == 0 && p.slot == 3 {
            p.controller = Some(ctx.sender());
            p.connection_id = Some(connection_id);
            p.name = name.clone();
            p.ready = true;
            note_activity(&mut p, now);
            player_id = p.id;
        }
        persist_player(ctx, p);
    }
    ctx.db.match_member().insert(MatchMember { identity: ctx.sender(), match_id, player_id, connection_id, joined_ms: now });
    let mut game = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    if let Some(roster) = ctx.db.roster().identity().find(ctx.sender()) { restore_saved_roster(&mut game, 0, &roster); }
    game.phase = if mode == PRACTICE { PHASE_PLAYING } else { PHASE_COUNTDOWN };
    game.pause_until = now + COUNTDOWN_MS;
    ctx.db.game().id().update(game);
    reset_kickoff(ctx, match_id, now);
    serve(ctx, match_id, now);
    sync_match_listing(ctx, match_id, now, false);
    ensure_tick_scheduled(ctx, match_id, now);
    Ok(())
}

/// Move on without doing this one.
#[spacetimedb::reducer]
pub fn skip_lesson(ctx: &ReducerContext, lesson: u8) -> Result<(), String> {
    if lesson >= N_LESSONS { return Err("Unknown lesson".into()); }
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    learn(ctx, match_id, 1 << lesson);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn athlete(id: u64, team: u8, slot: u8, x: f32, z: f32) -> Player {
        let mut p = new_player((id == 1).then_some(Identity::ZERO), "P".into(), team, slot, x, z, 1_000, 9);
        p.id = id;
        p
    }
    fn ball() -> Ball {
        Ball { id: 9, x: 0.0, z: 0.0, y: 2.0, vx: 9.0, vz: 9.0, vy: 9.0, owner: None, last_touch: None, last_touch_ms: 0,
            lock_until_ms: 0, super_shot: true, server_time_ms: 0, spin: 1.0, steer_until_ms: 5 }
    }
    const fn kick(to_teammate: bool, is_super: bool, lofted: bool, shot: Option<f32>) -> Kick { Kick { power: 1.0, to_teammate, is_super, lofted, shot } }

    #[test]
    fn each_kick_teaches_what_was_on_it() {
        assert_eq!(lessons_in(&kick(true, false, false, None)), PASS);
        assert_eq!(lessons_in(&kick(false, false, true, None)), LOB);
        assert_eq!(lessons_in(&kick(false, false, false, Some(0.0))), KICK);
        assert_eq!(lessons_in(&kick(false, true, true, Some(-0.4))), KICK | SUPER | SPIN | LIFT);
    }

    #[test]
    fn running_is_learned_by_steering_not_by_sliding() {
        let mut me = athlete(1, 0, 3, 0.0, 0.0);
        me.vx = BASE_SPEED;
        assert_eq!(learned_running(&[me.clone()], 2_000), 0);
        me.in_x = 1.0;
        assert_eq!(learned_running(&[me.clone()], 2_000), MOVE);
        me.sprint = true; me.vx = BASE_SPEED * SPRINT_MUL;
        assert_eq!(learned_running(&[me.clone()], 2_000), MOVE | SPRINT);
        me.slide_until_ms = 3_000;
        assert_eq!(learned_running(&[me], 2_000), 0);
    }

    #[test]
    fn a_ball_at_the_feet_is_still_and_theirs() {
        let (me, mut b) = (athlete(1, 0, 3, 5.0, 2.0), ball());
        place_at_feet(pitch_geometry(5, PITCH_VERSION), &mut b, &me, 4_000);
        assert_eq!((b.owner, b.vx, b.vz, b.y, b.spin), (Some(1), 0.0, 0.0, 0.0, 0.0));
        assert!(dist(b.x, b.z, me.x, me.z) < CONTROL_RADIUS);
    }

    #[test]
    fn walking_the_ball_into_the_net_does_not_score_for_ever() {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        let (mut me, mut b) = (athlete(1, 0, 3, pitch.half_x - PLAYER_RADIUS, 0.0), ball());
        place_at_feet(pitch, &mut b, &me, 4_000);
        assert!(first_field_exit(pitch, (b.x, b.y, b.z), (b.x, b.y, b.z)).is_none());
        step_infield(pitch, &mut me);
        place_at_feet(pitch, &mut b, &me, 4_000);
        assert!(b.x < pitch.half_x - 10.0 && b.x > me.x);
    }

    #[test]
    fn practice_gives_the_ball_back() {
        let players = [athlete(1, 0, 3, 0.0, 0.0), athlete(2, 1, 0, 30.0, 0.0), athlete(3, 1, 2, 10.0, 0.0)];
        let mut b = ball();
        b.lock_until_ms = 10_000;
        assert!(!roll_back(&mut b, &players[1], &players, 10_000));
        assert!(!roll_back(&mut b, &players[2], &players, 10_000 + RETURN_MS), "an opponent waits to be tackled");
        assert!(roll_back(&mut b, &players[1], &players, 10_000 + RETURN_MS));
        assert!(b.vx < 0.0 && b.owner.is_none());
    }

    #[test]
    fn a_through_ball_always_finds_somebody() {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        let players = [athlete(1, 0, 3, 0.0, 0.0), athlete(2, 0, 1, -12.0, 3.0), athlete(3, 0, 2, 9.0, -6.0), athlete(4, 0, 0, -30.0, 0.0), athlete(5, 1, 1, 3.0, 0.0)];
        let target = runner(pitch, &players[0], &players, 2_000).expect("a runner");
        assert!(target.id == 3 && target.x > 9.0);
    }

    #[test]
    fn team_mates_keep_company_and_opponents_stand() {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        let players = [athlete(1, 0, 3, 0.0, 0.0), athlete(2, 0, 1, -30.0, 0.0), athlete(3, 1, 2, 20.0, 0.0)];
        assert!(stand_in(pitch, &players[1], &players).0 > 0.5);
        assert_eq!(stand_in(pitch, &players[2], &players), (0.0, 0.0, false));
    }
}
