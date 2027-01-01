//! Fluffa — server-authoritative module (SpacetimeDB 2.6.x).
//!
//! The simulation is driven entirely by the scheduled `game_tick` reducer;
//! client-callable reducers only record *intent*, and `game_tick` rejects direct
//! client invocation, so a client cannot speed-hack the sim. Movement, kick
//! power, possession, slide steals, the kaboom power-up, overtime, stats — all
//! computed server-side from real elapsed time.

mod ai_keeper_dive;
mod curl;
mod history;
mod names;
mod registry;
mod training;
mod pitch_geometry;
use pitch_geometry::{Pitch, PITCH_VERSION, pitch_geometry, try_pitch_geometry};
use training::training_v1;
use registry::{N_ANIMALS, N_COUNTRIES, NATIONAL_LINEUPS};

use spacetimedb::rand::Rng;
use spacetimedb::{ConnectionId, Identity, ReducerContext, ScheduleAt, SpacetimeType, Table, ViewContext};
use std::time::Duration;

// ---- Tunables -------------------------------------------------------------

const TICK_HZ: u64 = 25;

// Only historical unit fixtures use fixed legacy dimensions. Production uses Game geometry.
#[cfg(test)]
const FIELD_HALF_X: f32 = 80.0;
#[cfg(test)]
const FIELD_HALF_Z: f32 = 50.0;
const GOAL_HALF_Z: f32 = 9.0;
const BALL_RADIUS: f32 = 0.6;
const PLAYER_RADIUS: f32 = 1.2;

const BASE_SPEED: f32 = 14.0;
const SPRINT_MUL: f32 = 1.55;
const RUN_ACCEL: f32 = 78.0; // units/s^2: a standing player is at a full jog in about a fifth of a second
const RUN_BRAKE: f32 = 62.0; // stopping takes slightly longer, so a runner plants and slides
const BURST_ACCEL: f32 = 260.0; // dashes and lunges still feel immediate
const TIRED_MUL: f32 = 0.9;
const DRIBBLE_MUL: f32 = 0.92;

const PICKUP_RADIUS: f32 = 2.2; // reach for a manual kick when not the controller
const DRIBBLE_DIST: f32 = 1.7; // where a kick spawns relative to the kicker
const RETOUCH_MS: i64 = 250;
const RESTART_LOCK_MS: i64 = 1300; // set-piece possession lock — can't be stolen for this long
const LOBBY_AFK_MS: i64 = 30_000;
const AFK_MS: i64 = 15_000; // a controlled player idle this long is bot-driven until they act again
const LOBBY_EXPIRY_MS: i64 = 10 * 60_000;
const OWNED_LOBBY_EXPIRY_MS: i64 = 30 * 60_000; // a link somebody sent keeps working while their friend finds the time

// Touch-dribble model (no glue): the ball is always a free physics object.
const CONTROL_RADIUS: f32 = 3.0; // within this, you control a (slow enough) ball
const CONTROL_KEEP: f32 = 1.6; // the current owner keeps a little extra reach (hysteresis)
const STEAL_REACH: f32 = 1.5; // on your feet you have to get a boot to the ball, not just stand near it
const STEAL_MARGIN: f32 = 0.8; // an opponent must be this much closer to wrest control
const CONTROL_TAKE_MAX: f32 = 33.0; // a faster ball (a kick in flight) can't be freshly trapped
const KEEPER_REACH: f32 = 2.5; // a keeper smothers loose shots from a wider radius than field players
const KEEPER_DIVE_REACH: f32 = 3.1; // ...and a full-stretch dive reaches further still (but a well-placed shot still beats it)
const KEEPER_BEND_DIVE: f32 = 12.0; // the furthest across a keeper throws themselves at a curling shot
const KEEPER_BEND_MS: i64 = 200; // before a keeper sees that a shot is curling and sets off after it
const KEEPER_DIVE_CD_MS: i64 = 750; // keeper can re-set after a dive sooner than a field slide
const FIRST_TOUCH_MS: i64 = 450; // a player who has just won the ball gets one touch before a challenge
const DRIBBLE_GRIP: f32 = 0.35; // how firmly touches steer the ball (sharp turns spill it)
const DRIBBLE_LEAD: f32 = 1.7; // a jogging carrier keeps the ball this far ahead...
const DRIBBLE_SPRINT_LEAD: f32 = 2.5; // ...and a sprinting one knocks it further, where it can be nicked
const DRIBBLE_PULL: f32 = 6.0; // per second, how quickly touches bring the ball back to that spot

// Kicks must clearly outrun a sprint (~29) so passing beats dribbling on the big pitch.
const KICK_POWER: f32 = 48.0;
const PASS_POWER: f32 = 36.0;
const PASS_ARRIVE_SPEED: f32 = 22.0; // pace a measured pass still carries when it reaches its receiver
const PASS_MIN_POWER: f32 = 27.0;
const PASS_MAX_POWER: f32 = 46.0;
const REACTION_MS: i64 = 280; // before the computer moves to cut out a kick it did not make
const CLEAR_DEPTH: f32 = 22.0; // only this close to their own goal...
const CLEAR_PRESSURE: f32 = 3.8; // ...and with an opponent this near does a defender hoof it
const PASS_LANE_CLEAR: f32 = 3.6; // an opponent nearer than this to the ball's path cuts the pass out
const PASS_BLOCKED_COST: f32 = 1.6; // a lane shut tight counts like aiming some 40 degrees off
const PASS_LEAD_TIME: f32 = 0.45; // lead a pass by the receiver's velocity (s)
const PASS_LEAD_AHEAD: f32 = 6.0; // ...and a few metres further upfield (into their run)
const THROUGH_POWER: f32 = 42.0; // split the gap before a recovering defender can close it
const THROUGH_LEAD_TIME: f32 = 0.80;
const THROUGH_LEAD_AHEAD: f32 = 12.0;
const COMBINATION_MS: i64 = 3_000;
const ONE_TWO_RETURN_DELAY_MS: i64 = 280;
const CROSS_ROUTINE_MS: i64 = 2_400;
const CORNER_RUNUP_MS: i64 = 600;
const CORNER_ROUTINE_MS: i64 = 4_000;
const CROSS_WIDE_Z: f32 = 18.0;
const CROSS_BOX_DEPTH: f32 = 9.0;
const CROSS_CONTACT_RANGE: f32 = 2.2;
const KICK_COOLDOWN_MS: i64 = 300;
const PASS_STEER_SAME: f32 = 0.9; // cosine: steering within about 25 degrees of the pass is not a new direction
const EARLY_TOUCH_MS: i64 = 400; // a kick pressed this long before the ball arrives still counts
const MAX_CHARGE_MS: i64 = 700;
const CHARGE_BONUS: f32 = 0.85;
const SUPER_CHARGE_FRAC: f32 = 0.8; // charge fraction that counts as a SUPER shot
const BALL_FRICTION: f32 = 0.55; // a touch less drag so passes carry across the bigger pitch
// --- Ball arc / aerial play ---
const GRAVITY: f32 = 32.0; // vertical accel pulling the ball back down
const BALL_BOUNCE: f32 = 0.55; // restitution when it lands
const AIR_DRAG: f32 = 0.10; // horizontal drag while airborne (far less than pitch friction)
const CONTROL_HEIGHT: f32 = 1.3; // ball must be at/below this to be trapped / dribbled / ground-blocked
const HEAD_MIN: f32 = 1.4; // header contact band (ball height)
const HEAD_MAX: f32 = 3.2;
const HEADER_RANGE: f32 = 1.8; // horizontal reach to win a header
const HEADER_POWER: f32 = 30.0; // pace off a header
const HEADER_RETOUCH_MS: i64 = 350; // after a header the ball can't be re-headed (stops tick-by-tick ping-pong)
const LOFT_VY: f32 = 15.0; // upward launch on a lofted pass / chip
const LOFT_CLEAR_VY: f32 = 18.0; // higher launch for a hoofed clearance
const CROSSBAR_HEIGHT: f32 = 4.0; // a ball crossing the line above this sails over the bar (no goal)

const STAMINA_DRAIN_PER_SEC: f32 = 0.12;
const STAMINA_RECOVER_PER_SEC: f32 = 0.15;

// Slide tackle
const SLIDE_MS: i64 = 360; // active lunge window
const SLIDE_CD_MS: i64 = 1500; // cooldown
const SLIDE_SPEED_MUL: f32 = 2.1; // burst speed while sliding
const SLIDE_PICKUP: f32 = 3.6; // enlarged steal radius while sliding
const SLIDE_RECOVER_MUL: f32 = 0.65; // sluggish just after a slide

// Dash (burst sprint on a cooldown — separate from stamina sprint)
const DASH_MS: i64 = 450; // burst window
const DASH_CD_MS: i64 = 3500; // cooldown
const KNOCK_ON_POWER: f32 = 32.0; // outruns the dash briefly, then friction lets the runner catch up
const DASH_MUL: f32 = 1.95; // burst speed multiplier

// Fouling — tap shoves briefly, a charged power-foul flattens for longer (+ card risk).
const FOUL_RANGE: f32 = 4.0; // reach to shove an opponent
const FOUL_CD_MS: i64 = 1400; // cooldown between fouls
const MAX_FOUL_CHARGE_MS: i64 = 650; // hold time for a full-power foul
const DOWN_MIN_MS: i64 = 350; // knock-down from a tap
const DOWN_EXTRA_MS: i64 = 1750; // extra knock-down at full charge
const KNOCK_MIN: f32 = 1.8; // shove distance from a tap
const KNOCK_EXTRA: f32 = 5.0; // extra shove at full charge
const FOUL_YELLOW_FRAC: f32 = 0.45; // power above this, if the ref sees it → yellow
const FOUL_RED_FRAC: f32 = 0.82; // power above this, if seen → straight red
#[cfg(test)]
const BENCH_Z: f32 = 56.0;

// Referee — jogs near the ball, watching through a vision cone.
const REF_FOLLOW_DIST: f32 = 20.0; // stand-off distance from the ball
const REF_SLACK: f32 = 5.0; // drift allowed before jogging back into position
const REF_SPEED: f32 = 15.0;
const REF_CONE_RANGE: f32 = 48.0;
const REF_CONE_HALF: f32 = 0.95; // half-angle of sight (~54°)

// Kaboom power-up
const KABOOM_RADIUS: f32 = 4.2;
const KABOOM_MIN_PLAYERS: usize = 4;
const KABOOM_STALL_MS: i64 = 1300;
const KABOOM_PUSH: f32 = 7.5;
const KABOOM_BALL_POP: f32 = 17.0;
const KABOOM_CD_MS: i64 = 4000;

const EMOTE_MS: i64 = 2500;
const N_LEVELS: u8 = 4;
const CUP_ROUNDS: usize = 4;
const CUP_ACTIVE: u8 = 0;
const CUP_CHAMPION: u8 = 1;
const CUP_OUT: u8 = 2;
const OVERTIME_MS: i64 = 60_000; // golden-goal time cap before a draw stands
const EVENT_TTL_MS: i64 = 8000;

const HALF_MS: i64 = 120_000;
const CELEBRATION_MS: i64 = 7_000; // the cheer, then the replay (client GOAL_SHOW_MS)
const HALFTIME_MS: i64 = 4_000;
const COUNTDOWN_MS: i64 = 3_000;
const FULLTIME_TO_LOBBY_MS: i64 = 9_000;
const CHAT_DECAY: f32 = 0.94;

// Public crowd voting is intentionally available to spectators. These launch defaults keep accepted
// votes bounded in the module; edge connection limits and Sybil resistance remain deployment controls.
const CHAT_MAX_PAYLOAD_BYTES: usize = 80;
const CHAT_VOTE_WINDOW_MS: i64 = 1_000;
const CHAT_VOTES_PER_PRINCIPAL: u16 = 4;
const CHAT_VOTES_PER_MATCH: u16 = 25;
const CHAT_BRIDGE_VOTES_PER_MATCH: u16 = CHAT_VOTES_PER_MATCH;
const CHAT_PRINCIPAL_WINDOWS_PER_MATCH: usize = 64;

// Includes the built-in match 0, so rollout can create at most 31 additional active worlds.
// This is a provisional launch ceiling and must be load-tested against the deployment shape.
const MAX_ACTIVE_WORLDS: u64 = 32;

const TEAM_SIZE: u8 = 5; // default format; Game.team_size selects 5/7/11
const N_KITS: u8 = 12; // custom kit presets (client KIT_PRESETS)
const BOT_SHOOT_RANGE: f32 = 34.0;
const SEP_DIST: f32 = 15.0; // AI keeps this much space from teammates (anti-clump)
const SEP_PUSH: f32 = 9.0;
const MARK_GOAL_SIDE_DIST: f32 = 3.5;
const DISTRIBUTION_SAFE_SPACE: f32 = 7.0;

// Match phases.
const PHASE_LOBBY: u8 = 0;
const PHASE_COUNTDOWN: u8 = 1;
const PHASE_PLAYING: u8 = 2;
const PHASE_CELEBRATION: u8 = 3;
const PHASE_HALFTIME: u8 = 4;
const PHASE_FULLTIME: u8 = 5;

// Event kinds (commentary ticker).
const EV_GOAL: u8 = 0;
const EV_TACKLE: u8 = 1;
const EV_SUPER: u8 = 2;
const EV_KABOOM: u8 = 3;
const EV_HATTRICK: u8 = 4;
const EV_THROWIN: u8 = 5;
const EV_CORNER: u8 = 6;
const EV_GOALKICK: u8 = 7;
const EV_FOUL: u8 = 8;
const EV_YELLOW: u8 = 9;
const EV_RED: u8 = 10;

// ---- Tables ---------------------------------------------------------------

#[spacetimedb::table(accessor = player, public)]
#[derive(Clone)]
pub struct Player {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub controller: Option<Identity>,
    pub name: String,
    pub team: u8,
    pub slot: u8, // lineup position 0..team_size; slot 0 is the keeper
    pub x: f32,
    pub z: f32,
    pub vx: f32,
    pub vz: f32,
    pub facing: f32,
    pub in_x: f32,
    pub in_z: f32,
    pub sprint: bool,
    pub stamina: f32,
    pub goals: u32,
    pub ready: bool,
    pub chat: bool,
    pub charge_start_ms: i64,
    pub last_kick_ms: i64,
    pub slide_until_ms: i64,
    pub slide_cd_ms: i64,
    pub dash_until_ms: i64,
    pub dash_cd_ms: i64,
    pub speed_mul: f32, // per-player run speed (randomized) — breaks symmetric volleys
    pub pass_bias: f32, // bot tendency to pass vs hold
    pub aggression: f32, // bot tendency to press / foul
    pub foul_charge_start_ms: i64, // power-foul charge (0 = not charging)
    pub foul_cd_ms: i64,
    pub downed_until_ms: i64, // knocked over → can't act until this time
    pub yellow: u8, // yellow cards (2 = sent off)
    pub red: bool, // sent off / benched
    pub emote: u8, // 0 = none, else emote id; auto-clears
    pub emote_until_ms: i64,
    pub server_time_ms: i64,
    #[default(0i64)]
    pub last_input_ms: i64, // last human input; zero only while repairing a legacy row
    #[default(0u64)]
    #[index(btree)]
    pub match_id: u64,
    /// The live session that owns this player. Clients must match both this and
    /// `controller`; identities alone do not distinguish same-token sessions.
    #[default(None::<ConnectionId>)]
    pub connection_id: Option<ConnectionId>,
    /// Cosmetic contact only: 0 = none, 1 = kick/pass/lob/knock-on, 2 = header.
    /// Belongs to this athlete row, never to its controller or cooldown state.
    #[default(0u8)]
    pub action_kind: u8,
    /// Server wall-clock contact time. Swept headers use the fractional time in
    /// the capped simulation interval ending at server_time_ms; other contacts
    /// use reducer/tick time. Clients expire poses locally; no expiry writes.
    #[default(0i64)]
    pub action_contact_ms: i64,
}

#[spacetimedb::table(accessor = ball, public)]
pub struct Ball {
    #[primary_key]
    pub id: u64,
    pub x: f32,
    pub z: f32,
    pub y: f32,  // height above the pitch (0 = on the ground)
    pub vx: f32,
    pub vz: f32,
    pub vy: f32, // vertical velocity (arc / bounce)
    pub owner: Option<u64>,
    pub last_touch: Option<u64>,
    pub last_touch_ms: i64,
    pub lock_until_ms: i64, // possession protected until this time (set pieces / fresh possession)
    pub super_shot: bool, // a super-kick is in flight (client trail FX)
    pub server_time_ms: i64,
    /// Sideways spin, -1..1: positive turns the ball from +x towards +z. Any new touch clears it.
    #[default(0.0f32)]
    pub spin: f32,
    /// Until this time the shot's kicker can still bend it by holding sideways.
    #[default(0i64)]
    pub steer_until_ms: i64,
}

impl Ball {
    /// A touch that is not a curled shot: no spin, and nobody left leaning on the last one.
    fn kill_spin(&mut self) {
        self.spin = 0.0;
        self.steer_until_ms = 0;
    }
}

#[spacetimedb::table(accessor = referee, public)]
pub struct Referee {
    #[primary_key]
    pub id: u64,
    pub x: f32,
    pub z: f32,
    pub facing: f32,
    pub server_time_ms: i64,
}

#[spacetimedb::table(accessor = game, public)]
#[derive(Clone)]
pub struct Game {
    #[primary_key]
    pub id: u64,
    pub team0_country: u8, // which nation each side represents
    pub team1_country: u8,
    pub team0_custom: bool, // side uses a custom roster instead of a nation
    pub team1_custom: bool,
    pub team0_kit: u8, // custom kit preset index
    pub team1_kit: u8,
    pub team0_animals: Vec<u8>, // custom lineup, including reserves retained across format changes
    pub team1_animals: Vec<u8>,
    pub host: u8, // home arena: 0 = team0, 1 = team1, 2 = neutral
    pub team0_name: String, // custom-team display name (empty = use the nation name)
    pub team1_name: String,
    pub score0: u32,
    pub score1: u32,
    pub phase: u8,
    pub half: u8,
    pub clock_ms: i64,
    pub pause_until: i64,
    pub overtime: bool, // golden-goal sudden death
    pub cluster_ms: i64, // kaboom stall timer
    pub kaboom_cd_ms: i64,
    pub last_tick_ms: i64,
    pub server_time_ms: i64,
    #[default(5u8)]
    pub team_size: u8, // players per side: 5 (5-a-side), 7, or 11 (full)
    #[default(0u8)]
    pub team0_formation: u8, // Lobby choice: 11v11 0=4-3-3, 1=4-4-2, 2=4-2-3-1; 5/7 use 0
    #[default(0u8)]
    pub team1_formation: u8,
    #[default(0u8)]
    pub geometry_version: u8, // 0 preserves legacy160x100; 1 is format-scaled
    #[default(0u8)]
    pub level: u8, // computer opponents: 0 easy, 1 normal, 2 hard, 3 legend
    #[default(0u8)]
    pub cup_side: u8, // 0 = friendly; otherwise 1 + the team playing its World Cup run
}

/// One person's knockout run: four opponents drawn up front, one lost match ends it.
#[spacetimedb::table(accessor = cup_run_v1, public)]
#[derive(Clone)]
pub struct CupRunV1 {
    #[primary_key]
    pub identity: Identity,
    #[index(btree)]
    pub match_id: u64,
    pub playing: bool, // this run currently decides match_id's fixture
    pub nation: u8,
    pub level: u8,
    pub opponents: Vec<u8>, // round of 16, quarter-final, semi-final, final
    pub scores: Vec<u8>,    // (for, against) for every finished round
    pub state: u8,          // 0 still in it, 1 champion, 2 knocked out
    pub titles: u32,
    pub server_time_ms: i64,
}

#[spacetimedb::table(accessor = chat_state, public)]
pub struct ChatState {
    #[primary_key]
    pub id: u64,
    pub vx: f32,
    pub vz: f32,
    pub kick: f32, // accumulated "kick"/"shoot" votes
    pub server_time_ms: i64,
}

/// Recent match events for the on-screen commentary ticker. Capped by TTL.
#[spacetimedb::table(accessor = game_event, public)]
pub struct GameEvent {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub kind: u8,
    pub team: u8,
    pub who: String,
    pub at_ms: i64,
    #[default(0u64)]
    #[index(btree)]
    pub match_id: u64,
}

/// Persistent per-identity stats for the global leaderboard.
#[spacetimedb::table(accessor = profile, public)]
#[derive(Clone)]
pub struct Profile {
    #[primary_key]
    pub identity: Identity,
    pub name: String,
    pub goals: u32,
    pub matches: u32,
    pub wins: u32,
}

/// Bounded official-client projection; canonical Profile remains public and unchanged.
#[spacetimedb::table(accessor = leaderboard_entry, public)]
#[derive(Clone, PartialEq, Debug)]
pub struct LeaderboardEntry {
    #[primary_key]
    pub rank: u8,
    pub identity: Identity,
    pub name: String,
    pub goals: u32,
    pub matches: u32,
    pub wins: u32,
}

#[spacetimedb::table(accessor = leaderboard_state)]
pub struct LeaderboardState {
    #[primary_key]
    pub id: u8,
    pub ready: bool,
    pub armed: bool,
    pub attempt: u64,
    pub armed_at_ms: i64,
}

#[spacetimedb::table(accessor = leaderboard_bootstrap, scheduled(run_leaderboard_bootstrap))]
pub struct LeaderboardBootstrap {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    pub attempt: u64,
}

/// Private persisted custom roster per identity. Reducers re-apply it on join;
/// public Game rows expose the voluntarily applied squad in full, including
/// reserves retained for later format growth. Dormant saved collections stay private.
#[spacetimedb::table(accessor = roster)]
pub struct Roster {
    #[primary_key]
    pub identity: Identity,
    pub name: String,
    pub kit: u8,
    pub animals: Vec<u8>, // saved 5/7/11 animal indices; format changes never rewrite this row
}

/// A kick asked for just before the ball arrived, played as a first-time touch if it does. Private;
/// one per person, replaced by their next one and dropped as soon as it is used or too late.
#[spacetimedb::table(accessor = early_touch_v1)]
#[derive(Clone)]
pub struct EarlyTouchV1 {
    #[primary_key]
    pub identity: Identity,
    #[index(btree)]
    pub match_id: u64,
    pub power: f32,
    pub to_teammate: bool,
    pub is_super: bool,
    pub lofted: bool,
    pub is_shot: bool,
    pub spin: f32,
    pub aim_x: f32,
    pub aim_z: f32,
    pub until_ms: i64,
}

/// A person's own pass on its way to the team-mate they now control: who is meeting it, and the way
/// they were steering as they kicked. Private; one per person, replaced by their next pass and dropped
/// as soon as the ball is touched or too late.
#[spacetimedb::table(accessor = pass_run_v1)]
#[derive(Clone)]
pub struct PassRunV1 {
    #[primary_key]
    pub identity: Identity,
    #[index(btree)]
    pub match_id: u64,
    pub passer_id: u64,
    pub receiver_id: u64,
    pub steer_x: f32,
    pub steer_z: f32,
    pub through: bool, // played ahead of them, so they never come back for it
    pub facing: f32, // the passer's, for a first-time kick with no direction held
    pub until_ms: i64,
}

/// Private, short-lived choreography for a pass and its intended run. Clients can request a
/// through-ball, but only the server chooses the runner, destination and lifetime.
#[spacetimedb::table(accessor = combination)]
#[derive(Clone)]
pub struct LegacyCombination {
    #[primary_key]
    pub team: u8,
    pub kind: u8, // 0 = through-ball run, 1 = one-two with a return pass
    pub passer_id: u64,
    pub receiver_id: u64,
    pub target_x: f32,
    pub target_z: f32,
    pub return_x: f32,
    pub return_z: f32,
    pub started_ms: i64,
    pub expires_ms: i64,
}

/// Private open-play/set-piece service choreography. Both selected AI runners attack different
/// posts; clients cannot nominate participants, destinations, timing or kick strength.
#[spacetimedb::table(accessor = cross_routine)]
#[derive(Clone)]
pub struct LegacyCrossRoutine {
    #[primary_key]
    pub team: u8,
    pub kind: u8, // 0 = open-play cross, 1 = corner routine
    pub crosser_id: u64,
    pub near_id: u64,
    pub far_id: u64,
    pub near_x: f32,
    pub near_z: f32,
    pub far_x: f32,
    pub far_z: f32,
    pub target_x: f32,
    pub target_z: f32,
    pub serve_after_ms: i64,
    pub started_ms: i64,
    pub expires_ms: i64,
}

#[spacetimedb::table(accessor = tick_timer, scheduled(game_tick))]
pub struct TickTimer {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[default(0u64)]
    #[index(btree)]
    pub match_id: u64,
}

/// Low-churn public directory metadata. Moving world state remains in filtered match tables.
#[spacetimedb::table(accessor = match_listing, public)]
#[derive(Clone)]
pub struct MatchListing {
    #[primary_key]
    pub match_id: u64,
    pub phase: u8,
    pub team_size: u8,
    pub connected_humans: u16,
    pub available_slots: u16,
    pub created_ms: i64,
    pub last_lobby_activity_ms: i64,
    pub expiry_deadline_ms: i64,
}

#[spacetimedb::table(accessor = match_owner)]
pub struct MatchOwner {
    #[primary_key]
    pub match_id: u64,
    #[index(btree)]
    pub owner: Identity,
}

/// Identity is the database-wide membership cap. The connection id makes takeover/disconnect exact.
#[spacetimedb::table(accessor = match_member)]
#[derive(Clone)]
pub struct MatchMember {
    #[primary_key]
    pub identity: Identity,
    #[index(btree)]
    pub match_id: u64,
    pub player_id: u64,
    pub connection_id: ConnectionId,
    pub joined_ms: i64,
}

/// The caller's identity-wide membership, including one held by another connection.
/// Only the match ID is exposed; the membership table and its session metadata stay private.
#[derive(SpacetimeType)]
pub struct MyMatchMembership {
    pub match_id: u64,
}

#[spacetimedb::view(accessor = my_match_membership, public)]
pub fn my_match_membership(ctx: &ViewContext) -> Option<MyMatchMembership> {
    ctx.db.match_member().identity().find(ctx.sender())
        .map(|member| MyMatchMembership { match_id: member.match_id })
}

#[spacetimedb::table(accessor = match_sequence)]
pub struct MatchSequence {
    #[primary_key]
    pub id: u8,
    pub next_match_id: u64,
}

/// There is intentionally no public reducer which enables this gate.
#[spacetimedb::table(accessor = match_rollout)]
pub struct MatchRollout {
    #[primary_key]
    pub id: u8,
    pub multi_match_enabled: bool,
}

/// One explicitly owner-authorized bridge principal per nonzero match. Match 0 has no owner and
/// deliberately receives no elevated allowance; ordinary public spectator limits still apply there.
#[spacetimedb::table(accessor = match_chat_bridge)]
pub struct MatchChatBridge {
    #[primary_key]
    pub match_id: u64,
    pub principal: Identity,
}

#[derive(Clone, Debug, SpacetimeType)]
pub struct ChatPrincipalWindow {
    pub principal: Identity,
    pub window_start_ms: i64,
    pub accepted: u16,
}

/// A single bounded row per active match avoids an attacker-created table row for every anonymous
/// identity. Expired principal windows are pruned whenever an accepted vote rewrites the row.
#[spacetimedb::table(accessor = chat_vote_quota)]
#[derive(Clone)]
pub struct ChatVoteQuota {
    #[primary_key]
    pub match_id: u64,
    pub window_start_ms: i64,
    pub accepted: u16,
    pub principals: Vec<ChatPrincipalWindow>,
}

/// One private, bounded budget row per active match. Reconnect/leave never clears it.
#[spacetimedb::table(accessor = lobby_config_quota)]
#[derive(Clone)]
pub struct LobbyConfigQuota {
    #[primary_key]
    pub match_id: u64,
    pub window_start_ms: i64,
    pub accepted: u16,
    pub principals: Vec<ChatPrincipalWindow>,
}

const CONFIG_WINDOW_MS: i64 = 10_000;
const CONFIG_PER_PRINCIPAL: u16 = 24;
const CONFIG_PER_MATCH: u16 = 64;
const CONFIG_PRINCIPAL_CAP: usize = 64;

/// Fixed windows permit a double burst at a boundary; this bounds accepted config writes,
/// not arbitrary WebSocket traffic. Errors must not rely on rolled-back quota writes.
fn admit_lobby_config(quota: &mut LobbyConfigQuota, principal: Identity, now: i64) -> Result<(), &'static str> {
    if now < quota.window_start_ms { return Err("[fluffa:config-rate-limit] clock moved backwards; retry shortly"); }
    let mut next = quota.clone();
    if now.saturating_sub(next.window_start_ms) >= CONFIG_WINDOW_MS {
        next.window_start_ms = now;
        next.accepted = 0;
        next.principals.clear();
    }
    if next.accepted >= CONFIG_PER_MATCH {
        return Err("[fluffa:config-rate-limit] lobby settings are busy; retry in 10 seconds");
    }
    if let Some(window) = next.principals.iter_mut().find(|window| window.principal == principal) {
        if window.accepted >= CONFIG_PER_PRINCIPAL {
            return Err("[fluffa:config-rate-limit] too many settings changes; retry in 10 seconds");
        }
        window.accepted += 1;
    } else {
        if next.principals.len() >= CONFIG_PRINCIPAL_CAP {
            return Err("[fluffa:config-rate-limit] lobby settings capacity reached; retry in 10 seconds");
        }
        next.principals.push(ChatPrincipalWindow { principal, window_start_ms: next.window_start_ms, accepted: 1 });
    }
    next.accepted += 1;
    *quota = next;
    Ok(())
}

fn charge_lobby_config(ctx: &ReducerContext, match_id: u64, now: i64) -> Result<(), String> {
    let existing = ctx.db.lobby_config_quota().match_id().find(match_id);
    let mut quota = existing.clone().unwrap_or(LobbyConfigQuota {
        match_id, window_start_ms: now, accepted: 0, principals: Vec::new(),
    });
    admit_lobby_config(&mut quota, ctx.sender(), now)?;
    if existing.is_some() { ctx.db.lobby_config_quota().match_id().update(quota); }
    else { ctx.db.lobby_config_quota().insert(quota); }
    Ok(())
}

// Bounded accepted-intent budgets; not a WebSocket/frame or Sybil defense.
const ACTION_WINDOW_MS: i64 = 1_000;
const ACTION_PER_PRINCIPAL: u16 = 64;
const ACTION_PER_MATCH: u16 = 768;
const MEMBERSHIP_WINDOW_MS: i64 = 10_000;
const MEMBERSHIP_PER_PRINCIPAL: u16 = 12;
const MEMBERSHIP_PER_MATCH: u16 = 64;
// At most 2*11 players, less team 1's permanently reserved chat slot. Join/transfer
// exclude chat/claimed players; format changes reject excess humans before rebuild.
const MAX_HUMAN_MEMBERS: usize = 2 * 11 - 1;
// The 1s action window may cross one 10s membership boundary. Preserve nonzero
// action history from that preceding window as well as this window's <=64 joins
// and <=21 members present at the preceding window's start. Name/takeover intents
// also consume that same membership allowance. No third window can overlap a 1s
// action window. This changes representation, not any accepted-intent rate cap.
const INTENT_PRINCIPAL_CAP: usize = 2 * MEMBERSHIP_PER_MATCH as usize + MAX_HUMAN_MEMBERS;
const ACTIVITY_REFRESH_MS: i64 = 500;
const NAME_MAX_PAYLOAD_BYTES: usize = 256;

#[derive(SpacetimeType, Clone, Debug, PartialEq, Eq)]
pub struct IntentPrincipalWindow {
    pub principal: Identity,
    pub actions: u16,
    pub memberships: u16,
}

/// Private additive state, retained across leave/reconnect, removed with its match.
#[spacetimedb::table(accessor = action_admission)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ActionAdmission {
    #[primary_key]
    pub match_id: u64,
    pub action_start_ms: i64,
    pub actions: u16,
    pub membership_start_ms: i64,
    pub memberships: u16,
    pub principals: Vec<IntentPrincipalWindow>,
}

#[derive(Clone, Copy)]
enum IntentKind { Action, Membership }

fn new_action_admission(match_id: u64, now: i64) -> ActionAdmission {
    ActionAdmission { match_id, action_start_ms: now, actions: 0,
        membership_start_ms: now, memberships: 0, principals: Vec::new() }
}

/// Fixed windows allow boundary bursts. Rejection never mutates the passed budget.
fn admit_intent(quota: &mut ActionAdmission, principal: Identity, now: i64, kind: IntentKind, members: &[Identity]) -> Result<(), &'static str> {
    if members.len() > MAX_HUMAN_MEMBERS || quota.principals.len() > INTENT_PRINCIPAL_CAP {
        return Err("[fluffa:action-rate-limit] membership accounting exceeds supported bounds");
    }
    if matches!(kind, IntentKind::Action) && !members.contains(&principal) {
        return Err("[fluffa:action-rate-limit] no current membership");
    }
    if now < quota.action_start_ms || now < quota.membership_start_ms {
        return Err("[fluffa:action-rate-limit] clock moved backwards; retry shortly");
    }
    let mut next = quota.clone();
    if now.saturating_sub(next.action_start_ms) >= ACTION_WINDOW_MS {
        next.action_start_ms = now; next.actions = 0;
        for entry in &mut next.principals { entry.actions = 0; }
    }
    if now.saturating_sub(next.membership_start_ms) >= MEMBERSHIP_WINDOW_MS {
        next.membership_start_ms = now; next.memberships = 0;
        for entry in &mut next.principals { entry.memberships = 0; }
    }
    next.principals.retain(|entry| entry.actions != 0 || entry.memberships != 0 || members.contains(&entry.principal));
    for &member in members {
        if !next.principals.iter().any(|entry| entry.principal == member) {
            // The previous implementation pruned only zero/zero entries. Thus a
            // missing legacy member has no retained charge to discard/reset.
            // Materialize all reservations, never evict a nonzero history entry.
            if next.principals.len() >= INTENT_PRINCIPAL_CAP {
                return Err("[fluffa:action-rate-limit] membership accounting exceeds supported bounds");
            }
            next.principals.push(IntentPrincipalWindow { principal: member, actions: 0, memberships: 0 });
        }
    }
    let (total, match_cap, principal_cap) = match kind {
        IntentKind::Action => (next.actions, ACTION_PER_MATCH, ACTION_PER_PRINCIPAL),
        IntentKind::Membership => (next.memberships, MEMBERSHIP_PER_MATCH, MEMBERSHIP_PER_PRINCIPAL),
    };
    if total >= match_cap { return Err("[fluffa:action-rate-limit] match is busy; retry shortly"); }
    let index = if let Some(index) = next.principals.iter().position(|entry| entry.principal == principal) {
        index
    } else {
        if next.principals.len() >= INTENT_PRINCIPAL_CAP {
            return Err("[fluffa:action-rate-limit] identity capacity reached; retry shortly");
        }
        next.principals.push(IntentPrincipalWindow { principal, actions: 0, memberships: 0 });
        next.principals.len() - 1
    };
    let accepted = match kind {
        IntentKind::Action => &mut next.principals[index].actions,
        IntentKind::Membership => &mut next.principals[index].memberships,
    };
    if *accepted >= principal_cap { return Err("[fluffa:action-rate-limit] too many intents; retry shortly"); }
    *accepted += 1;
    match kind { IntentKind::Action => next.actions += 1, IntentKind::Membership => next.memberships += 1 }
    *quota = next;
    Ok(())
}

fn charge_intent(ctx: &ReducerContext, match_id: u64, now: i64, kind: IntentKind) -> Result<(), String> {
    require_game_geometry(ctx, match_id)?;
    let existing = ctx.db.action_admission().match_id().find(match_id);
    let mut quota = existing.clone().unwrap_or_else(|| new_action_admission(match_id, now));
    // Indexed match scope, bounded even if unsupported persisted data violates
    // the normal player/chat invariant. No cross-match or auxiliary identity map.
    let members: Vec<Identity> = ctx.db.match_member().match_id().filter(match_id)
        .take(MAX_HUMAN_MEMBERS + 1).map(|member| member.identity).collect();
    admit_intent(&mut quota, ctx.sender(), now, kind, &members).map_err(str::to_string)?;
    if existing.is_some() { ctx.db.action_admission().match_id().update(quota); }
    else { ctx.db.action_admission().insert(quota); }
    Ok(())
}

fn bounded_name(raw: &str, fallback: &str, visible_chars: usize) -> Result<String, String> {
    if raw.len() > NAME_MAX_PAYLOAD_BYTES { return Err("Name exceeds 256 UTF-8 bytes".into()); }
    let clean = names::without_disruptive(raw);
    let name: String = clean.trim().chars().take(visible_chars).collect();
    // Everyone in the match reads this, so an abusive name becomes the plain one.
    Ok(if name.is_empty() || names::is_abusive(&name) { fallback.into() } else { name })
}

#[spacetimedb::table(accessor = lobby_expiry, scheduled(expire_lobby))]
pub struct LobbyExpiry {
    #[primary_key]
    #[auto_inc]
    pub scheduled_id: u64,
    pub scheduled_at: ScheduleAt,
    #[index(btree)]
    pub match_id: u64,
    pub expected_deadline_ms: i64,
}

/// Versioned match-scoped replacement for the legacy team-keyed choreography table.
#[spacetimedb::table(accessor = match_combination_v1)]
#[derive(Clone)]
pub struct MatchCombinationV1 {
    #[primary_key]
    pub scope_key: u64,
    #[index(btree)]
    pub match_id: u64,
    pub team: u8,
    pub kind: u8,
    pub passer_id: u64,
    pub receiver_id: u64,
    pub target_x: f32,
    pub target_z: f32,
    pub return_x: f32,
    pub return_z: f32,
    pub started_ms: i64,
    pub expires_ms: i64,
}

/// Versioned match-scoped replacement for the legacy team-keyed cross routine table.
#[spacetimedb::table(accessor = match_cross_routine_v1)]
#[derive(Clone)]
pub struct MatchCrossRoutineV1 {
    #[primary_key]
    pub scope_key: u64,
    #[index(btree)]
    pub match_id: u64,
    pub team: u8,
    pub kind: u8,
    pub crosser_id: u64,
    pub near_id: u64,
    pub far_id: u64,
    pub near_x: f32,
    pub near_z: f32,
    pub far_x: f32,
    pub far_z: f32,
    pub target_x: f32,
    pub target_z: f32,
    pub serve_after_ms: i64,
    pub started_ms: i64,
    pub expires_ms: i64,
}

/// Private committed crossing read; exhausted travel remains until the slide pose expires.
#[spacetimedb::table(accessor = match_ai_keeper_dive_v1)]
#[derive(Clone)]
pub struct MatchAiKeeperDiveV1 {
    #[primary_key]
    pub player_id: u64,
    #[index(btree)]
    pub match_id: u64,
    pub target_x: f32,
    pub target_z: f32,
    pub dir_x: f32,
    pub dir_z: f32,
    pub remaining_distance: f32,
    pub expected_x: f32,
    pub expected_z: f32,
    pub expires_ms: i64,
}

// ---- Helpers --------------------------------------------------------------

fn now_ms(ctx: &ReducerContext) -> i64 {
    ctx.timestamp.to_micros_since_unix_epoch() / 1000
}

fn scoped_key(match_id: u64, team: u8) -> Result<u64, String> {
    if team > 1 {
        return Err("Unknown team".into());
    }
    match_id
        .checked_mul(2)
        .and_then(|value| value.checked_add(team as u64))
        .ok_or_else(|| "Match id exceeds the supported range".into())
}

fn players_in(ctx: &ReducerContext, match_id: u64) -> Vec<Player> {
    ctx.db.player().match_id().filter(match_id).collect()
}

fn events_in(ctx: &ReducerContext, match_id: u64) -> Vec<GameEvent> {
    ctx.db.game_event().match_id().filter(match_id).collect()
}

fn combinations_in(ctx: &ReducerContext, match_id: u64) -> Vec<MatchCombinationV1> {
    ctx.db.match_combination_v1().match_id().filter(match_id).collect()
}

fn cross_routines_in(ctx: &ReducerContext, match_id: u64) -> Vec<MatchCrossRoutineV1> {
    ctx.db.match_cross_routine_v1().match_id().filter(match_id).collect()
}

fn timers_in(ctx: &ReducerContext, match_id: u64) -> Vec<TickTimer> {
    ctx.db.tick_timer().match_id().filter(match_id).collect()
}

fn members_in(ctx: &ReducerContext, match_id: u64) -> Vec<MatchMember> {
    ctx.db.match_member().match_id().filter(match_id).collect()
}

fn rollout_enabled(ctx: &ReducerContext) -> bool {
    cfg!(feature = "concurrent-matches-rollout")
        || ctx.db.match_rollout().id().find(0).is_some_and(|row| row.multi_match_enabled)
}

fn require_match_access(ctx: &ReducerContext, match_id: u64) -> Result<(), String> {
    if match_id == 0 || rollout_enabled(ctx) {
        Ok(())
    } else {
        Err("Multi-match rollout is disabled until the filtered client is deployed".into())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ChatCommand {
    Direction(i8, i8),
    Kick,
}

fn parse_chat_command(text: &str) -> Result<Option<ChatCommand>, &'static str> {
    // Check the caller-controlled payload before trimming or any case normalization. Commands are
    // ASCII, so case-insensitive comparisons avoid allocating a lowercase copy altogether.
    if text.len() > CHAT_MAX_PAYLOAD_BYTES {
        return Err("Chat command exceeds 80 bytes");
    }
    let command = text.trim();
    let parsed = if ["kick", "shoot", "k"].iter().any(|candidate| command.eq_ignore_ascii_case(candidate)) {
        Some(ChatCommand::Kick)
    } else if ["up", "w", "north"].iter().any(|candidate| command.eq_ignore_ascii_case(candidate)) {
        Some(ChatCommand::Direction(-1, -1))
    } else if ["down", "s", "south"].iter().any(|candidate| command.eq_ignore_ascii_case(candidate)) {
        Some(ChatCommand::Direction(1, 1))
    } else if ["left", "a", "west"].iter().any(|candidate| command.eq_ignore_ascii_case(candidate)) {
        Some(ChatCommand::Direction(-1, 1))
    } else if ["right", "d", "east"].iter().any(|candidate| command.eq_ignore_ascii_case(candidate)) {
        Some(ChatCommand::Direction(1, -1))
    } else {
        None
    };
    Ok(parsed)
}

fn chat_window_is_current(window_start_ms: i64, now: i64) -> bool {
    now >= window_start_ms && now.saturating_sub(window_start_ms) < CHAT_VOTE_WINDOW_MS
}

fn admit_chat_vote(
    quota: &mut ChatVoteQuota,
    principal: Identity,
    is_bridge: bool,
    now: i64,
) -> Result<(), &'static str> {
    if !chat_window_is_current(quota.window_start_ms, now) {
        quota.window_start_ms = now;
        quota.accepted = 0;
    }
    quota.principals.retain(|window| chat_window_is_current(window.window_start_ms, now));

    // Test every rejection before incrementing. Reducer errors roll back transactions, so callers must
    // never depend on a write made on an error path to retain the quota that rejected them.
    if quota.accepted >= CHAT_VOTES_PER_MATCH {
        return Err("[fluffa:chat-rate-limit] match capacity reached; retry shortly");
    }
    let principal_cap = if is_bridge { CHAT_BRIDGE_VOTES_PER_MATCH } else { CHAT_VOTES_PER_PRINCIPAL };
    if let Some(window) = quota.principals.iter_mut().find(|window| window.principal == principal) {
        if window.accepted >= principal_cap {
            return Err("[fluffa:chat-rate-limit] identity capacity reached; retry shortly");
        }
        window.accepted += 1;
    } else {
        if quota.principals.len() >= CHAT_PRINCIPAL_WINDOWS_PER_MATCH {
            return Err("[fluffa:chat-rate-limit] identity window capacity reached; retry shortly");
        }
        quota.principals.push(ChatPrincipalWindow {
            principal,
            window_start_ms: now,
            accepted: 1,
        });
    }
    quota.accepted += 1;
    Ok(())
}

fn active_world_capacity_available(active_worlds: u64) -> bool {
    active_worlds < MAX_ACTIVE_WORLDS
}

fn vlen(x: f32, z: f32) -> f32 {
    (x * x + z * z).sqrt()
}

fn vnorm(x: f32, z: f32) -> (f32, f32) {
    let l = vlen(x, z);
    if l > 1e-4 {
        (x / l, z / l)
    } else {
        (0.0, 0.0)
    }
}

fn dist(ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    vlen(ax - bx, az - bz)
}

fn clampf(v: f32, lo: f32, hi: f32) -> f32 {
    if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
    }
}

fn attack_goal_x(pitch: Pitch, team: u8) -> f32 {
    if team == 0 {
        pitch.half_x
    } else {
        -pitch.half_x
    }
}

// Aim from the free ball, at the same center plane used by boundary detection. A player
// can be several metres behind/beside its ball; using that origin changes the crossing lane.
fn goal_shot_direction(pitch: Pitch, team: u8, ball_x: f32, ball_z: f32, target_z: f32) -> (f32, f32) {
    let target_x = attack_goal_x(pitch, team).signum() * (pitch.half_x - BALL_RADIUS);
    vnorm(target_x - ball_x, target_z - ball_z)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FieldEdge { GoalLine, Touchline }

#[derive(Clone, Copy, Debug)]
struct FieldExit { edge: FieldEdge, fraction: f32, x: f32, y: f32, z: f32 }

impl FieldExit {
    fn scoring_team(self, last_touch_team: Option<u8>) -> Option<u8> {
        let attacking_team = if self.x > 0.0 { 0 } else { 1 };
        (self.edge == FieldEdge::GoalLine
            && self.z.abs() + BALL_RADIUS < GOAL_HALF_Z
            && fits_below_crossbar(self.y)
            && last_touch_team == Some(attacking_team)).then_some(attacking_team)
    }
}

fn axis_exit_fraction(start: f32, end: f32, bound: f32) -> Option<(f32, f32)> {
    // Preserve deterministic recovery for an already-outside ball (e.g. a dribble placement).
    if start.abs() > bound { return Some((0.0, start.signum() * bound)); }
    if end.abs() <= bound { return None; }
    let line = end.signum() * bound;
    Some(((line - start) / (end - start), line))
}

// Intersect the integrated segment with the first boundary. The vertical endpoint is the
// unclamped gravity step: interpolate before clamping to ground, so a late bounce cannot
// move a previously high crossing below the crossbar. Exact corner ties use the goal line.
fn first_field_exit(pitch: Pitch, start: (f32, f32, f32), end: (f32, f32, f32)) -> Option<FieldExit> {
    let x = axis_exit_fraction(start.0, end.0, pitch.half_x - BALL_RADIUS);
    let z = axis_exit_fraction(start.2, end.2, pitch.half_z - BALL_RADIUS);
    let (fraction, edge, line) = match (x, z) {
        (Some((tx, line)), Some((tz, _))) if tx <= tz => (tx, FieldEdge::GoalLine, line),
        (_, Some((tz, line))) => (tz, FieldEdge::Touchline, line),
        (Some((tx, line)), None) => (tx, FieldEdge::GoalLine, line),
        (None, None) => return None,
    };
    Some(FieldExit {
        edge,
        fraction,
        x: if edge == FieldEdge::GoalLine { line } else { start.0 + (end.0 - start.0) * fraction },
        y: (start.1 + (end.1 - start.1) * fraction).max(0.0),
        z: if edge == FieldEdge::Touchline { line } else { start.2 + (end.2 - start.2) * fraction },
    })
}

// Return the interval over which a moving point is inside a horizontal reach circle.
fn segment_circle_interval(
    start: (f32, f32),
    end: (f32, f32),
    center: (f32, f32),
    radius: f32,
) -> Option<(f32, f32)> {
    let dx = end.0 - start.0;
    let dz = end.1 - start.1;
    let fx = start.0 - center.0;
    let fz = start.1 - center.1;
    let a = dx * dx + dz * dz;
    let radius_sq = radius * radius;
    if a <= f32::EPSILON {
        return (fx * fx + fz * fz < radius_sq).then_some((0.0, 1.0));
    }
    let b = 2.0 * (fx * dx + fz * dz);
    let c = fx * fx + fz * fz - radius_sq;
    let discriminant = b * b - 4.0 * a * c;
    if discriminant <= 0.0 {
        return None; // a tangent never enters the strict reach radius
    }
    let root = discriminant.sqrt();
    let enter = ((-b - root) / (2.0 * a)).max(0.0);
    let leave = ((-b + root) / (2.0 * a)).min(1.0);
    (enter < leave).then_some((enter, leave))
}

// Intersect a linearly interpolated, unclamped lift with an allowed band. A missing
// lower bound includes negative raw lift because the physical lift is max(raw, 0).
fn linear_lift_interval(
    start: f32,
    end: f32,
    lower: Option<f32>,
    upper: f32,
) -> Option<(f32, f32)> {
    let delta = end - start;
    let mut enter = 0.0f32;
    let mut leave = 1.0f32;
    if let Some(lower) = lower {
        if start < lower {
            if end < lower { return None; }
            enter = enter.max((lower - start) / delta);
        } else if end < lower {
            leave = leave.min((lower - start) / delta);
        }
    }
    if start > upper {
        if end > upper { return None; }
        enter = enter.max((upper - start) / delta);
    } else if end > upper {
        leave = leave.min((upper - start) / delta);
    }
    (enter <= leave).then_some((enter, leave))
}

fn swept_contact_fraction(
    start: (f32, f32, f32),
    end: (f32, f32, f32),
    player: (f32, f32),
    reach: f32,
    min_lift: Option<f32>,
    max_lift: f32,
    max_lift_inclusive: bool,
) -> Option<f32> {
    let horizontal = segment_circle_interval((start.0, start.2), (end.0, end.2), player, reach)?;
    let vertical = linear_lift_interval(start.1, end.1, min_lift, max_lift)?;
    let enter = horizontal.0.max(vertical.0);
    let leave = horizontal.1.min(vertical.1);
    if enter >= leave { return None; }
    // Horizontal reach is strict, and keeper height is strict too. Sampling the open
    // interior proves this is a real interval rather than two eligibility surfaces touching.
    let probe = (enter + leave) * 0.5;
    let lift = (start.1 + (end.1 - start.1) * probe).max(0.0);
    let above_min = min_lift.is_none_or(|lower| lift >= lower);
    let below_max = if max_lift_inclusive { lift <= max_lift } else { lift < max_lift };
    (above_min && below_max).then_some(enter)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum LooseBallContactKind { Header, Block }

#[derive(Clone, Copy, Debug)]
struct LooseBallContact { kind: LooseBallContactKind, player_index: usize, fraction: f32 }

fn earlier_contact(current: Option<LooseBallContact>, candidate: LooseBallContact) -> Option<LooseBallContact> {
    match current {
        None => Some(candidate),
        Some(existing) => {
            let ordering = candidate.fraction.total_cmp(&existing.fraction)
                .then_with(|| (candidate.kind as u8).cmp(&(existing.kind as u8)))
                .then_with(|| candidate.player_index.cmp(&existing.player_index));
            if ordering.is_lt() { Some(candidate) } else { Some(existing) }
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct BallMotion {
    start: (f32, f32, f32),
    raw_endpoint: (f32, f32, f32),
    initial_velocity: (f32, f32, f32),
    dt: f32,
}

fn settle_and_decay_ball(ball: &mut Ball, dt: f32) {
    if ball.y <= 0.0 {
        ball.y = 0.0;
        if ball.vy < 0.0 {
            ball.vy = -ball.vy * BALL_BOUNCE;
            if ball.vy < 2.5 { ball.vy = 0.0; }
        }
    }
    let decay = if ball.y > 0.3 {
        (1.0 - AIR_DRAG * dt).max(0.0)
    } else {
        (1.0 - BALL_FRICTION * dt).max(0.0)
    };
    ball.vx *= decay;
    ball.vz *= decay;
    if ball.super_shot && vlen(ball.vx, ball.vz) < KICK_POWER * 0.6 {
        ball.super_shot = false;
    }
}

fn advance_free_ball(ball: &mut Ball, dt: f32) -> BallMotion {
    // Half the bend before the step and half after: the step itself stays one straight segment.
    curl::turn(ball, dt * 0.5);
    let motion = BallMotion {
        start: (ball.x, ball.y, ball.z),
        raw_endpoint: (0.0, 0.0, 0.0),
        initial_velocity: (ball.vx, ball.vy, ball.vz),
        dt,
    };
    ball.x += ball.vx * dt;
    ball.z += ball.vz * dt;
    ball.vy -= GRAVITY * dt;
    ball.y += ball.vy * dt;
    let raw_endpoint = (ball.x, ball.y, ball.z);
    curl::turn(ball, dt * 0.5);
    settle_and_decay_ball(ball, dt);
    BallMotion { raw_endpoint, ..motion }
}

fn rewind_ball_to_motion_fraction(ball: &mut Ball, motion: BallMotion, fraction: f32) {
    let elapsed = motion.dt * fraction;
    ball.x = motion.start.0 + (motion.raw_endpoint.0 - motion.start.0) * fraction;
    ball.y = (motion.start.1 + (motion.raw_endpoint.1 - motion.start.1) * fraction).max(0.0);
    ball.z = motion.start.2 + (motion.raw_endpoint.2 - motion.start.2) * fraction;
    ball.vx = motion.initial_velocity.0;
    ball.vy = motion.initial_velocity.1 - GRAVITY * elapsed;
    ball.vz = motion.initial_velocity.2;
    settle_and_decay_ball(ball, elapsed);
}

fn formation_pos(team: u8, slot: u8, count: u8) -> (f32, f32) {
    kickoff_pos(pitch_geometry(count, PITCH_VERSION), team, slot, count, 0)
}

fn kickoff_pos(pitch: Pitch, team: u8, slot: u8, count: u8, formation: u8) -> (f32, f32) {
    let role = role_anchor(count, formation, slot);
    let attack = attack_goal_x(pitch, team);
    // Compress the tactical shape into its own half, keeping the keeper on the goal line.
    let x = -attack + attack * (role.depth * 1.10).min(0.94);
    (x, role.width * (pitch.half_z - 6.0))
}

fn available(p: &Player, now: i64) -> bool {
    !p.red && now >= p.downed_until_ms
}

// A tactical decision per elapsed simulation time, independent of scheduler cadence.
fn ai_foul_probability(aggression: f32, dt: f32) -> f32 {
    let rate = 0.06 + 0.20 * clampf(aggression, 0.0, 1.0);
    -(-rate * dt.max(0.0)).exp_m1()
}

fn ai_foul_power(aggression: f32, roll: f32) -> f32 {
    let severity = clampf(roll, 0.0, 1.0);
    0.16 + 0.25 * clampf(aggression, 0.0, 1.0) + 0.48 * severity * severity
}

fn effective_ai(p: &Player, now: i64) -> bool {
    p.controller.is_none() || now.saturating_sub(p.last_input_ms) >= AFK_MS
}

// Idle crowd owners use ordinary AI tactics; live crowd intent retains action priority.
// Near-goal shot assistance has its own existing policy and does not use this gate.
fn autonomous_tactics(p: &Player, now: i64, crowd_active: bool) -> bool {
    effective_ai(p, now) && (!p.chat || !crowd_active)
}

fn crowd_interrupts_routine(players: &[Player], participants: &[u64], crowd_active: bool) -> bool {
    crowd_active && players.iter().any(|p| p.chat && participants.contains(&p.id))
}

fn human_release_held(p: &Player, now: i64, held_start_ms: i64) -> bool {
    held_start_ms > 0 && !effective_ai(p, now)
}

fn action_allowed(p: &Player, phase: u8, now: i64) -> bool {
    available(p, now) && phase == PHASE_PLAYING
}

fn fits_below_crossbar(lift: f32) -> bool {
    // Ball.y is lift from its grounded position; rendered center is lift + BALL_RADIUS.
    lift + BALL_RADIUS * 2.0 < CROSSBAR_HEIGHT
}

/// `bite` is how well the challenger's side tackles: below 1 for a computer side playing beneath full
/// strength, whose standing tackles then have to be closer to come off.
fn can_steal(owner_team: u8, team: u8, owner_dist: f32, distance: f32, sliding: bool, takeable: bool, bite: f32) -> bool {
    team != owner_team && distance <= if sliding { SLIDE_PICKUP } else { STEAL_REACH * (0.5 + 0.5 * bite.min(1.0)) }
        && (distance < owner_dist - STEAL_MARGIN || sliding) && (takeable || sliding)
}

fn playable(ctx: &ReducerContext, p: &Player, now: i64) -> bool {
    ctx.db.game().id().find(p.match_id).is_some_and(|g| try_pitch_for_game(&g).is_ok() && action_allowed(p, g.phase, now))
}

const ACTION_KICK: u8 = 1;
const ACTION_HEADER: u8 = 2;

fn record_ball_action(player: &mut Player, kind: u8, contact_ms: i64) {
    player.action_kind = kind;
    player.action_contact_ms = contact_ms;
}

fn swept_action_time(now: i64, dt: f32, fraction: f32) -> i64 {
    // Position snapshots bracket this capped step at its end, even after a
    // delayed scheduler wake. Round to the nearest millisecond and never stamp
    // beyond that endpoint. This timestamp does not feed the physics/cooldowns.
    now.saturating_sub((dt * 1_000.0 * (1.0 - fraction)).round() as i64)
}

fn can_block_ball(keeper: bool, height: f32, speed: f32) -> bool {
    if keeper { height + BALL_RADIUS < CROSSBAR_HEIGHT }
    else { height <= CONTROL_HEIGHT && speed > CONTROL_TAKE_MAX }
}

fn apply_shot_block(ball: &mut Ball, player: &Player, now: i64) {
    let keeper = player.slot == 0;
    let damp = if keeper { 0.12 } else { 0.22 };
    ball.vx *= damp;
    ball.vz *= damp;
    if keeper && ball.y > CONTROL_HEIGHT {
        ball.vy = ball.vy.min(0.0) * 0.2;
    }
    ball.super_shot = false;
    ball.kill_spin();
    ball.last_touch = Some(player.id);
    ball.last_touch_ms = now;
}

fn note_activity(p: &mut Player, now: i64) {
    // Never let an AI wind-up leak into a returning human's next release.
    if effective_ai(p, now) {
        cancel_player_actions(p);
    }
    p.last_input_ms = now;
    p.server_time_ms = now;
}

/// Replace the automatic-migration sentinel before any policy reads `last_input_ms`.
/// The empty path only scans the small match roster; it performs no writes, allocation or logging.
fn normalize_legacy_player_activity(ctx: &ReducerContext, match_id: u64, now: i64) {
    let mut legacy = ctx.db.player().match_id().filter(match_id).filter(|p| p.last_input_ms == 0);
    let Some(first) = legacy.next() else {
        return;
    };
    let rows: Vec<Player> = std::iter::once(first).chain(legacy).collect();
    let count = rows.len();
    for mut player in rows {
        player.last_input_ms = now;
        player.server_time_ms = now;
        persist_player(ctx, player);
    }
    log::info!("migration repair: initialized last_input_ms for {} players", count);
}

/// Ordinary activity preserves the committed dive unless existing policy cancels the slide.
/// Explicit cancellation and external displacement remove both motion and its public pose.
fn reconcile_ai_keeper_dive(ctx: &ReducerContext, p: &mut Player, now: i64) {
    // Production slots never change on an existing player ID; rebuild/delete clear indexed rows.
    // Only slot 0 can create this state, so outfield writes do not pay a private-table lookup.
    if p.slot != 0 { return; }
    if let Some(row) = ctx.db.match_ai_keeper_dive_v1().player_id().find(p.id) {
        let matching_pose = p.slide_until_ms == row.expires_ms;
        let invalid = row.match_id != p.match_id || !available(p, now)
            || p.x != row.expected_x || p.z != row.expected_z;
        if !matching_pose || now >= row.expires_ms || invalid {
            if matching_pose && now < row.expires_ms {
                // Deleting only this row would restore the generic full lunge.
                p.slide_until_ms = 0; p.vx = 0.0; p.vz = 0.0;
                p.server_time_ms = now;
            }
            ctx.db.match_ai_keeper_dive_v1().player_id().delete(p.id);
        }
    }
}

fn persist_player(ctx: &ReducerContext, mut p: Player) {
    reconcile_ai_keeper_dive(ctx, &mut p, now_ms(ctx));
    ctx.db.player().id().update(p);
}

fn clear_ai_keeper_dives_local(ctx: &ReducerContext, match_id: u64, players: &mut [Player]) {
    for row in ctx.db.match_ai_keeper_dive_v1().match_id().filter(match_id).collect::<Vec<_>>() {
        if let Some(p) = players.iter_mut().find(|p| p.id == row.player_id) {
            if p.slide_until_ms == row.expires_ms {
                p.slide_until_ms = 0; p.vx = 0.0; p.vz = 0.0;
                p.server_time_ms = now_ms(ctx);
            }
        }
        ctx.db.match_ai_keeper_dive_v1().player_id().delete(row.player_id);
    }
}

fn clear_ai_keeper_dives(ctx: &ReducerContext, match_id: u64) {
    let ids: Vec<u64> = ctx.db.match_ai_keeper_dive_v1().match_id().filter(match_id).map(|r| r.player_id).collect();
    if ids.is_empty() { return; }
    let mut players = players_in(ctx, match_id);
    clear_ai_keeper_dives_local(ctx, match_id, &mut players);
    for p in players { if ids.contains(&p.id) { persist_player(ctx, p); } }
}

fn commit_ai_keeper_dive(ctx: &ReducerContext, p: &Player, target_x: f32, target_z: f32) {
    let travel = ai_keeper_dive::Travel::commit(p.x, p.z, target_x, target_z);
    let row = MatchAiKeeperDiveV1 { player_id: p.id, match_id: p.match_id,
        target_x, target_z, dir_x: travel.dir_x, dir_z: travel.dir_z,
        remaining_distance: travel.remaining, expected_x: p.x, expected_z: p.z,
        expires_ms: p.slide_until_ms };
    if ctx.db.match_ai_keeper_dive_v1().player_id().find(p.id).is_some() {
        ctx.db.match_ai_keeper_dive_v1().player_id().update(row);
    } else { ctx.db.match_ai_keeper_dive_v1().insert(row); }
}

/// True even with zero travel: no fallback to generic slide movement before pose expiry.
fn move_ai_keeper_dive(ctx: &ReducerContext, p: &mut Player, speed: f32, dt: f32) -> bool {
    if p.slot != 0 { return false; }
    let Some(mut row) = ctx.db.match_ai_keeper_dive_v1().player_id().find(p.id) else { return false; };
    let mut travel = ai_keeper_dive::Travel { target_x: row.target_x, target_z: row.target_z,
        dir_x: row.dir_x, dir_z: row.dir_z, remaining: row.remaining_distance,
        expected_x: row.expected_x, expected_z: row.expected_z };
    if let Some(step) = travel.advance(p.x, p.z, speed, dt) {
        p.x = step.x; p.z = step.z; p.vx = step.vx; p.vz = step.vz;
        row.remaining_distance = travel.remaining; row.expected_x = p.x; row.expected_z = p.z;
        ctx.db.match_ai_keeper_dive_v1().player_id().update(row);
    } else {
        p.slide_until_ms = 0; p.vx = 0.0; p.vz = 0.0;
        ctx.db.match_ai_keeper_dive_v1().player_id().delete(p.id);
    }
    true
}

fn cancel_player_actions(p: &mut Player) {
    p.in_x = 0.0;
    p.in_z = 0.0;
    p.sprint = false;
    p.vx = 0.0;
    p.vz = 0.0;
    p.charge_start_ms = 0;
    p.foul_charge_start_ms = 0;
    p.slide_until_ms = 0;
    p.dash_until_ms = 0;
}

const UNSUPPORTED_GEOMETRY: &str = "[fluffa:unsupported-geometry] Match suspended; compatible module or operator repair required";

fn try_pitch_for_game(game: &Game) -> Result<Pitch, String> {
    try_pitch_geometry(game.team_size, game.geometry_version).ok_or_else(|| UNSUPPORTED_GEOMETRY.into())
}

fn require_game_geometry(ctx: &ReducerContext, match_id: u64) -> Result<Pitch, String> {
    try_pitch_for_game(&ctx.db.game().id().find(match_id).ok_or("Match unavailable")?)
}

// Internal simulation paths receive a Game validated at the reducer boundary.
fn pitch_for_game(game: &Game) -> Pitch { pitch_geometry(game.team_size, game.geometry_version) }

// Only successful lifecycle/scheduler transactions may persist this deletion.
// Rejected client reducers validate before writes and must not claim to stop timers.
fn suspend_unsupported_geometry(ctx: &ReducerContext, game: &Game) -> bool {
    if try_pitch_for_game(game).is_ok() { return false; }
    let timers = timers_in(ctx, game.id);
    if !timers.is_empty() {
        for timer in timers { ctx.db.tick_timer().scheduled_id().delete(timer.scheduled_id); }
        log::error!("match={} simulation suspended: unsupported team_size={} geometry_version={}; data preserved; compatible module/operator repair required", game.id, game.team_size, game.geometry_version);
    }
    true
}

fn adopt_lobby_geometry(game: &mut Game) -> bool {
    if try_pitch_for_game(game).is_err() || game.phase != PHASE_LOBBY || game.geometry_version != 0 { return false; }
    game.geometry_version = PITCH_VERSION;
    true
}

fn upgrade_lobby_geometry(ctx: &ReducerContext, game: &mut Game, now: i64) {
    if !adopt_lobby_geometry(game) { return; }
    game.server_time_ms = now;
    ctx.db.game().id().update(game.clone());
    reset_kickoff(ctx, game.id, now);
    // Geometry conversion invalidates old motion/contact coordinates, including benched rows.
    for mut player in players_in(ctx, game.id) {
        cancel_player_actions(&mut player);
        player.action_kind = 0;
        player.action_contact_ms = 0;
        persist_player(ctx, player);
    }
    if let Some(mut referee) = ctx.db.referee().id().find(game.id) {
        referee.x = 0.0;
        referee.z = -REF_FOLLOW_DIST;
        referee.facing = std::f32::consts::FRAC_PI_2;
        referee.server_time_ms = now;
        ctx.db.referee().id().update(referee);
    }
}

fn activity_refresh_due(p: &Player, now: i64) -> bool {
    effective_ai(p, now) || now.saturating_sub(p.last_input_ms) >= ACTIVITY_REFRESH_MS
}

fn refresh_activity(ctx: &ReducerContext, mut p: Player, now: i64, already_admitted: bool) -> Result<(), String> {
    require_game_geometry(ctx, p.match_id)?;
    if !activity_refresh_due(&p, now) { return Ok(()); }
    if !already_admitted { charge_intent(ctx, p.match_id, now, IntentKind::Action)?; }
    note_activity(&mut p, now);
    let match_id=p.match_id;
    persist_player(ctx, p);
    if ctx.db.game().id().find(match_id).is_some_and(|game| game.phase==PHASE_LOBBY) {
        sync_match_listing(ctx,match_id,now,true);
    }
    Ok(())
}

fn actions_are_clear(p: &Player) -> bool {
    p.in_x == 0.0 && p.in_z == 0.0 && !p.sprint && p.vx == 0.0 && p.vz == 0.0
        && p.charge_start_ms == 0 && p.foul_charge_start_ms == 0
        && p.slide_until_ms == 0 && p.dash_until_ms == 0
}

/// Safety transitions bypass admission only when actual held state is cleared.
fn cancel_if_needed(ctx: &ReducerContext, mut p: Player, now: i64) {
    if actions_are_clear(&p) { return; }
    cancel_player_actions(&mut p);
    p.server_time_ms = now;
    persist_player(ctx, p);
}

fn lobby_game(ctx: &ReducerContext, match_id: u64) -> Result<Game, String> {
    let mut g = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    try_pitch_for_game(&g)?;
    if g.phase != PHASE_LOBBY { return Err("Change teams and settings in the lobby".into()); }
    upgrade_lobby_geometry(ctx, &mut g, now_ms(ctx));
    Ok(g)
}

fn lineup_for_size(saved: &[u8], size: u8, country: u8) -> Vec<u8> {
    // Retain reserves on shrinking; append unused national, then global IDs on expansion. Never overwrite a
    // user's saved roster merely because the match format changed.
    let mut lineup = saved.to_vec();
    let national = &NATIONAL_LINEUPS[(country as usize).min(NATIONAL_LINEUPS.len()-1)];
    for id in national.iter().copied().chain(0..N_ANIMALS) {
        if lineup.len() >= size as usize { break; }
        if !lineup.contains(&id) { lineup.push(id); }
    }
    lineup
}

fn valid_roster(animals: &[u8], size: u8, kit: u8) -> bool {
    matches!(size, 5 | 7 | 11) && animals.len() == size as usize
        && animals.iter().all(|&a| a < N_ANIMALS) && kit < N_KITS
        && animals.iter().enumerate().all(|(i, a)| !animals[..i].contains(a))
}

fn valid_saved_roster(animals: &[u8], kit: u8) -> bool {
    // Check stored shape before scanning IDs. Restore is independent of the
    // destination format and preserves duplicate picks accepted by legacy saves.
    matches!(animals.len(), 5 | 7 | 11) && kit < N_KITS
        && animals.iter().all(|&animal| animal < N_ANIMALS)
}

fn saved_roster_matches(saved: Option<&Roster>, intent: &Roster) -> bool {
    saved.is_some_and(|saved| saved.name == intent.name && saved.kit == intent.kit && saved.animals == intent.animals)
}

fn side_matches_roster(game: &Game, team: u8, roster: &Roster) -> bool {
    let (custom, kit, name, animals, country) = if team == 0 {
        (game.team0_custom, game.team0_kit, &game.team0_name, &game.team0_animals, game.team0_country)
    } else {
        (game.team1_custom, game.team1_kit, &game.team1_name, &game.team1_animals, game.team1_country)
    };
    custom && kit == roster.kit && name == &roster.name
        && animals == &lineup_for_size(&roster.animals, game.team_size, country)
}

fn apply_roster(g: &mut Game, team: u8, r: &Roster) {
    let country = if team == 0 { g.team0_country } else { g.team1_country };
    let animals = lineup_for_size(&r.animals, g.team_size, country);
    if team == 0 {
        g.team0_custom = true; g.team0_kit = r.kit; g.team0_name = r.name.clone(); g.team0_animals = animals;
    } else {
        g.team1_custom = true; g.team1_kit = r.kit; g.team1_name = r.name.clone(); g.team1_animals = animals;
    }
}

fn restore_saved_roster(g: &mut Game, team: u8, r: &Roster) -> bool {
    // An invalid stored record is retained for recovery, not applied or repaired.
    // Skipping it must not turn a valid membership claim into a reducer error.
    if !valid_saved_roster(&r.animals, r.kit) || side_matches_roster(g, team, r) { return false; }
    apply_roster(g, team, r);
    true
}

/// Shoulder width between two athletes on their feet. Tight enough to jostle for the ball, wide
/// enough that a body between it and an opponent really does shield it.
const BODY_GAP: f32 = 2.1;
/// Share of an overlap undone each tick: a firm lean, not a bounce.
const BODY_LEAN: f32 = 0.4;

/// Nobody runs through anybody. Slides, dives and athletes on the grass are left alone, because
/// going through people is their whole point.
fn keep_apart(pitch: Pitch, players: &mut [Player], now: i64) {
    for i in 1..players.len() {
        let (before, rest) = players.split_at_mut(i);
        let a = &mut rest[0];
        if !available(a, now) || now < a.slide_until_ms { continue; }
        for b in before.iter_mut() {
            if !available(b, now) || now < b.slide_until_ms { continue; }
            let gap = dist(a.x, a.z, b.x, b.z);
            if gap >= BODY_GAP { continue; }
            // Two athletes on one spot part across the pitch, always the same way round.
            let (dx, dz) = if gap > 0.001 { ((a.x - b.x) / gap, (a.z - b.z) / gap) } else { (0.0, 1.0) };
            let push = (BODY_GAP - gap) * 0.5 * BODY_LEAN;
            for (p, sign) in [(&mut *a, 1.0), (b, -1.0)] {
                p.x = clampf(p.x + dx * push * sign, -pitch.half_x + PLAYER_RADIUS, pitch.half_x - PLAYER_RADIUS);
                p.z = clampf(p.z + dz * push * sign, -pitch.half_z + PLAYER_RADIUS, pitch.half_z - PLAYER_RADIUS);
            }
        }
    }
}

fn knock_down(pitch: Pitch, v: &mut Player, from_x: f32, from_z: f32, power: f32, now: i64) {
    let (dx, dz) = vnorm(v.x - from_x, v.z - from_z);
    let push = KNOCK_MIN + power * KNOCK_EXTRA;
    v.x = clampf(v.x + dx * push, -pitch.half_x + PLAYER_RADIUS, pitch.half_x - PLAYER_RADIUS);
    v.z = clampf(v.z + dz * push, -pitch.half_z + PLAYER_RADIUS, pitch.half_z - PLAYER_RADIUS);
    v.downed_until_ms = now + DOWN_MIN_MS + (power * DOWN_EXTRA_MS as f32) as i64;
    cancel_player_actions(v);
    v.server_time_ms = now;
}

fn shot_charge(start: i64, now: i64) -> f32 {
    if start <= 0 { 0.0 } else { (now - start).clamp(0, MAX_CHARGE_MS) as f32 / MAX_CHARGE_MS as f32 }
}

fn bot_charge_ms(p: &Player) -> i64 {
    if p.aggression >= 0.7 { MAX_CHARGE_MS } else { MAX_CHARGE_MS * 2 / 3 }
}

fn personality_shoot_range(base: f32, pass_bias: f32) -> f32 {
    // Greedy players take on shots from farther out; playmakers wait for a better look and
    // therefore reach the passing decision below more often.
    base + (0.60 - clampf(pass_bias, 0.0, 1.0)) * 20.0
}

/// How far below full strength the computer plays when one side is all computer and the other
/// has people on it. Matches between people, and all-computer matches, are always full strength.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Handicap {
    pace: f32,     // running speed
    bite: f32,     // appetite for pressing, tackling and fouling
    wayward: f32,  // sideways error on shots, in pitch units
    misread: f32,  // extra error when the keeper reads a shot
}
const FULL_STRENGTH: Handicap = Handicap { pace: 1.0, bite: 1.0, wayward: 0.0, misread: 0.0 };

/// Strength 0 is a first match, 3 is a legend; a World Cup run climbs between the steps.
fn handicap(strength: f32) -> Handicap {
    let s = clampf(strength, 0.0, 4.0);
    Handicap {
        pace: 0.80 + 0.07 * s,
        bite: 0.30 + 0.30 * s,
        wayward: (5.0 - 1.8 * s).max(0.0),
        misread: (3.5 - 1.3 * s).max(0.0),
    }
}

/// The all-computer side people are playing against, if there is one.
fn computer_side(players: &[Player]) -> Option<u8> {
    let people = |team: u8| players.iter().any(|p| p.team == team && p.controller.is_some());
    match (people(0), people(1)) { (true, false) => Some(1), (false, true) => Some(0), _ => None }
}

/// Four different opponents, none of them the player's own nation.
fn cup_draw(nation: u8, mut pick: impl FnMut(usize) -> usize) -> Vec<u8> {
    let mut pool: Vec<u8> = (0..N_COUNTRIES).filter(|c| *c != nation).collect();
    (0..CUP_ROUNDS).map(|_| { let i = pick(pool.len()); pool.swap_remove(i) }).collect()
}

fn cup_round(run: &CupRunV1) -> usize { (run.scores.len() / 2).min(CUP_ROUNDS - 1) }

fn record_cup_result(run: &mut CupRunV1, scored: u32, conceded: u32) {
    run.scores.extend([scored.min(99) as u8, conceded.min(99) as u8]);
    if scored <= conceded { run.state = CUP_OUT; }
    else if run.scores.len() / 2 >= CUP_ROUNDS { run.state = CUP_CHAMPION; run.titles += 1; }
}

fn cup_run_in(ctx: &ReducerContext, match_id: u64) -> Option<CupRunV1> {
    ctx.db.cup_run_v1().match_id().filter(match_id).find(|run| run.playing)
}

/// Put the current round's fixture on the lobby.
fn set_cup_fixture(game: &mut Game, run: &CupRunV1) {
    let opponent = run.opponents[cup_round(run)];
    if game.cup_side == 1 { game.team0_country = run.nation; game.team1_country = opponent; game.team1_custom = false; }
    else { game.team1_country = run.nation; game.team0_country = opponent; game.team0_custom = false; }
    game.level = run.level;
}

/// Stop deciding this match's fixture. An unfinished run keeps its place for later.
fn step_out_of_cup(ctx: &ReducerContext, mut run: CupRunV1, now: i64) {
    if let Some(mut game) = ctx.db.game().id().find(run.match_id) {
        game.cup_side = 0;
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
    }
    run.playing = false;
    run.server_time_ms = now;
    ctx.db.cup_run_v1().identity().update(run);
}

/// A defender who has got within reach stays on their feet and waits for the moment, instead of
/// sliding the instant a tackle is possible: about one lunge every one to three seconds.
fn ai_tackle_probability(aggression: f32, dt: f32) -> f32 {
    let per_second = 0.35 + clampf(aggression, 0.0, 1.0) * 0.65;
    1.0 - (-per_second * dt.max(0.0)).exp()
}

/// Move a velocity toward its target without exceeding what the legs can change in one step.
/// Turning back on yourself plants a foot, so it brakes and pushes off at once: twice as quick to stop as
/// a change of speed alone, and no different at all when carrying on the same way.
fn turn_accel(moving: (f32, f32), want: (f32, f32)) -> f32 {
    let (x, z) = vnorm(moving.0, moving.1);
    RUN_ACCEL + RUN_BRAKE * (-(x * want.0 + z * want.1)).clamp(0.0, 1.0)
}

fn approach_velocity(from: (f32, f32), to: (f32, f32), max_change: f32) -> (f32, f32) {
    let (dx, dz) = (to.0 - from.0, to.1 - from.1);
    let gap = vlen(dx, dz);
    if gap <= max_change || gap <= 0.001 { return to; }
    (from.0 + dx / gap * max_change, from.1 + dz / gap * max_change)
}

/// The kick that sends a grounded ball `distance` and has it arrive at a controllable pace.
/// Rolling friction is proportional to speed, so pace lost is proportional to ground covered.
fn pass_power(distance: f32) -> f32 {
    clampf(PASS_ARRIVE_SPEED + distance * BALL_FRICTION, PASS_MIN_POWER, PASS_MAX_POWER)
}

/// Seconds a grounded pass takes to cover `distance`.
fn pass_time(distance: f32, power: f32) -> f32 {
    let left = (1.0 - distance * BALL_FRICTION / power.max(0.1)).max(0.05);
    -left.ln() / BALL_FRICTION
}

/// Closest any opponent can get to the ball's path before it goes by. Small or negative numbers
/// mean the pass is cut out.
fn lane_clearance(team: u8, from: (f32, f32), to: (f32, f32), players: &[Player], now: i64) -> f32 {
    let length = dist(from.0, from.1, to.0, to.1);
    if length < 0.001 { return 0.0; }
    let (dx, dz) = ((to.0 - from.0) / length, (to.1 - from.1) / length);
    let power = pass_power(length);
    players.iter()
        .filter(|q| q.team != team && available(q, now))
        .map(|q| (q, (q.x - from.0) * dx + (q.z - from.1) * dz))
        // Someone beyond the receiver is that receiver's problem, not the lane's.
        .filter(|(_, along)| *along < length)
        .map(|(q, along)| {
            let along = along.max(0.0);
            let away = dist(q.x, q.z, from.0 + dx * along, from.1 + dz * along);
            // Allow for reaction: a defender only starts moving a moment after the kick.
            away - BASE_SPEED * 0.55 * (pass_time(along, power) - 0.2).max(0.0)
        })
        .fold(f32::MAX, f32::min)
}

/// The teammate a human is pointing at. A nearby player well off the aim loses to a further one
/// along it, a marked one loses to a free one in much the same direction, and the ball is led into the
/// receiver's run. Returns where to send it and who it is for.
fn aimed_pass_target(p: &Player, players: &[Player], now: i64) -> Option<(f32, f32, u64)> {
    let (fx, fz) = (p.facing.cos(), p.facing.sin());
    players.iter()
        // S6: don't pass to a benched (red/downed) teammate or the idle chat bot.
        .filter(|q| q.team == p.team && q.id != p.id && !q.red && !q.chat && now >= q.downed_until_ms)
        .map(|q| {
            let d = dist(p.x, p.z, q.x, q.z);
            let (nx, nz) = vnorm(q.x - p.x, q.z - p.z);
            let off = 1.0 - (nx * fx + nz * fz); // 0 straight ahead, 1 square, 2 behind
            let blocked = clampf(CONTROL_RADIUS - lane_clearance(p.team, (p.x, p.z), (q.x, q.z), players, now), 0.0, 8.0);
            (off * 60.0 + d * 0.4 + blocked * PASS_BLOCKED_COST, q, d)
        })
        .min_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.id.cmp(&b.1.id)))
        .map(|(_, q, d)| {
            let lead = pass_time(d, pass_power(d)).min(1.0);
            (q.x + q.vx * lead, q.z + q.vz * lead, q.id)
        })
}

/// Where and when this player can first meet a rolling ball: (x, z, seconds).
fn meet_ball(p: &Player, ball: &Ball) -> (f32, f32, f32) {
    meet_ball_after(p, ball, 0.0)
}

/// The same, but not before `from` seconds have gone by.
fn meet_ball_after(p: &Player, ball: &Ball, from: f32) -> (f32, f32, f32) {
    let run = BASE_SPEED * p.speed_mul * SPRINT_MUL;
    let mut t = from;
    loop {
        let roll = (1.0 - (-BALL_FRICTION * t).exp()) / BALL_FRICTION;
        let (x, z) = (ball.x + ball.vx * roll, ball.z + ball.vz * roll);
        let need = (dist(p.x, p.z, x, z) - CONTROL_RADIUS * 0.6).max(0.0) / run;
        if need <= t || t >= 2.0 + from { return (x, z, need.max(t)); }
        t += 0.1;
    }
}

/// The side using the ball: its owner's, or the passer's while a pass is still travelling.
fn side_in_possession(ball: &Ball, players: &[Player], now: i64) -> Option<u8> {
    let id = ball.owner.or_else(|| ball.last_touch.filter(|_| now - ball.last_touch_ms < 1_200))?;
    players.iter().find(|q| q.id == id).map(|q| q.team)
}

fn should_press(rank: u8, distance: f32, aggression: f32) -> bool {
    if rank == 0 { return true; }
    let aggression = clampf(aggression, 0.0, 1.0);
    let engage = 10.0 + aggression * 14.0;
    match rank {
        1 => distance < engage,
        2 => aggression >= 0.50 && distance < engage * 0.85,
        3 => aggression >= 0.75 && distance < engage * 0.65,
        _ => false,
    }
}

fn speed_trait(speed_mul: f32) -> f32 {
    ((speed_mul - 0.92) / (1.10 - 0.92)).clamp(0.0, 1.0)
}

fn off_ball_run_ahead(speed_mul: f32) -> f32 {
    8.0 + speed_trait(speed_mul) * 12.0
}

fn off_ball_candidates(pitch: Pitch, hx: f32, hz: f32, forward: f32, speed_mul: f32) -> [(f32,f32);5] {
    let run = off_ball_run_ahead(speed_mul);
    let bounded = |x,z| (clampf(x,-pitch.half_x+4.0,pitch.half_x-4.0),
                        clampf(z,-pitch.half_z+4.0,pitch.half_z-4.0));
    [bounded(hx,hz), bounded(hx+forward*run,hz-13.0), bounded(hx+forward*run,hz+13.0),
     bounded(hx+forward*run*0.45,hz-22.0), bounded(hx+forward*run*0.45,hz+22.0)]
}

fn should_attempt_pass(pass_bias: f32, pressure: f32, ahead: f32) -> bool {
    let bias = clampf(pass_bias, 0.0, 1.0);
    pressure < 10.0 + bias * 6.0 || (bias >= 0.72 && ahead > 8.0)
}

/// Vector from the referee to the spot they want: diagonally behind the ball on the far side,
/// keeping whichever flank they are already on so a ball rolling past never makes them double back.
fn referee_gap(ball_x: f32, ball_z: f32, x: f32, z: f32) -> (f32, f32) {
    let side = REF_FOLLOW_DIST * std::f32::consts::FRAC_1_SQRT_2;
    let flank = if x < ball_x { -side } else { side };
    (ball_x + flank - x, ball_z - side - z)
}

fn referee_sees(r: &Referee, x: f32, z: f32) -> bool {
    let (tx, tz) = (x - r.x, z - r.z);
    let d = vlen(tx, tz);
    d <= 0.001 || (d < REF_CONE_RANGE && (r.facing.cos() * tx + r.facing.sin() * tz) / d > REF_CONE_HALF.cos())
}

fn card_for_foul(pitch: Pitch, p: &mut Player, power: f32, seen: bool) -> Option<u8> {
    if power < FOUL_YELLOW_FRAC || !seen { return None; }
    p.yellow = p.yellow.saturating_add(1);
    if power >= FOUL_RED_FRAC || p.yellow >= 2 {
        p.red = true;
        p.downed_until_ms = i64::MAX;
        p.x = if p.team == 0 { -8.0 } else { 8.0 };
        p.z = -(pitch.half_z + 6.0);
        cancel_player_actions(p);
        Some(EV_RED)
    } else { Some(EV_YELLOW) }
}

fn emit_event(ctx: &ReducerContext, match_id: u64, kind: u8, team: u8, who: String, now: i64) {
    ctx.db.game_event().insert(GameEvent { id: 0, kind, team, who, at_ms: now, match_id });
}

fn set_combination(ctx: &ReducerContext, row: MatchCombinationV1) {
    let key = row.scope_key;
    ctx.db.match_cross_routine_v1().scope_key().delete(key);
    if ctx.db.match_combination_v1().scope_key().find(key).is_some() {
        ctx.db.match_combination_v1().scope_key().update(row);
    } else {
        ctx.db.match_combination_v1().insert(row);
    }
}

fn set_cross_routine(ctx: &ReducerContext, row: MatchCrossRoutineV1) {
    let key = row.scope_key;
    ctx.db.match_combination_v1().scope_key().delete(key);
    if ctx.db.match_cross_routine_v1().scope_key().find(key).is_some() {
        ctx.db.match_cross_routine_v1().scope_key().update(row);
    } else {
        ctx.db.match_cross_routine_v1().insert(row);
    }
}

fn clear_combinations(ctx: &ReducerContext, match_id: u64) {
    for row in combinations_in(ctx, match_id) {
        ctx.db.match_combination_v1().scope_key().delete(row.scope_key);
    }
    for row in cross_routines_in(ctx, match_id) {
        ctx.db.match_cross_routine_v1().scope_key().delete(row.scope_key);
    }
}

/// Wipe every player and rebuild both sides as `size`-a-side AI lineups (slot 0 = keeper,
/// team 1's last slot = the crowd chat bot). Used at init and whenever the team size changes.
fn rebuild_roster(ctx: &ReducerContext, match_id: u64, size: u8, now: i64) {
    clear_ai_keeper_dives(ctx, match_id);
    clear_combinations(ctx, match_id);
    for id in players_in(ctx, match_id).into_iter().map(|p| p.id) {
        ctx.db.player().id().delete(id);
    }
    for team in 0u8..2 {
        for slot in 0..size {
            let (x, z) = formation_pos(team, slot, size);
            let mut p = new_player(None, format!("CPU {}", slot + 1), team, slot, x, z, now, match_id);
            // Slightly different stats per player so 50/50s aren't symmetric.
            p.speed_mul = ctx.rng().gen_range(0.92..1.10);
            p.pass_bias = ctx.rng().gen_range(0.35..0.85);
            p.aggression = ctx.rng().gen_range(0.25..0.9);
            if team == 1 && slot == size - 1 {
                p.chat = true;
                p.name = "🐾 Chat Bot".to_string();
            }
            ctx.db.player().insert(p);
        }
    }
}

fn new_player(
    controller: Option<Identity>,
    name: String,
    team: u8,
    slot: u8,
    x: f32,
    z: f32,
    now: i64,
    match_id: u64,
) -> Player {
    Player {
        id: 0,
        controller,
        name,
        team,
        slot,
        x,
        z,
        vx: 0.0,
        vz: 0.0,
        facing: 0.0,
        in_x: 0.0,
        in_z: 0.0,
        sprint: false,
        stamina: 1.0,
        goals: 0,
        ready: controller.is_none(),
        chat: false,
        charge_start_ms: 0,
        last_kick_ms: 0,
        slide_until_ms: 0,
        slide_cd_ms: 0,
        dash_until_ms: 0,
        dash_cd_ms: 0,
        speed_mul: 1.0,
        pass_bias: 0.5,
        aggression: 0.5,
        foul_charge_start_ms: 0,
        foul_cd_ms: 0,
        downed_until_ms: 0,
        yellow: 0,
        red: false,
        emote: 0,
        emote_until_ms: 0,
        last_input_ms: now,
        server_time_ms: now,
        match_id,
        connection_id: None,
        action_kind: 0,
        action_contact_ms: 0,
    }
}

fn schedule_lobby_expiry(ctx: &ReducerContext, match_id: u64, deadline_ms: i64, now: i64) {
    for row in ctx.db.lobby_expiry().match_id().filter(match_id).collect::<Vec<_>>() {
        ctx.db.lobby_expiry().scheduled_id().delete(row.scheduled_id);
    }
    let delay = deadline_ms.saturating_sub(now).max(0) as u64;
    ctx.db.lobby_expiry().insert(LobbyExpiry {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Time(ctx.timestamp + Duration::from_millis(delay)),
        match_id,
        expected_deadline_ms: deadline_ms,
    });
}

fn stop_match_tick(ctx: &ReducerContext, match_id: u64) {
    for row in timers_in(ctx, match_id) {
        ctx.db.tick_timer().scheduled_id().delete(row.scheduled_id);
    }
}

fn lobby_lifetime(owned: bool) -> i64 {
    if owned { OWNED_LOBBY_EXPIRY_MS } else { LOBBY_EXPIRY_MS }
}

fn sync_match_listing(ctx: &ReducerContext, match_id: u64, now: i64, lobby_activity: bool) {
    let Some(game) = ctx.db.game().id().find(match_id) else { return };
    let existing = ctx.db.match_listing().match_id().find(match_id);
    let connected_humans = members_in(ctx, match_id).len().min(u16::MAX as usize) as u16;
    let solo = training::of(ctx, match_id).is_some();
    let available_slots = players_in(ctx, match_id)
        .into_iter()
        .filter(|player| !solo && player.controller.is_none() && !player.chat && available(player, now))
        .count()
        .min(u16::MAX as usize) as u16;
    let phase_changed = existing.as_ref().is_some_and(|row| row.phase != game.phase);
    let mut deadline = existing.as_ref().map_or(0, |row| row.expiry_deadline_ms);
    let mut last_activity = existing.as_ref().map_or(now, |row| row.last_lobby_activity_ms);
    if game.phase == PHASE_LOBBY {
        if lobby_activity || phase_changed || deadline == 0 {
            last_activity = now;
            deadline = now + lobby_lifetime(ctx.db.match_owner().match_id().find(match_id).is_some());
        }
    } else {
        deadline = 0;
    }
    let row = MatchListing {
        match_id,
        phase: game.phase,
        team_size: game.team_size,
        connected_humans,
        available_slots,
        created_ms: existing.as_ref().map_or(now, |row| row.created_ms),
        last_lobby_activity_ms: last_activity,
        expiry_deadline_ms: deadline,
    };
    let changed = existing.as_ref().is_none_or(|old| {
        old.phase != row.phase
            || old.team_size != row.team_size
            || old.connected_humans != row.connected_humans
            || old.available_slots != row.available_slots
            || old.last_lobby_activity_ms != row.last_lobby_activity_ms
            || old.expiry_deadline_ms != row.expiry_deadline_ms
    });
    if changed {
        if existing.is_some() { ctx.db.match_listing().match_id().update(row); }
        else { ctx.db.match_listing().insert(row); }
    }
    if game.phase == PHASE_LOBBY {
        let timer_matches = ctx.db.lobby_expiry().match_id().filter(match_id)
            .any(|timer| timer.expected_deadline_ms == deadline);
        if !timer_matches { schedule_lobby_expiry(ctx, match_id, deadline, now); }
    } else {
        for timer in ctx.db.lobby_expiry().match_id().filter(match_id).collect::<Vec<_>>() {
            ctx.db.lobby_expiry().scheduled_id().delete(timer.scheduled_id);
        }
    }
}

fn insert_match_world(ctx: &ReducerContext, match_id: u64, now: i64) -> Result<(), String> {
    if ctx.db.game().id().find(match_id).is_some() {
        return Err("Match already exists".into());
    }
    let c0 = ctx.rng().gen_range(0..N_COUNTRIES);
    let mut c1 = ctx.rng().gen_range(0..N_COUNTRIES);
    if c1 == c0 { c1 = (c0 + 1) % N_COUNTRIES; }
    ctx.db.game().insert(Game {
        id: match_id,
        team0_country: c0, team1_country: c1,
        team0_custom: false, team1_custom: false,
        team0_kit: 0, team1_kit: 0,
        team0_animals: Vec::new(), team1_animals: Vec::new(),
        host: 0, team0_name: String::new(), team1_name: String::new(),
        score0: 0, score1: 0, phase: PHASE_LOBBY, half: 1, clock_ms: 0,
        pause_until: 0, overtime: false, cluster_ms: 0, kaboom_cd_ms: 0,
        last_tick_ms: now, server_time_ms: now,
        team_size: TEAM_SIZE, team0_formation: 0, team1_formation: 0, geometry_version: PITCH_VERSION,
        level: 0, cup_side: 0,
    });
    ctx.db.ball().insert(Ball {
        id: match_id, x: 0.0, z: 0.0, y: 0.0, vx: 0.0, vz: 0.0, vy: 0.0,
        owner: None, last_touch: None, last_touch_ms: 0, lock_until_ms: 0,
        super_shot: false, server_time_ms: now, spin: 0.0, steer_until_ms: 0,
    });
    ctx.db.chat_state().insert(ChatState { id: match_id, vx: 0.0, vz: 0.0, kick: 0.0, server_time_ms: now });
    ctx.db.referee().insert(Referee { id: match_id, x: 0.0, z: -REF_FOLLOW_DIST,
        facing: std::f32::consts::FRAC_PI_2, server_time_ms: now });
    rebuild_roster(ctx, match_id, TEAM_SIZE, now);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

fn ensure_match_control_plane(ctx: &ReducerContext, now: i64) {
    // Do not normalize legacy controller/ownership rows from an unknown world.
    if ctx.db.game().id().find(0).is_some_and(|game| try_pitch_for_game(&game).is_err()) { return; }
    if ctx.db.match_rollout().id().find(0).is_none() {
        ctx.db.match_rollout().insert(MatchRollout { id: 0, multi_match_enabled: false });
    }
    if ctx.db.match_sequence().id().find(0).is_some() { return; }
    ctx.db.match_sequence().insert(MatchSequence { id: 0, next_match_id: 1 });

    // One-time compatibility backfill. Legacy connections have no ConnectionId ownership, so
    // release only transient control and require an explicit rejoin after the maintenance update.
    for mut player in players_in(ctx, 0) {
        if player.controller.is_some() || player.connection_id.is_some() {
            player.controller = None;
            player.connection_id = None;
            cancel_player_actions(&mut player);
            player.ready = true;
            player.name = if player.chat { "🐾 Chat Bot".into() } else { format!("CPU {}", player.slot + 1) };
            player.server_time_ms = now;
            persist_player(ctx, player);
        }
    }
    for row in ctx.db.combination().iter().collect::<Vec<_>>() {
        let Ok(key) = scoped_key(0, row.team) else {
            log::warn!("match migration: ignored invalid legacy combination team={}", row.team);
            continue;
        };
        if ctx.db.match_combination_v1().scope_key().find(key).is_none() {
            ctx.db.match_combination_v1().insert(MatchCombinationV1 {
                scope_key: key, match_id: 0, team: row.team, kind: row.kind,
                passer_id: row.passer_id, receiver_id: row.receiver_id,
                target_x: row.target_x, target_z: row.target_z,
                return_x: row.return_x, return_z: row.return_z,
                started_ms: row.started_ms, expires_ms: row.expires_ms,
            });
        }
    }
    for row in ctx.db.cross_routine().iter().collect::<Vec<_>>() {
        let Ok(key) = scoped_key(0, row.team) else {
            log::warn!("match migration: ignored invalid legacy cross-routine team={}", row.team);
            continue;
        };
        if ctx.db.match_cross_routine_v1().scope_key().find(key).is_none() {
            ctx.db.match_cross_routine_v1().insert(MatchCrossRoutineV1 {
                scope_key: key, match_id: 0, team: row.team, kind: row.kind,
                crosser_id: row.crosser_id, near_id: row.near_id, far_id: row.far_id,
                near_x: row.near_x, near_z: row.near_z, far_x: row.far_x, far_z: row.far_z,
                target_x: row.target_x, target_z: row.target_z,
                serve_after_ms: row.serve_after_ms, started_ms: row.started_ms,
                expires_ms: row.expires_ms,
            });
        }
    }
    sync_match_listing(ctx, 0, now, true);
    log::info!("match migration: initialized match 0 control plane and released legacy controllers");
}

fn cleanup_match(ctx: &ReducerContext, match_id: u64) {
    if let Some(run) = cup_run_in(ctx, match_id) { step_out_of_cup(ctx, run, now_ms(ctx)); }
    clear_ai_keeper_dives(ctx, match_id);
    for member in members_in(ctx, match_id) { ctx.db.match_member().identity().delete(member.identity); }
    for player in players_in(ctx, match_id) { ctx.db.player().id().delete(player.id); }
    for event in events_in(ctx, match_id) { ctx.db.game_event().id().delete(event.id); }
    clear_combinations(ctx, match_id);
    ctx.db.early_touch_v1().match_id().delete(match_id);
    ctx.db.pass_run_v1().match_id().delete(match_id);
    stop_match_tick(ctx, match_id);
    for timer in ctx.db.lobby_expiry().match_id().filter(match_id).collect::<Vec<_>>() {
        ctx.db.lobby_expiry().scheduled_id().delete(timer.scheduled_id);
    }
    ctx.db.ball().id().delete(match_id);
    ctx.db.referee().id().delete(match_id);
    ctx.db.chat_state().id().delete(match_id);
    ctx.db.game().id().delete(match_id);
    ctx.db.match_owner().match_id().delete(match_id);
    ctx.db.match_chat_bridge().match_id().delete(match_id);
    ctx.db.chat_vote_quota().match_id().delete(match_id);
    ctx.db.lobby_config_quota().match_id().delete(match_id);
    ctx.db.action_admission().match_id().delete(match_id);
    ctx.db.match_listing().match_id().delete(match_id);
    ctx.db.training_v1().match_id().delete(match_id);
    history::forget(ctx, match_id);
}

// ---- Lifecycle ------------------------------------------------------------

#[spacetimedb::reducer(init)]
pub fn init(ctx: &ReducerContext) {
    log::info!("Fluffa initialized");
    let now = now_ms(ctx);
    ctx.db.leaderboard_state().insert(LeaderboardState { id: 0, ready: true, armed: false, attempt: 0, armed_at_ms: now });
    ctx.db.match_rollout().insert(MatchRollout { id: 0, multi_match_enabled: false });
    ctx.db.match_sequence().insert(MatchSequence { id: 0, next_match_id: 1 });
    insert_match_world(ctx, 0, now).expect("match 0 initialization must succeed");
}

// S3: the 25Hz tick timer is inserted once in `init`, but a hot-swap republish (without
// --delete-data) can leave the scheduler with no live row — the whole sim then freezes with no
// way to recover short of wiping data. Re-arm it whenever we detect the timer is missing or the
// clock has gone stale (nothing advanced it for >2s). Delete-then-insert avoids double-ticking.
fn ensure_tick_scheduled(ctx: &ReducerContext, match_id: u64, now: i64) {
    let Some(game) = ctx.db.game().id().find(match_id) else { return; };
    if suspend_unsupported_geometry(ctx, &game) { return; }
    let has_timer = timers_in(ctx, match_id).into_iter().next().is_some();
    let stale = ctx
        .db
        .game()
        .id()
        .find(match_id)
        .map_or(false, |g| now - g.last_tick_ms > 2_000);
    if has_timer && !stale {
        return;
    }
    log::warn!(
        "game_tick self-heal: match={} re-arming timer (has_timer={}, stale={})",
        match_id,
        has_timer,
        stale
    );
    stop_match_tick(ctx, match_id);
    let interval = Duration::from_millis(1000 / TICK_HZ);
    ctx.db.tick_timer().insert(TickTimer {
        scheduled_id: 0,
        scheduled_at: ScheduleAt::Interval(interval.into()),
        match_id,
    });
}

#[spacetimedb::reducer(client_connected)]
pub fn client_connected(ctx: &ReducerContext) {
    ensure_leaderboard_armed(ctx);
    log::info!("client connected: {:?}", ctx.sender());
    let now = now_ms(ctx);
    if let Some(game) = ctx.db.game().id().find(0) {
        if suspend_unsupported_geometry(ctx, &game) { return; }
    }
    ensure_match_control_plane(ctx, now);
    normalize_legacy_player_activity(ctx, 0, now);
    if ctx.db.game().id().find(0).is_some_and(|game| game.phase != PHASE_LOBBY)
        || !members_in(ctx, 0).is_empty()
    {
        ensure_tick_scheduled(ctx, 0, now);
    }
}

/// Manual revival hatch: any client can nudge the tick back to life (e.g. via `spacetime call`).
#[spacetimedb::reducer]
pub fn ensure_tick(ctx: &ReducerContext) {
    ensure_match_tick(ctx, 0).ok();
}

#[spacetimedb::reducer(client_disconnected)]
pub fn client_disconnected(ctx: &ReducerContext) {
    let Some(connection_id) = ctx.connection_id() else { return };
    let Some(member) = ctx.db.match_member().identity().find(ctx.sender()) else { return };
    if member.connection_id == connection_id { release_member(ctx, &member, now_ms(ctx)); }
}

// ---- Client-callable reducers (intent only) -------------------------------

fn my_player(ctx: &ReducerContext) -> Option<Player> {
    let connection_id = ctx.connection_id()?;
    let member = ctx.db.match_member().identity().find(ctx.sender())?;
    if member.connection_id != connection_id { return None; }
    let player = ctx.db.player().id().find(member.player_id)?;
    (player.match_id == member.match_id
        && player.controller == Some(ctx.sender())
        && player.connection_id == Some(connection_id))
        .then_some(player)
}

fn my_match(ctx: &ReducerContext) -> Option<u64> {
    let connection_id = ctx.connection_id()?;
    let member = ctx.db.match_member().identity().find(ctx.sender())?;
    (member.connection_id == connection_id).then_some(member.match_id)
}

fn update_my_member_player(ctx: &ReducerContext, player_id: u64) -> Result<(), String> {
    let mut member = ctx.db.match_member().identity().find(ctx.sender()).ok_or("Join a match first")?;
    if ctx.connection_id() != Some(member.connection_id) { return Err("This connection does not own the membership".into()); }
    member.player_id = player_id;
    ctx.db.match_member().identity().update(member);
    Ok(())
}

fn membership_may_release_player(player: &Player, member: &MatchMember) -> bool {
    player.match_id == member.match_id
        && player.controller == Some(member.identity)
        // A pre-projection O05 row migrates with None. Its still-current private
        // membership may release it; a different projected connection may not.
        && (player.connection_id.is_none() || player.connection_id == Some(member.connection_id))
}

fn release_member(ctx: &ReducerContext, member: &MatchMember, now: i64) {
    // A solo match is over when its one player goes.
    if training::of(ctx, member.match_id).is_some() { cleanup_match(ctx, member.match_id); return; }
    if let Some(mut player) = ctx.db.player().id().find(member.player_id) {
        if membership_may_release_player(&player, member) {
            history::left(ctx, &player, member.identity);
            if let Some(mut ball) = ctx.db.ball().id().find(member.match_id) {
                if ball.owner == Some(player.id) {
                    ball.owner = None;
                    ball.lock_until_ms = 0;
                    ball.server_time_ms = now;
                    ctx.db.ball().id().update(ball);
                }
            }
            player.controller = None;
            player.connection_id = None;
            cancel_player_actions(&mut player);
            player.ready = true;
            player.name = if player.chat { "🐾 Chat Bot".into() } else { format!("CPU {}", player.slot + 1) };
            player.server_time_ms = now;
            persist_player(ctx, player);
        }
    }
    ctx.db.match_member().identity().delete(member.identity);
    if let Some(run) = cup_run_in(ctx, member.match_id).filter(|run| run.identity == member.identity) {
        step_out_of_cup(ctx, run, now);
    }
    sync_match_listing(ctx, member.match_id, now, true);
    if ctx.db.game().id().find(member.match_id).is_some_and(|game| game.phase == PHASE_LOBBY)
        && members_in(ctx, member.match_id).is_empty()
    {
        stop_match_tick(ctx, member.match_id);
    }
    log::info!("match={} player={} left (slot reverted to AI)", member.match_id, member.player_id);
}

fn join_match_internal(ctx: &ReducerContext, match_id: u64, name: String, bypass_gate: bool) -> Result<(), String> {
    let name = bounded_name(&name, "Player", 20)?;
    if !bypass_gate { require_match_access(ctx, match_id)?; }
    let connection_id = ctx.connection_id().ok_or("A live connection is required to join")?;
    let now = now_ms(ctx);
    let mut game = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    try_pitch_for_game(&game)?;
    upgrade_lobby_geometry(ctx, &mut game, now);
    if let Some(mut member) = ctx.db.match_member().identity().find(ctx.sender()) {
        if member.match_id != match_id { return Err("Leave your current match before joining another".into()); }
        let mut player = ctx.db.player().id().find(member.player_id)
            .ok_or("Membership player is missing; leave and rejoin")?;
        if player.match_id != match_id { return Err("Membership player scope mismatch".into()); }
        if player.controller != Some(ctx.sender()) {
            return Err("Membership controller mismatch; leave and rejoin".into());
        }
        let transferred = member.connection_id != connection_id;
        if !transferred && player.name == name {
            return refresh_activity(ctx, player, now, false);
        }
        charge_intent(ctx, match_id, now, IntentKind::Membership)?;
        member.connection_id = connection_id;
        member.joined_ms = now;
        ctx.db.match_member().identity().update(member.clone());
        if transferred { cancel_player_actions(&mut player); }
        player.connection_id = Some(connection_id);
        player.name = name;
        note_activity(&mut player, now);
        persist_player(ctx, player);
        if game.phase == PHASE_LOBBY { sync_match_listing(ctx, match_id, now, true); }
        ensure_tick_scheduled(ctx, match_id, now);
        return Ok(());
    }
    if training::of(ctx, match_id).is_some() { return Err("This is somebody's own practice. Start one of yours from the menu.".into()); }
    let players = players_in(ctx, match_id);
    let mut humans = [0u8; 2];
    for player in &players { if player.controller.is_some() { humans[player.team as usize] += 1; } }
    // Friends who arrive during a World Cup run join that side.
    let prefer = if game.cup_side != 0 { game.cup_side - 1 } else if humans[0] <= humans[1] { 0 } else { 1 };
    let mut player = players.into_iter()
        .filter(|player| player.controller.is_none() && !player.chat && available(player, now)
            && (game.cup_side == 0 || player.team == prefer))
        .min_by_key(|player| (player.team != prefer, player.slot == 0, player.slot))
        .ok_or("No playable slot is available; watch until the next lobby")?;
    let team = player.team;
    charge_intent(ctx, match_id, now, IntentKind::Membership)?;
    player.controller = Some(ctx.sender());
    player.connection_id = Some(connection_id);
    cancel_player_actions(&mut player);
    note_activity(&mut player, now);
    player.name = name;
    player.ready = false;
    history::arrived(ctx, match_id, ctx.sender(), &player.name, team);
    let player_id = player.id;
    persist_player(ctx, player);
    ctx.db.match_member().insert(MatchMember {
        identity: ctx.sender(), match_id, player_id, connection_id, joined_ms: now,
    });
    if game.phase == PHASE_LOBBY {
        if let Some(roster) = ctx.db.roster().identity().find(ctx.sender()) {
            // Claim + deterministic restoration are one membership intent.
            // Its existing per-identity/match charge bounds this work; an
            // unrelated settings bucket must not roll back saved-user joins.
            if restore_saved_roster(&mut game, team, &roster) {
                game.server_time_ms = now;
                ctx.db.game().id().update(game);
            }
        }
        // Whoever was waiting gets the full time to notice that company has arrived.
        for mut waiting in players_in(ctx, match_id) {
            if waiting.id != player_id && waiting.controller.is_some() && !waiting.ready {
                note_activity(&mut waiting, now);
                persist_player(ctx, waiting);
            }
        }
    }
    sync_match_listing(ctx, match_id, now, true);
    ensure_tick_scheduled(ctx, match_id, now);
    Ok(())
}

#[spacetimedb::reducer]
pub fn join(ctx: &ReducerContext, name: String) -> Result<(), String> {
    join_match_internal(ctx, 0, name, false)
}

#[spacetimedb::reducer]
pub fn join_match(ctx: &ReducerContext, match_id: u64, name: String) -> Result<(), String> {
    join_match_internal(ctx, match_id, name, false)
}

#[spacetimedb::reducer]
pub fn leave_match(ctx: &ReducerContext, match_id: u64) -> Result<(), String> {
    let connection_id = ctx.connection_id().ok_or("A live connection is required to leave")?;
    let member = ctx.db.match_member().identity().find(ctx.sender()).ok_or("Join a match first")?;
    if member.match_id != match_id || member.connection_id != connection_id {
        return Err("This connection does not own that membership".into());
    }
    release_member(ctx, &member, now_ms(ctx));
    Ok(())
}

fn take_match_id(ctx: &ReducerContext) -> Result<u64, String> {
    let mut sequence = ctx.db.match_sequence().id().find(0).ok_or("Match sequence unavailable")?;
    let match_id = sequence.next_match_id;
    if match_id > (u64::MAX - 1) / 2 { return Err("Match id space exhausted".into()); }
    sequence.next_match_id = sequence.next_match_id.checked_add(1).ok_or("Match id space exhausted")?;
    ctx.db.match_sequence().id().update(sequence);
    Ok(match_id)
}

/// A person owns one match at a time. One they walked away from goes, so they can start another;
/// one with anybody still in it stays.
fn close_deserted_match(ctx: &ReducerContext) -> Result<(), String> {
    let Some(owned) = ctx.db.match_owner().owner().filter(ctx.sender()).next() else { return Ok(()) };
    if !members_in(ctx, owned.match_id).is_empty() {
        return Err("Someone is still playing in your last match. Join them, or wait for it to end.".into());
    }
    cleanup_match(ctx, owned.match_id);
    Ok(())
}

/// When every room is taken, one that has stood empty longer than an ordinary lobby may is given up.
fn close_stalest_empty_lobby(ctx: &ReducerContext, now: i64) {
    let stalest = ctx.db.match_listing().iter()
        .filter(|row| row.match_id != 0 && row.phase == PHASE_LOBBY && row.connected_humans == 0
            && now.saturating_sub(row.last_lobby_activity_ms) >= LOBBY_EXPIRY_MS)
        .min_by_key(|row| row.last_lobby_activity_ms);
    if let Some(row) = stalest { cleanup_match(ctx, row.match_id); }
}

fn create_match_internal(ctx: &ReducerContext, bypass_gate: bool) -> Result<u64, String> {
    if !bypass_gate && !rollout_enabled(ctx) {
        return Err("Match creation is disabled until the filtered client is deployed".into());
    }
    close_deserted_match(ctx)?;
    let now = now_ms(ctx);
    if !active_world_capacity_available(ctx.db.game().count()) { close_stalest_empty_lobby(ctx, now); }
    if !active_world_capacity_available(ctx.db.game().count()) {
        return Err("Active match capacity reached; retry after a room closes".into());
    }
    let match_id = take_match_id(ctx)?;
    // The owner comes first: an owned lobby is listed with a longer life.
    ctx.db.match_owner().insert(MatchOwner { match_id, owner: ctx.sender() });
    insert_match_world(ctx, match_id, now)?;
    Ok(match_id)
}

#[spacetimedb::reducer]
pub fn create_match(ctx: &ReducerContext) -> Result<(), String> {
    create_match_internal(ctx, false)?;
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_match_chat_bridge(
    ctx: &ReducerContext,
    match_id: u64,
    principal: Identity,
) -> Result<(), String> {
    require_match_access(ctx, match_id)?;
    require_game_geometry(ctx, match_id)?;
    let owner = ctx.db.match_owner().match_id().find(match_id)
        .ok_or("Only an owned nonzero match can configure a chat bridge")?;
    if owner.owner != ctx.sender() {
        return Err("Only the match owner can configure its chat bridge".into());
    }
    if ctx.db.game().id().find(match_id).is_none() {
        return Err("Match unavailable".into());
    }
    let row = MatchChatBridge { match_id, principal };
    if ctx.db.match_chat_bridge().match_id().find(match_id).is_some() {
        ctx.db.match_chat_bridge().match_id().update(row);
    } else {
        ctx.db.match_chat_bridge().insert(row);
    }
    Ok(())
}

#[spacetimedb::reducer]
pub fn clear_match_chat_bridge(ctx: &ReducerContext, match_id: u64) -> Result<(), String> {
    require_match_access(ctx, match_id)?;
    let owner = ctx.db.match_owner().match_id().find(match_id)
        .ok_or("Only an owned nonzero match can configure a chat bridge")?;
    if owner.owner != ctx.sender() {
        return Err("Only the match owner can configure its chat bridge".into());
    }
    ctx.db.match_chat_bridge().match_id().delete(match_id);
    Ok(())
}

#[spacetimedb::reducer]
pub fn close_match(ctx: &ReducerContext, match_id: u64) -> Result<(), String> {
    require_match_access(ctx, match_id)?;
    let owner = ctx.db.match_owner().match_id().find(match_id).ok_or("Match has no owner")?;
    if owner.owner != ctx.sender() { return Err("Only the match owner can close it".into()); }
    let game = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    if game.phase != PHASE_LOBBY { return Err("Close matches from the lobby".into()); }
    if let Some(member) = ctx.db.match_member().identity().find(ctx.sender()) {
        if member.match_id == match_id && ctx.connection_id() != Some(member.connection_id) {
            return Err("This connection does not own the match membership".into());
        }
    }
    let others = members_in(ctx, match_id).into_iter().any(|member| member.identity != ctx.sender());
    if others { return Err("Other players must leave before the match closes".into()); }
    if let Some(member) = ctx.db.match_member().identity().find(ctx.sender()) {
        if member.match_id == match_id { release_member(ctx, &member, now_ms(ctx)); }
    }
    if game.phase != PHASE_LOBBY { return Err("Close matches from the lobby".into()); }
    cleanup_match(ctx, match_id);
    Ok(())
}

#[spacetimedb::reducer]
pub fn ensure_match_tick(ctx: &ReducerContext, match_id: u64) -> Result<(), String> {
    require_match_access(ctx, match_id)?;
    require_game_geometry(ctx, match_id)?;
    ensure_tick_scheduled(ctx, match_id, now_ms(ctx));
    Ok(())
}

/// Nobody is held up by a person on their own, who may be off sending the invitation. With company,
/// one idle person must not keep the others waiting.
fn auto_ready_due(people: usize, p: &Player, now: i64) -> bool {
    people > 1 && !p.ready && now.saturating_sub(p.last_input_ms) >= LOBBY_AFK_MS
}

fn expire_lobby_at(ctx: &ReducerContext, expiry: LobbyExpiry, now: i64) {
    let Some(listing) = ctx.db.match_listing().match_id().find(expiry.match_id) else { return };
    if listing.expiry_deadline_ms != expiry.expected_deadline_ms { return; }
    let Some(game) = ctx.db.game().id().find(expiry.match_id) else { return };
    if suspend_unsupported_geometry(ctx, &game) { return; }
    if game.phase != PHASE_LOBBY || now < expiry.expected_deadline_ms { return; }
    if expiry.match_id == 0 && !rollout_enabled(ctx) {
        sync_match_listing(ctx, 0, now, true);
        return;
    }
    cleanup_match(ctx, expiry.match_id);
    log::info!("match={} closed after lobby inactivity", expiry.match_id);
}

#[spacetimedb::reducer]
pub fn expire_lobby(ctx: &ReducerContext, expiry: LobbyExpiry) {
    if ctx.sender() == ctx.database_identity() { expire_lobby_at(ctx, expiry, now_ms(ctx)); }
}

#[spacetimedb::reducer]
pub fn set_team(ctx: &ReducerContext, team: u8) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    let game = lobby_game(ctx, match_id)?;
    if team > 1 { return Err("Unknown team".into()); }
    if game.cup_side != 0 { return Err("Everyone plays on the same side in a World Cup run".into()); }
    let mut mine = my_player(ctx).ok_or("Join a team first")?;
    if mine.team == team { return Ok(()); }
    let now = now_ms(ctx);
    let mut target = players_in(ctx, match_id).into_iter()
        .filter(|p| p.team == team && p.controller.is_none() && !p.chat && available(p, now))
        .min_by_key(|p| (p.slot == 0, p.slot)).ok_or("No playable slot on that team")?;
    charge_lobby_config(ctx, match_id, now)?;
    target.controller = Some(ctx.sender());
    target.connection_id = mine.connection_id.take();
    target.name = mine.name.clone();
    target.ready = false;
    cancel_player_actions(&mut target);
    note_activity(&mut target, now);
    mine.controller = None;
    mine.connection_id = None;
    mine.ready = true;
    mine.name = format!("CPU {}", mine.slot + 1);
    cancel_player_actions(&mut mine);
    mine.server_time_ms = now;
    persist_player(ctx, mine);
    let target_id = target.id;
    persist_player(ctx, target);
    update_my_member_player(ctx, target_id)?;
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

// Outfield first; the keeper is a fallback when no eligible outfielder remains.
fn switch_target<'a>(pitch: Pitch, players: &'a [Player], mine: &Player, ball: &Ball, now: i64) -> Option<&'a Player> {
    let x = (ball.x + ball.vx * 0.2).clamp(-pitch.half_x, pitch.half_x);
    let z = (ball.z + ball.vz * 0.2).clamp(-pitch.half_z, pitch.half_z);
    players.iter().filter(|p| p.team == mine.team && p.id != mine.id
        && p.controller.is_none() && !p.chat && available(p, now))
        .min_by(|a, b| (a.slot == 0).cmp(&(b.slot == 0))
            .then_with(|| dist(a.x, a.z, x, z).total_cmp(&dist(b.x, b.z, x, z)))
            .then_with(|| a.slot.cmp(&b.slot)))
}

/// Whose control should move, and to whom, now that `owner` has the ball: (from, to) indices.
/// Only when exactly one person plays for that side, and never onto the keeper, who distributes.
fn follow_ball(players: &[Player], owner: u64, now: i64) -> Option<(usize, usize)> {
    let to = players.iter().position(|p| p.id == owner)?;
    let target = &players[to];
    if target.controller.is_some() || target.chat || target.slot == 0 { return None; }
    let mut people = players.iter().enumerate().filter(|(_, p)| p.team == target.team && p.controller.is_some());
    let (from, mine) = people.next()?;
    (people.next().is_none() && !effective_ai(mine, now) && available(mine, now)).then_some((from, to))
}

/// A side's only person, left far behind play the ball has moved on from, takes over the team-mate
/// best placed for it, so nobody spends a passage of play out of the picture. It is a last resort:
/// a change nobody asked for is confusing, so not while the ball is still on its way somewhere, nor
/// for a person already running back to it.
const STRANDED: f32 = 46.0;
const STRANDED_SETTLED: f32 = 12.0;

fn rejoin_play(pitch: Pitch, players: &[Player], ball: &Ball, now: i64) -> Option<(usize, usize)> {
    (0..2u8).find_map(|team| {
        let mut people = players.iter().enumerate().filter(|(_, p)| p.team == team && p.controller.is_some());
        let (from, mine) = people.next()?;
        if people.next().is_some() || effective_ai(mine, now) || !available(mine, now) { return None; }
        // The person's own side on the ball is handled as each pass arrives, and a keeper about to
        // distribute wants team-mates to stay put.
        if ball.owner.and_then(|id| players.iter().find(|p| p.id == id)).is_some_and(|p| p.team == team) { return None; }
        if ball.owner.is_none() && ball.vx.hypot(ball.vz) > STRANDED_SETTLED { return None; }
        let away = dist(mine.x, mine.z, ball.x, ball.z);
        let returning = mine.in_x * (ball.x - mine.x) + mine.in_z * (ball.z - mine.z) > 0.6 * away * mine.in_x.hypot(mine.in_z).max(0.01);
        if returning { return None; }
        let target = switch_target(pitch, players, mine, ball, now)?;
        (away > STRANDED && target.slot != 0 && dist(target.x, target.z, ball.x, ball.z) < away - 16.0)
            .then(|| players.iter().position(|p| p.id == target.id).map(|to| (from, to)))?
    })
}

fn transfer_control(mine: &mut Player, target: &mut Player, now: i64) {
    target.controller = mine.controller.take();
    target.connection_id = mine.connection_id.take();
    target.name = mine.name.clone();
    target.ready = mine.ready;
    // Match scoring follows the person; the displaced CPU tally stays in the match.
    std::mem::swap(&mut mine.goals, &mut target.goals);
    target.last_kick_ms = target.last_kick_ms.max(mine.last_kick_ms);
    target.slide_cd_ms = target.slide_cd_ms.max(mine.slide_cd_ms);
    target.dash_cd_ms = target.dash_cd_ms.max(mine.dash_cd_ms);
    target.foul_cd_ms = target.foul_cd_ms.max(mine.foul_cd_ms);
    mine.name = format!("CPU {}", mine.slot + 1);
    mine.ready = true;
    cancel_player_actions(mine);
    cancel_player_actions(target);
    mine.emote = 0; mine.emote_until_ms = 0;
    target.emote = 0; target.emote_until_ms = 0;
    mine.server_time_ms = now;
    note_activity(target, now);
}

/// Change athlete without breaking stride: both keep running, and the person goes on steering as they were.
fn hand_over(mine: &mut Player, target: &mut Player, now: i64) {
    let steer = (mine.in_x, mine.in_z, mine.sprint);
    let pace = (mine.vx, mine.vz, target.vx, target.vz);
    transfer_control(mine, target, now);
    (target.in_x, target.in_z, target.sprint) = steer;
    (mine.vx, mine.vz, target.vx, target.vz) = pace;
}

/// Whether a pass from this person takes them along to its receiver. Anyone else's athlete stays
/// theirs, and the keeper distributes by itself.
fn pass_takes_control(passer: &Player, receiver: &Player, now: i64) -> bool {
    passer.controller.is_some() && !effective_ai(passer, now) && receiver.id != passer.id
        && receiver.team == passer.team && receiver.match_id == passer.match_id
        && receiver.controller.is_none() && !receiver.chat && receiver.slot != 0 && available(receiver, now)
}

/// Save someone who has just passed, and put them in control of whoever the ball is for, given with
/// whether it was played through for them to run on to.
fn save_passer(ctx: &ReducerContext, mut passer: Player, receiver: Option<(u64, bool)>, now: i64) {
    let through = receiver.is_some_and(|(_, through)| through);
    let receiver = receiver.and_then(|(id, _)| ctx.db.player().id().find(id)).filter(|q| pass_takes_control(&passer, q, now));
    if let Some((mut receiver, identity)) = receiver.zip(passer.controller) {
        let run = PassRunV1 { identity, match_id: passer.match_id, passer_id: passer.id, receiver_id: receiver.id,
            steer_x: passer.in_x, steer_z: passer.in_z, through, facing: passer.facing, until_ms: now + COMBINATION_MS };
        hand_over(&mut passer, &mut receiver, now);
        if let Some(mut member) = ctx.db.match_member().identity().find(identity) {
            member.player_id = receiver.id;
            ctx.db.match_member().identity().update(member);
        }
        ctx.db.pass_run_v1().identity().delete(identity);
        ctx.db.pass_run_v1().insert(run);
        persist_player(ctx, receiver);
    }
    persist_player(ctx, passer);
}

/// The receiver goes to meet the pass by itself while the person is still steering the way they
/// passed, or not at all. Steering any other way is theirs at once.
fn meet_pass(p: &Player, ball: &Ball, run: &PassRunV1) -> Option<(f32, f32, bool)> {
    let (x, z) = vnorm(p.in_x, p.in_z);
    let (was_x, was_z) = vnorm(run.steer_x, run.steer_z);
    if (x != 0.0 || z != 0.0) && x * was_x + z * was_z < PASS_STEER_SAME { return None; }
    // A hard pass has to slow down before anyone can take it, so aim for where it can be taken.
    let takeable = ((ball.vx.hypot(ball.vz) / (CONTROL_TAKE_MAX * 0.97)).max(1.0)).ln() / BALL_FRICTION;
    // A through ball is for the space ahead: take it as soon as it draws level, never by turning back.
    let (dx, dz) = vnorm(ball.vx, ball.vz);
    let ahead = (p.x - ball.x) * dx + (p.z - ball.z) * dz;
    let level = if run.through && ahead > 0.0 { pass_time(ahead, ball.vx.hypot(ball.vz)).min(2.0) } else { 0.0 };
    let (to_x, to_z, _) = meet_ball_after(p, ball, takeable.max(level));
    let gap = dist(p.x, p.z, to_x, to_z);
    if gap < 0.8 { return Some((0.0, 0.0, false)); }
    Some(((to_x - p.x) / gap, (to_z - p.z) / gap, gap > 5.0))
}

/// Move the caller's control to an available teammate near play without moving any athlete.
#[spacetimedb::reducer]
pub fn switch_player(ctx: &ReducerContext) -> Result<(), String> {
    let mut mine = my_player(ctx).ok_or("Join a team first")?;
    let match_id = mine.match_id;
    let g = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    if g.phase != PHASE_PLAYING { return Err("Switch players during live play".into()); }
    let now = now_ms(ctx);
    if !available(&mine, now) { return Err("Cannot switch while sent off or knocked down".into()); }
    let ball = ctx.db.ball().id().find(match_id).ok_or("Ball unavailable")?;
    let players = players_in(ctx, match_id);
    let pitch = try_pitch_for_game(&g)?;
    let mut target = switch_target(pitch, &players, &mine, &ball, now)
        .cloned().ok_or("No available teammate to switch to".to_string())?;
    charge_intent(ctx, match_id, now, IntentKind::Action)?;
    transfer_control(&mut mine, &mut target, now);
    persist_player(ctx, mine);
    let target_id = target.id;
    persist_player(ctx, target);
    update_my_member_player(ctx, target_id)?;
    training::learn(ctx, match_id, training::SWITCH);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_team_country(ctx: &ReducerContext, country: u8) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    let mut g = lobby_game(ctx, match_id)?;
    if country >= N_COUNTRIES { return Err("Unknown country".into()); }
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    let (current, custom) = if p.team == 0 { (g.team0_country, g.team0_custom) } else { (g.team1_country, g.team1_custom) };
    if current == country && !custom { return Ok(()); }
    if g.cup_side != 0 && current != country { return Err("Your nation is fixed for the whole World Cup run".into()); }
    charge_lobby_config(ctx, match_id, now_ms(ctx))?;
    if p.team == 0 { g.team0_country = country; g.team0_custom = false; }
    else { g.team1_country = country; g.team1_custom = false; }
    note_activity(&mut p, now_ms(ctx));
    persist_player(ctx, p);
    g.server_time_ms = now_ms(ctx);
    ctx.db.game().id().update(g);
    sync_match_listing(ctx, match_id, now_ms(ctx), true);
    Ok(())
}

/// A joined connection configures only its own side, before the countdown.
#[spacetimedb::reducer]
pub fn set_team_formation(ctx: &ReducerContext, formation: u8) -> Result<(), String> {
    let match_id = my_player(ctx).ok_or("Join a team first")?.match_id;
    let mut game = lobby_game(ctx, match_id)?;
    let mut player = my_player(ctx).ok_or("Join a team first")?;
    let mut choices = [game.team0_formation, game.team1_formation];
    let changed = select_formation(game.phase, game.team_size, player.team, formation, &mut choices)?;
    if !changed { return Ok(()); }
    let now = now_ms(ctx);
    charge_lobby_config(ctx, match_id, now)?;
    note_activity(&mut player, now);
    persist_player(ctx, player);
    [game.team0_formation, game.team1_formation] = choices;
    game.server_time_ms = now;
    ctx.db.game().id().update(game);
    reset_kickoff(ctx, match_id, now);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_host(ctx: &ReducerContext, host: u8) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    let mut g = lobby_game(ctx, match_id)?;
    if host > 2 { return Err("Unknown host".into()); }
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    if g.host == host { return Ok(()); }
    charge_lobby_config(ctx, match_id, now_ms(ctx))?;
    note_activity(&mut p, now_ms(ctx));
    persist_player(ctx, p);
    g.host = host;
    g.server_time_ms = now_ms(ctx);
    ctx.db.game().id().update(g);
    sync_match_listing(ctx, match_id, now_ms(ctx), true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_team_size(ctx: &ReducerContext, size: u8) -> Result<(), String> {
    let match_id = my_player(ctx).ok_or("Join a team first")?.match_id;
    let mut g = lobby_game(ctx, match_id)?;
    if !matches!(size, 5 | 7 | 11) { return Err("Choose 5, 7 or 11 players per team".into()); }
    if g.team_size == size { return Ok(()); }
    let now = now_ms(ctx);
    // Keep controllers in playable slots where possible and preserve persistent full squads.
    let humans: Vec<Player> = players_in(ctx, match_id).into_iter().filter(|p| p.controller.is_some()).collect();
    for team in 0..2 {
        let capacity = size as usize - if team == 1 { 1 } else { 0 };
        if humans.iter().filter(|p| p.team == team).count() > capacity {
            return Err("Too many joined players for that format".into());
        }
    }
    charge_lobby_config(ctx, match_id, now)?;
    g.team_size = size;
    g.team0_formation = 0;
    g.team1_formation = 0;
    if g.team0_custom { g.team0_animals = lineup_for_size(&g.team0_animals, size, g.team0_country); }
    if g.team1_custom { g.team1_animals = lineup_for_size(&g.team1_animals, size, g.team1_country); }
    g.server_time_ms = now;
    ctx.db.game().id().update(g);
    rebuild_roster(ctx, match_id, size, now);
    for old in humans {
        let mut target = players_in(ctx, match_id).into_iter().filter(|p| p.team == old.team && p.controller.is_none() && !p.chat)
            .min_by_key(|p| (p.slot != old.slot, p.slot == 0, p.slot)).ok_or("No slot after format change")?;
        target.controller = old.controller;
        target.connection_id = old.connection_id;
        target.name = old.name;
        target.ready = false;
        note_activity(&mut target, now);
        let target_id = target.id;
        let identity = target.controller;
        persist_player(ctx, target);
        if let Some(identity) = identity {
            let mut member = ctx.db.match_member().identity().find(identity).ok_or("Membership missing after format change")?;
            member.player_id = target_id;
            ctx.db.match_member().identity().update(member);
        }
    }
    reset_kickoff(ctx, match_id, now);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_team_roster(ctx: &ReducerContext, animals: Vec<u8>, kit: u8, team_name: String) -> Result<(), String> {
    let name = bounded_name(&team_name, "Custom XI", 16)?;
    let match_id = my_player(ctx).ok_or("Join a team first")?.match_id;
    let mut g = lobby_game(ctx, match_id)?;
    // Lobby geometry adoption can reset the player; never restore a pre-upgrade copy.
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    if !valid_roster(&animals, g.team_size, kit) {
        return Err(format!("Choose exactly {} valid animals and a valid kit", g.team_size));
    }
    let r = Roster { identity: ctx.sender(), name, kit, animals };
    let saved = ctx.db.roster().identity().find(ctx.sender());
    if side_matches_roster(&g, p.team, &r) && saved_roster_matches(saved.as_ref(), &r) { return Ok(()); }
    charge_lobby_config(ctx, match_id, now_ms(ctx))?;
    apply_roster(&mut g, p.team, &r);
    if ctx.db.roster().identity().find(ctx.sender()).is_some() { ctx.db.roster().identity().update(r); }
    else { ctx.db.roster().insert(r); }
    note_activity(&mut p, now_ms(ctx));
    persist_player(ctx, p);
    g.server_time_ms = now_ms(ctx);
    ctx.db.game().id().update(g);
    sync_match_listing(ctx, match_id, now_ms(ctx), true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_level(ctx: &ReducerContext, level: u8) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    let mut g = lobby_game(ctx, match_id)?;
    if level >= N_LEVELS { return Err("Unknown difficulty".into()); }
    if g.cup_side != 0 { return Err("A World Cup run keeps the difficulty it started with".into()); }
    if g.level == level { return Ok(()); }
    let now = now_ms(ctx);
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    charge_lobby_config(ctx, match_id, now)?;
    note_activity(&mut p, now);
    persist_player(ctx, p);
    g.level = level;
    g.server_time_ms = now;
    ctx.db.game().id().update(g);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

/// Start a World Cup run, or carry on with an unfinished one.
#[spacetimedb::reducer]
pub fn enter_cup(ctx: &ReducerContext, fresh: bool) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    let mut game = lobby_game(ctx, match_id)?;
    let mut me = my_player(ctx).ok_or("Join a team first")?;
    if game.cup_side != 0 { return Err("A World Cup run is already on in this match".into()); }
    if players_in(ctx, match_id).iter().any(|p| p.team != me.team && p.controller.is_some()) {
        return Err("The World Cup is you against the computer. Play on the same side, or use separate matches".into());
    }
    let now = now_ms(ctx);
    charge_lobby_config(ctx, match_id, now)?;
    let old = ctx.db.cup_run_v1().identity().find(ctx.sender());
    let nation = if me.team == 0 { game.team0_country } else { game.team1_country };
    let mut run = match &old {
        Some(run) if !fresh && run.state == CUP_ACTIVE => run.clone(),
        _ => CupRunV1 {
            identity: ctx.sender(), match_id, playing: true, nation, level: game.level,
            opponents: cup_draw(nation, |n| ctx.rng().gen_range(0..n)),
            scores: Vec::new(), state: CUP_ACTIVE, titles: old.as_ref().map_or(0, |run| run.titles),
            server_time_ms: now,
        },
    };
    run.match_id = match_id;
    run.playing = true;
    run.server_time_ms = now;
    game.cup_side = me.team + 1;
    set_cup_fixture(&mut game, &run);
    if old.is_some() { ctx.db.cup_run_v1().identity().update(run); } else { ctx.db.cup_run_v1().insert(run); }
    note_activity(&mut me, now);
    persist_player(ctx, me);
    game.server_time_ms = now;
    ctx.db.game().id().update(game);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

/// Go back to friendlies. The run keeps its place unless a new one is started.
#[spacetimedb::reducer]
pub fn leave_cup(ctx: &ReducerContext) -> Result<(), String> {
    let match_id = my_match(ctx).ok_or("Join a team first")?;
    lobby_game(ctx, match_id)?;
    let run = cup_run_in(ctx, match_id).ok_or("No World Cup run is on")?;
    if run.identity != ctx.sender() { return Err("Only the player whose run it is can stop it".into()); }
    let now = now_ms(ctx);
    charge_lobby_config(ctx, match_id, now)?;
    step_out_of_cup(ctx, run, now);
    sync_match_listing(ctx, match_id, now, true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_ready(ctx: &ReducerContext, ready: bool) -> Result<(), String> {
    let match_id = my_player(ctx).ok_or("Join a team first")?.match_id;
    lobby_game(ctx, match_id)?;
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    if p.ready == ready { return Ok(()); }
    charge_lobby_config(ctx, match_id, now_ms(ctx))?;
    note_activity(&mut p, now_ms(ctx));
    p.ready = ready;
    persist_player(ctx, p);
    sync_match_listing(ctx, match_id, now_ms(ctx), true);
    Ok(())
}

#[spacetimedb::reducer]
pub fn cancel_actions(ctx: &ReducerContext) {
    if let Some(p) = my_player(ctx) { cancel_if_needed(ctx, p, now_ms(ctx)); }
}

#[spacetimedb::reducer]
pub fn emote(ctx: &ReducerContext, kind: u8) -> Result<(), String> {
    let Some(mut p) = my_player(ctx) else { return Ok(()) };
    if p.red || !(1..=5).contains(&kind) { return Ok(()); }
    let now = now_ms(ctx);
    if p.emote == kind && now < p.emote_until_ms { return refresh_activity(ctx, p, now, false); }
    charge_intent(ctx, p.match_id, now, IntentKind::Action)?;
    note_activity(&mut p, now);
    p.emote = kind; p.emote_until_ms = now + EMOTE_MS; p.server_time_ms = now;
    persist_player(ctx, p);
    Ok(())
}

/// Chat steers the crowd bot: direction words add to a vote vector; "kick"
/// votes make it shoot. Anyone may call it (mirrors a live-chat firehose).
#[spacetimedb::reducer]
pub fn chat(ctx: &ReducerContext, text: String) -> Result<(), String> {
    chat_match(ctx, 0, text)
}

#[spacetimedb::reducer]
pub fn chat_match(ctx: &ReducerContext, match_id: u64, text: String) -> Result<(), String> {
    let command = parse_chat_command(&text).map_err(str::to_string)?;
    require_match_access(ctx, match_id)?;
    require_game_geometry(ctx, match_id)?;
    let Some(mut cs) = ctx.db.chat_state().id().find(match_id) else { return Err("Match chat unavailable".into()) };
    let Some(command) = command else { return Ok(()) };
    let now = now_ms(ctx);
    let is_bridge = ctx.db.match_chat_bridge().match_id().find(match_id)
        .is_some_and(|bridge| bridge.principal == ctx.sender());
    let existing_quota = ctx.db.chat_vote_quota().match_id().find(match_id);
    let mut quota = existing_quota.as_ref().cloned().unwrap_or(ChatVoteQuota {
        match_id,
        window_start_ms: now,
        accepted: 0,
        principals: Vec::new(),
    });
    admit_chat_vote(&mut quota, ctx.sender(), is_bridge, now).map_err(str::to_string)?;
    if existing_quota.is_some() {
        ctx.db.chat_vote_quota().match_id().update(quota);
    } else {
        ctx.db.chat_vote_quota().insert(quota);
    }
    match command {
        ChatCommand::Kick => cs.kick = clampf(cs.kick + 2.0, 0.0, 12.0),
        ChatCommand::Direction(dx, dz) => {
            cs.vx = clampf(cs.vx + f32::from(dx), -20.0, 20.0);
            cs.vz = clampf(cs.vz + f32::from(dz), -20.0, 20.0);
        }
    }
    cs.server_time_ms = now;
    ctx.db.chat_state().id().update(cs);
    Ok(())
}

#[spacetimedb::reducer]
pub fn set_input(ctx: &ReducerContext, in_x: f32, in_z: f32, sprint: bool) -> Result<(), String> {
    let Some(mut p) = my_player(ctx) else { return Ok(()) };
    let now = now_ms(ctx);
    let finite = in_x.is_finite() && in_z.is_finite();
    let (nx, nz, sprint) = if finite {
        let (x,z) = if vlen(in_x,in_z) > 1.0 { vnorm(in_x,in_z) } else { (in_x,in_z) };
        (x,z,sprint)
    } else { (0.0,0.0,false) };
    let playable = playable(ctx, &p, now);
    let target = if playable { (nx,nz,sprint) } else { (0.0,0.0,false) };
    let changed = (p.in_x,p.in_z,p.sprint) != target;
    let safety_clear = (!playable && !actions_are_clear(&p))
        || (changed && target == (0.0,0.0,false));
    if !changed && !safety_clear {
        if finite { return refresh_activity(ctx, p, now, false); }
        return Ok(());
    }
    if !safety_clear { charge_intent(ctx, p.match_id, now, IntentKind::Action)?; }
    if finite && now >= p.last_input_ms { note_activity(&mut p, now); }
    p.in_x=target.0; p.in_z=target.1; p.sprint=target.2;
    if !playable { cancel_player_actions(&mut p); }
    p.server_time_ms=now;
    let match_id=p.match_id;
    persist_player(ctx, p);
    if finite && ctx.db.game().id().find(match_id).is_some_and(|game| game.phase==PHASE_LOBBY) {
        sync_match_listing(ctx,match_id,now,true);
    }
    Ok(())
}

#[spacetimedb::reducer]
pub fn kick(ctx: &ReducerContext) -> Result<(), String> {
    do_player_kick(ctx, KICK_POWER, false, false, false, false, None).map(|_| ())
}

#[spacetimedb::reducer]
pub fn pass(ctx: &ReducerContext) -> Result<(), String> {
    do_player_kick(ctx, PASS_POWER, true, false, false, false, None).map(|_| ())
}

/// Send a grounded pass into the gap beyond the last outfield defender. The client supplies no
/// player id or destination: server state chooses an eligible runner who is already moving forward.
#[spacetimedb::reducer]
pub fn through_ball(ctx: &ReducerContext) -> Result<(), String> {
    let now = now_ms(ctx);
    let mut p = my_player(ctx).ok_or("Join a team first")?;
    let match_id = p.match_id;
    let game = ctx.db.game().id().find(match_id).ok_or("Match unavailable")?;
    let pitch = try_pitch_for_game(&game)?;
    if !action_allowed(&p, game.phase, now) {
        return Err("Through-balls require an available player during live play".into());
    }
    if now - p.last_kick_ms < KICK_COOLDOWN_MS {
        return Err("Wait for the next touch before passing".into());
    }
    let mut ball = ctx.db.ball().id().find(match_id).ok_or("Ball unavailable")?;
    if ball.y > CONTROL_HEIGHT { return Err("The ball is too high for a through-ball".into()); }
    let owns = ball.owner == Some(p.id);
    if !owns && dist(p.x, p.z, ball.x, ball.z) > PICKUP_RADIUS + 0.5 {
        return Err("Get closer to the ball".into());
    }
    if now < ball.lock_until_ms && !owns {
        let lock_team = ball.owner.and_then(|id| ctx.db.player().id().find(id))
            .filter(|player| player.match_id == match_id).map(|player| player.team);
        if lock_team.is_some_and(|team| team != p.team) {
            return Err("The other team has this restart".into());
        }
    }
    let players = players_in(ctx, match_id);
    let formation = if p.team == 0 { game.team0_formation } else { game.team1_formation };
    let target = through_ball_target(pitch, &p, &players, now, formation)
        .or_else(|| training::of(ctx, match_id).and_then(|_| training::runner(pitch, &p, &players, now)))
        .ok_or("No teammate is breaking the defensive line".to_string())?;
    let (dx, dz) = vnorm(target.x - p.x, target.z - p.z);
    if dx == 0.0 && dz == 0.0 { return Err("No open through-ball lane".into()); }
    charge_intent(ctx, match_id, now, IntentKind::Action)?;
    note_activity(&mut p, now);

    ball.x = p.x + dx * DRIBBLE_DIST;
    ball.z = p.z + dz * DRIBBLE_DIST;
    ball.vx = dx * THROUGH_POWER;
    ball.vz = dz * THROUGH_POWER;
    ball.vy = 0.0;
    ball.y = 0.0;
    ball.lock_until_ms = 0;
    ball.owner = None;
    ball.last_touch = Some(p.id);
    ball.last_touch_ms = now;
    ball.super_shot = false;
    ball.kill_spin();
    ball.server_time_ms = now;
    ctx.db.ball().id().update(ball);

    p.last_kick_ms = now;
    record_ball_action(&mut p, ACTION_KICK, now);
    p.charge_start_ms = 0;
    p.server_time_ms = now;
    save_passer(ctx, p.clone(), Some((target.id, true)), now);
    set_combination(ctx, MatchCombinationV1 {
        scope_key: scoped_key(match_id, p.team)?,
        match_id,
        team: p.team,
        kind: 0,
        passer_id: p.id,
        receiver_id: target.id,
        target_x: target.x,
        target_z: target.z,
        return_x: 0.0,
        return_z: 0.0,
        started_ms: now,
        expires_ms: now + COMBINATION_MS,
    });
    training::learn(ctx, match_id, training::THROUGH);
    Ok(())
}

/// Lofted kick — chip the ball into the air along your facing (cross / long ball / clear)
/// so it arcs over defenders for a header.
#[spacetimedb::reducer]
pub fn lob(ctx: &ReducerContext) -> Result<(), String> {
    do_player_kick(ctx, KICK_POWER * 0.8, false, false, true, false, None).map(|_| ())
}

#[spacetimedb::reducer]
pub fn start_charge(ctx: &ReducerContext) -> Result<(), String> {
    let Some(mut p) = my_player(ctx) else { return Ok(()) };
    let now=now_ms(ctx);
    if !playable(ctx,&p,now) { return Ok(()); }
    if p.charge_start_ms != 0 && !effective_ai(&p,now) { return refresh_activity(ctx,p,now,false); }
    charge_intent(ctx,p.match_id,now,IntentKind::Action)?;
    note_activity(&mut p,now);
    p.charge_start_ms=now; p.server_time_ms=now;
    persist_player(ctx, p);
    Ok(())
}

#[spacetimedb::reducer]
pub fn release_kick(ctx: &ReducerContext) -> Result<(), String> {
    release_shot(ctx, 0.0, false)
}

/// Let go of a held shot with spin on it: -1..1, positive bending from +x towards +z.
#[spacetimedb::reducer]
pub fn curl_kick(ctx: &ReducerContext, spin: f32) -> Result<(), String> {
    release_shot(ctx, curl::amount(spin), false)
}

/// Let go of a held shot with spin on it, lift on it, or both.
#[spacetimedb::reducer]
pub fn shaped_kick(ctx: &ReducerContext, spin: f32, lift: bool) -> Result<(), String> {
    release_shot(ctx, curl::amount(spin), lift)
}

fn release_shot(ctx: &ReducerContext, spin: f32, lift: bool) -> Result<(), String> {
    let now=now_ms(ctx);
    let Some(mut p)=my_player(ctx) else { return Ok(()) };
    // A rejected start must not become an uncharged shot after quota refill.
    if !human_release_held(&p,now,p.charge_start_ms) { return Ok(()); }
    if !playable(ctx,&p,now) { cancel_if_needed(ctx,p,now); return Ok(()); }
    // A quota error may not roll back safety clearing. It never grants a free shot.
    if charge_intent(ctx,p.match_id,now,IntentKind::Action).is_err() {
        p.charge_start_ms=0; p.server_time_ms=now; persist_player(ctx, p);
        return Ok(());
    }
    note_activity(&mut p,now);
    // AFK return has now cancelled any AI wind-up before computing human power.
    let frac=if p.charge_start_ms != 0 { (now-p.charge_start_ms).clamp(0,MAX_CHARGE_MS) as f32 / MAX_CHARGE_MS as f32 } else { 0.0 };
    let power=KICK_POWER*(1.0+frac*CHARGE_BONUS);
    let is_super=frac>=SUPER_CHARGE_FRAC;
    let name=p.name.clone(); let team=p.team;
    p.charge_start_ms=0; p.server_time_ms=now; persist_player(ctx, p);
    if do_player_kick(ctx,power,false,is_super,lift,true,Some(spin))? && is_super {
        if let Some(match_id)=my_match(ctx) { emit_event(ctx,match_id,EV_SUPER,team,name,now); }
    }
    Ok(())
}

#[spacetimedb::reducer]
pub fn slide(ctx: &ReducerContext) -> Result<(), String> {
    let Some(mut p)=my_player(ctx) else { return Ok(()) };
    let now=now_ms(ctx);
    if !playable(ctx,&p,now) { return Ok(()); }
    if now < p.slide_cd_ms { return refresh_activity(ctx,p,now,false); }
    charge_intent(ctx,p.match_id,now,IntentKind::Action)?;
    note_activity(&mut p,now);
    p.slide_until_ms=now+SLIDE_MS; p.slide_cd_ms=now+SLIDE_CD_MS; p.server_time_ms=now;
    training::learn(ctx, p.match_id, training::SLIDE);
    persist_player(ctx, p);
    Ok(())
}

fn knock_on(p: &mut Player, ball: &mut Ball, now: i64) -> bool {
    if ball.owner != Some(p.id) || ball.y > CONTROL_HEIGHT
        || dist(p.x, p.z, ball.x, ball.z) > CONTROL_RADIUS + CONTROL_KEEP
        || now - p.last_kick_ms < KICK_COOLDOWN_MS { return false; }
    let (mut dx, mut dz) = vnorm(p.in_x, p.in_z);
    if dx == 0.0 && dz == 0.0 { dx = p.facing.cos(); dz = p.facing.sin(); }
    // Keep the physical position; give the ball a ground impulse into the chosen space.
    ball.vx = dx * KNOCK_ON_POWER; ball.vz = dz * KNOCK_ON_POWER;
    ball.y = 0.0; ball.vy = 0.0;
    ball.owner = None; ball.lock_until_ms = 0;
    ball.last_touch = Some(p.id); ball.last_touch_ms = now;
    ball.super_shot = false; ball.kill_spin(); ball.server_time_ms = now;
    p.last_kick_ms = now;
    record_ball_action(p, ACTION_KICK, now);
    p.charge_start_ms = 0;
    true
}

/// Burst sprint on a cooldown (separate from the hold-to-sprint stamina system).
#[spacetimedb::reducer]
pub fn dash(ctx: &ReducerContext) -> Result<(), String> {
    let Some(mut p)=my_player(ctx) else { return Ok(()) };
    let now=now_ms(ctx);
    if !playable(ctx,&p,now) { return Ok(()); }
    if now < p.dash_cd_ms { return refresh_activity(ctx,p,now,false); }
    charge_intent(ctx,p.match_id,now,IntentKind::Action)?;
    note_activity(&mut p,now);
    if let Some(mut ball)=ctx.db.ball().id().find(p.match_id) {
        if knock_on(&mut p,&mut ball,now) { ctx.db.ball().id().update(ball); }
    }
    p.dash_until_ms=now+DASH_MS; p.dash_cd_ms=now+DASH_CD_MS; p.server_time_ms=now;
    training::learn(ctx, p.match_id, training::DASH);
    persist_player(ctx, p);
    Ok(())
}

/// Begin charging a foul (hold). Tap = release almost immediately for a light shove.
#[spacetimedb::reducer]
pub fn start_foul(ctx: &ReducerContext) -> Result<(), String> {
    let Some(mut p) = my_player(ctx) else { return Ok(()) };
    let now=now_ms(ctx);
    if !playable(ctx,&p,now) { return Ok(()); }
    if p.foul_charge_start_ms != 0 && !effective_ai(&p,now) { return refresh_activity(ctx,p,now,false); }
    charge_intent(ctx,p.match_id,now,IntentKind::Action)?;
    note_activity(&mut p,now);
    p.foul_charge_start_ms=now; p.server_time_ms=now;
    persist_player(ctx, p);
    Ok(())
}

/// Release a foul: shove the nearest opponent (harder the longer you charged); a
/// hard one seen by the ref draws a yellow, a brutal one (or a 2nd yellow) a red.
#[spacetimedb::reducer]
pub fn release_foul(ctx: &ReducerContext) -> Result<(), String> {
    let now = now_ms(ctx);
    let Some(mut fouler) = my_player(ctx) else {
        return Ok(());
    };
    // Only an accepted start can authorize the release, including a short tap.
    if !human_release_held(&fouler,now,fouler.foul_charge_start_ms) { return Ok(()); }
    let match_id = fouler.match_id;
    let Some(game) = ctx.db.game().id().find(match_id) else { return Ok(()); };
    if !playable(ctx, &fouler, now) {
        cancel_if_needed(ctx, fouler, now);
        return Ok(());
    }
    let pitch = try_pitch_for_game(&game)?;
    if now < fouler.foul_cd_ms {
        fouler.foul_charge_start_ms=0; fouler.server_time_ms=now; persist_player(ctx, fouler);
        return Ok(());
    }
    if charge_intent(ctx,match_id,now,IntentKind::Action).is_err() {
        fouler.foul_charge_start_ms=0; fouler.server_time_ms=now; persist_player(ctx, fouler);
        return Ok(());
    }
    note_activity(&mut fouler,now);
    let frac = if fouler.foul_charge_start_ms > 0 {
        (now - fouler.foul_charge_start_ms).clamp(0, MAX_FOUL_CHARGE_MS) as f32 / MAX_FOUL_CHARGE_MS as f32
    } else {
        0.0
    };
    fouler.foul_charge_start_ms = 0;
    if fouler.red || now < fouler.downed_until_ms || now < fouler.foul_cd_ms {
        persist_player(ctx, fouler);
        return Ok(());
    }
    fouler.foul_cd_ms = now + FOUL_CD_MS;
    fouler.server_time_ms = now;

    // Nearest opponent within reach.
    let mut victim_id: Option<u64> = None;
    let mut best = FOUL_RANGE;
    for q in players_in(ctx, match_id) {
        if q.team != fouler.team && !q.red && now >= q.downed_until_ms {
            let d = dist(fouler.x, fouler.z, q.x, q.z);
            if d <= best {
                best = d;
                victim_id = Some(q.id);
            }
        }
    }
    let Some(vid) = victim_id else {
        persist_player(ctx, fouler);
        return Ok(());
    };

    // Knock the victim down + shove them away from the fouler.
    let (vx_pos, vz_pos) = if let Some(mut v) = ctx.db.player().id().find(vid) {
        knock_down(pitch, &mut v, fouler.x, fouler.z, frac, now);
        let pos = (v.x, v.z);
        persist_player(ctx, v);
        pos
    } else {
        persist_player(ctx, fouler);
        return Ok(());
    };

    // Victim drops the ball.
    if let Some(mut ball) = ctx.db.ball().id().find(match_id) {
        if ball.owner == Some(vid) {
            ball.owner = None;
            ball.lock_until_ms = 0;
            ball.server_time_ms = now;
            ctx.db.ball().id().update(ball);
        }
    }

    emit_event(ctx, match_id, EV_FOUL, fouler.team, fouler.name.clone(), now);
    if training::of(ctx, match_id).is_some() {
        // Nobody is sent off for doing what the lesson asked.
        training::learn(ctx, match_id, training::FOUL);
        persist_player(ctx, fouler);
        return Ok(());
    }

    let seen = ctx.db.referee().id().find(match_id).is_some_and(|r| referee_sees(&r, vx_pos, vz_pos));
    if let Some(event) = card_for_foul(pitch, &mut fouler, frac, seen) {
        emit_event(ctx, match_id, event, fouler.team, fouler.name.clone(), now);
    }
    persist_player(ctx, fouler);
    Ok(())
}

/// How far off the frame a shot may point and still be bent onto it (cosine of the angle), how
/// near the goal line it has to be struck, and how far inside the post it then goes.
const SHOT_HELP_COS: f32 = 0.90; // about 26 degrees: a keyboard only has eight directions
const SHOT_HELP_RANGE: f32 = 48.0;
const SHOT_POST_GAP: f32 = 2.0;
/// How often a computer player at full strength curls a shot.
const BOT_CURL_SHARE: f32 = 0.25;

/// The direction a person's shot leaves in. One already going between the posts is left exactly as
/// aimed; one that is close is bent just inside the post it was heading past.
fn aimed_shot(pitch: Pitch, team: u8, x: f32, z: f32, facing: f32) -> (f32, f32) {
    let aim = (facing.cos(), facing.sin());
    let goal_x = attack_goal_x(pitch, team);
    let depth = (goal_x - x).abs();
    if depth > SHOT_HELP_RANGE || aim.0 * goal_x <= 0.0 { return aim; }
    let crosses = z + aim.1 / aim.0.abs() * depth;
    let inside = GOAL_HALF_Z - SHOT_POST_GAP;
    if crosses.abs() <= inside { return aim; }
    let (tx, tz) = vnorm(goal_x - x, crosses.signum() * inside - z);
    if tx * aim.0 + tz * aim.1 >= SHOT_HELP_COS { (tx, tz) } else { aim }
}

/// A shot aimed down the middle and curled goes for the corner its bend starts out towards.
const CURL_MIDDLE: f32 = 3.0;

/// The direction to strike a spinning shot so that it comes back to the point `aim` was heading for,
/// or near enough down the middle, to the corner the spin takes it round to. `boot` is how far in
/// front of x, z the ball is struck.
fn curled_shot(pitch: Pitch, team: u8, x: f32, z: f32, boot: f32, aim: (f32, f32), spin: f32) -> (f32, f32) {
    let goal_x = attack_goal_x(pitch, team);
    let depth = (goal_x - x).abs();
    let (mut aim, mut reach) = (aim, SHOT_HELP_RANGE);
    if depth <= SHOT_HELP_RANGE && aim.0 * goal_x > 0.0 {
        let mut crosses = z + aim.1 / aim.0.abs() * depth;
        if crosses.abs() <= CURL_MIDDLE {
            // Positive spin turns +x towards +z, so the ball sets out on the other side.
            let outside = -spin.signum() * goal_x.signum();
            crosses += (outside * (GOAL_HALF_Z - SHOT_POST_GAP) - crosses) * spin.abs();
            aim = vnorm(goal_x - x, crosses - z);
        }
        if crosses.abs() <= GOAL_HALF_Z { reach = dist(x, z, goal_x, crosses); }
    }
    curl::rotate(aim, -curl::lead(spin, boot, reach))
}

/// Where on the goal line a keeper stands: shuffling with the ball, but once a bending shot is on
/// its way, running for where it looks like crossing.
fn keeper_station(ball: &Ball, line_x: f32, now: i64) -> f32 {
    let coming = ball.owner.is_none() && ball.spin != 0.0 && now - ball.last_touch_ms > KEEPER_BEND_MS && (line_x - ball.x) * ball.vx > 0.0;
    let z = if coming { curl::keeper_read(ball, line_x).1 } else { ball.z * 0.65 };
    clampf(z, -(GOAL_HALF_Z - 1.0), GOAL_HALF_Z - 1.0)
}

/// Ground a shot covers before the goal line when `aim`, before any spin, takes it to the goal mouth.
fn shot_reach(pitch: Pitch, team: u8, x: f32, z: f32, aim: (f32, f32)) -> Option<f32> {
    let goal_x = attack_goal_x(pitch, team);
    let depth = (goal_x - x).abs();
    if depth > SHOT_HELP_RANGE || aim.0 * goal_x <= 0.0 { return None; }
    let along = depth / aim.0.abs();
    ((z + aim.1 * along).abs() <= GOAL_HALF_Z).then_some(along - DRIBBLE_DIST)
}

/// Which way an early kick goes: where the person was steering when they asked for it, or their facing.
fn early_aim(p: &Player) -> (f32, f32) {
    let (x, z) = vnorm(p.in_x, p.in_z);
    if x == 0.0 && z == 0.0 { (p.facing.cos(), p.facing.sin()) } else { (x, z) }
}

/// Keep a kick that came just too soon, while the ball is loose and may still be on its way here.
fn hold_early_touch(ctx: &ReducerContext, p: &Player, ball: &Ball, now: i64, kick: Kick) {
    let Some(identity) = p.controller.filter(|_| ball.owner.is_none()) else { return; };
    let (mut aim_x, mut aim_z) = early_aim(p);
    // The receiver of a pass faces back towards it, which is not where the person means to play it.
    let run = ctx.db.pass_run_v1().identity().find(identity).filter(|run| run.receiver_id == p.id && now < run.until_ms);
    if let Some(run) = run.filter(|_| p.in_x == 0.0 && p.in_z == 0.0) { (aim_x, aim_z) = (run.facing.cos(), run.facing.sin()); }
    ctx.db.early_touch_v1().identity().delete(identity);
    ctx.db.early_touch_v1().insert(EarlyTouchV1 {
        identity, match_id: p.match_id, power: kick.power, to_teammate: kick.to_teammate, is_super: kick.is_super,
        lofted: kick.lofted, is_shot: kick.shot.is_some(), spin: kick.shot.unwrap_or(0.0), aim_x, aim_z, until_ms: now + EARLY_TOUCH_MS,
    });
}

/// The ball has reached somebody who already asked for a kick: play it first time.
fn take_early_touch(ctx: &ReducerContext, match_id: u64, now: i64) {
    let Some(mut p) = ctx.db.ball().id().find(match_id).and_then(|ball| ball.owner)
        .and_then(|id| ctx.db.player().id().find(id)).filter(|p| p.match_id == match_id) else { return; };
    let Some(early) = p.controller.and_then(|identity| ctx.db.early_touch_v1().identity().find(identity)) else { return; };
    ctx.db.early_touch_v1().identity().delete(early.identity);
    if early.match_id != match_id || now > early.until_ms || effective_ai(&p, now) { return; }
    p.facing = early.aim_z.atan2(early.aim_x);
    let (team, name) = (p.team, p.name.clone());
    let kick = Kick { power: early.power, to_teammate: early.to_teammate, is_super: early.is_super, lofted: early.lofted, shot: early.is_shot.then_some(early.spin) };
    if strike(ctx, p, kick, true, now).unwrap_or(false) && early.is_super { emit_event(ctx, match_id, EV_SUPER, team, name, now); }
}

struct Kick { power: f32, to_teammate: bool, is_super: bool, lofted: bool, shot: Option<f32> }

/// Returns true if the kick actually happened (owned/near the ball, off cooldown).
fn do_player_kick(ctx: &ReducerContext, power: f32, to_teammate: bool, is_super: bool, lofted: bool, already_admitted: bool, shot: Option<f32>) -> Result<bool, String> {
    let Some(p) = my_player(ctx) else { return Ok(false); };
    strike(ctx, p, Kick { power, to_teammate, is_super, lofted, shot }, already_admitted, now_ms(ctx))
}

fn strike(ctx: &ReducerContext, mut p: Player, kick: Kick, already_admitted: bool, now: i64) -> Result<bool, String> {
    if !playable(ctx, &p, now) { return Ok(false); }
    if now - p.last_kick_ms < KICK_COOLDOWN_MS {
        refresh_activity(ctx,p,now,already_admitted)?;
        return Ok(false);
    }
    let Some(mut ball) = ctx.db.ball().id().find(p.match_id) else {
        refresh_activity(ctx,p,now,already_admitted)?;
        return Ok(false);
    };
    let owns = ball.owner == Some(p.id);
    if ball.y > CONTROL_HEIGHT || (!owns && dist(p.x, p.z, ball.x, ball.z) > PICKUP_RADIUS + 0.5) {
        hold_early_touch(ctx, &p, &ball, now, kick);
        refresh_activity(ctx,p,now,already_admitted)?;
        return Ok(false);
    }
    // S8: don't let a non-awarded player boot the ball away during an opponent's protected
    // restart — the lock is meant to guarantee they get the set piece.
    if now < ball.lock_until_ms && !owns {
        let lock_team = ball.owner.and_then(|id| ctx.db.player().id().find(id))
            .filter(|player| player.match_id == p.match_id).map(|player| player.team);
        if lock_team.is_some_and(|t| t != p.team) {
            refresh_activity(ctx,p,now,already_admitted)?;
            return Ok(false);
        }
    }
    if !already_admitted { charge_intent(ctx,p.match_id,now,IntentKind::Action)?; }
    note_activity(&mut p,now);
    training::learn_kick(ctx, p.match_id, &kick);
    let Kick { mut power, to_teammate, is_super, lofted, shot } = kick;

    let (mut dx, mut dz) = (p.facing.cos(), p.facing.sin());
    let mut rise = LOFT_VY;
    let mut receiver = None;
    if to_teammate {
        if let Some((tx, tz, id)) = aimed_pass_target(&p, &players_in(ctx, p.match_id), now) {
            let (nx, nz) = vnorm(tx - p.x, tz - p.z);
            if nx != 0.0 || nz != 0.0 {
                dx = nx;
                dz = nz;
                power = pass_power(dist(p.x, p.z, tx, tz));
                receiver = Some(id);
            }
        }
    } else if !lofted || shot.is_some() {
        if let Some(g) = ctx.db.game().id().find(p.match_id) {
            let pitch = try_pitch_for_game(&g)?;
            (dx, dz) = aimed_shot(pitch, p.team, p.x, p.z, p.facing);
            let reach = shot_reach(pitch, p.team, p.x, p.z, (dx, dz));
            if let Some(spin) = shot.filter(|spin| *spin != 0.0) {
                (dx, dz) = curled_shot(pitch, p.team, p.x, p.z, DRIBBLE_DIST, (dx, dz), spin);
                power *= 1.0 - curl::PACE_COST * spin.abs();
            }
            if lofted {
                power *= 1.0 - curl::LIFT_COST;
                if let Some(reach) = reach { rise = curl::lift(power, reach, shot.unwrap_or(0.0)); }
            }
        }
    }

    ball.x = p.x + dx * DRIBBLE_DIST;
    ball.z = p.z + dz * DRIBBLE_DIST;
    ball.vx = dx * power;
    ball.vz = dz * power;
    ball.vy = if lofted { rise } else { 0.0 };
    ball.y = 0.0;
    ball.lock_until_ms = 0;
    ball.owner = None;
    ball.last_touch = Some(p.id);
    ball.last_touch_ms = now;
    ball.super_shot = is_super;
    ball.spin = shot.unwrap_or(0.0);
    ball.steer_until_ms = if shot.is_some() { now + curl::STEER_MS } else { 0 };
    ball.server_time_ms = now;
    ctx.db.ball().id().update(ball);

    let mut pm = p;
    pm.last_kick_ms = now;
    record_ball_action(&mut pm, ACTION_KICK, now);
    pm.last_input_ms = now; // any kick/pass/lob counts as human activity
    pm.server_time_ms = now;
    save_passer(ctx, pm, receiver.map(|id| (id, false)), now);
    Ok(true)
}

// ---- The simulation tick --------------------------------------------------

#[spacetimedb::reducer]
pub fn game_tick(ctx: &ReducerContext, _t: TickTimer) {
    // Anti-cheat: only the scheduler (module identity) may run the tick.
    if ctx.sender() != ctx.database_identity() {
        // S3: log so a guard-rejection tick-death is observable in `spacetime logs` (otherwise
        // indistinguishable from the scheduler simply not firing).
        log::warn!(
            "game_tick rejected: sender {:?} != db identity {:?}",
            ctx.sender(),
            ctx.database_identity()
        );
        return;
    }

    let match_id = _t.match_id;
    let Some(mut game) = ctx.db.game().id().find(match_id) else { return; };
    // Return normally so deletion commits; never normalize or reinterpret unknown rows.
    if suspend_unsupported_geometry(ctx, &game) { return; }
    let now = now_ms(ctx);
    ensure_match_control_plane(ctx, now);
    normalize_legacy_player_activity(ctx, match_id, now);
    upgrade_lobby_geometry(ctx, &mut game, now);
    let pitch = pitch_for_game(&game);
    let dt = ((now - game.last_tick_ms) as f32 / 1000.0).clamp(0.0, 0.1);
    game.last_tick_ms = now;
    let drill = training::of(ctx, match_id);
    if drill.as_ref().is_some_and(|row| training::abandoned(row, now)) { cleanup_match(ctx, match_id); return; }
    let practice = drill.as_ref().is_some_and(|row| row.mode == training::PRACTICE);
    if game.phase != PHASE_PLAYING { clear_ai_keeper_dives(ctx, match_id); }

    // Expire stale commentary events.
    let stale: Vec<u64> = ctx
        .db
        .game_event()
        .match_id()
        .filter(match_id)
        .filter(|e| now - e.at_ms > EVENT_TTL_MS)
        .map(|e| e.id)
        .collect();
    for id in stale {
        ctx.db.game_event().id().delete(id);
    }

    // --- Lobby: start a countdown once a human is in and all humans are ready. ---
    if game.phase == PHASE_LOBBY {
        let mut humans: Vec<Player> = ctx.db.player().match_id().filter(match_id).filter(|p| p.controller.is_some()).collect();
        let people = humans.len();
        for p in &mut humans {
            if auto_ready_due(people, p, now) {
                p.ready = true;
                p.server_time_ms = now;
                persist_player(ctx, p.clone());
            }
        }
        if !humans.is_empty() && humans.iter().all(|p| p.ready) {
            reset_kickoff(ctx, match_id, now);
            game.phase = PHASE_COUNTDOWN;
            game.pause_until = now + COUNTDOWN_MS;
        }
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }

    // --- Countdown: kick off a fresh match. ---
    if game.phase == PHASE_COUNTDOWN {
        if now >= game.pause_until {
            game.phase = PHASE_PLAYING;
            game.score0 = 0;
            game.score1 = 0;
            game.half = 1;
            game.clock_ms = 0;
            game.overtime = false;
            // Fresh per-match goals + cards + everyone back on the pitch.
            for mut p in ctx.db.player().match_id().filter(match_id).collect::<Vec<_>>() {
                if p.goals != 0 || p.yellow != 0 || p.red || p.downed_until_ms != 0 {
                    p.goals = 0;
                    p.yellow = 0;
                    p.red = false;
                    p.downed_until_ms = 0;
                    p.server_time_ms = now;
                    persist_player(ctx, p);
                }
            }
            ctx.db.game().id().update(game.clone());
            reset_kickoff(ctx, match_id, now);
            if drill.is_some() { training::serve(ctx, match_id, now); }
        }
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }

    // --- Celebration / half-time freeze; resume on timer. ---
    if game.phase == PHASE_CELEBRATION || game.phase == PHASE_HALFTIME {
        if now >= game.pause_until {
            if game.overtime {
                // Golden goal was scored → end the match.
                finalize_match(ctx, match_id, winner_of(&game));
                clear_ai_keeper_dives(ctx, match_id);
                game.phase = PHASE_FULLTIME;
                game.pause_until = now + FULLTIME_TO_LOBBY_MS;
            } else {
                if !practice { reset_kickoff(ctx, match_id, now); }
                if drill.is_some() { training::serve(ctx, match_id, now); }
                game.phase = PHASE_PLAYING;
            }
        }
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }

    // --- Full-time: hold result, then back to lobby + un-ready humans. ---
    if game.phase == PHASE_FULLTIME {
        // A solo match has no lobby to go back to: its player chooses what comes next.
        if now >= game.pause_until && drill.is_none() {
            for mut p in ctx.db.player().match_id().filter(match_id).collect::<Vec<_>>() {
                if p.controller.is_some() {
                    p.ready = false;
                    p.last_input_ms = now;
                }
                p.red = false;
                p.yellow = 0;
                p.downed_until_ms = 0;
                cancel_player_actions(&mut p);
                p.server_time_ms = now;
                persist_player(ctx, p);
            }
            reset_kickoff(ctx, match_id, now);
            clear_ai_keeper_dives(ctx, match_id);
            game.phase = PHASE_LOBBY;
            if let Some(mut run) = cup_run_in(ctx, match_id) {
                if run.state == CUP_ACTIVE { set_cup_fixture(&mut game, &run); }
                else {
                    game.cup_side = 0;
                    run.playing = false;
                    ctx.db.cup_run_v1().identity().update(run);
                }
            }
            upgrade_lobby_geometry(ctx, &mut game, now);
        }
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }

    // --- PLAYING ---
    if drill.is_none() { game.clock_ms += (dt * 1000.0) as i64; }

    // End-of-half / overtime boundary.
    if !game.overtime && game.clock_ms >= HALF_MS {
        if game.half == 1 {
            game.half = 2;
            game.clock_ms = 0;
            clear_ai_keeper_dives(ctx, match_id);
            game.phase = PHASE_HALFTIME;
            game.pause_until = now + HALFTIME_MS;
        } else if game.score0 == game.score1 {
            // Level at full-time → golden-goal overtime.
            game.overtime = true;
            game.clock_ms = 0;
            reset_kickoff(ctx, match_id, now);
        } else {
            finalize_match(ctx, match_id, winner_of(&game));
            clear_ai_keeper_dives(ctx, match_id);
            game.phase = PHASE_FULLTIME;
            game.pause_until = now + FULLTIME_TO_LOBBY_MS;
        }
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }
    // Overtime time cap: a draw stands if nobody scores. A knockout tie plays on to the next goal.
    if game.overtime && game.cup_side == 0 && game.clock_ms >= OVERTIME_MS {
        finalize_match(ctx, match_id, winner_of(&game));
        clear_ai_keeper_dives(ctx, match_id);
        game.phase = PHASE_FULLTIME;
        game.pause_until = now + FULLTIME_TO_LOBBY_MS;
        game.server_time_ms = now;
        ctx.db.game().id().update(game);
        sync_match_listing(ctx, match_id, now, false);
        if ctx.db.game().id().find(match_id).is_some_and(|row| row.phase == PHASE_LOBBY) && members_in(ctx, match_id).is_empty() { stop_match_tick(ctx, match_id); }
        return;
    }

    let mut players: Vec<Player> = ctx.db.player().match_id().filter(match_id).collect();
    let learning = drill.as_ref().is_some_and(|row| row.done != training::ALL);
    if let Some(row) = drill.clone() { training::keep_awake(ctx, row, &mut players, now); }
    let Some(mut ball) = ctx.db.ball().id().find(match_id) else {
        return;
    };

    // Chat steering for the crowd-controlled bot.
    let (chat_dx, chat_dz, chat_kick) = if let Some(mut cs) = ctx.db.chat_state().id().find(match_id) {
        cs.vx *= CHAT_DECAY;
        cs.vz *= CHAT_DECAY;
        cs.kick *= CHAT_DECAY;
        cs.server_time_ms = now;
        let dir = vnorm(cs.vx, cs.vz);
        let wants_kick = cs.kick > 2.0;
        ctx.db.chat_state().id().update(cs);
        (dir.0, dir.1, wants_kick)
    } else {
        (0.0, 0.0, false)
    };

    let crowd_active = chat_dx != 0.0 || chat_dz != 0.0 || chat_kick;

    // Cancel stale or intercepted routines before they can steer another run. A through-ball ends
    // when its receiver controls it; a one-two stays alive only through the intended receiver.
    for combo in ctx.db.match_combination_v1().match_id().filter(match_id).collect::<Vec<_>>() {
        let passer_ok = players.iter().any(|p| p.id == combo.passer_id && p.team == combo.team && available(p, now));
        let receiver_ok = players.iter().any(|p| p.id == combo.receiver_id && p.team == combo.team && available(p, now));
        let unexpected_owner = ball.owner.is_some_and(|id| {
            id != combo.passer_id && id != combo.receiver_id
        });
        let completed_through = combo.kind == 0 && ball.owner == Some(combo.receiver_id);
        let crowd_resumed = crowd_interrupts_routine(&players,
            &[combo.passer_id, combo.receiver_id], crowd_active);
        if now >= combo.expires_ms || !passer_ok || !receiver_ok || unexpected_owner || completed_through || crowd_resumed {
            ctx.db.match_combination_v1().scope_key().delete(combo.scope_key);
        }
    }
    for routine in ctx.db.match_cross_routine_v1().match_id().filter(match_id).collect::<Vec<_>>() {
        let participant_ok=|id|players.iter().any(|p|p.id==id && p.team==routine.team
            && available(p,now) && effective_ai(p,now));
        let deflected=ball.last_touch.is_some_and(|id|id!=routine.crosser_id
            && id!=routine.near_id && id!=routine.far_id);
        let crowd_resumed = crowd_interrupts_routine(&players,
            &[routine.crosser_id, routine.near_id, routine.far_id], crowd_active);
        if now>=routine.expires_ms || crowd_resumed || !participant_ok(routine.crosser_id)
            || !participant_ok(routine.near_id) || !participant_ok(routine.far_id) || deflected
        {
            ctx.db.match_cross_routine_v1().scope_key().delete(routine.scope_key);
        }
    }

    // People whose own pass is still on its way to them.
    let (runs, over): (Vec<_>, Vec<_>) = ctx.db.pass_run_v1().match_id().filter(match_id)
        .partition(|run| now < run.until_ms && ball.owner.is_none() && ball.last_touch == Some(run.passer_id));
    for run in over { ctx.db.pass_run_v1().identity().delete(run.identity); }

    let opposition = computer_side(&players);
    let strength = game.level as f32 + cup_run_in(ctx, match_id).map_or(0.0, |run| cup_round(&run) as f32 * 0.45);
    let form = |team: u8| if opposition == Some(team) { if learning { training::GENTLE } else { handicap(strength) } } else { FULL_STRENGTH };

    // --- Move every player ---
    for idx in 0..players.len() {
        if effective_ai(&players[idx], now) && ball.owner != Some(players[idx].id) {
            players[idx].charge_start_ms = 0;
        }

        if players[idx].red || now < players[idx].downed_until_ms {
            // Sent off or knocked down — can't act.
            cancel_player_actions(&mut players[idx]);
        } else if players[idx].chat && (chat_dx != 0.0 || chat_dz != 0.0) {
            // Crowd is actively steering the chat bot.
            players[idx].in_x = chat_dx;
            players[idx].in_z = chat_dz;
            players[idx].sprint = true;
        } else if effective_ai(&players[idx], now) {
            // Bots — the chat bot when nobody's steering it, and any human who's gone idle for
            // AFK_MS (B2/M7: a joined-but-away human would otherwise be a man-down statue). The
            // takeover is instant and reversible — one real input reclaims the slot next tick.
            let bteam = players[idx].team;
            let bform = if bteam == 0 { game.team0_formation } else { game.team1_formation };
            let bstrat = strategy_for(bteam, &game);
            let (mut ix, mut iz, mut sp) = if practice && players[idx].slot != 0 {
                training::stand_in(pitch, &players[idx], &players)
            } else {
                let mut mind = players[idx].clone();
                mind.aggression *= form(bteam).bite.min(1.0);
                bot_input(pitch, &mind, &ball, &players, now, bform, bstrat)
            };
            if let Some(combo) = ctx.db.match_combination_v1().scope_key().find(scoped_key(match_id, bteam).expect("valid team")) {
                if let Some(coordinated) = combination_input(&players[idx], &ball, &combo, now) {
                    (ix, iz, sp) = coordinated;
                }
            }
            if let Some(routine) = ctx.db.match_cross_routine_v1().scope_key().find(scoped_key(match_id, bteam).expect("valid team")) {
                if let Some(coordinated) = cross_run_input(&players[idx], &routine, now) {
                    (ix, iz, sp) = coordinated;
                }
            }
            players[idx].in_x = ix;
            players[idx].in_z = iz;
            players[idx].sprint = sp;

            // Keeper dive: against a hard shot bound for the net that's too far to shuffle to,
            // a bot keeper commits a full-stretch lateral dive (the slide pose + lunge + reach).
            if players[idx].slot == 0
                && ball.owner.is_none()
                && now >= players[idx].slide_until_ms
                && now >= players[idx].slide_cd_ms
            {
                let kp = &players[idx];
                let own_x = -attack_goal_x(pitch, kp.team);
                let line_x = own_x * 0.965;
                let toward = (own_x - ball.x) * ball.vx > 0.0;
                if vlen(ball.vx, ball.vz) > 26.0 && toward && ball.vx.abs() > 1.0 {
                    // when the shot will cross the line, and where it looks like crossing
                    let (tt, pz) = curl::keeper_read(&ball, line_x);
                    if tt > 0.0 && tt < 0.75 {
                        // Read the shot a touch imperfectly so a well-placed strike can still beat
                        // the dive — keepers shouldn't be a perfect homing wall.
                        let error = 2.5 + form(kp.team).misread + curl::KEEPER_GUESS * ball.spin.abs();
                        let aim = pz + ctx.rng().gen_range(-error..error);
                        let dz = aim - kp.z;
                        // A bending ball too far across for one dive is run for first.
                        let in_range = ball.spin == 0.0 || dz.abs() < KEEPER_BEND_DIVE;
                        if pz.abs() < GOAL_HALF_Z + 2.0 && dz.abs() > 1.5 && in_range {
                            let kp = &mut players[idx];
                            // dive toward the (read) crossing point — mostly lateral, slightly off the line
                            kp.facing = (aim - kp.z).atan2(own_x * 0.92 - kp.x);
                            kp.slide_until_ms = now + SLIDE_MS;
                            kp.slide_cd_ms = now + KEEPER_DIVE_CD_MS;
                            commit_ai_keeper_dive(ctx, kp, own_x * 0.92, aim);
                        }
                    }
                }
            }

            // Defending specials: the closest outfield defender slide-tackles an opponent
            // carrier it can still reach — or, once it's been beaten on a breakaway, commits a
            // last-ditch cynical foul (knock the carrier down + dispossess) to kill the chance.
            if !practice && players[idx].slot != 0
                && now >= players[idx].slide_until_ms
                && now >= players[idx].slide_cd_ms
            {
                let (mx, mz, mteam, maggr, mid) = {
                    let me = &players[idx];
                    (me.x, me.z, me.team, me.aggression * form(me.team).bite, me.id)
                };
                let carrier = ball
                    .owner
                    .and_then(|cid| players.iter().find(|q| q.id == cid))
                    .map(|c| (c.id, c.team, c.x, c.z));
                if let Some((cid, cteam, cx, cz)) = carrier {
                    if cteam != mteam {
                        let myd = dist(mx, mz, ball.x, ball.z);
                        // only the closest defender on the team commits (no double-dive)
                        let mut closest = true;
                        for q in &players {
                            if q.team == mteam
                                && q.id != mid
                                && !q.red
                                && now >= q.downed_until_ms
                                && dist(q.x, q.z, ball.x, ball.z) < myd
                            {
                                closest = false;
                                break;
                            }
                        }
                        if closest {
                            let own_x = -attack_goal_x(pitch, mteam);
                            let beaten = (own_x - cx).abs() < (own_x - mx).abs() - 0.5; // carrier is goal-side of me
                            let slide_range = 2.4 + maggr * 1.4;
                            let roll: f32 = ctx.rng().gen_range(0.0..1.0);
                            if !beaten && myd > 1.0 && myd < slide_range
                                && now >= ball.lock_until_ms
                                && roll < ai_tackle_probability(maggr, dt)
                            {
                                players[idx].facing = (ball.z - mz).atan2(ball.x - mx);
                                players[idx].slide_until_ms = now + SLIDE_MS;
                                players[idx].slide_cd_ms = now + SLIDE_CD_MS;
                            } else if beaten
                                && now >= players[idx].foul_cd_ms
                                && dist(mx, mz, cx, cz) < FOUL_RANGE
                                && roll < ai_foul_probability(maggr, dt)
                            {
                                players[idx].foul_cd_ms = now + FOUL_CD_MS;
                                let power = ai_foul_power(maggr, ctx.rng().gen_range(0.0..1.0));
                                if let Some(vi) = players.iter().position(|q| q.id == cid) {
                                    knock_down(pitch, &mut players[vi], mx, mz, power, now);
                                    let seen = ctx.db.referee().id().find(match_id)
                                        .is_some_and(|r| referee_sees(&r, players[vi].x, players[vi].z));
                                    if let Some(event) = card_for_foul(pitch, &mut players[idx], power, seen) {
                                        emit_event(ctx, match_id, event, mteam, players[idx].name.clone(), now);
                                    }
                                }
                                if ball.owner == Some(cid) {
                                    ball.owner = None;
                                    ball.lock_until_ms = 0;
                                }
                                let nm = players[idx].name.clone();
                                emit_event(ctx, match_id, EV_FOUL, mteam, nm, now);
                            }
                        }
                    }
                }
            }
        }

        if !available(&players[idx], now) { cancel_player_actions(&mut players[idx]); }
        let owns_ball = ball.owner == Some(players[idx].id);
        let p = &mut players[idx];
        reconcile_ai_keeper_dive(ctx, p, now);
        let sliding = now < p.slide_until_ms;

        // Stamina (slides don't drain it).
        let meeting = runs.iter().find(|run| run.receiver_id == p.id && p.controller == Some(run.identity) && !effective_ai(p, now))
            .and_then(|run| meet_pass(p, &ball, run));
        let (mut dirx, mut dirz) = meeting.map_or_else(|| vnorm(p.in_x, p.in_z), |(x, z, _)| (x, z));
        let mut moving = dirx != 0.0 || dirz != 0.0;
        let sprinting = !sliding && meeting.map_or(p.sprint, |(_, _, sprint)| sprint) && p.stamina > 0.05 && moving;
        if sprinting {
            p.stamina = clampf(p.stamina - STAMINA_DRAIN_PER_SEC * dt, 0.0, 1.0);
        } else {
            p.stamina = clampf(p.stamina + STAMINA_RECOVER_PER_SEC * dt, 0.0, 1.0);
        }

        let mut speed = BASE_SPEED * p.speed_mul * form(p.team).pace;
        if effective_ai(p, now) && p.charge_start_ms > 0 { speed *= 0.45; }
        if sliding {
            // Lunge along facing at burst speed.
            dirx = p.facing.cos();
            dirz = p.facing.sin();
            moving = true;
            speed *= SLIDE_SPEED_MUL;
        } else {
            if sprinting {
                speed *= SPRINT_MUL;
            }
            if now < p.dash_until_ms {
                speed *= DASH_MUL; // burst dash in your movement direction (no stamina cost)
            }
            if p.stamina <= 0.05 {
                speed *= TIRED_MUL;
            }
            if owns_ball {
                speed *= DRIBBLE_MUL;
            }
            if now < p.slide_cd_ms {
                speed *= SLIDE_RECOVER_MUL; // sluggish recovery after a slide
            }
        }

        let keeper_dive = sliding && move_ai_keeper_dive(ctx, p, speed, dt);
        if keeper_dive {
            // The original slide still supplies pose and reach at the committed destination.
        } else if moving {
            let accel = if sliding || now < p.dash_until_ms { BURST_ACCEL } else { turn_accel((p.vx, p.vz), (dirx, dirz)) };
            (p.vx, p.vz) = approach_velocity((p.vx, p.vz), (dirx * speed, dirz * speed), accel * dt);
            p.facing = dirz.atan2(dirx);
        } else {
            (p.vx, p.vz) = approach_velocity((p.vx, p.vz), (0.0, 0.0), RUN_BRAKE * dt);
        }
        if !keeper_dive {
            p.x = clampf(p.x + p.vx * dt, -pitch.half_x + PLAYER_RADIUS, pitch.half_x - PLAYER_RADIUS);
            p.z = clampf(p.z + p.vz * dt, -pitch.half_z + PLAYER_RADIUS, pitch.half_z - PLAYER_RADIUS);
        }
        if p.emote != 0 && now >= p.emote_until_ms {
            p.emote = 0;
        }
        p.server_time_ms = now;
    }

    keep_apart(pitch, &mut players, now);

    // --- Referee: follow on the diagonal behind the ball, away from the main camera, always facing the play. ---
    if let Some(mut r) = ctx.db.referee().id().find(match_id) {
        let dxr = ball.x - r.x;
        let dzr = ball.z - r.z;
        if vlen(dxr, dzr) > 0.001 {
            r.facing = dzr.atan2(dxr);
        }
        let (gx, gz) = referee_gap(ball.x, ball.z, r.x, r.z);
        let gap = vlen(gx, gz);
        if gap > REF_SLACK {
            let step = (REF_SPEED * dt).min(gap - REF_SLACK);
            r.x = clampf(r.x + (gx / gap) * step, -pitch.half_x - 4.0, pitch.half_x + 4.0);
            r.z = clampf(r.z + (gz / gap) * step, -pitch.half_z - 4.0, pitch.half_z + 4.0);
        }
        r.server_time_ms = now;
        ctx.db.referee().id().update(r);
    }

    // --- Kaboom power-up: a sustained scrum around the ball explodes. ---
    let near: Vec<usize> = (0..players.len())
        .filter(|&i| dist(players[i].x, players[i].z, ball.x, ball.z) < KABOOM_RADIUS)
        .collect();
    if near.len() >= KABOOM_MIN_PLAYERS {
        game.cluster_ms += (dt * 1000.0) as i64;
    } else {
        game.cluster_ms = 0;
    }
    if game.cluster_ms >= KABOOM_STALL_MS && now >= game.kaboom_cd_ms {
        for &i in &near {
            let (mut ox, mut oz) = vnorm(players[i].x - ball.x, players[i].z - ball.z);
            if ox == 0.0 && oz == 0.0 {
                let a: f32 = ctx.rng().gen_range(0.0..std::f32::consts::TAU);
                ox = a.cos();
                oz = a.sin();
            }
            players[i].x = clampf(players[i].x + ox * KABOOM_PUSH, -pitch.half_x + PLAYER_RADIUS, pitch.half_x - PLAYER_RADIUS);
            players[i].z = clampf(players[i].z + oz * KABOOM_PUSH, -pitch.half_z + PLAYER_RADIUS, pitch.half_z - PLAYER_RADIUS);
            players[i].slide_until_ms = 0;
            players[i].server_time_ms = now;
        }
        let a: f32 = ctx.rng().gen_range(0.0..std::f32::consts::TAU);
        ball.vx = a.cos() * KABOOM_BALL_POP;
        ball.vz = a.sin() * KABOOM_BALL_POP;
        ball.y = 0.0;
        ball.vy = KABOOM_BALL_POP * 0.6; // the blast lofts it a bit too
        ball.owner = None;
        ball.last_touch = None;
        ball.last_touch_ms = now - RETOUCH_MS;
        ball.lock_until_ms = 0;
        ball.super_shot = false;
        ball.kill_spin();
        game.cluster_ms = 0;
        game.kaboom_cd_ms = now + KABOOM_CD_MS;
        emit_event(ctx, match_id, EV_KABOOM, 0, "💥 KABOOM".to_string(), now);
    }

    // A designated runner meeting its crosser's delivery finishes in one touch: low service is
    // struck, head-height service is directed down. This runs before trapping, so the deliberate
    // action cannot collapse into the old trap/wind-up/shot sequence.
    if ball.owner.is_none() && now-ball.last_touch_ms>=HEADER_RETOUCH_MS {
        if let Some(routine)=ctx.db.match_cross_routine_v1().match_id().filter(match_id).find(|r|ball.last_touch==Some(r.crosser_id)) {
            if let Some(kind)=cross_finish_kind(ball.y) {
                let finisher=[routine.near_id,routine.far_id].into_iter().filter_map(|id|
                    players.iter().position(|p|p.id==id && available(p,now) && effective_ai(p,now)
                        && dist(p.x,p.z,ball.x,ball.z)<=CROSS_CONTACT_RANGE))
                    .min_by(|&a,&b|dist(players[a].x,players[a].z,ball.x,ball.z)
                        .total_cmp(&dist(players[b].x,players[b].z,ball.x,ball.z)));
                if let Some(fi)=finisher {
                    let team=players[fi].team;
                    let keeper_z=players.iter().find(|p|p.team!=team && p.slot==0).map(|p|p.z).unwrap_or(0.0);
                    let aim_z=if keeper_z>=0.0 {-(GOAL_HALF_Z-1.5)} else {GOAL_HALF_Z-1.5};
                    let direction=goal_shot_direction(pitch, team,ball.x,ball.z,aim_z);
                    let power=if kind==1 {HEADER_POWER}else{KICK_POWER*0.9};
                    ball.vx=direction.0*power;ball.vz=direction.1*power;
                    ball.vy=if kind==1 {-2.0}else{0.0};ball.super_shot=false;ball.kill_spin();
                    ball.last_touch=Some(players[fi].id);ball.last_touch_ms=now;
                    players[fi].last_kick_ms=now;players[fi].charge_start_ms=0;
                    record_ball_action(&mut players[fi], if kind == 1 { ACTION_HEADER } else { ACTION_KICK }, now);
                    ctx.db.match_cross_routine_v1().scope_key().delete(scoped_key(match_id, team).expect("valid team"));
                }
            }
        }
    }

    // --- Control: positional, no glue. Closest eligible player within reach owns the ball;
    // the current owner keeps a little extra reach (hysteresis) so dribbling doesn't flicker,
    // and a fast ball (a kick in flight) can't be freshly trapped — it must slow down first. ---
    let prev_owner = ball.owner;
    let ball_speed = vlen(ball.vx, ball.vz);
    let takeable = ball_speed < CONTROL_TAKE_MAX;
    let locked = now < ball.lock_until_ms;
    let lock_team = prev_owner.and_then(|id| players.iter().find(|p| p.id == id)).map(|p| p.team);
    let eligible = |p: &Player| -> bool {
        if p.red || now < p.downed_until_ms {
            return false;
        }
        if ball.last_touch == Some(p.id) && now - ball.last_touch_ms < RETOUCH_MS {
            return false;
        }
        // S1/S7: only restrict when we KNOW the awarded team. If the lock is set but its owner
        // vanished (retouch tick, disconnect), lock_team is None — treat that as unrestricted so
        // the ball can't be frozen for everyone until the lock expires.
        if locked && lock_team.is_some_and(|t| t != p.team) {
            return false; // during a set-piece restart only the awarded team can take it
        }
        true
    };
    let mut closest: Option<(u64, f32, bool)> = None; // (id, dist, sliding)
    for p in &players {
        if !eligible(p) {
            continue;
        }
        let d = dist(p.x, p.z, ball.x, ball.z);
        if closest.map_or(true, |(_, bd, _)| d < bd) {
            closest = Some((p.id, d, now < p.slide_until_ms));
        }
    }
    let keep_d = prev_owner
        .and_then(|id| players.iter().find(|p| p.id == id && eligible(p)))
        .map(|p| dist(p.x, p.z, ball.x, ball.z));

    let mut owner: Option<u64> = None;
    if let (Some(pid), Some(pd)) = (prev_owner, keep_d) {
        if pd <= CONTROL_RADIUS + CONTROL_KEEP {
            owner = Some(pid);
            let owner_team = players.iter().find(|p| p.id == pid).map(|p| p.team);
            let challenger = players.iter().filter(|p| eligible(p) && Some(p.team) != owner_team)
                .map(|p| (p.id, dist(p.x, p.z, ball.x, ball.z), now < p.slide_until_ms))
                .min_by(|a, b| a.1.total_cmp(&b.1));
            if let Some((cid, cd, sliding)) = challenger {
                // A closer opponent can challenge; a teammate never wrests control.
                let team = players.iter().find(|p| p.id == cid).map(|p| p.team);
                if team.zip(owner_team).is_some_and(|(team, own)| can_steal(own, team, pd, cd, sliding, takeable, form(team).bite)) {
                    owner = Some(cid);
                }
            }
        }
    }
    if owner.is_none() {
        if let Some((cid, cd, sliding)) = closest {
            let reach = if sliding { SLIDE_PICKUP } else { CONTROL_RADIUS };
            if cd <= reach && (takeable || sliding) {
                owner = Some(cid);
            }
        }
    }
    // Tackle commentary: a slider nicking it off the other team.
    if let Some(nid) = owner {
        if prev_owner.is_some() && prev_owner != Some(nid) {
            if let Some(tk) = players.iter().find(|p| p.id == nid) {
                if now < tk.slide_until_ms {
                    let robbed = prev_owner.and_then(|oid| players.iter().find(|p| p.id == oid)).map(|p| p.team);
                    if robbed != Some(tk.team) {
                        emit_event(ctx, match_id, EV_TACKLE, tk.team, tk.name.clone(), now);
                    }
                }
            }
        }
    }
    // An airborne ball can't be trapped/dribbled on the ground — it has to come down first
    // (or be met with a header). Keeps lofted balls in flight instead of magnetising to feet.
    if ball.y > CONTROL_HEIGHT {
        owner = None;
    }
    // One clean touch: whoever has just gathered the ball cannot be robbed in the same breath,
    // which used to make possession flicker between two players standing over it.
    if owner.is_some() && owner != prev_owner && ball.last_touch != owner {
        // Against a computer side below full strength that breath is a little longer.
        let rivals = players.iter().find(|p| Some(p.id) == owner).map_or(1.0, |p| form(1 - p.team.min(1)).bite.min(1.0));
        ball.lock_until_ms = ball.lock_until_ms.max(now + (FIRST_TOUCH_MS as f32 * (2.0 - rivals)) as i64);
    }
    ball.owner = owner;
    // Control follows the ball: a person's own pass has already taken them to its receiver, and when
    // anyone else on their side collects it, that side's only person takes them over at once.
    let followed = owner.filter(|_| owner != prev_owner).and_then(|id| follow_ball(&players, id, now))
        .or_else(|| (!practice).then(|| rejoin_play(pitch, &players, &ball, now)).flatten());
    if let Some((from, to)) = followed {
        let (a, b) = players.split_at_mut(from.max(to));
        let (mine, target) = if from < to { (&mut a[from], &mut b[0]) } else { (&mut b[0], &mut a[to]) };
        let last_input = mine.last_input_ms;
        hand_over(mine, target, now);
        target.last_input_ms = last_input; // following a pass is not a sign of life
        if let Some(mut member) = target.controller.and_then(|id| ctx.db.match_member().identity().find(id)) {
            member.player_id = target.id;
            ctx.db.match_member().identity().update(member);
        }
    }

    // --- Ball: dribble with owner (+chat/bot shoot) or fly free + goal check. ---
    let scored: Option<u8>;
    let mut reset_chat_kick = false;
    if let Some(owner_id) = ball.owner {
        if let Some(oi) = players.iter().position(|p| p.id == owner_id) {
            let (ox, oz, oinx, oinz, oteam, obot, ochat, okick) = {
                let o = &players[oi];
                (o.x, o.z, o.in_x, o.in_z, o.team, effective_ai(o, now), o.chat, o.last_kick_ms)
            };
            // Touch-dribble: nudge the ball just ahead of the dribbler (it stays a free
            // object — sharp turns / pressure can spill it loose). On the tick you first
            // gain the ball, settle it (a "first touch") instead of carrying your prior
            // momentum — stops defenders nudging it into their own net.
            let settled = prev_owner == Some(owner_id);
            if settled && (oinx != 0.0 || oinz != 0.0) {
                let (dx, dz) = vnorm(oinx, oinz);
                let carrier = &players[oi];
                let lead = if carrier.sprint && carrier.stamina > 0.05 { DRIBBLE_SPRINT_LEAD } else { DRIBBLE_LEAD };
                let want_x = carrier.vx + (ox + dx * lead - ball.x) * DRIBBLE_PULL;
                let want_z = carrier.vz + (oz + dz * lead - ball.z) * DRIBBLE_PULL;
                ball.vx += (want_x - ball.vx) * DRIBBLE_GRIP;
                ball.vz += (want_z - ball.vz) * DRIBBLE_GRIP;
            } else {
                // first touch / shielding — kill momentum so the ball settles at the feet
                ball.vx *= 0.4;
                ball.vz *= 0.4;
            }
            ball.super_shot = false;
            ball.kill_spin();
            ball.y = 0.0; // an owned ball is at the carrier's feet, on the deck
            ball.vy = 0.0;

            let gx = attack_goal_x(pitch, oteam);
            // Bigger teams pack the box, so let them pull the trigger from further out (a packed
            // 11v11 defence is otherwise impenetrable). 5-a-side keeps its tight range.
            let osize = players.iter().filter(|q| q.team == oteam).count() as f32;
            let base_shoot_range = BOT_SHOOT_RANGE + (osize - 5.0).max(0.0) * 1.7;
            let shoot_range = personality_shoot_range(base_shoot_range, players[oi].pass_bias);
            let in_shoot_range = dist(ox, oz, gx, 0.0) < shoot_range;
            let off_cd = now - okick > KICK_COOLDOWN_MS;
            let mut acted = practice; // nobody else has plans for the ball there
            let tactical_ai = !practice && autonomous_tactics(&players[oi], now, crowd_active);
            if practice && obot && training::roll_back(&mut ball, &players[oi], &players, now) {
                players[oi].last_kick_ms = now;
                record_ball_action(&mut players[oi], ACTION_KICK, now);
            }

            // A corner routine gives both runners a short head start, holds the taker on the spot,
            // then uses the same authoritative aerial service and finishing path as open play.
            if tactical_ai {
                if let Some(routine)=ctx.db.match_cross_routine_v1().scope_key().find(scoped_key(match_id, oteam).expect("valid team")) {
                    if routine.kind==1 && routine.crosser_id==owner_id {
                        acted=true;players[oi].charge_start_ms=0;
                        if off_cd && now>=routine.serve_after_ms {
                            let velocity=cross_velocity((ox,oz),(routine.target_x,routine.target_z));
                            let direction=vnorm(routine.target_x-ox,routine.target_z-oz);
                            ball.x=ox+direction.0*DRIBBLE_DIST;ball.z=oz+direction.1*DRIBBLE_DIST;
                            ball.vx=velocity.0;ball.vz=velocity.1;ball.y=0.0;ball.vy=LOFT_VY;
                            ball.owner=None;ball.last_touch=Some(owner_id);ball.last_touch_ms=now;
                            ball.lock_until_ms=0;ball.super_shot=false;players[oi].last_kick_ms=now;
                            record_ball_action(&mut players[oi], ACTION_KICK, now);
                        }
                    }
                }
            }

            // Complete the second leg of an AI one-two once the wall player has controlled the
            // first pass and the original passer has had time to accelerate into the return lane.
            if tactical_ai && off_cd {
                if let Some(combo) = ctx.db.match_combination_v1().scope_key().find(scoped_key(match_id, oteam).expect("valid team")) {
                    if combo.kind == 1 && combo.receiver_id == owner_id
                        && now >= combo.started_ms + ONE_TWO_RETURN_DELAY_MS
                    {
                        if let Some(passer) = players.iter().find(|q| q.id == combo.passer_id
                            && q.team == oteam && available(q, now) && effective_ai(q, now))
                        {
                            let sgn = attack_goal_x(pitch, oteam).signum();
                            let projected_x = passer.x + sgn * 7.0;
                            let return_x = clampf(if (combo.return_x - projected_x) * sgn > 0.0 {
                                combo.return_x
                            } else { projected_x }, -pitch.half_x + 5.0, pitch.half_x - 5.0);
                            let return_z = clampf((passer.z + combo.return_z) * 0.5,
                                -pitch.half_z + 5.0, pitch.half_z - 5.0);
                            let (px, pz) = vnorm(return_x - ox, return_z - oz);
                            if (px != 0.0 || pz != 0.0) && dist(ox, oz, return_x, return_z) <= 52.0 {
                                ball.vx = px * THROUGH_POWER;
                                ball.vz = pz * THROUGH_POWER;
                                ball.owner = None;
                                ball.last_touch = Some(owner_id);
                                ball.last_touch_ms = now;
                                ball.lock_until_ms = 0;
                                players[oi].charge_start_ms = 0;
                                players[oi].last_kick_ms = now;
                                record_ball_action(&mut players[oi], ACTION_KICK, now);
                                ctx.db.match_combination_v1().scope_key().delete(scoped_key(match_id, oteam).expect("valid team"));
                                acted = true;
                            }
                        }
                    }
                }
            }
            // From a wide position in the final third, prefer an intentional aerial service over
            // shooting through the side netting. Two distinct AI attackers commit to near/far
            // posts, while the crosser selects the safer arrival lane server-side.
            if tactical_ai && !acted && off_cd && now>=ball.lock_until_ms {
                let formation=if oteam==0 {game.team0_formation}else{game.team1_formation};
                if let Some(plan)=cross_plan(pitch, &players[oi],&players,now,formation,crowd_active) {
                    let velocity=cross_velocity((ox,oz),(plan.target_x,plan.target_z));
                    let direction=vnorm(plan.target_x-ox,plan.target_z-oz);
                    ball.x=ox+direction.0*DRIBBLE_DIST;ball.z=oz+direction.1*DRIBBLE_DIST;
                    ball.vx=velocity.0;ball.vz=velocity.1;ball.y=0.0;ball.vy=LOFT_VY;
                    ball.owner=None;ball.last_touch=Some(owner_id);ball.last_touch_ms=now;
                    ball.lock_until_ms=0;ball.super_shot=false;
                    players[oi].charge_start_ms=0;players[oi].last_kick_ms=now;
                    record_ball_action(&mut players[oi], ACTION_KICK, now);
                    set_cross_routine(ctx,MatchCrossRoutineV1{
                        scope_key: scoped_key(match_id, oteam).expect("valid team"), match_id,
                        team:oteam,kind:0,crosser_id:owner_id,
                        near_id:plan.near_id,far_id:plan.far_id,near_x:plan.near_x,near_z:plan.near_z,
                        far_x:plan.far_x,far_z:plan.far_z,target_x:plan.target_x,target_z:plan.target_z,
                        serve_after_ms:now,started_ms:now,expires_ms:now+CROSS_ROUTINE_MS});
                    acted=true;
                }
            }
            // Bots auto-shoot near goal; the chat bot also shoots on a "kick" vote.
            let wants_shot = !acted && off_cd && ((obot && in_shoot_range) || (ochat && chat_kick));
            if obot && wants_shot && players[oi].charge_start_ms == 0 {
                players[oi].charge_start_ms = now;
            } else if !wants_shot && obot {
                players[oi].charge_start_ms = 0;
            }
            let charged = now.saturating_sub(players[oi].charge_start_ms) >= bot_charge_ms(&players[oi]);
            let should_shoot = wants_shot && (!obot || charged);
            acted |= obot && wants_shot; // don't pass/clear in the middle of a wind-up
            if should_shoot {
                // Aim for the corner AWAY from the keeper rather than straight down the middle —
                // a real shot, and it's what forces the keeper to actually dive.
                let keeper_z = players
                    .iter()
                    .find(|q| q.team != oteam && q.slot == 0)
                    .map(|q| q.z)
                    .unwrap_or(0.0);
                let aim_z = if keeper_z >= 0.0 { -(GOAL_HALF_Z - 1.5) } else { GOAL_HALF_Z - 1.5 };
                let wayward = form(oteam).wayward;
                let aim_z = aim_z + if wayward > 0.0 { ctx.rng().gen_range(-wayward..wayward) } else { 0.0 };
                let (mut sx, mut sz) = goal_shot_direction(pitch, oteam, ball.x, ball.z, aim_z);
                // A sharp enough computer side bends the odd one round the keeper.
                let spin = if obot && ctx.rng().gen_range(0.0..1.0) < BOT_CURL_SHARE * (1.0 - wayward / 5.0) {
                    -aim_z.signum() * attack_goal_x(pitch, oteam).signum() * ctx.rng().gen_range(0.4..0.9)
                } else { 0.0 };
                if spin != 0.0 { (sx, sz) = curled_shot(pitch, oteam, ball.x, ball.z, 0.0, (sx, sz), spin); }
                // Power comes from an interruptible server-timed wind-up, including the super tier.
                let charge = if obot { shot_charge(players[oi].charge_start_ms, now) } else { 0.0 };
                players[oi].charge_start_ms = 0;
                let power = KICK_POWER * (1.0 + charge * CHARGE_BONUS) * (1.0 - curl::PACE_COST * spin.abs());
                ball.spin = spin;
                ball.vx = sx * power;
                ball.vz = sz * power;
                ball.super_shot = charge >= SUPER_CHARGE_FRAC;
                if ball.super_shot { emit_event(ctx, match_id, EV_SUPER, oteam, players[oi].name.clone(), now); }
                ball.owner = None;
                ball.last_touch = Some(owner_id);
                ball.last_touch_ms = now;
                players[oi].last_kick_ms = now;
                record_ball_action(&mut players[oi], ACTION_KICK, now);
                acted = true;
                if ochat && chat_kick {
                    reset_chat_kick = true;
                }
            }

            // Keeper distribution: after a smother/save, find a genuinely open full-back (or the
            // safest available teammate) before the generic pressured-clearance path can hoof it.
            if tactical_ai && !acted && off_cd && players[oi].slot == 0 {
                let formation = if oteam == 0 { game.team0_formation } else { game.team1_formation };
                if let Some(target) = keeper_distribution_target(pitch, &players[oi], &players, now, formation) {
                    let (px, pz) = vnorm(target.x - ox, target.z - oz);
                    let power = pass_power(dist(ox, oz, target.x, target.z));
                    ball.vx = px * power;
                    ball.vz = pz * power;
                    ball.owner = None;
                    ball.last_touch = Some(owner_id);
                    ball.last_touch_ms = now;
                    ball.lock_until_ms = 0;
                    players[oi].last_kick_ms = now;
                    record_ball_action(&mut players[oi], ACTION_KICK, now);
                    acted = true;
                }
            }

            // Bot passing: first look for a line-breaking run, then a short one-two, then the
            // existing progressive pass. Each option still uses the same availability/cooldown
            // gates and a real grounded ball impulse.
            if tactical_ai && !acted && off_cd && now >= ball.lock_until_ms {
                let mut press = f32::MAX;
                for q in &players {
                    if q.team != oteam {
                        press = press.min(dist(ox, oz, q.x, q.z));
                    }
                }
                let pbias = players[oi].pass_bias;
                let formation = if oteam == 0 { game.team0_formation } else { game.team1_formation };
                if let Some(target) = through_ball_target(pitch, &players[oi], &players, now, formation)
                    .filter(|target| should_attempt_through(pbias, press, target))
                {
                    let (px, pz) = vnorm(target.x - ox, target.z - oz);
                    ball.vx = px * THROUGH_POWER;
                    ball.vz = pz * THROUGH_POWER;
                    ball.owner = None;
                    ball.last_touch = Some(owner_id);
                    ball.last_touch_ms = now;
                    ball.lock_until_ms = 0;
                    players[oi].last_kick_ms = now;
                    record_ball_action(&mut players[oi], ACTION_KICK, now);
                    set_combination(ctx, MatchCombinationV1 {
                        scope_key: scoped_key(match_id, oteam).expect("valid team"), match_id,
                        team: oteam, kind: 0, passer_id: owner_id, receiver_id: target.id,
                        target_x: target.x, target_z: target.z, return_x: 0.0, return_z: 0.0,
                        started_ms: now, expires_ms: now + COMBINATION_MS,
                    });
                    acted = true;
                }
                if !acted && pbias >= 0.55 && press < 13.0 {
                    if let Some(target) = one_two_target(pitch, &players[oi], &players, now) {
                        let (px, pz) = vnorm(target.x - ox, target.z - oz);
                        let power = pass_power(dist(ox, oz, target.x, target.z));
                        ball.vx = px * power;
                        ball.vz = pz * power;
                        ball.owner = None;
                        ball.last_touch = Some(owner_id);
                        ball.last_touch_ms = now;
                        ball.lock_until_ms = 0;
                        players[oi].last_kick_ms = now;
                        record_ball_action(&mut players[oi], ACTION_KICK, now);
                        let sgn = attack_goal_x(pitch, oteam).signum();
                        set_combination(ctx, MatchCombinationV1 {
                            scope_key: scoped_key(match_id, oteam).expect("valid team"), match_id,
                            team: oteam, kind: 1, passer_id: owner_id, receiver_id: target.id,
                            target_x: target.x, target_z: target.z,
                            return_x: clampf(ox + sgn * 15.0, -pitch.half_x + 5.0, pitch.half_x - 5.0),
                            return_z: oz, started_ms: now, expires_ms: now + COMBINATION_MS,
                        });
                        acted = true;
                    }
                }
                if !acted {
                  if let Some(target) = pass_target(pitch, &players[oi], &players, now) {
                    // Playmakers proactively seek a progressive ball; greedier carriers require
                    // real pressure. Everyone still refuses a receiver materially less safe.
                    if should_attempt_pass(pbias, press, target.ahead) && target.openness > press - 1.0 {
                        let (px, pz) = vnorm(target.x - ox, target.z - oz);
                        let power = pass_power(dist(ox, oz, target.x, target.z));
                        ball.vx = px * power;
                        ball.vz = pz * power;
                        ball.owner = None;
                        ball.last_touch = Some(owner_id);
                        ball.last_touch_ms = now;
                        ball.lock_until_ms = 0;
                        players[oi].last_kick_ms = now;
                        record_ball_action(&mut players[oi], ACTION_KICK, now);
                        acted = true;
                    }
                  }
                }
            }

            // Last resort, after every pass has been ruled out: a defender hounded in front of their own
            // goal clears toward an available outlet or interior space. Bound the unattended runout
            // as well as the first arc: aiming at an in-bounds point alone does not stop a ball.
            if tactical_ai && !acted && off_cd && (ox + gx).abs() < CLEAR_DEPTH
                && (now >= ball.lock_until_ms || (ox + gx).abs() < 14.0)
            {
                let press = nearest_opponent_distance(pitch, oteam, ox, oz, &players, now);
                if press < CLEAR_PRESSURE {
                    let target = clearance_target(pitch,
                        &players[oi], &players, now, (ball.x, ball.z, ball.y), LOFT_CLEAR_VY, KICK_POWER,
                    );
                    (ball.vx, ball.vz) = clearance_velocity(pitch,
                        ball.x, ball.z, ball.y, LOFT_CLEAR_VY, target, KICK_POWER,
                    );
                    ball.vy = LOFT_CLEAR_VY; // hoof it — a lofted clearance that arcs upfield for a header
                    ball.owner = None;
                    ball.last_touch = Some(owner_id);
                    ball.last_touch_ms = now;
                    ball.lock_until_ms = 0;
                    players[oi].last_kick_ms = now;
                    record_ball_action(&mut players[oi], ACTION_KICK, now);
                }
            }
        } else {
            ball.owner = None;
        }
    }

    // Ball physics — always free now (never glued to a player).
    {
        if ball.owner.is_none() {
            if let Some(kicker) = players.iter().find(|p| ball.last_touch == Some(p.id) && !effective_ai(p, now)) {
                curl::steer(&mut ball, (kicker.in_x, kicker.in_z), now, dt);
            }
        }
        let initial_motion = advance_free_ball(&mut ball, dt);
        let previous_position = initial_motion.start;
        let previous_velocity = initial_motion.initial_velocity;
        let raw_endpoint = initial_motion.raw_endpoint;
        let mut boundary_exit = first_field_exit(pitch, previous_position, raw_endpoint);

        // On a crossing tick, retain only a swept contact whose reach and height band begin before
        // the first field exit. This preserves real saves/headers in front of the line but prevents
        // a player reached later in the same coarse step from changing the score or restart.
        let mut early_contact: Option<LooseBallContact> = None;
        if let Some(exit) = boundary_exit {
            if ball.owner.is_none() {
                if now - ball.last_touch_ms >= HEADER_RETOUCH_MS {
                    for (player_index, p) in players.iter().enumerate() {
                        if p.red || now < p.downed_until_ms || ball.last_touch == Some(p.id) {
                            continue;
                        }
                        if let Some(fraction) = swept_contact_fraction(
                            previous_position, raw_endpoint, (p.x, p.z), HEADER_RANGE,
                            Some(HEAD_MIN), HEAD_MAX, true,
                        ) {
                            early_contact = earlier_contact(early_contact, LooseBallContact {
                                kind: LooseBallContactKind::Header, player_index, fraction,
                            });
                        }
                    }
                }
                for (player_index, p) in players.iter().enumerate() {
                    if p.red || now < p.downed_until_ms || ball.last_touch == Some(p.id) {
                        continue;
                    }
                    let keeper = p.slot == 0;
                    let reach = if keeper {
                        if now < p.slide_until_ms { KEEPER_DIVE_REACH } else { KEEPER_REACH }
                    } else {
                        PLAYER_RADIUS + 0.7
                    };
                    let max_lift = if keeper { CROSSBAR_HEIGHT - BALL_RADIUS } else { CONTROL_HEIGHT };
                    if let Some(fraction) = swept_contact_fraction(
                        previous_position, raw_endpoint, (p.x, p.z), reach, None, max_lift, !keeper,
                    ) {
                        if !keeper {
                            let lift = (previous_position.1
                                + (raw_endpoint.1 - previous_position.1) * fraction).max(0.0);
                            let decay = if lift > 0.3 {
                                (1.0 - AIR_DRAG * dt * fraction).max(0.0)
                            } else {
                                (1.0 - BALL_FRICTION * dt * fraction).max(0.0)
                            };
                            if vlen(previous_velocity.0, previous_velocity.2) * decay <= CONTROL_TAKE_MAX {
                                continue;
                            }
                        }
                        early_contact = earlier_contact(early_contact, LooseBallContact {
                            kind: LooseBallContactKind::Block, player_index, fraction,
                        });
                    }
                }
            }
            // A tie stays with the boundary: reach uses a strict radius, and no contact is eligible
            // at the exact geometric entry surface. This also makes already-outside recovery stable.
            if early_contact.map_or(true, |contact| contact.fraction >= exit.fraction) {
                early_contact = None;
            }
        }

        if let Some(contact) = early_contact {
            let fraction = contact.fraction;
            rewind_ball_to_motion_fraction(&mut ball, initial_motion, fraction);

            let p = &players[contact.player_index];
            match contact.kind {
                LooseBallContactKind::Header => {
                    let gx = attack_goal_x(pitch, p.team);
                    let attacking_third = (gx - p.x).abs() < pitch.half_x * 0.6;
                    if attacking_third {
                        let tz = ctx.rng().gen_range(-(GOAL_HALF_Z - 1.5)..(GOAL_HALF_Z - 1.5));
                        let (hx, hz) = goal_shot_direction(pitch, p.team, ball.x, ball.z, tz);
                        ball.vx = hx * HEADER_POWER;
                        ball.vz = hz * HEADER_POWER;
                    } else {
                        (ball.vx, ball.vz) = clearance_velocity(pitch,
                            ball.x, ball.z, ball.y, 6.0,
                            clearance_target(pitch, p, &players, now, (ball.x, ball.z, ball.y), 6.0, HEADER_POWER),
                            HEADER_POWER,
                        );
                    }
                    ball.vy = if attacking_third { -2.0 } else { 6.0 };
                }
                LooseBallContactKind::Block => {
                    apply_shot_block(&mut ball, p, now);
                }
            }
            ball.super_shot = false;
            ball.kill_spin();
            ball.last_touch = Some(p.id);
            ball.last_touch_ms = now;
            if contact.kind == LooseBallContactKind::Header {
                record_ball_action(&mut players[contact.player_index], ACTION_HEADER,
                    swept_action_time(now, dt, fraction));
            }

            // Finish the unused portion of this capped tick with the redirected/damped velocity.
            // Otherwise a line save near a half boundary gains an artificial one-tick freeze.
            let remaining_dt = dt * (1.0 - fraction);
            if remaining_dt > 0.0 {
                let redirected = advance_free_ball(&mut ball, remaining_dt);
                boundary_exit = first_field_exit(pitch, redirected.start, redirected.raw_endpoint);

                // A header can create a second crossing segment in the same tick. Preserve one
                // swept block on that segment too; the retouch timer already rules out another header.
                if contact.kind == LooseBallContactKind::Header {
                    if let Some(exit) = boundary_exit {
                        let mut second_block: Option<LooseBallContact> = None;
                        for (player_index, blocker) in players.iter().enumerate() {
                            if blocker.red || now < blocker.downed_until_ms
                                || ball.last_touch == Some(blocker.id)
                            {
                                continue;
                            }
                            let keeper = blocker.slot == 0;
                            let reach = if keeper {
                                if now < blocker.slide_until_ms { KEEPER_DIVE_REACH } else { KEEPER_REACH }
                            } else {
                                PLAYER_RADIUS + 0.7
                            };
                            let max_lift = if keeper {
                                CROSSBAR_HEIGHT - BALL_RADIUS
                            } else {
                                CONTROL_HEIGHT
                            };
                            if let Some(block_fraction) = swept_contact_fraction(
                                redirected.start, redirected.raw_endpoint, (blocker.x, blocker.z),
                                reach, None, max_lift, !keeper,
                            ) {
                                if !keeper {
                                    let lift = (redirected.start.1
                                        + (redirected.raw_endpoint.1 - redirected.start.1)
                                            * block_fraction).max(0.0);
                                    let decay = if lift > 0.3 {
                                        (1.0 - AIR_DRAG * remaining_dt * block_fraction).max(0.0)
                                    } else {
                                        (1.0 - BALL_FRICTION * remaining_dt * block_fraction).max(0.0)
                                    };
                                    if vlen(redirected.initial_velocity.0, redirected.initial_velocity.2)
                                        * decay <= CONTROL_TAKE_MAX
                                    {
                                        continue;
                                    }
                                }
                                second_block = earlier_contact(second_block, LooseBallContact {
                                    kind: LooseBallContactKind::Block,
                                    player_index,
                                    fraction: block_fraction,
                                });
                            }
                        }
                        if let Some(block) = second_block.filter(|block| block.fraction < exit.fraction) {
                            rewind_ball_to_motion_fraction(&mut ball, redirected, block.fraction);
                            apply_shot_block(&mut ball, &players[block.player_index], now);
                            let final_dt = remaining_dt * (1.0 - block.fraction);
                            if final_dt > 0.0 {
                                let final_motion = advance_free_ball(&mut ball, final_dt);
                                boundary_exit = first_field_exit(pitch, final_motion.start, final_motion.raw_endpoint);
                            } else {
                                boundary_exit = None;
                            }
                        }
                    }
                }
            } else {
                boundary_exit = None;
            }
        }

        // Header: a player meeting an airborne ball at head height redirects it — on goal from the
        // attacking third, otherwise a clearance upfield. (No jump model: head-height contact = header.)
        if early_contact.is_none() && boundary_exit.is_none() && ball.owner.is_none()
            && ball.y >= HEAD_MIN
            && ball.y <= HEAD_MAX
            && now - ball.last_touch_ms >= HEADER_RETOUCH_MS
        {
            let mut header_actor = None;
            for (player_index, p) in players.iter().enumerate() {
                if p.red || now < p.downed_until_ms || ball.last_touch == Some(p.id) {
                    continue;
                }
                if dist(p.x, p.z, ball.x, ball.z) < HEADER_RANGE {
                    let gx = attack_goal_x(pitch, p.team);
                    let attacking_third = (gx - p.x).abs() < pitch.half_x * 0.6;
                    if attacking_third {
                        let tz = ctx.rng().gen_range(-(GOAL_HALF_Z - 1.5)..(GOAL_HALF_Z - 1.5));
                        let (hx, hz) = goal_shot_direction(pitch, p.team, ball.x, ball.z, tz);
                        ball.vx = hx * HEADER_POWER;
                        ball.vz = hz * HEADER_POWER;
                    } else {
                        (ball.vx, ball.vz) = clearance_velocity(pitch,
                            ball.x, ball.z, ball.y, 6.0,
                            clearance_target(pitch, p, &players, now, (ball.x, ball.z, ball.y), 6.0, HEADER_POWER), HEADER_POWER,
                        );
                    }
                    ball.vy = if attacking_third { -2.0 } else { 6.0 }; // head it down on goal, or up to clear
                    ball.super_shot = false;
                    ball.kill_spin();
                    ball.last_touch = Some(p.id);
                    ball.last_touch_ms = now;
                    header_actor = Some(player_index);
                    break;
                }
            }
            if let Some(player_index) = header_actor {
                record_ball_action(&mut players[player_index], ACTION_HEADER, now);
            }
        }

        // Shot blocking: a body in the path deflects a fast loose ball. Field players only reach
        // GROUND-LEVEL balls; the keeper (slot 0) reaches further — further still mid-dive — and
        // S4: can also punch/catch AIRBORNE balls below the crossbar, so a lofted shot on target
        // isn't a free goal. Keeper contact also damps vy so the parry drops instead of sailing on.
        if early_contact.map(|contact| contact.kind) != Some(LooseBallContactKind::Block)
            && boundary_exit.is_none() && ball.owner.is_none()
        {
            for p in &players {
                if p.red || now < p.downed_until_ms || ball.last_touch == Some(p.id) {
                    continue;
                }
                let keeper = p.slot == 0;
                if !can_block_ball(keeper, ball.y, vlen(ball.vx, ball.vz)) {
                    continue;
                }
                let reach = if keeper {
                    if now < p.slide_until_ms { KEEPER_DIVE_REACH } else { KEEPER_REACH }
                } else {
                    PLAYER_RADIUS + 0.7
                };
                if dist(p.x, p.z, ball.x, ball.z) < reach {
                    apply_shot_block(&mut ball, p, now);
                    break;
                }
            }
        }

        let lt_team = ball.last_touch.and_then(|id| players.iter().find(|p| p.id == id)).map(|p| p.team);
        // End-of-step contacts beyond the first exit must not retroactively change last touch.
        // Preserve the existing no-own-goal policy: a defender putting it behind awards a corner.
        scored = boundary_exit.and_then(|exit| exit.scoring_team(lt_team));
        // Practice has no throw-ins or corners: a ball that goes out comes straight back.
        if practice && scored.is_none() && boundary_exit.take().is_some() {
            if let Some(me) = players.iter().find(|p| p.controller.is_some()) { training::place_at_feet(pitch, &mut ball, me, now); }
        }
        if let Some(exit) = boundary_exit.filter(|_| scored.is_none()) {
            // Out of bounds → set piece (no more infinite wall bounces).
            clear_combinations(ctx, match_id);
            clear_ai_keeper_dives_local(ctx, match_id, &mut players);
            let (spot_x, spot_z, award_team): (f32, f32, u8);
            let (kind, label): (u8, &str);
            if exit.edge == FieldEdge::Touchline {
                // Touchline → throw-in for whoever didn't touch it last.
                award_team = if lt_team == Some(0) { 1 } else { 0 };
                spot_x = clampf(exit.x, -(pitch.half_x - 3.0), pitch.half_x - 3.0);
                spot_z = if exit.z > 0.0 { pitch.half_z - 1.5 } else { -(pitch.half_z - 1.5) };
                kind = EV_THROWIN;
                label = "Throw-in";
            } else {
                // Crossed a goal line outside the posts → corner or goal kick.
                let sx = if exit.x > 0.0 { 1.0f32 } else { -1.0f32 };
                let defending_team: u8 = if sx > 0.0 { 1 } else { 0 }; // team0 attacks +x
                if lt_team == Some(defending_team) {
                    // Defender put it behind → corner for the attackers.
                    award_team = 1 - defending_team;
                    spot_x = sx * (pitch.half_x - 2.0);
                    spot_z = if exit.z > 0.0 { pitch.half_z - 2.0 } else { -(pitch.half_z - 2.0) };
                    kind = EV_CORNER;
                    label = "Corner";
                } else {
                    // Attacker shot wide → goal kick for the defenders.
                    award_team = defending_team;
                    spot_x = sx * (pitch.half_x - 9.0);
                    spot_z = 0.0;
                    kind = EV_GOALKICK;
                    label = "Goal kick";
                }
            }
            // Award the nearest player on that team and place them on the ball.
            let mut bi: Option<usize> = None;
            let mut bd = f32::MAX;
            for i in 0..players.len() {
                // S5: never award a restart to a sent-off / knocked-down player (they can't act,
                // and combined with the lock that kills the restart) or drag the keeper off his line.
                if players[i].team == award_team
                    && !players[i].red
                    && now >= players[i].downed_until_ms
                    && players[i].slot != 0
                {
                    let d = dist(players[i].x, players[i].z, spot_x, spot_z);
                    if d < bd {
                        bd = d;
                        bi = Some(i);
                    }
                }
            }
            ball.x = spot_x;
            ball.z = spot_z;
            ball.vx = 0.0;
            ball.vz = 0.0;
            ball.y = 0.0;
            ball.vy = 0.0;
            ball.super_shot = false;
            ball.kill_spin();
            if let Some(i) = bi {
                players[i].x = spot_x;
                players[i].z = spot_z;
                players[i].vx = 0.0;
                players[i].vz = 0.0;
                players[i].facing = (-spot_z).atan2(-spot_x); // face the pitch
                players[i].slide_until_ms = 0;
                // A newly awarded restart is immediately actionable even if this player happened
                // to touch the ball just before it went out.
                players[i].last_kick_ms = now - KICK_COOLDOWN_MS - 1;
                players[i].server_time_ms = now;
                ball.owner = Some(players[i].id);
                ball.last_touch = Some(players[i].id);
                if kind==EV_CORNER && autonomous_tactics(&players[i],now,crowd_active) {
                    let formation=if award_team==0 {game.team0_formation}else{game.team1_formation};
                    if let Some(plan)=cross_plan(pitch, &players[i],&players,now,formation,crowd_active) {
                        set_cross_routine(ctx,MatchCrossRoutineV1{
                            scope_key: scoped_key(match_id, award_team).expect("valid team"), match_id,
                            team:award_team,kind:1,
                            crosser_id:players[i].id,near_id:plan.near_id,far_id:plan.far_id,
                            near_x:plan.near_x,near_z:plan.near_z,far_x:plan.far_x,far_z:plan.far_z,
                            target_x:plan.target_x,target_z:plan.target_z,
                            serve_after_ms:now+CORNER_RUNUP_MS,started_ms:now,
                            expires_ms:now+CORNER_ROUTINE_MS});
                    }
                }
            } else {
                ball.owner = None;
                ball.last_touch = None;
            }
            // S1: back-date past the retouch window so the awardee stays eligible (see kickoff site).
            ball.last_touch_ms = now - RETOUCH_MS;
            ball.lock_until_ms = now + RESTART_LOCK_MS;
            emit_event(ctx, match_id, kind, award_team, label.to_string(), now);
        }
    }
    ball.server_time_ms = now;
    let ran = if drill.is_some() { training::learned_running(&players, now) } else { 0 };

    for mut p in players {
        if effective_ai(&p, now) && ball.owner != Some(p.id) { p.charge_start_ms = 0; }
        persist_player(ctx, p);
    }
    ctx.db.ball().id().update(ball);

    if reset_chat_kick {
        if let Some(mut cs) = ctx.db.chat_state().id().find(match_id) {
            cs.kick = 0.0;
            ctx.db.chat_state().id().update(cs);
        }
    }

    // --- Goal handling ---
    if let Some(team) = scored {
        if team == 0 {
            game.score0 += 1;
        } else {
            game.score1 += 1;
        }
        let mut scorer_name = String::new();
        if let Some(mut scorer_id) = ctx.db.ball().id().find(match_id).and_then(|b| b.last_touch) {
            // A pass that went straight in belongs to the person who played it, who has moved on since.
            let passer = ctx.db.pass_run_v1().match_id().filter(match_id).find(|run| run.passer_id == scorer_id);
            if let Some(now_as) = passer.and_then(|run| ctx.db.player().match_id().filter(match_id).find(|p| p.controller == Some(run.identity))) {
                scorer_id = now_as.id;
            }
            if let Some(mut s) = ctx.db.player().id().find(scorer_id) {
                if s.match_id == match_id && s.team == team {
                    s.goals += 1;
                    scorer_name = s.name.clone();
                    let total = s.goals;
                    let controller = s.controller;
                    persist_player(ctx, s);
                    if let Some(identity) = controller.filter(|_| drill.is_none()) {
                        bump_profile_goal(ctx, identity, scorer_name.clone());
                        history::scored(ctx, match_id, identity, &scorer_name, team);
                    }
                    if total == 3 {
                        emit_event(ctx, match_id, EV_HATTRICK, team, scorer_name.clone(), now);
                    }
                }
            }
        }
        let who = if scorer_name.is_empty() {
            if team == 0 { "Reds".to_string() } else { "Blues".to_string() }
        } else {
            scorer_name
        };
        emit_event(ctx, match_id, EV_GOAL, team, who, now);
        clear_ai_keeper_dives(ctx, match_id);
        game.phase = PHASE_CELEBRATION;
        game.pause_until = now + training::goal_pause(drill.as_ref());
        log::info!("GOAL team {} ({} - {}) ot={}", team, game.score0, game.score1, game.overtime);
    }

    let live = game.phase == PHASE_PLAYING;
    game.server_time_ms = now;
    ctx.db.game().id().update(game);
    if ran != 0 { training::learn(ctx, match_id, ran); }
    if live { take_early_touch(ctx, match_id, now); }
    sync_match_listing(ctx, match_id, now, false);
}

fn winner_of(game: &Game) -> Option<u8> {
    if game.score0 > game.score1 {
        Some(0)
    } else if game.score1 > game.score0 {
        Some(1)
    } else {
        None
    }
}

fn leaderboard_candidate(pr: &Profile) -> LeaderboardEntry {
    LeaderboardEntry { rank: 0, identity: pr.identity, name: pr.name.clone(), goals: pr.goals, matches: pr.matches, wins: pr.wins }
}

/// Valid for the two monotone canonical writers. Owner edits/deletions require an
/// explicit maintenance bootstrap; they are not silently treated as monotone.
fn consider_leaderboard(top: &mut Vec<LeaderboardEntry>, candidate: LeaderboardEntry) {
    top.retain(|row| row.identity != candidate.identity);
    top.push(candidate);
    top.sort_by(|a, b| b.wins.cmp(&a.wins).then(b.goals.cmp(&a.goals)).then(a.identity.cmp(&b.identity)));
    top.truncate(5);
    for (rank, row) in top.iter_mut().enumerate() { row.rank = rank as u8; }
}

fn current_leaderboard(ctx: &ReducerContext) -> Vec<LeaderboardEntry> {
    (0..5).filter_map(|rank| ctx.db.leaderboard_entry().rank().find(rank)).collect()
}

fn publish_leaderboard(ctx: &ReducerContext, top: &[LeaderboardEntry]) {
    // Fixed primary-key lookups: never depend on table/index iteration order.
    for rank in 0..5 {
        let old = ctx.db.leaderboard_entry().rank().find(rank);
        match (old, top.get(rank as usize)) {
            (Some(old), Some(new)) if old != *new => { ctx.db.leaderboard_entry().rank().update(new.clone()); }
            (None, Some(new)) => { ctx.db.leaderboard_entry().insert(new.clone()); }
            (Some(_), None) => { ctx.db.leaderboard_entry().rank().delete(rank); }
            _ => {}
        }
    }
}

fn ensure_leaderboard_armed(ctx: &ReducerContext) {
    // Serializable reducers hold the global write lock. Presence includes a
    // failed/pending attempt: connects and goals must never automatically retry.
    if ctx.db.leaderboard_state().id().find(0).is_some() { return; }
    publish_leaderboard(ctx, &[]);
    ctx.db.leaderboard_state().insert(LeaderboardState {
        id: 0, ready: false, armed: true, attempt: 1, armed_at_ms: now_ms(ctx),
    });
    ctx.db.leaderboard_bootstrap().insert(LeaderboardBootstrap {
        scheduled_id: 0, scheduled_at: ScheduleAt::Time(ctx.timestamp), attempt: 1,
    });
}

#[spacetimedb::reducer]
pub fn run_leaderboard_bootstrap(ctx: &ReducerContext, timer: LeaderboardBootstrap) -> Result<(), String> {
    if ctx.sender() != ctx.database_identity() { return Err("scheduler only".into()); }
    let Some(mut state) = ctx.db.leaderboard_state().id().find(0) else { return Ok(()); };
    let Some(live) = ctx.db.leaderboard_bootstrap().scheduled_id().find(timer.scheduled_id) else { return Ok(()); };
    if state.ready || !state.armed || state.attempt != timer.attempt
        || live.attempt != timer.attempt || live.scheduled_at != timer.scheduled_at
        || !matches!(live.scheduled_at, ScheduleAt::Time(_)) { return Ok(()); }
    // The sole O(N) scan runs in its own one-shot transaction. Failure rolls
    // back entries/state; the runtime removes the one-shot row separately.
    let mut top = Vec::with_capacity(6);
    for profile in ctx.db.profile().iter() { consider_leaderboard(&mut top, leaderboard_candidate(&profile)); }
    publish_leaderboard(ctx, &top);
    state.ready = true;
    state.armed = false;
    ctx.db.leaderboard_state().id().update(state);
    Ok(())
}

fn maintain_leaderboard(ctx: &ReducerContext, profile: &Profile) {
    ensure_leaderboard_armed(ctx); // hot updates can retain already-connected writers
    if !ctx.db.leaderboard_state().id().find(0).is_some_and(|state| state.ready) { return; }
    let mut top = current_leaderboard(ctx);
    consider_leaderboard(&mut top, leaderboard_candidate(profile));
    publish_leaderboard(ctx, &top);
}

fn profile_goal(mut profile: Profile, name: String) -> Profile {
    profile.goals = profile.goals.saturating_add(1);
    profile.name = name;
    profile
}

fn profile_finish(mut profile: Profile, name: String, won: bool) -> Profile {
    profile.matches = profile.matches.saturating_add(1);
    if won { profile.wins = profile.wins.saturating_add(1); }
    profile.name = name;
    profile
}

fn bump_profile_goal(ctx: &ReducerContext, identity: Identity, name: String) {
    let old = ctx.db.profile().identity().find(identity);
    let existed = old.is_some();
    let profile = profile_goal(old.unwrap_or(Profile { identity, name: String::new(), goals: 0, matches: 0, wins: 0 }), name);
    if existed { ctx.db.profile().identity().update(profile.clone()); }
    else { ctx.db.profile().insert(profile.clone()); }
    maintain_leaderboard(ctx, &profile);
}

/// Record matches played + wins for every human at the final whistle.
fn finalize_match(ctx: &ReducerContext, match_id: u64, winner: Option<u8>) {
    if let (Some(mut run), Some(game)) = (cup_run_in(ctx, match_id), ctx.db.game().id().find(match_id)) {
        let (mine, theirs) = if game.cup_side == 1 { (game.score0, game.score1) } else { (game.score1, game.score0) };
        record_cup_result(&mut run, mine, theirs);
        ctx.db.cup_run_v1().identity().update(run);
    }
    if training::of(ctx, match_id).is_some() { return; } // lessons never count towards anybody's record
    history::record(ctx, match_id, winner);
    for p in players_in(ctx, match_id) {
        let Some(identity) = p.controller else { continue };
        let old = ctx.db.profile().identity().find(identity);
        let existed = old.is_some();
        let profile = profile_finish(old.unwrap_or(Profile { identity, name: String::new(), goals: 0, matches: 0, wins: 0 }), p.name.clone(), winner == Some(p.team));
        if existed { ctx.db.profile().identity().update(profile.clone()); }
        else { ctx.db.profile().insert(profile.clone()); }
        maintain_leaderboard(ctx, &profile);
    }
}

#[derive(Clone, Copy, PartialEq)]
enum RoleKind {
    Gk,
    Def,
    Mid,
    Fwd,
}

#[derive(Clone, Copy)]
struct RoleAnchor {
    depth: f32, // 0 = own goal line, 1 = opponent goal line
    width: f32, // -1 = left touchline, +1 = right touchline
    kind: RoleKind,
    wide: bool, // holds the flank (full-back / winger) instead of tucking central
}

fn anchor(depth: f32, width: f32, kind: RoleKind, wide: bool) -> RoleAnchor {
    RoleAnchor { depth, width, kind, wide }
}

/// How many distinct formations exist at a team size (only 11-a-side has the full rotation).
fn n_formations(size: u8) -> u8 {
    if size >= 11 {
        3
    } else {
        1
    }
}

/// Home anchor for a slot, given the team size + chosen formation. Slot 0 is always the keeper.
fn role_anchor(size: u8, formation: u8, slot: u8) -> RoleAnchor {
    use RoleKind::*;
    if slot == 0 {
        return anchor(0.04, 0.0, Gk, false);
    }
    match size {
        5 => match slot {
            // GK + 2-2
            1 => anchor(0.30, -0.45, Def, false),
            2 => anchor(0.30, 0.45, Def, false),
            3 => anchor(0.62, -0.45, Fwd, true),
            _ => anchor(0.62, 0.45, Fwd, true),
        },
        7 => match slot {
            // GK + 2-3-1
            1 => anchor(0.24, -0.45, Def, false),
            2 => anchor(0.24, 0.45, Def, false),
            3 => anchor(0.48, -0.78, Mid, true),
            4 => anchor(0.46, 0.0, Mid, false),
            5 => anchor(0.48, 0.78, Mid, true),
            _ => anchor(0.74, 0.0, Fwd, false),
        },
        11 => match formation {
            1 => match slot {
                // 4-4-2
                1 => anchor(0.22, -0.80, Def, true),
                2 => anchor(0.18, -0.28, Def, false),
                3 => anchor(0.18, 0.28, Def, false),
                4 => anchor(0.22, 0.80, Def, true),
                5 => anchor(0.50, -0.80, Mid, true),
                6 => anchor(0.46, -0.22, Mid, false),
                7 => anchor(0.46, 0.22, Mid, false),
                8 => anchor(0.50, 0.80, Mid, true),
                9 => anchor(0.78, -0.26, Fwd, false),
                _ => anchor(0.78, 0.26, Fwd, false),
            },
            2 => match slot {
                // 4-2-3-1
                1 => anchor(0.22, -0.80, Def, true),
                2 => anchor(0.18, -0.28, Def, false),
                3 => anchor(0.18, 0.28, Def, false),
                4 => anchor(0.22, 0.80, Def, true),
                5 => anchor(0.38, -0.20, Mid, false),
                6 => anchor(0.38, 0.20, Mid, false),
                7 => anchor(0.62, -0.78, Mid, true),
                8 => anchor(0.64, 0.0, Mid, false),
                9 => anchor(0.62, 0.78, Mid, true),
                _ => anchor(0.82, 0.0, Fwd, false),
            },
            _ => match slot {
                // 4-3-3 (default)
                1 => anchor(0.22, -0.82, Def, true),
                2 => anchor(0.18, -0.28, Def, false),
                3 => anchor(0.18, 0.28, Def, false),
                4 => anchor(0.22, 0.82, Def, true),
                5 => anchor(0.40, 0.0, Mid, false),
                6 => anchor(0.52, -0.34, Mid, false),
                7 => anchor(0.52, 0.34, Mid, false),
                8 => anchor(0.76, -0.82, Fwd, true),
                9 => anchor(0.82, 0.0, Fwd, false),
                _ => anchor(0.76, 0.82, Fwd, true),
            },
        },
        // Any other size: even spread — lower third defend, middle midfield, top forward.
        _ => {
            let n = (size.max(2) - 1) as f32;
            let frac = slot as f32 / n;
            let kind = if frac < 0.4 {
                Def
            } else if frac < 0.72 {
                Mid
            } else {
                Fwd
            };
            anchor(0.18 + frac * 0.60, if slot % 2 == 0 { 0.6 } else { -0.6 }, kind, frac > 0.5)
        }
    }
}

/// The role's target spot given the live ball + possession + game-state strategy. The whole block
/// slides up/down the pitch with the ball (forwards most, defenders least) and shifts toward the
/// ball's side, so the team keeps a real shape that breathes instead of all swarming the ball.
fn home_pos(
    pitch: Pitch,
    a: &RoleAnchor,
    team: u8,
    ball: &Ball,
    we_have_ball: bool,
    strategy: i8,
    team_size: u8,
) -> (f32, f32) {
    let attack_x = attack_goal_x(pitch, team);
    let own_x = -attack_x;
    let sgn = attack_x.signum();
    // Ball progress in our attacking direction: -1 (deep in our half) .. +1 (deep in theirs).
    let ballprog = clampf((ball.x * sgn) / pitch.half_x, -1.0, 1.0);
    // Bigger teams commit more aggressively forward (a packed 11v11 defence needs breaking down);
    // 5-a-side keeps its original, proven balance.
    let aggr = ((team_size as f32 - 5.0) / 6.0).clamp(0.0, 1.0);
    let base_mob = match a.kind {
        RoleKind::Gk => 0.0,
        RoleKind::Def => 0.16,
        RoleKind::Mid => 0.26,
        RoleKind::Fwd => 0.34,
    };
    let mobility = base_mob * (1.0 + aggr * 0.3);
    let poss = if we_have_ball { 0.06 + aggr * 0.06 } else { -0.03 };
    let strat = (strategy as f32) * 0.06 * (0.6 + mobility * 2.0);
    let depth = clampf(a.depth + ballprog * mobility + poss + strat, 0.03, 0.94);
    let tx = own_x + (attack_x - own_x) * depth;
    let base_z = a.width * (pitch.half_z - 6.0);
    // Only a gentle lean toward the ball's side — keep formation width so BOTH flanks stay manned
    // (the far winger holds the touchline to offer a switch) rather than the whole team collapsing
    // onto the ball and leaving half the pitch empty.
    let ballside = if a.wide { 0.06 } else { 0.20 };
    let tz = clampf(base_z + ball.z * ballside, -pitch.half_z + 4.0, pitch.half_z - 4.0);
    (tx, tz)
}

/// Game-state strategy: +1 chase (push up), -1 protect a lead (sit deep), 0 balanced. Only kicks
/// in late so we don't throw everyone forward in the opening minute.
fn strategy_for(team: u8, game: &Game) -> i8 {
    let (mine, theirs) = if team == 0 {
        (game.score0, game.score1)
    } else {
        (game.score1, game.score0)
    };
    let diff = mine as i32 - theirs as i32;
    let late = game.overtime || (game.half >= 2 && game.clock_ms > HALF_MS * 6 / 10);
    if diff < 0 && late {
        1
    } else if diff > 0 && late {
        -1
    } else {
        0
    }
}

/// Validate before mutation; the caller supplies the team from its authenticated player row.
/// No team argument crosses the public reducer boundary.
fn select_formation(phase: u8, size: u8, team: u8, formation: u8, choices: &mut [u8; 2]) -> Result<bool, String> {
    if phase != PHASE_LOBBY { return Err("Choose a formation in the lobby".into()); }
    if team > 1 { return Err("Join a team first".into()); }
    if !matches!(size, 5 | 7 | 11) || formation >= n_formations(size) {
        return Err("Unknown formation for this format".into());
    }
    let choice = &mut choices[team as usize];
    let changed = *choice != formation;
    *choice = formation;
    Ok(changed)
}

#[derive(Clone, Copy, Debug)]
struct BotPassTarget {
    id: u64,
    x: f32,
    z: f32,
    openness: f32,
    ahead: f32,
}

#[derive(Clone, Copy, Debug)]
struct ThroughBallTarget {
    id: u64,
    x: f32,
    z: f32,
    openness: f32,
    ahead: f32,
    line_margin: f32,
}

#[derive(Clone, Copy, Debug)]
struct CrossPlan {
    near_id: u64,
    far_id: u64,
    near_x: f32,
    near_z: f32,
    far_x: f32,
    far_z: f32,
    target_x: f32,
    target_z: f32,
}

fn nearest_opponent_distance(pitch: Pitch, team: u8, x: f32, z: f32, players: &[Player], now: i64) -> f32 {
    players.iter()
        .filter(|q| q.team != team && available(q, now))
        .map(|q| dist(x, z, q.x, q.z))
        .min_by(|a, b| a.total_cmp(b))
        .unwrap_or(pitch.half_x * 2.0)
}

fn clearance_target(pitch: Pitch,
    owner: &Player, players: &[Player], now: i64, origin: (f32, f32, f32), loft: f32, maximum: f32,
) -> (f32, f32) {
    let forward = attack_goal_x(pitch, owner.team).signum();
    let flight = (loft + (loft * loft + 2.0 * GRAVITY * origin.2.max(0.0)).sqrt()) / GRAVITY;
    let minimum_pace = if loft > 6.0 { BASE_SPEED * 1.5 } else { BASE_SPEED };
    players.iter()
        .filter(|p| p.id != owner.id && p.team == owner.team && p.slot != 0 && !p.chat
            && available(p, now) && (p.x - owner.x) * forward >= 12.0
            && dist(owner.x, owner.z, p.x, p.z) <= 55.0
            && p.x.abs() <= pitch.half_x - 6.0 && p.z.abs() <= pitch.half_z - 6.0)
        .filter_map(|p| {
            let space = nearest_opponent_distance(pitch, owner.team, p.x, p.z, players, now);
            if space < 6.0 { return None; }
            let (vx, vz) = clearance_velocity(pitch, origin.0, origin.1, origin.2, loft, (p.x, p.z), maximum);
            let speed = vlen(vx, vz);
            // A safe trajectory is not a useful outlet if the ball hangs beside the presser
            // or lands far short of its receiver. Reject that outlet and use forward space.
            if speed < minimum_pace || speed * flight < dist(origin.0, origin.1, p.x, p.z) * 0.9 {
                return None;
            }
            let score = space.min(20.0) * 1.5 + (p.x - owner.x) * forward * 0.4
                - dist(owner.x, owner.z, p.x, p.z) * 0.15;
            Some((score, p))
        })
        .max_by(|(a, p), (b, q)| a.total_cmp(b).then_with(|| q.id.cmp(&p.id)))
        .map(|(_, p)| (p.x, p.z))
        .unwrap_or_else(|| (
            clampf(owner.x + forward * 42.0, -pitch.half_x + 6.0, pitch.half_x - 6.0),
            clampf(owner.z * 0.6, -pitch.half_z * 0.6, pitch.half_z * 0.6),
        ))
}

fn clearance_velocity(pitch: Pitch,
    x: f32, z: f32, height: f32, loft: f32, target: (f32, f32), maximum: f32,
) -> (f32, f32) {
    let (dx, dz) = vnorm(target.0 - x, target.1 - z);
    let impact_speed = (loft * loft + 2.0 * GRAVITY * height.max(0.0)).sqrt();
    let first_flight = (loft + impact_speed) / GRAVITY;
    // Upper bound: ignore airborne drag, include all bounces, then the entire ground roll.
    // The 0.2s allowance covers the capped discrete step at ground/air transitions.
    let travel_per_speed = first_flight
        + 2.0 * impact_speed * BALL_BOUNCE / (GRAVITY * (1.0 - BALL_BOUNCE))
        + 1.0 / BALL_FRICTION + 0.2;
    let safe_x = pitch.half_x - BALL_RADIUS - 2.0;
    let safe_z = pitch.half_z - BALL_RADIUS - 2.0;
    let mut runout = f32::MAX;
    if dx.abs() > 0.0001 { runout = runout.min((dx.signum() * safe_x - x) / dx); }
    if dz.abs() > 0.0001 { runout = runout.min((dz.signum() * safe_z - z) / dz); }
    let speed = (dist(x, z, target.0, target.1) / first_flight.max(0.15))
        .min(maximum).min(runout.max(0.0) / travel_per_speed);
    (dx * speed, dz * speed)
}

/// Pick a midfielder/forward whose current forward run is reaching the last outfield defender.
/// The destination is beyond that line rather than at the receiver's feet.
fn through_ball_target(pitch: Pitch,
    owner: &Player,
    players: &[Player],
    now: i64,
    formation: u8,
) -> Option<ThroughBallTarget> {
    let sgn = attack_goal_x(pitch, owner.team).signum();
    let team_size = pitch.team_size;
    let defender_line = players.iter()
        .filter(|q| q.team != owner.team && q.slot != 0 && available(q, now))
        .map(|q| q.x)
        .max_by(|a, b| (a * sgn).total_cmp(&(b * sgn)))?;
    players.iter()
        .filter(|t| {
            if t.id == owner.id || t.team != owner.team || t.slot == 0 || t.chat || !available(t, now) {
                return false;
            }
            let role = role_anchor(team_size, formation, t.slot);
            let distance = dist(owner.x, owner.z, t.x, t.z);
            let forward_motion = t.vx * sgn > BASE_SPEED * 0.18 || t.in_x * sgn > 0.35;
            role.kind != RoleKind::Def && forward_motion && (7.0..=60.0).contains(&distance)
                && (t.x - owner.x) * sgn >= 4.0
        })
        .filter_map(|t| {
            let run_x = t.x + t.vx * THROUGH_LEAD_TIME + sgn * THROUGH_LEAD_AHEAD;
            let target_x = if (run_x - defender_line) * sgn < 3.0 {
                defender_line + sgn * 3.0
            } else {
                run_x
            };
            let x = clampf(target_x, -pitch.half_x + 5.0, pitch.half_x - 5.0);
            let z = clampf(t.z + t.vz * THROUGH_LEAD_TIME, -pitch.half_z + 5.0, pitch.half_z - 5.0);
            let line_margin = (t.x + t.vx * THROUGH_LEAD_TIME - defender_line) * sgn;
            let openness = nearest_opponent_distance(pitch, owner.team, x, z, players, now);
            let ahead = (t.x - owner.x) * sgn;
            // A run may still be just behind the line when the pass starts, but it must be close
            // enough to beat it during the lead window and have a usable landing lane.
            if line_margin < -3.0 || openness < 4.0
                || lane_clearance(owner.team, (owner.x, owner.z), (x, z), players, now) < PASS_LANE_CLEAR * 0.9
            { return None; }
            let score = line_margin * 2.4 + openness * 1.5 + ahead * 0.45
                + speed_trait(t.speed_mul) * 5.0;
            Some((score, ThroughBallTarget { id: t.id, x, z, openness, ahead, line_margin }))
        })
        .max_by(|(ascore, a), (bscore, b)| ascore.total_cmp(bscore).then_with(|| b.id.cmp(&a.id)))
        .map(|(_, target)| target)
}

fn should_attempt_through(pass_bias: f32, _pressure: f32, target: &ThroughBallTarget) -> bool {
    let bias = clampf(pass_bias, 0.0, 1.0);
    bias >= 0.50 && target.ahead >= 7.0 && target.openness >= 5.0
        && target.line_margin + bias * 5.0 >= 0.0
}

/// Choose two distinct effective-AI attackers and send them to opposite posts. The service target
/// is whichever post combines the safer lane with the runner most likely to arrive in time.
fn cross_plan(pitch: Pitch, crosser: &Player, players: &[Player], now: i64, formation: u8, crowd_active: bool) -> Option<CrossPlan> {
    if crosser.slot == 0 || !available(crosser, now) || !autonomous_tactics(crosser, now, crowd_active) {
        return None;
    }
    let sgn = attack_goal_x(pitch, crosser.team).signum();
    let gx = attack_goal_x(pitch, crosser.team);
    if crosser.z.abs() < CROSS_WIDE_Z * pitch.half_z / 50.0 || (gx - crosser.x).abs() > pitch.half_x * 0.58 {
        return None;
    }
    let team_size = pitch.team_size;
    let post_z = GOAL_HALF_Z - 2.0;
    let side = if crosser.z >= 0.0 { 1.0 } else { -1.0 };
    let near = (gx - sgn * CROSS_BOX_DEPTH, side * post_z);
    let far = (gx - sgn * CROSS_BOX_DEPTH, -side * post_z);
    let candidates: Vec<&Player> = players.iter().filter(|p| {
        p.id != crosser.id && p.team == crosser.team && p.slot != 0 && !p.chat
            && available(p, now) && effective_ai(p, now)
    }).collect();
    let rank = |p: &&Player, target: (f32, f32)| {
        let role_bonus=match role_anchor(team_size,formation,p.slot).kind {
            RoleKind::Fwd=>8.0,RoleKind::Mid=>4.0,_=>0.0,
        };
        -dist(p.x, p.z, target.0, target.1)
            + nearest_opponent_distance(pitch, crosser.team, target.0, target.1, players, now) * 0.45
            + speed_trait(p.speed_mul) * 5.0+role_bonus
    };
    let near_runner = candidates.iter().copied()
        .max_by(|a,b|rank(a,near).total_cmp(&rank(b,near)).then_with(||b.id.cmp(&a.id)))?;
    let far_runner = candidates.iter().copied().filter(|p|p.id!=near_runner.id)
        .max_by(|a,b|rank(a,far).total_cmp(&rank(b,far)).then_with(||b.id.cmp(&a.id)))?;
    let near_distance=dist(crosser.x,crosser.z,near.0,near.1);
    let far_distance=dist(crosser.x,crosser.z,far.0,far.1);
    if near_distance>54.0 && far_distance>54.0 {return None}
    let near_service = rank(&near_runner, near)-near_distance*0.30;
    let far_service = rank(&far_runner, far)-far_distance*0.30;
    let target = if far_distance<=54.0 && (near_distance>54.0 || far_service > near_service + 1.0) {
        far
    } else { near };
    Some(CrossPlan {near_id:near_runner.id,far_id:far_runner.id,
        near_x:near.0,near_z:near.1,far_x:far.0,far_z:far.1,target_x:target.0,target_z:target.1})
}

fn cross_run_input(p:&Player,routine:&MatchCrossRoutineV1,now:i64)->Option<(f32,f32,bool)> {
    if now >= routine.expires_ms || p.team != routine.team || !available(p,now) || !effective_ai(p,now) {
        return None;
    }
    if routine.kind==1 && p.id==routine.crosser_id {return Some((0.0,0.0,false))}
    let target=if p.id==routine.near_id {(routine.near_x,routine.near_z)}
        else if p.id==routine.far_id {(routine.far_x,routine.far_z)} else {return None};
    let delta=(target.0-p.x,target.1-p.z);
    if vlen(delta.0,delta.1)<1.2 {return Some((0.0,0.0,false))}
    let dir=vnorm(delta.0,delta.1);Some((dir.0,dir.1,true))
}

fn cross_velocity(from:(f32,f32),to:(f32,f32))->(f32,f32) {
    let delta=(to.0-from.0,to.1-from.1);let dir=vnorm(delta.0,delta.1);
    // The ball descends through header height after roughly 0.82 seconds. Account for light air
    // drag, then clamp to ordinary shot pace so a cross remains contestable.
    let power=clampf(vlen(delta.0,delta.1)/0.78,PASS_POWER*0.85,KICK_POWER);
    (dir.0*power,dir.1*power)
}

fn cross_finish_kind(height:f32)->Option<u8> {
    if height<=CONTROL_HEIGHT {Some(0)}
    else if (HEAD_MIN..=HEAD_MAX).contains(&height) {Some(1)} else {None}
}

/// A short, safe wall-pass option. Both participants must currently be AI-controlled because the
/// second leg is automatic; active humans retain complete control over their own next action.
fn one_two_target(pitch: Pitch, owner: &Player, players: &[Player], now: i64) -> Option<BotPassTarget> {
    let sgn = attack_goal_x(pitch, owner.team).signum();
    if owner.slot == 0 || !effective_ai(owner, now) { return None; }
    players.iter()
        .filter(|t| t.id != owner.id && t.team == owner.team && t.slot != 0 && !t.chat
            && available(t, now) && effective_ai(t, now))
        .filter_map(|t| {
            let td = dist(owner.x, owner.z, t.x, t.z);
            let ahead = (t.x - owner.x) * sgn;
            if !(6.0..=28.0).contains(&td) || !(-2.0..=18.0).contains(&ahead) { return None; }
            let openness = nearest_opponent_distance(pitch, owner.team, t.x, t.z, players, now);
            let return_x = clampf(owner.x + sgn * 15.0, -pitch.half_x + 5.0, pitch.half_x - 5.0);
            let return_open = nearest_opponent_distance(pitch, owner.team, return_x, owner.z, players, now);
            if openness < 6.0 || return_open < 5.0
                || lane_clearance(owner.team, (owner.x, owner.z), (t.x, t.z), players, now) < PASS_LANE_CLEAR
            { return None; }
            let score = openness * 1.4 + return_open * 1.8 + ahead * 0.25 - td * 0.12;
            Some((score, BotPassTarget {
                id: t.id,
                x: clampf(t.x + t.vx * 0.25, -pitch.half_x + 4.0, pitch.half_x - 4.0),
                z: clampf(t.z + t.vz * 0.25, -pitch.half_z + 4.0, pitch.half_z - 4.0),
                openness,
                ahead,
            }))
        })
        .max_by(|(ascore, a), (bscore, b)| ascore.total_cmp(bscore).then_with(|| b.id.cmp(&a.id)))
        .map(|(_, target)| target)
}

fn combination_input(p: &Player, ball: &Ball, combo: &MatchCombinationV1, now: i64) -> Option<(f32, f32, bool)> {
    if now >= combo.expires_ms || p.team != combo.team || !available(p, now) || !effective_ai(p, now) {
        return None;
    }
    let destination = if ball.owner.is_none() {
        if p.id == combo.receiver_id {
            Some((combo.target_x, combo.target_z))
        } else if combo.kind == 1 && p.id == combo.passer_id {
            Some((combo.return_x, combo.return_z))
        } else {
            None
        }
    } else if combo.kind == 1 && ball.owner == Some(combo.receiver_id) && p.id == combo.passer_id {
        Some((combo.return_x, combo.return_z))
    } else {
        None
    }?;
    let (dx, dz) = (destination.0 - p.x, destination.1 - p.z);
    if vlen(dx, dz) < 1.5 { return Some((0.0, 0.0, false)); }
    let (nx, nz) = vnorm(dx, dz);
    Some((nx, nz, true))
}

fn pass_target(pitch: Pitch, owner: &Player, players: &[Player], now: i64) -> Option<BotPassTarget> {
    let sgn = attack_goal_x(pitch, owner.team).signum();
    let bias = clampf(owner.pass_bias, 0.0, 1.0);
    players.iter()
        .filter(|t| {
            t.id != owner.id && t.team == owner.team && !t.chat && available(t, now)
                && (6.0..=64.0).contains(&dist(owner.x, owner.z, t.x, t.z))
        })
        .map(|t| {
            let openness = nearest_opponent_distance(pitch, owner.team, t.x, t.z, players, now);
            let ahead = (t.x - owner.x) * sgn;
            let td = dist(owner.x, owner.z, t.x, t.z);
            let x = clampf(t.x + t.vx * PASS_LEAD_TIME + sgn * PASS_LEAD_AHEAD * 0.4,
                -pitch.half_x + 4.0, pitch.half_x - 4.0);
            let z = clampf(t.z + t.vz * PASS_LEAD_TIME, -pitch.half_z + 4.0, pitch.half_z - 4.0);
            let lane = lane_clearance(owner.team, (owner.x, owner.z), (x, z), players, now);
            let score = ahead * (0.35 + bias * 0.75) + openness * (1.1 + bias * 0.9) - td * 0.15
                + lane.min(9.0) * 1.2;
            (lane, score, BotPassTarget { id: t.id, x, z, openness, ahead })
        })
        // A pass through a defender is a gift. Keep the ball and look again next step.
        .filter(|(lane, _, _)| *lane >= PASS_LANE_CLEAR)
        .map(|(_, score, target)| (score, target))
        .max_by(|(ascore, a), (bscore, b)| ascore.total_cmp(bscore).then_with(|| b.id.cmp(&a.id)))
        .map(|(_, target)| target)
}

fn keeper_distribution_target(pitch: Pitch,
    keeper: &Player,
    players: &[Player],
    now: i64,
    formation: u8,
) -> Option<BotPassTarget> {
    let team_size = pitch.team_size;
    let sgn = attack_goal_x(pitch, keeper.team).signum();
    let candidates = players.iter().filter(|t| {
        t.id != keeper.id && t.team == keeper.team && !t.chat && available(t, now)
            && (6.0..=78.0).contains(&dist(keeper.x, keeper.z, t.x, t.z))
    });
    let build = |t: &Player| {
        let openness = nearest_opponent_distance(pitch, keeper.team, t.x, t.z, players, now);
        let ahead = (t.x - keeper.x) * sgn;
        let td = dist(keeper.x, keeper.z, t.x, t.z);
        let lane = lane_clearance(keeper.team, (keeper.x, keeper.z), (t.x, t.z), players, now);
        let score = openness * 2.0 + ahead * 0.20 - (td - 28.0).abs() * 0.12 + clampf(lane, -4.0, 8.0) * 2.0;
        let x = clampf(t.x + t.vx * PASS_LEAD_TIME + sgn * PASS_LEAD_AHEAD,
            -pitch.half_x + 4.0, pitch.half_x - 4.0);
        let z = clampf(t.z + t.vz * PASS_LEAD_TIME, -pitch.half_z + 4.0, pitch.half_z - 4.0);
        (score, BotPassTarget { id: t.id, x, z, openness, ahead })
    };
    let mut safe: Vec<_> = candidates
        .filter(|t| nearest_opponent_distance(pitch, keeper.team, t.x, t.z, players, now) >= DISTRIBUTION_SAFE_SPACE)
        .collect();
    let has_fullback = safe.iter().any(|t| {
        let role = role_anchor(team_size, formation, t.slot);
        role.kind == RoleKind::Def && (team_size < 11 || role.wide)
    });
    if has_fullback {
        safe.retain(|t| {
            let role = role_anchor(team_size, formation, t.slot);
            role.kind == RoleKind::Def && (team_size < 11 || role.wide)
        });
    }
    safe.into_iter().map(build)
        .max_by(|(ascore, a), (bscore, b)| ascore.total_cmp(bscore).then_with(|| b.id.cmp(&a.id)))
        .map(|(_, target)| target)
}

enum DefensiveMarkAssignment {
    Target(BotPassTarget),
    Surplus,
    NotApplicable,
}

/// Assign each effective-AI defender to at most one opponent in its own defensive third. Threats
/// are allocated goal-side first, then to the nearest still-free defender, producing the same
/// one-to-one allocation regardless of which defender asks for its movement input first. An
/// eligible defender with no remaining distinct threat is reported as surplus so it cannot fall
/// through to the ordinary press and duplicate the assigned carrier's chase.
fn defensive_mark_assignment(pitch: Pitch,
    marker: &Player,
    players: &[Player],
    now: i64,
    formation: u8,
) -> DefensiveMarkAssignment {
    let team_size = pitch.team_size;
    if role_anchor(team_size, formation, marker.slot).kind != RoleKind::Def {
        return DefensiveMarkAssignment::NotApplicable;
    }
    let attack_sgn = attack_goal_x(pitch, marker.team).signum();
    let own_x = -attack_goal_x(pitch, marker.team);
    let mut threats: Vec<&Player> = players.iter()
        .filter(|q| q.team != marker.team && available(q, now) && q.x * attack_sgn < -pitch.half_x / 3.0)
        .collect();
    if threats.is_empty() { return DefensiveMarkAssignment::NotApplicable; }
    threats.sort_by(|a, b| {
        dist(a.x, a.z, own_x, 0.0).total_cmp(&dist(b.x, b.z, own_x, 0.0)).then_with(|| a.id.cmp(&b.id))
    });
    let markers: Vec<&Player> = players.iter()
        .filter(|q| q.team == marker.team && q.slot != 0 && !q.chat && available(q, now)
            && effective_ai(q, now) && role_anchor(team_size, formation, q.slot).kind == RoleKind::Def)
        .collect();
    let mut used: Vec<u64> = Vec::new();
    for threat in threats {
        let Some(chosen) = markers.iter()
            .filter(|q| !used.contains(&q.id))
            .min_by(|a, b| {
                dist(a.x, a.z, threat.x, threat.z).total_cmp(&dist(b.x, b.z, threat.x, threat.z))
                    .then_with(|| a.id.cmp(&b.id))
            })
            .copied()
        else { break };
        used.push(chosen.id);
        if chosen.id == marker.id {
            let (gx, gz) = vnorm(own_x - threat.x, -threat.z);
            return DefensiveMarkAssignment::Target(BotPassTarget {
                id: threat.id,
                x: clampf(threat.x + gx * MARK_GOAL_SIDE_DIST, -pitch.half_x + 3.0, pitch.half_x - 3.0),
                z: clampf(threat.z + gz * MARK_GOAL_SIDE_DIST, -pitch.half_z + 3.0, pitch.half_z - 3.0),
                openness: 0.0,
                ahead: 0.0,
            });
        }
    }
    if markers.iter().any(|q| q.id == marker.id) {
        DefensiveMarkAssignment::Surplus
    } else {
        DefensiveMarkAssignment::NotApplicable
    }
}

#[cfg(test)]
fn defensive_mark_target(pitch: Pitch,
    marker: &Player,
    players: &[Player],
    now: i64,
    formation: u8,
) -> Option<BotPassTarget> {
    match defensive_mark_assignment(pitch, marker, players, now, formation) {
        DefensiveMarkAssignment::Target(target) => Some(target),
        DefensiveMarkAssignment::Surplus | DefensiveMarkAssignment::NotApplicable => None,
    }
}

/// Team-aware bot movement: the carrier dribbles to space, teammates hold their positional roles
/// in the team's formation, and only the nearest one or two chase the ball. Passing itself
/// (a carrier laying it off under pressure) is handled in the tick.
fn bot_input(pitch: Pitch,
    p: &Player,
    ball: &Ball,
    players: &[Player],
    now: i64,
    formation: u8,
    strategy: i8,
) -> (f32, f32, bool) {
    let attack_x = attack_goal_x(pitch, p.team);
    let own_x = -attack_x;
    let is_keeper = p.slot == 0;
    let team_size = pitch.team_size;
    let role = role_anchor(team_size, formation, p.slot);

    let owner_team = ball.owner.and_then(|id| players.iter().find(|q| q.id == id)).map(|q| q.team);
    let we_have_ball = side_in_possession(ball, players, now) == Some(p.team);
    let i_have_ball = ball.owner == Some(p.id);

    // Rank among teammates by who gets to the ball first (0 = first). A moving loose ball is met
    // where it is going, so receivers come to a pass and nobody trails in its wake.
    let loose = ball.owner.is_none();
    let reach = |q: &Player| if loose { meet_ball(q, ball).2 * BASE_SPEED } else { dist(q.x, q.z, ball.x, ball.z) };
    let my_d = reach(p);
    let mut rank = 0u8;
    for q in players {
        if q.team == p.team && q.id != p.id && !q.red && now >= q.downed_until_ms {
            let qd = reach(q);
            if qd < my_d - 0.01 || ((qd - my_d).abs() <= 0.01 && q.id < p.id) {
                rank += 1;
            }
        }
    }

    // Nearest opponent distance to an arbitrary point (openness probe).
    let opp_near = |x: f32, z: f32| -> f32 {
        let mut best = f32::MAX;
        for q in players {
            if q.team != p.team && !q.red {
                let d = dist(x, z, q.x, q.z);
                if d < best {
                    best = d;
                }
            }
        }
        best
    };
    let go = |tx: f32, tz: f32, sprint: bool| -> (f32, f32, bool) {
        let (dx, dz) = (tx - p.x, tz - p.z);
        // Arrived → stand still. Without this, a player sitting on its target keeps getting a
        // full-speed normalized vector toward a ~0-distance point, and any tiny jitter (ball
        // moving, separation push) flips it every tick → "running in place / spinning".
        if vlen(dx, dz) < 2.5 {
            return (0.0, 0.0, false);
        }
        let (nx, nz) = vnorm(dx, dz);
        (nx, nz, sprint)
    };
    // Closing on the ball itself needs the last couple of steps that `go` deliberately skips.
    let go_close = |tx: f32, tz: f32| -> (f32, f32, bool) {
        let (dx, dz) = (tx - p.x, tz - p.z);
        let gap = vlen(dx, dz);
        if gap < 0.8 { return (0.0, 0.0, false); }
        (dx / gap, dz / gap, gap > 5.0)
    };
    let lz = |a: f32| clampf(a, -pitch.half_z + 4.0, pitch.half_z - 4.0);
    // Keep a cushion from the nearest teammates (anti-clump).
    let spread = || -> (f32, f32) {
        let (mut sx, mut sz) = (0.0f32, 0.0f32);
        for q in players {
            if q.team == p.team && q.id != p.id && !q.red {
                let (dx, dz) = (p.x - q.x, p.z - q.z);
                let d = vlen(dx, dz);
                if d > 0.01 && d < SEP_DIST {
                    let w = (SEP_DIST - d) / SEP_DIST;
                    sx += dx / d * w;
                    sz += dz / d * w;
                }
            }
        }
        (sx, sz)
    };
    let go_sep = |tx: f32, tz: f32, sprint: bool| -> (f32, f32, bool) {
        let (sx, sz) = spread();
        go(tx + sx * SEP_PUSH, tz + sz * SEP_PUSH, sprint)
    };

    if i_have_ball {
        // Carry toward goal, drifting to the CLEARLY more open lane; on a wash, ease back toward
        // the middle of the pitch rather than always picking the same side (which leaned every
        // carrier — and thus the whole team — to one flank). Defenders only carry to ~halfway.
        let open_up = opp_near(p.x, lz(p.z + 14.0));
        let open_dn = opp_near(p.x, lz(p.z - 14.0));
        let lane = if (open_up - open_dn).abs() < 3.0 {
            0.0
        } else if open_up > open_dn {
            9.0
        } else {
            -9.0
        };
        // Always pull back toward the centre (×0.7) plus a small open-lane nudge, so a carrier out
        // wide brings play back infield instead of hugging the touchline and pinning the team there.
        let tz = lz(p.z * 0.7 + lane);
        let drive_x = if role.kind == RoleKind::Def { (own_x + attack_x) * 0.5 } else { attack_x };
        let (ux, uz) = vnorm(drive_x - p.x, tz - p.z);
        // Go round a defender instead of into them: someone in the way is passed on the open side,
        // more sharply the nearer they are, and someone alongside is simply eased away from.
        let (mut ax, mut az) = (0.0f32, 0.0f32);
        for q in players.iter().filter(|q| q.team != p.team && available(q, now)) {
            let (dx, dz) = (q.x - p.x, q.z - p.z);
            let d = vlen(dx, dz).max(0.5);
            if d >= 10.0 { continue; }
            let w = (10.0 - d) / 10.0 * 20.0;
            let across = ux * dz - uz * dx;
            if dx * ux + dz * uz > 0.0 {
                let side = if across.abs() > 0.4 { -across.signum() } else if p.z * ux >= 0.0 { -1.0 } else { 1.0 };
                ax -= uz * side * w;
                az += ux * side * w;
            } else {
                ax -= dx / d * w * 0.4;
                az -= dz / d * w * 0.4;
            }
        }
        return go(clampf(p.x + ux * 14.0 + ax, -pitch.half_x + 3.0, pitch.half_x - 3.0),
            lz(p.z + uz * 14.0 + az), opp_near(p.x, p.z) > 12.0);
    }

    if is_keeper {
        if dist(ball.x, ball.z, own_x, 0.0) < 16.0 && rank == 0 {
            return go(ball.x, ball.z, true); // rush out to smother a close ball
        }
        // Hold a fairly central line and shuffle WITH the ball, but stay reined toward the middle
        // (only ~65% of the way to the ball's edge) so the keeper covers the centre and has a real
        // gap to DIVE across for shots struck into the corners — instead of pre-camping the post.
        let line_x = own_x * 0.965;
        return go(line_x, keeper_station(ball, line_x, now), true);
    }

    if !we_have_ball {
        match defensive_mark_assignment(pitch, p, players, now, formation) {
            DefensiveMarkAssignment::Target(mark) => {
                // The defender allocated to the carrier closes it; the other assigned defenders
                // hold their distinct goal-side positions.
                if ball.owner == Some(mark.id) {
                    return go(ball.x, ball.z, true);
                }
                return go_sep(mark.x, mark.z, p.aggression >= 0.72);
            }
            DefensiveMarkAssignment::Surplus => {
                // A surplus defender holds shape only when the carrier is itself one of the
                // defensive-third threats. Loose balls and out-of-third carriers retain the
                // ordinary pressure path below.
                let carrier_is_assigned_threat = ball.owner.and_then(|id| {
                    players.iter().find(|q| q.id == id && q.team != p.team && available(q, now))
                }).is_some_and(|q| q.x * attack_x.signum() < -pitch.half_x / 3.0);
                if carrier_is_assigned_threat {
                    let (hx, hz) = home_pos(pitch, &role, p.team, ball, false, strategy, team_size);
                    return go_sep(hx, hz, false);
                }
            }
            DefensiveMarkAssignment::NotApplicable => {}
        }
    }

    // Pressing personality: the closest player always engages. Aggressive players join from farther
    // away and deeper in the team rank, while conservative players preserve the tactical shape.
    let d_ball = dist(p.x, p.z, ball.x, ball.z);
    // It takes the other side a beat to read a pass.
    let reading = !we_have_ball && now - ball.last_touch_ms < REACTION_MS;
    if loose && rank == 0 && !reading {
        let (x, z, _) = meet_ball(p, ball);
        return go_close(x, z);
    }
    if owner_team.is_some_and(|team| team != p.team) && should_press(rank, d_ball, p.aggression) {
        let (gx, gz) = vnorm(own_x - ball.x, -ball.z);
        if rank == 0 {
            // Get goal-side, then stay on your feet an arm's length off and wait for a mistake.
            // Only in front of their own goal do they go in regardless.
            let gap = if (ball.x - own_x).abs() < 16.0 { 1.4 } else { 3.3 };
            return go_close(ball.x + gx * gap, ball.z + gz * gap);
        }
        // Everyone else covers the space behind the first defender rather than joining the scrum.
        let behind = 8.0 + rank as f32 * 4.0;
        let side = if p.z >= ball.z { 5.0 } else { -5.0 };
        return go_sep(ball.x + gx * behind, lz(ball.z + gz * behind + side), true);
    }

    let (hx, hz) = home_pos(pitch, &role, p.team, ball, we_have_ball, strategy, team_size);

    // In possession off the ball, midfielders & forwards LOOK FOR OPENINGS — each picks the most
    // open spot among a few options around its role (nudged toward goal / into the channels)
    // instead of standing on one fixed anchor. That spreads runs across the pitch and gives the
    // carrier passing options. Defenders stay disciplined and hold the line.
    if we_have_ball && role.kind != RoleKind::Def {
        let fwd = attack_x.signum();
        let cands = off_ball_candidates(pitch,hx,hz,fwd,p.speed_mul);
        let mut best = (hx, hz);
        let mut best_open = opp_near(hx, hz) + 2.5
            + lane_clearance(p.team, (ball.x, ball.z), (hx, hz), players, now).min(8.0); // small bias to stay home unless clearly better
        for (cx, cz) in cands {
            // Space is only useful if the ball can get there: show for the pass, don't hide behind a marker.
            let o = opp_near(cx, cz)
                + lane_clearance(p.team, (ball.x, ball.z), (cx, cz), players, now).min(8.0);
            if o > best_open {
                best_open = o;
                best = (cx, cz);
            }
        }
        let sprint_at = 16.0 - speed_trait(p.speed_mul) * 6.0;
        let sprint = role.kind == RoleKind::Fwd && dist(p.x, p.z, best.0, best.1) > sprint_at;
        return go_sep(best.0, best.1, sprint);
    }

    go_sep(hx, hz, false)
}

fn reset_kickoff(ctx: &ReducerContext, match_id: u64, now: i64) {
    // Defensive internal boundary: refuse before clearing any physical/action state.
    if require_game_geometry(ctx, match_id).is_err() { return; }
    clear_ai_keeper_dives(ctx, match_id);
    clear_combinations(ctx, match_id);
    if let Some(mut ball) = ctx.db.ball().id().find(match_id) {
        ball.x = 0.0;
        ball.z = 0.0;
        ball.vx = 0.0;
        ball.vz = 0.0;
        ball.y = 0.0;
        ball.vy = 0.0;
        ball.owner = None;
        ball.last_touch = None;
        ball.last_touch_ms = now - RETOUCH_MS;
        ball.lock_until_ms = 0;
        ball.super_shot = false;
        ball.kill_spin();
        ball.server_time_ms = now;
        ctx.db.ball().id().update(ball);
    }

    // S2: position by the ACTIVE team size, not the hardcoded 5-a-side const — otherwise
    // at 7/11-a-side every slot >= 4 clamps onto the same touchline (half the team stacked).
    let game = ctx.db.game().id().find(match_id);
    let team_size = game.as_ref().map(|g| g.team_size).unwrap_or(TEAM_SIZE);
    let pitch = game.as_ref().map(pitch_for_game).unwrap_or_else(|| pitch_geometry(TEAM_SIZE, PITCH_VERSION));
    for mut p in players_in(ctx, match_id) {
        if p.red {
            // Sent-off players stay benched off the touchline.
            p.x = if p.team == 0 { -8.0 } else { 8.0 };
            p.z = -(pitch.half_z + 6.0);
            p.vx = 0.0;
            p.vz = 0.0;
            p.server_time_ms = now;
            persist_player(ctx, p);
            continue;
        }
        let formation = game.as_ref().map(|g| if p.team == 0 { g.team0_formation } else { g.team1_formation }).unwrap_or(0);
        let (x, z) = kickoff_pos(pitch, p.team, p.slot, team_size, formation);
        p.x = x;
        p.z = z;
        p.vx = 0.0;
        p.vz = 0.0;
        p.in_x = 0.0;
        p.in_z = 0.0;
        cancel_player_actions(&mut p);
        p.downed_until_ms = 0;
        p.stamina = clampf(p.stamina + 0.3, 0.0, 1.0);
        p.server_time_ms = now;
        persist_player(ctx, p);
    }

    // Kick off to the trailing team (real-soccer "conceding team restarts") — breaks the
    // score snowball where whoever's on top keeps winning the restart. Tied → loose ball.
    if let Some(g) = ctx.db.game().id().find(match_id) {
        let kt: Option<u8> = if g.score0 < g.score1 {
            Some(0)
        } else if g.score1 < g.score0 {
            Some(1)
        } else {
            None
        };
        if let Some(t) = kt {
            if let Some(mut kp) = players_in(ctx, match_id).into_iter().filter(|p| p.team == t && p.slot != 0 && available(p, now))
                .min_by(|a,b| dist(a.x,a.z,0.0,0.0).total_cmp(&dist(b.x,b.z,0.0,0.0))) {
                let sgn = attack_goal_x(pitch, t).signum();
                kp.x = sgn * -2.0; // just on their own side of the centre spot
                kp.z = 0.0;
                kp.facing = if sgn > 0.0 { 0.0 } else { std::f32::consts::PI };
                kp.last_kick_ms = now - KICK_COOLDOWN_MS - 1;
                kp.server_time_ms = now;
                let kid = kp.id;
                persist_player(ctx, kp);
                if let Some(mut b) = ctx.db.ball().id().find(match_id) {
                    b.owner = Some(kid);
                    b.last_touch = Some(kid);
                    // S1: back-date the touch past the retouch window so the awardee stays
                    // eligible next tick and keeps ownership — otherwise owner→None→lock_team
                    // →None and the lock excludes EVERYONE for its full duration (deadlock).
                    b.last_touch_ms = now - RETOUCH_MS;
                    b.lock_until_ms = now + RESTART_LOCK_MS;
                    b.server_time_ms = now;
                    ctx.db.ball().id().update(b);
                }
            }
        }
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    fn human() -> Player { new_player(Some(Identity::ZERO), "Test".into(), 0, 1, 0.0, 0.0, 1_000, 0) }

    #[test]
    fn tactical_foul_chance_tracks_elapsed_time_not_tick_count() {
        for aggression in [0.25, 0.5, 0.9] {
            let expected = 1.0 - ai_foul_probability(aggression, 1.0);
            for ticks in [10, 20, 60, 120] {
                let survival = (1.0 - ai_foul_probability(aggression, 1.0 / ticks as f32)).powi(ticks);
                assert!((survival - expected).abs() < 0.00001, "cadence {ticks}");
            }
            assert_eq!(ai_foul_probability(aggression, 0.0), 0.0);
            assert_eq!(ai_foul_probability(aggression, -1.0), 0.0);
        }
        assert!(ai_foul_probability(0.9, 0.05) > ai_foul_probability(0.25, 0.05));
    }

    #[test]
    fn tactical_fouls_allow_uncarded_shoves_and_rare_severe_fouls() {
        for aggression in [0.25, 0.5, 0.9] {
            let mut no_card = 0;
            let mut yellow = 0;
            let mut red = 0;
            for sample in 0..1000 {
                let mut player = human();
                let power = ai_foul_power(aggression, sample as f32 / 1000.0);
                assert!(card_for_foul(pitch_geometry(5, 0), &mut player, power, false).is_none());
                match card_for_foul(pitch_geometry(5, 0), &mut player, power, true) {
                    None => no_card += 1,
                    Some(EV_YELLOW) => yellow += 1,
                    Some(EV_RED) => red += 1,
                    event => panic!("unexpected card {event:?}"),
                }
            }
            assert!(no_card > 300 && yellow > 100, "ordinary fouls must not imply an automatic card");
            assert!(red < 100, "straight reds must be exceptional even for aggressive animals");
            if aggression > 0.8 { assert!(red > 0, "preserve severe tactical fouls"); }
        }
    }

    #[test]
    fn clearance_outlets_exclude_disabled_covered_and_backward_players() {
        for size in [5, 7, 11] {
            for team in [0, 1] {
                let sign = attack_goal_x(pitch_geometry(5, 0), team).signum();
                let owner = cpu(1, team, 1, -60.0 * sign, 0.0);
                let mut players = vec![owner.clone()];
                for slot in 2..size {
                    let mut p = cpu(slot as u64, team, slot, -30.0 * sign, 0.0);
                    if slot == 2 { p.red = true; } else { p.downed_until_ms = 3000; }
                    players.push(p);
                }
                let outlet = cpu(99, team, 2, -30.0 * sign, 8.0);
                players.push(outlet);
                players.push(cpu(100, team, 0, -20.0 * sign, -18.0));
                players.push(cpu(101, team, 2, -70.0 * sign, 15.0));
                assert_eq!(clearance_target(pitch_geometry(5, 0), &owner, &players, 2000, (owner.x, owner.z, 0.0), LOFT_CLEAR_VY, KICK_POWER), (-30.0 * sign, 8.0));
                players.push(cpu(102, 1 - team, 2, -30.0 * sign, 9.0));
                assert_eq!(clearance_target(pitch_geometry(5, 0), &owner, &players, 2000, (owner.x, owner.z, 0.0), LOFT_CLEAR_VY, KICK_POWER), (-18.0 * sign, 0.0));
            }
        }
    }

    #[test]
    fn pressured_clearances_reject_slow_wide_outlets_and_keep_useful_forward_pace() {
        for team in [0, 1] {
            let sign = attack_goal_x(pitch_geometry(5, 0), team).signum();
            let owner = cpu(1, team, 1, -31.0 * sign, 0.0);
            let wide = cpu(2, team, 2, -19.0 * sign, 44.0);
            let origin = (owner.x, owner.z, 0.0);
            let target = clearance_target(pitch_geometry(5, 0), &owner, &[owner.clone(), wide], 2000, origin, LOFT_CLEAR_VY, KICK_POWER);
            assert_eq!(target, (11.0 * sign, 0.0), "use forward space instead of a slow lateral outlet");
            for depth in (-76..=-31).step_by(3) {
                for width in (-49..=49).step_by(7) {
                    let owner = cpu(1, team, 1, depth as f32 * sign, width as f32);
                    let origin = (owner.x, owner.z, 0.0);
                    for (ahead, lateral) in [(12.0, 0.0), (12.0, 35.0), (25.0, 0.0), (45.0, -25.0)] {
                        let outlet = cpu(2, team, 2, owner.x + ahead * sign, (owner.z + lateral).clamp(-44.0, 44.0));
                        let target = clearance_target(pitch_geometry(5, 0), &owner, &[owner.clone(), outlet], 2000, origin, LOFT_CLEAR_VY, KICK_POWER);
                        let (vx, vz) = clearance_velocity(pitch_geometry(5, 0), owner.x, owner.z, 0.0, LOFT_CLEAR_VY, target, KICK_POWER);
                        assert!(vlen(vx, vz) >= BASE_SPEED * 1.5, "clearance must escape ordinary running pressure");
                        assert!(vx * sign > 0.0, "clear forward");
                        assert!(clearance_stays_in_play(pitch_geometry(5, 0), owner.x, owner.z, 0.0, vx, vz, LOFT_CLEAR_VY, &[0.05]));
                    }
                }
            }
        }
    }

    // Independent integration of the live free-ball update order. No contacts or restarts:
    // the test checks whether an untouched clearance itself forces the next goal kick/throw.
    fn clearance_stays_in_play(pitch: Pitch, x: f32, z: f32, height: f32, vx: f32, vz: f32, loft: f32, steps: &[f32]) -> bool {
        let (mut x, mut z, mut y, mut vx, mut vz, mut vy) = (x, z, height, vx, vz, loft);
        for frame in 0..4000 {
            let dt = steps[frame % steps.len()];
            x += vx * dt;
            z += vz * dt;
            vy -= GRAVITY * dt;
            y += vy * dt;
            if y <= 0.0 {
                y = 0.0;
                if vy < 0.0 { vy = -vy * BALL_BOUNCE; if vy < 2.5 { vy = 0.0; } }
            }
            let decay = if y > 0.3 { 1.0 - AIR_DRAG * dt } else { 1.0 - BALL_FRICTION * dt };
            vx *= decay;
            vz *= decay;
            if x.abs() >= pitch.half_x - BALL_RADIUS || z.abs() >= pitch.half_z - BALL_RADIUS { return false; }
            if y == 0.0 && vlen(vx, vz) < 0.001 { return true; }
        }
        panic!("clearance failed to settle");
    }

    #[test]
    fn unattended_kick_and_header_clearances_stay_in_play_at_varied_cadences() {
        for team in [0, 1] {
            let sign = attack_goal_x(pitch_geometry(5, 0), team).signum();
            for x in [-76.0, -60.0, -31.0, 0.0, 30.0] {
                for z in [-49.0, -35.0, 0.0, 35.0, 49.0] {
                    let owner = cpu(1, team, 1, x * sign, z);
                    for (height, loft, cap) in [(0.0, LOFT_CLEAR_VY, KICK_POWER), (1.4, 6.0, HEADER_POWER), (3.2, 6.0, HEADER_POWER)] {
                        for target in [clearance_target(pitch_geometry(5, 0), &owner, &[], 2000, (owner.x, owner.z, height), loft, cap), ((x + 20.0) * sign, z * 0.6)] {
                            let (vx, vz) = clearance_velocity(pitch_geometry(5, 0), owner.x, z, height, loft, target, cap);
                            assert!(vx * sign > 0.0);
                            assert!(vlen(vx, vz) <= cap + 0.001);
                            for steps in [&[0.016][..], &[0.05], &[0.1], &[0.016, 0.1, 0.04]] {
                                assert!(clearance_stays_in_play(pitch_geometry(5, 0), owner.x, z, height, vx, vz, loft, steps),
                                    "team={team} x={x} z={z} height={height} steps={steps:?}");
                            }
                        }
                    }
                }
            }
        }
        let (dx, dz) = vnorm(80.0 + 31.0, 27.5);
        assert!(!clearance_stays_in_play(pitch_geometry(5, 0), -31.0, 0.0, 0.0, dx * KICK_POWER, dz * KICK_POWER, LOFT_CLEAR_VY, &[0.05]),
            "the retained baseline full-power clearance must reproduce the unattended exit");
    }

    fn empty_chat_quota(now: i64) -> ChatVoteQuota {
        ChatVoteQuota {
            match_id: 7, window_start_ms: now, accepted: 0, principals: Vec::new(),
        }
    }

    #[test]
    fn chat_commands_bound_bytes_before_case_matching() {
        assert_eq!(parse_chat_command("  NoRtH  "), Ok(Some(ChatCommand::Direction(-1, -1))));
        assert_eq!(parse_chat_command("SHOOT"), Ok(Some(ChatCommand::Kick)));
        assert_eq!(parse_chat_command("not a vote"), Ok(None));
        assert_eq!(parse_chat_command(&"x".repeat(CHAT_MAX_PAYLOAD_BYTES + 1)),
            Err("Chat command exceeds 80 bytes"));
        assert_eq!(parse_chat_command(&"é".repeat(CHAT_MAX_PAYLOAD_BYTES / 2)), Ok(None));
        assert_eq!(parse_chat_command(&format!("{}é", "x".repeat(CHAT_MAX_PAYLOAD_BYTES - 1))),
            Err("Chat command exceeds 80 bytes"), "the limit is encoded bytes, not Unicode scalars");
    }

    #[test]
    fn public_chat_quota_limits_one_principal_without_membership_state() {
        let mut quota = empty_chat_quota(1_000);
        for _ in 0..CHAT_VOTES_PER_PRINCIPAL {
            assert_eq!(admit_chat_vote(&mut quota, Identity::ZERO, false, 1_000), Ok(()));
        }
        let retained = quota.clone();
        assert_eq!(admit_chat_vote(&mut quota, Identity::ZERO, false, 1_000),
            Err("[fluffa:chat-rate-limit] identity capacity reached; retry shortly"));
        assert_eq!(quota.accepted, retained.accepted);
        assert_eq!(quota.principals[0].accepted, retained.principals[0].accepted,
            "a rejected call must not depend on a rolled-back quota write");
    }

    #[test]
    fn chat_quota_bounds_match_total_and_preserves_configured_bridge_throughput() {
        let mut bridge_only = empty_chat_quota(2_000);
        for _ in 0..CHAT_BRIDGE_VOTES_PER_MATCH {
            assert_eq!(admit_chat_vote(&mut bridge_only, Identity::ONE, true, 2_000), Ok(()));
        }
        assert_eq!(admit_chat_vote(&mut bridge_only, Identity::ONE, true, 2_000),
            Err("[fluffa:chat-rate-limit] match capacity reached; retry shortly"));

        let mut quota = empty_chat_quota(2_000);
        for _ in 0..CHAT_VOTES_PER_PRINCIPAL {
            assert_eq!(admit_chat_vote(&mut quota, Identity::ZERO, false, 2_000), Ok(()));
        }
        for _ in CHAT_VOTES_PER_PRINCIPAL..CHAT_BRIDGE_VOTES_PER_MATCH {
            assert_eq!(admit_chat_vote(&mut quota, Identity::ONE, true, 2_000), Ok(()));
        }
        assert_eq!(admit_chat_vote(&mut quota, Identity::ZERO, true, 2_000),
            Err("[fluffa:chat-rate-limit] match capacity reached; retry shortly"));
        assert_eq!(quota.accepted, CHAT_VOTES_PER_MATCH);
        assert_eq!(quota.principals.len(), 2,
            "changing the configured principal must not reset aggregate or principal state");
    }

    #[test]
    fn chat_quota_rejects_new_identity_when_fixed_state_is_full() {
        let mut quota = empty_chat_quota(2_500);
        for index in 0..CHAT_PRINCIPAL_WINDOWS_PER_MATCH {
            let mut bytes = [0u8; 32];
            bytes[0] = index as u8;
            quota.principals.push(ChatPrincipalWindow {
                principal: Identity::from_byte_array(bytes),
                window_start_ms: 2_500,
                accepted: 0,
            });
        }
        let mut new_identity = [0u8; 32];
        new_identity[0] = u8::MAX;
        assert_eq!(admit_chat_vote(&mut quota, Identity::from_byte_array(new_identity), false, 2_500),
            Err("[fluffa:chat-rate-limit] identity window capacity reached; retry shortly"));
        assert_eq!(quota.principals.len(), CHAT_PRINCIPAL_WINDOWS_PER_MATCH);
    }

    #[test]
    fn chat_quota_rollover_prunes_bounded_principal_state() {
        let mut quota = empty_chat_quota(3_000);
        for index in 0..CHAT_PRINCIPAL_WINDOWS_PER_MATCH {
            let mut bytes = [0u8; 32];
            bytes[0] = index as u8;
            quota.principals.push(ChatPrincipalWindow {
                principal: Identity::from_byte_array(bytes),
                window_start_ms: 3_000,
                accepted: 1,
            });
        }
        quota.accepted = CHAT_VOTES_PER_MATCH;
        assert_eq!(admit_chat_vote(&mut quota, Identity::ONE, false, 3_999),
            Err("[fluffa:chat-rate-limit] match capacity reached; retry shortly"));
        assert_eq!(quota.principals.len(), CHAT_PRINCIPAL_WINDOWS_PER_MATCH);
        assert_eq!(admit_chat_vote(&mut quota, Identity::ONE, false, 4_000), Ok(()));
        assert_eq!(quota.accepted, 1);
        assert_eq!(quota.principals.len(), 1, "expired anonymous identities must be removed");
    }

    #[test]
    fn active_world_cap_is_finite_and_includes_match_zero() {
        assert!(active_world_capacity_available(MAX_ACTIVE_WORLDS - 1));
        assert!(!active_world_capacity_available(MAX_ACTIVE_WORLDS));
        assert!(!active_world_capacity_available(MAX_ACTIVE_WORLDS + 1));
    }

    #[test]
    fn waiting_alone_is_never_readied_but_an_idle_person_cannot_hold_up_company() {
        let mut p = human();
        note_activity(&mut p, 1_000);
        p.ready = false;
        assert!(!auto_ready_due(1, &p, 1_000 + LOBBY_AFK_MS * 10), "alone: off sending the invitation");
        assert!(!auto_ready_due(2, &p, 999 + LOBBY_AFK_MS));
        assert!(auto_ready_due(2, &p, 1_000 + LOBBY_AFK_MS));
        p.ready = true;
        assert!(!auto_ready_due(2, &p, 1_000 + LOBBY_AFK_MS), "already ready");
    }

    #[test]
    fn a_persons_own_lobby_outlasts_the_trip_to_send_its_link() {
        assert_eq!(lobby_lifetime(false), LOBBY_EXPIRY_MS);
        assert_eq!(lobby_lifetime(true), OWNED_LOBBY_EXPIRY_MS);
    }

    #[test]
    fn active_heartbeat_prevents_takeover_but_idle_expires() {
        let mut p = human();
        for now in (1_500..=31_000).step_by(500) {
            note_activity(&mut p, now);
            assert!(!effective_ai(&p, now + 499));
        }
        assert!(effective_ai(&p, 46_000));
        p.charge_start_ms = 45_900;
        note_activity(&mut p, 46_001);
        assert!(!effective_ai(&p, 46_001));
        assert_eq!(p.charge_start_ms, 0, "AI charge cannot transfer to returning human");
    }

    #[test]
    fn crowd_tactical_fallback_respects_live_intent_and_human_control() {
        let now = 2_000;
        let mut p = human();
        assert!(!autonomous_tactics(&p, now, false));
        assert!(!autonomous_tactics(&p, now, true));
        p.last_input_ms = now - AFK_MS;
        assert!(autonomous_tactics(&p, now, true), "crowd votes do not control an AFK human");
        p.controller = None;
        p.chat = true;
        assert!(autonomous_tactics(&p, now, false), "idle crowd owner must receive ordinary tactics");
        assert!(!autonomous_tactics(&p, now, true), "live crowd intent must suppress unsolicited tactics");
        assert!(p.chat, "eligibility never changes the reserved public flag");
        p.controller = Some(Identity::ZERO);
        p.last_input_ms = now;
        assert!(!autonomous_tactics(&p, now, false));
        p.last_input_ms = now - AFK_MS;
        assert!(autonomous_tactics(&p, now, false));
        assert!(!autonomous_tactics(&p, now, true));
        let decayed = vnorm(1e-4 * CHAT_DECAY, 0.0);
        assert_eq!(decayed, (0.0, 0.0), "reuse the existing steering dead zone");
        assert_ne!(vnorm(1.0 * CHAT_DECAY, 0.0), (0.0, 0.0));
        assert!(2.0 * CHAT_DECAY <= 2.0);
        assert!(3.0 * CHAT_DECAY > 2.0);
    }

    #[test]
    fn resumed_crowd_intent_interrupts_only_participating_routines() {
        let mut crowd = cpu(5, 0, 4, 0.0, 0.0);
        crowd.chat = true;
        let players = vec![cpu(2, 0, 2, 12.0, 8.0), crowd];
        assert!(!crowd_interrupts_routine(&players, &[5, 2], false));
        assert!(crowd_interrupts_routine(&players, &[5, 2], true));
        assert!(crowd_interrupts_routine(&players, &[2, 5], true));
        assert!(crowd_interrupts_routine(&players, &[1, 2, 5], true));
        assert!(!crowd_interrupts_routine(&players, &[1, 2, 3], true));
        assert!(!crowd_interrupts_routine(&players, &[], true));
    }

    #[test]
    fn idle_crowd_crosses_across_formats_without_recruiting_reserved_receivers() {
        let now = 2_000;
        for version in [0, PITCH_VERSION] { for size in [5, 7, 11] { for team in [0, 1] {
            let pitch = pitch_geometry(size, version);
            let sign = attack_goal_x(pitch, team).signum();
            let mut crosser = cpu(1, team, 4, (pitch.half_x - 25.0) * sign, pitch.half_z * 0.65);
            let mut reserved = cpu(4, team, 1, (pitch.half_x - CROSS_BOX_DEPTH) * sign, 0.0);
            reserved.chat = true;
            let players = vec![crosser.clone(),
                cpu(2, team, 2, (pitch.half_x - 20.0) * sign, 6.0),
                cpu(3, team, 3, (pitch.half_x - 25.0) * sign, -8.0), reserved];
            let ordinary = cross_plan(pitch, &crosser, &players, now, 0, false).unwrap();
            crosser.chat = true;
            let idle = cross_plan(pitch, &crosser, &players, now, 0, false).unwrap();
            assert_eq!((idle.near_id, idle.far_id, idle.target_x, idle.target_z),
                (ordinary.near_id, ordinary.far_id, ordinary.target_x, ordinary.target_z));
            assert!(![idle.near_id, idle.far_id].contains(&4), "reserved crowd runner stays excluded");
            assert!(cross_plan(pitch, &crosser, &players, now, 0, true).is_none());
            crosser.red = true;
            assert!(cross_plan(pitch, &crosser, &players, now, 0, false).is_none());
        } } }
    }

    #[test]
    fn action_rules_cover_every_phase_and_disabled_state() {
        let mut p = human();
        for phase in 0..=PHASE_FULLTIME { assert_eq!(action_allowed(&p, phase, 2_000), phase == PHASE_PLAYING); }
        p.downed_until_ms = 3_000;
        assert!(!action_allowed(&p, PHASE_PLAYING, 2_999));
        assert!(action_allowed(&p, PHASE_PLAYING, 3_000));
        p.red = true;
        assert!(!action_allowed(&p, PHASE_PLAYING, i64::MAX));
    }

    #[test]
    fn knockdown_cancels_lunges_charges_and_velocity() {
        let mut p = human();
        p.slide_until_ms = 9_000; p.dash_until_ms = 9_000;
        p.charge_start_ms = 1_500; p.foul_charge_start_ms = 1_500;
        p.in_x = 1.0; p.vx = 12.0; p.sprint = true;
        knock_down(pitch_geometry(5, 0), &mut p, -1.0, 0.0, 1.0, 2_000);
        assert!(!available(&p, 2_000));
        assert_eq!((p.slide_until_ms,p.dash_until_ms,p.charge_start_ms,p.foul_charge_start_ms), (0,0,0,0));
        assert_eq!((p.in_x,p.in_z,p.vx,p.vz), (0.0,0.0,0.0,0.0));
        assert!(!p.sprint);
        assert_eq!(p.last_input_ms, 1_000, "cancellation is not human activity");
    }

    #[test]
    fn cards_apply_identically_to_bots_and_humans() {
        for controlled in [true, false] {
            let mut p = human(); if !controlled { p.controller = None; }
            assert_eq!(card_for_foul(pitch_geometry(5, 0), &mut p, 0.7, false), None);
            assert_eq!(card_for_foul(pitch_geometry(5, 0), &mut p, 0.7, true), Some(EV_YELLOW));
            assert_eq!(card_for_foul(pitch_geometry(5, 0), &mut p, 0.7, true), Some(EV_RED));
            assert!(!available(&p, i64::MAX));
            assert_eq!(p.z, -BENCH_Z);
        }
        assert_eq!(card_for_foul(pitch_geometry(5, 0), &mut human(), 1.0, true), Some(EV_RED));
    }

    #[test]
    fn keeper_reaches_slow_high_ball_but_not_over_crossbar() {
        let exact_ceiling = CROSSBAR_HEIGHT - BALL_RADIUS;
        for speed in [0.0, 10.0, 33.0, 70.0] {
            assert!(can_block_ball(true, 3.3, speed));
            assert!(can_block_ball(true, exact_ceiling - 0.001, speed));
            assert!(!can_block_ball(true, exact_ceiling, speed));
            assert!(!can_block_ball(true, 4.0, speed));
            assert!(!can_block_ball(false, 3.9, speed));
        }
        assert!(can_block_ball(false, 1.3, 40.0));
        assert!(!can_block_ball(false, 1.4, 40.0));
    }

    #[test]
    fn turning_back_is_quicker_than_speeding_up_and_going_straight_is_unchanged() {
        assert_eq!(turn_accel((14.0, 0.0), (1.0, 0.0)), RUN_ACCEL);
        assert_eq!(turn_accel((0.0, 0.0), (0.0, 1.0)), RUN_ACCEL);
        assert!((turn_accel((14.0, 0.0), (0.0, 1.0)) - RUN_ACCEL).abs() < 0.01, "a square turn is a fresh push");
        assert!((turn_accel((14.0, 0.0), (-1.0, 0.0)) - RUN_ACCEL - RUN_BRAKE).abs() < 0.01);
    }

    #[test]
    fn an_early_kick_goes_where_the_person_was_steering_or_else_where_they_face() {
        let mut p = human();
        p.facing = 0.0;
        assert_eq!(early_aim(&p), (1.0, 0.0));
        (p.in_x, p.in_z) = (0.0, -0.5);
        assert_eq!(early_aim(&p), (0.0, -1.0));
    }

    #[test]
    fn crossbar_uses_lift_plus_ball_diameter() {
        assert!(fits_below_crossbar(2.7));
        assert!(!fits_below_crossbar(2.8));
        assert!(!fits_below_crossbar(3.9));
    }

    #[test]
    fn possession_challenge_requires_opponent_and_real_reach() {
        assert!(!can_steal(0,0,3.0,0.5,true,true,1.0));
        assert!(!can_steal(0,1,3.0,40.0,true,true,1.0));
        assert!(can_steal(0,1,3.0,1.0,false,true,1.0));
        assert!(!can_steal(0,1,3.0,1.2,false,true,handicap(0.0).bite), "an easy side has to get closer");
        assert!(can_steal(0,1,3.0,1.2,false,true,handicap(3.0).bite));
        assert!(!can_steal(0,1,3.0,1.0,false,false,1.0));
        assert!(can_steal(0,1,3.0,3.5,true,false,1.0));
    }

    #[test]
    fn roster_resize_keeps_reserves_and_fills_unique_ids() {
        let saved = vec![10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
        let small = lineup_for_size(&saved, 5, 0);
        assert_eq!(small, saved);
        assert_eq!(lineup_for_size(&small, 11, 0), saved);
        let expanded = lineup_for_size(&[210, 211, 212, 213, 0], 11, 0);
        assert_eq!(&expanded[..5], &[210,211,212,213,0]);
        assert!(valid_roster(&expanded, 11, 0));
        assert_eq!(expanded[5], *NATIONAL_LINEUPS[0].iter().find(|id| ![210,211,212,213,0].contains(id)).unwrap());
        assert!(!valid_roster(&[0,0,1,2,3],5,0));
        assert!(!valid_roster(&[0,1,2,3,214],5,0));
        assert!(!valid_roster(&[0,1,2,3,213],5,N_KITS));
        assert!(valid_roster(&[0,1,2,3,213],5,N_KITS-1));
    }

    fn config_quota(now: i64) -> LobbyConfigQuota {
        LobbyConfigQuota { match_id: 9, window_start_ms: now, accepted: 0, principals: vec![] }
    }

    #[test]
    fn lobby_config_budget_is_shared_bounded_and_rejection_atomic() {
        let mut quota = config_quota(1_000);
        // Every changing settings reducer uses this same per-match budget.
        for _ in 0..CONFIG_PER_PRINCIPAL {
            assert_eq!(admit_lobby_config(&mut quota, Identity::ZERO, 1_001), Ok(()));
        }
        let before = quota.clone();
        assert!(admit_lobby_config(&mut quota, Identity::ZERO, 1_002).is_err());
        assert_eq!(quota.accepted, before.accepted);
        assert_eq!(quota.principals[0].accepted, before.principals[0].accepted);
        // New identities share the match ceiling; reconnects retain the same identity budget.
        for n in 0..(CONFIG_PER_MATCH - CONFIG_PER_PRINCIPAL) {
            let mut bytes = [0;32]; bytes[0] = n as u8 + 1;
            assert_eq!(admit_lobby_config(&mut quota, Identity::from_byte_array(bytes), 1_002), Ok(()));
        }
        assert_eq!(quota.accepted, CONFIG_PER_MATCH);
        assert!(quota.principals.len() <= CONFIG_PRINCIPAL_CAP);
        assert!(admit_lobby_config(&mut quota, Identity::ONE, 1_003).is_err());
        assert_eq!(quota.accepted, CONFIG_PER_MATCH);
    }

    #[test]
    fn lobby_config_fixed_window_boundary_and_backwards_clock() {
        let mut quota = config_quota(1_000);
        for _ in 0..CONFIG_PER_PRINCIPAL { admit_lobby_config(&mut quota, Identity::ZERO, 1_001).unwrap(); }
        assert!(admit_lobby_config(&mut quota, Identity::ZERO, 10_999).is_err());
        assert!(admit_lobby_config(&mut quota, Identity::ZERO, 999).is_err());
        assert_eq!((quota.window_start_ms,quota.accepted),(1_000,CONFIG_PER_PRINCIPAL));
        assert_eq!(admit_lobby_config(&mut quota, Identity::ZERO, 11_000), Ok(()));
        assert_eq!((quota.window_start_ms,quota.accepted,quota.principals.len()),(11_000,1,1));
        assert_eq!(quota.principals[0].accepted,1);
        let mut full = config_quota(1_000);
        full.principals = (0..CONFIG_PRINCIPAL_CAP).map(|n| {
            let mut bytes=[0;32];bytes[0]=n as u8;
            ChatPrincipalWindow { principal: Identity::from_byte_array(bytes), window_start_ms: 1_000, accepted: 0 }
        }).collect();
        let new_principal=Identity::from_byte_array([255;32]);
        assert!(admit_lobby_config(&mut full,new_principal,1_001).is_err());
        assert_eq!(full.accepted,0);
        assert_eq!(admit_lobby_config(&mut full,new_principal,11_000),Ok(()));
        assert_eq!(full.principals.len(),1);
    }

    fn intent_identity(n: u16) -> Identity {
        let mut bytes = [0; 32]; bytes[..2].copy_from_slice(&n.to_le_bytes());
        Identity::from_byte_array(bytes)
    }

    #[test]
    fn action_admission_supports_all_human_slots_25hz_and_shared_bursts() {
        let members: Vec<_> = (0..MAX_HUMAN_MEMBERS as u16).map(intent_identity).collect();
        let mut quota = new_action_admission(0, 1_000);
        for frame in 0..25 {
            for &member in &members {
                admit_intent(&mut quota, member, 1_000+frame*40, IntentKind::Action, &members).unwrap();
            }
        }
        assert_eq!(quota.actions, 525); // 21 human slots; one additional crowd actor is not a member.
        assert_eq!(quota.principals.len(), members.len());
        assert!(quota.principals.iter().all(|entry|entry.actions==25));
        let mut quota = new_action_admission(0, 1_000);
        for &member in &members[..12] {
            for _ in 0..ACTION_PER_PRINCIPAL {
                admit_intent(&mut quota, member, 1_001, IntentKind::Action, &members).unwrap();
            }
            let before = quota.clone();
            assert!(admit_intent(&mut quota, member, 1_001, IntentKind::Action, &members).is_err());
            assert_eq!(quota, before);
        }
        assert_eq!(quota.actions, ACTION_PER_MATCH);
        let before = quota.clone();
        assert!(admit_intent(&mut quota, members[12], 1_001, IntentKind::Action, &members).is_err());
        assert_eq!(quota, before);
    }

    #[test]
    fn intent_windows_are_independent_atomic_and_identity_persistent() {
        let member = intent_identity(1);
        let mut quota = new_action_admission(9, 1_000);
        for _ in 0..MEMBERSHIP_PER_PRINCIPAL {
            admit_intent(&mut quota, member, 1_001, IntentKind::Membership, &[]).unwrap();
        }
        admit_intent(&mut quota, member, 1_001, IntentKind::Action, &[member]).unwrap();
        let before = quota.clone();
        assert!(admit_intent(&mut quota, member, 2_000, IntentKind::Membership, &[]).is_err());
        assert_eq!(quota, before, "prospective action reset cannot leak out of a rejected membership");
        admit_intent(&mut quota, member, 2_000, IntentKind::Action, &[member]).unwrap();
        assert_eq!((quota.actions, quota.memberships, quota.principals[0].memberships), (1,12,12));
        let before = quota.clone();
        assert!(admit_intent(&mut quota, member, 999, IntentKind::Action, &[member]).is_err());
        assert_eq!(quota, before);
        admit_intent(&mut quota, member, 11_000, IntentKind::Membership, &[]).unwrap();
        assert_eq!((quota.memberships, quota.principals.len()), (1,1));
    }

    #[test]
    fn legacy_full_membership_history_repairs_all_missing_active_reservations() {
        let members: Vec<_> = (100..100+MAX_HUMAN_MEMBERS as u16).map(intent_identity).collect();
        let mut quota = new_action_admission(0, 0);
        // Exact old representation: all 64 departed identities retained, active zero/zero entries pruned.
        for n in 0..MEMBERSHIP_PER_MATCH {
            admit_intent(&mut quota, intent_identity(n), 1, IntentKind::Membership, &[]).unwrap();
        }
        assert_eq!(quota.principals.len(), 64);
        let legacy = quota.clone();
        for second in 1..10 {
            for &member in &members {
                admit_intent(&mut quota, member, second*1000, IntentKind::Action, &members).unwrap();
            }
            assert_eq!(quota.principals.len(), 64+members.len());
            assert_eq!(quota.memberships, MEMBERSHIP_PER_MATCH);
            for old in &legacy.principals {
                let retained = quota.principals.iter().find(|entry| entry.principal == old.principal).unwrap();
                assert_eq!(retained.memberships, old.memberships);
            }
            let before = quota.clone();
            assert!(admit_intent(&mut quota, intent_identity(500), second*1000, IntentKind::Membership, &members).is_err());
            assert_eq!(quota, before, "aggregate join cap remains in force without partial reservation writes");
        }
        admit_intent(&mut quota, members[0], 10_000, IntentKind::Action, &members).unwrap();
        assert_eq!(quota.principals.len(), members.len());
        assert_eq!(quota.memberships, 0);
    }

    #[test]
    fn reservations_survive_departure_churn_and_do_not_reset_rejoined_counters() {
        let member = intent_identity(500);
        let mut quota = new_action_admission(0, 0);
        admit_intent(&mut quota, member, 1, IntentKind::Membership, &[]).unwrap();
        for _ in 0..ACTION_PER_PRINCIPAL {
            admit_intent(&mut quota, member, 1, IntentKind::Action, &[member]).unwrap();
        }
        // Leave is represented by absence from the authoritative member input, not deletion of history.
        admit_intent(&mut quota, member, 2, IntentKind::Membership, &[]).unwrap();
        let before = quota.clone();
        assert!(admit_intent(&mut quota, member, 2, IntentKind::Action, &[member]).is_err());
        assert_eq!(quota, before);
        assert!(admit_intent(&mut quota, member, 2, IntentKind::Action, &[]).is_err());
        assert_eq!(quota, before, "departed/stale callers cannot spend action quota");
        for n in 0..MEMBERSHIP_PER_MATCH-2 {
            admit_intent(&mut quota, intent_identity(n), 1001, IntentKind::Membership, &[member]).unwrap();
        }
        for now in [2001, 3001, 4001] {
            admit_intent(&mut quota, member, now, IntentKind::Action, &[member]).unwrap();
        }
        assert!(quota.principals.iter().any(|entry|entry.principal==member));
        assert_eq!(quota.memberships, MEMBERSHIP_PER_MATCH);
    }

    #[test]
    fn overlapping_windows_retain_two_admission_cohorts_but_never_accumulate_a_third() {
        let initial: Vec<_> = (100..100+MAX_HUMAN_MEMBERS as u16).map(intent_identity).collect();
        let mut quota = new_action_admission(9, 0);
        for &member in &initial { admit_intent(&mut quota, member, 9_500, IntentKind::Action, &initial).unwrap(); }
        // Those original members leave; successive public joins act and leave a free slot.
        for n in 0..MEMBERSHIP_PER_MATCH {
            let member = intent_identity(n);
            admit_intent(&mut quota, member, 9_501, IntentKind::Membership, &[]).unwrap();
            admit_intent(&mut quota, member, 9_501, IntentKind::Action, &[member]).unwrap();
        }
        assert_eq!(quota.principals.len(), MAX_HUMAN_MEMBERS+MEMBERSHIP_PER_MATCH as usize);
        // The 10s boundary resets memberships, but the action window remains anchored at 9500.
        for n in 200..200+MEMBERSHIP_PER_MATCH {
            let member = intent_identity(n);
            admit_intent(&mut quota, member, 10_000, IntentKind::Membership, &[]).unwrap();
            admit_intent(&mut quota, member, 10_000, IntentKind::Action, &[member]).unwrap();
        }
        assert_eq!(quota.principals.len(), INTENT_PRINCIPAL_CAP);
        assert!(quota.principals.len() > MAX_HUMAN_MEMBERS+MEMBERSHIP_PER_MATCH as usize,
            "85 cannot represent legitimate live action history plus the next membership window");
        assert_eq!(quota.actions as usize, INTENT_PRINCIPAL_CAP);
        assert_eq!((quota.action_start_ms, quota.membership_start_ms), (9_500,10_000));
        let member = intent_identity(200+MEMBERSHIP_PER_MATCH-1); // final join still holds its slot
        let before = quota.clone();
        assert!(admit_intent(&mut quota, intent_identity(600), 10_001, IntentKind::Membership, &[member]).is_err());
        assert_eq!(quota, before);
        admit_intent(&mut quota, member, 10_500, IntentKind::Action, &[member]).unwrap();
        assert_eq!(quota.principals.len(), MEMBERSHIP_PER_MATCH as usize);
        admit_intent(&mut quota, member, 20_000, IntentKind::Action, &[member]).unwrap();
        assert_eq!(quota.principals.len(), 1, "both expired cohorts are pruned; no third-window buildup");
    }

    #[test]
    fn unsupported_membership_count_rejects_without_changing_any_counters() {
        let members: Vec<_> = (0..MAX_HUMAN_MEMBERS as u16+1).map(intent_identity).collect();
        let mut quota = new_action_admission(0, 0); let before = quota.clone();
        assert!(admit_intent(&mut quota, members[0], 1000, IntentKind::Action, &members).is_err());
        assert_eq!(quota, before);
    }

    #[test]
    fn raw_name_bounds_preserve_visible_unicode_and_defaults() {
        assert_eq!(bounded_name("  ","Player",20).unwrap(),"Player");
        assert_eq!(bounded_name(&"🐾".repeat(64),"Player",20).unwrap(),"🐾".repeat(20));
        assert!(bounded_name(&"🐾".repeat(65),"Player",20).is_err());
        assert_eq!(bounded_name("f\u{200b}u\u{200b}ck","Player",20).unwrap(),"Player");
        assert_eq!(bounded_name("\u{202e}Otter","Player",20).unwrap(),"Otter");
        assert!(bounded_name(&" ".repeat(257),"Custom XI",16).is_err());
        assert_eq!(bounded_name(&"x".repeat(256),"Custom XI",16).unwrap(),"x".repeat(16));
    }

    #[test]
    fn referee_waits_on_the_far_diagonal_and_keeps_their_flank() {
        for ball in [(0.0, 0.0), (40.0, -30.0), (-55.0, 28.0)] {
            for flank in [-1.0_f32, 1.0] {
                let (mut x, mut z) = (ball.0 + flank * 30.0, ball.1 + 12.0);
                for _ in 0..200 {
                    let (gx, gz) = referee_gap(ball.0, ball.1, x, z);
                    x += gx * 0.1; z += gz * 0.1;
                }
                assert!(z < ball.1 - 10.0, "referee stays beyond the ball");
                assert_eq!((x - ball.0).signum(), flank);
                assert!((vlen(x - ball.0, z - ball.1) - REF_FOLLOW_DIST).abs() < 0.1);
            }
        }
    }

    #[test]
    fn activity_refresh_and_priority_clearing_use_stored_human_state() {
        let mut p=human();p.last_input_ms=1_000;p.server_time_ms=99_999;
        assert!(!activity_refresh_due(&p,1_499));
        assert!(activity_refresh_due(&p,1_500));
        assert!(!activity_refresh_due(&p,999));
        assert!(activity_refresh_due(&p,1_000+AFK_MS));
        cancel_player_actions(&mut p);assert!(actions_are_clear(&p));
        p.charge_start_ms=1_000;assert!(!actions_are_clear(&p));
        cancel_player_actions(&mut p);assert!(actions_are_clear(&p));
        p.in_x=1.0;p.sprint=true;p.foul_charge_start_ms=1_000;p.dash_until_ms=5_000;
        cancel_player_actions(&mut p);assert!(actions_are_clear(&p));
    }

    #[test]
    fn offensive_release_requires_current_human_hold_not_ai_windup() {
        let mut p=human();
        assert!(!human_release_held(&p,1_001,p.charge_start_ms));
        p.charge_start_ms=1_000;p.foul_charge_start_ms=1_000;
        assert!(human_release_held(&p,1_001,p.charge_start_ms));
        assert!(human_release_held(&p,1_001,p.foul_charge_start_ms));
        assert!(!human_release_held(&p,1_000+AFK_MS,p.charge_start_ms));
        // A returning heartbeat discards AI wind-up, rather than authorizing its release.
        note_activity(&mut p,1_000+AFK_MS);
        assert_eq!((p.charge_start_ms,p.foul_charge_start_ms),(0,0));
        assert!(!human_release_held(&p,1_000+AFK_MS,p.charge_start_ms));
        // A newly admitted short human start authorizes the existing ordered tap.
        p.charge_start_ms=1_000+AFK_MS;
        assert!(human_release_held(&p,1_001+AFK_MS,p.charge_start_ms));
        p.controller=None;
        assert!(!human_release_held(&p,1_001+AFK_MS,p.charge_start_ms));
    }

    #[test]
    fn identical_side_still_requires_saving_a_different_personal_roster() {
        let intent=Roster { identity: Identity::ZERO, name: "My XI".into(), kit: 2, animals: vec![0,1,2,3,4] };
        assert!(!saved_roster_matches(None,&intent));
        let mut saved=Roster { identity: Identity::ZERO, name: "My XI".into(), kit: 2, animals: vec![0,1,2,3,4] };
        assert!(saved_roster_matches(Some(&saved),&intent));
        saved.kit=3;assert!(!saved_roster_matches(Some(&saved),&intent));saved.kit=2;
        saved.name="Other XI".into();assert!(!saved_roster_matches(Some(&saved),&intent));saved.name="My XI".into();
        saved.animals.swap(1,2);assert!(!saved_roster_matches(Some(&saved),&intent));
    }

    #[test]
    fn saved_restore_preserves_order_and_reserves_for_every_format_pair() {
        for saved_size in [5u8,7,11] { for destination in [5u8,7,11] { for team in [0,1] {
            let roster=Roster { identity:Identity::ZERO,name:"Ordered reserves".into(),kit:N_KITS-1,
                animals:(100..100+saved_size).rev().collect() };
            let saved_bytes=spacetimedb::sats::bsatn::to_vec(&roster).unwrap();
            let mut game=geometry_test_game(destination,PHASE_LOBBY);
            game.team1_country=0;
            let mut expected=game.clone();
            let mut animals=roster.animals.clone();
            // Fixed Brazil order is independent of the production fill helper.
            animals.extend([0,1,2,3,4,94].into_iter().take(destination.saturating_sub(saved_size) as usize));
            if team==0 {
                expected.team0_custom=true;expected.team0_kit=roster.kit;
                expected.team0_name=roster.name.clone();expected.team0_animals=animals;
            } else {
                expected.team1_custom=true;expected.team1_kit=roster.kit;
                expected.team1_name=roster.name.clone();expected.team1_animals=animals;
            }
            assert!(restore_saved_roster(&mut game,team,&roster));
            assert_eq!(spacetimedb::sats::bsatn::to_vec(&game).unwrap(),spacetimedb::sats::bsatn::to_vec(&expected).unwrap());
            assert!(!restore_saved_roster(&mut game,team,&roster),"identical restore stays a no-op");
            assert_eq!(spacetimedb::sats::bsatn::to_vec(&roster).unwrap(),saved_bytes);
            // Public format changes keep the full applied ordered reserves on shrink/regrowth.
            let applied=if team==0 { &game.team0_animals } else { &game.team1_animals };
            let shrunk=lineup_for_size(applied,5,0);
            assert_eq!(&shrunk[..saved_size as usize],roster.animals.as_slice());
            assert_eq!(lineup_for_size(&shrunk,destination,0),*applied);
        }}}
    }

    #[test]
    fn legacy_duplicate_five_restores_exactly_but_cannot_be_saved_as_new() {
        let roster=Roster { identity:Identity::ZERO,name:"Legacy five".into(),kit:0,
            animals:vec![213,213,212,211,210] };
        let saved_bytes=spacetimedb::sats::bsatn::to_vec(&roster).unwrap();
        assert!(!valid_roster(&roster.animals,5,roster.kit));
        for size in [5,7,11] {
            let mut game=geometry_test_game(size,PHASE_LOBBY);
            assert!(restore_saved_roster(&mut game,0,&roster));
            let mut expected=vec![213,213,212,211,210];
            expected.extend([0,1,2,3,4,94].into_iter().take((size-5) as usize));
            assert_eq!(game.team0_animals,expected);
            assert_eq!(spacetimedb::sats::bsatn::to_vec(&roster).unwrap(),saved_bytes);
        }
    }

    #[test]
    fn invalid_saved_records_skip_restore_without_mutating_either_value() {
        let mut invalid:Vec<(Vec<u8>,u8)>=[0,1,4,6,8,10,12,4096].into_iter()
            .map(|len|(vec![0;len],0)).collect();
        invalid.extend([(vec![0,1,2,3,4],N_KITS),(vec![0,1,2,3,N_ANIMALS],0)]);
        for (animals,kit) in invalid { for size in [5,7,11] { for team in [0,1] {
            let roster=Roster { identity:Identity::ZERO,name:"Retain invalid".into(),kit,animals:animals.clone() };
            let saved_bytes=spacetimedb::sats::bsatn::to_vec(&roster).unwrap();
            let mut game=geometry_test_game(size,PHASE_LOBBY);
            game.team0_custom=true;game.team0_animals=vec![4,3,2,1,0];
            let game_bytes=spacetimedb::sats::bsatn::to_vec(&game).unwrap();
            assert!(!restore_saved_roster(&mut game,team,&roster));
            assert_eq!(spacetimedb::sats::bsatn::to_vec(&game).unwrap(),game_bytes);
            assert_eq!(spacetimedb::sats::bsatn::to_vec(&roster).unwrap(),saved_bytes);
        }}}
    }

    #[test]
    fn lobby_roster_noop_compares_effective_side_and_preserved_reserves() {
        let mut game=Game {
            id:9,team0_country:0,team1_country:1,team0_custom:false,team1_custom:false,
            team0_kit:0,team1_kit:0,team0_animals:vec![],team1_animals:vec![],host:0,
            team0_name:String::new(),team1_name:String::new(),score0:0,score1:0,phase:0,half:1,
            clock_ms:0,pause_until:0,overtime:false,cluster_ms:0,kaboom_cd_ms:0,last_tick_ms:0,
            server_time_ms:0,team_size:7,team0_formation:0,team1_formation:0,geometry_version:PITCH_VERSION, level:0, cup_side:0,
        };
        let roster=Roster { identity:Identity::ZERO,name:"Reserve XI".into(),kit:2,animals:(0..11).collect() };
        assert!(!side_matches_roster(&game,0,&roster));
        apply_roster(&mut game,0,&roster);
        assert!(side_matches_roster(&game,0,&roster));
        assert!(!side_matches_roster(&game,1,&roster));
        game.team_size=5;
        assert!(side_matches_roster(&game,0,&roster),"shrinking preserves reserves");
        game.team0_animals[10]=12;
        assert!(!side_matches_roster(&game,0,&roster),"reserve differences are meaningful saved edits");
        game.team0_animals[10]=10;
        game.team0_custom=false;
        assert!(!side_matches_roster(&game,0,&roster),"a national side is not an identical custom intent");
    }

    #[test]
    fn formation_selection_is_own_side_lobby_only_and_atomic() {
        let mut choices = [0, 2];
        assert_eq!(select_formation(PHASE_LOBBY, 11, 0, 1, &mut choices), Ok(true));
        assert_eq!(choices, [1, 2], "the opposing side cannot be altered");
        assert_eq!(select_formation(PHASE_LOBBY, 11, 0, 1, &mut choices), Ok(false));
        for (phase, size, team, formation) in [(1,11,0,0),(2,11,0,0),(3,11,0,0),
            (4,11,0,0),(5,11,0,0),(0,11,2,0),(0,11,0,3),(0,5,0,1),(0,7,1,2),(0,6,0,0)] {
            assert!(select_formation(phase, size, team, formation, &mut choices).is_err());
            assert_eq!(choices, [1,2], "rejected intent must leave both sides unchanged");
        }
        assert_eq!(select_formation(0, 11, 1, 0, &mut choices), Ok(true));
        assert_eq!(choices, [1,0]);
    }

    #[test]
    fn formation_choices_match_outfield_roles_for_every_format() {
        for (size, form, expected) in [(5,0,[2,0,2]),(7,0,[2,3,1]),
            (11,0,[4,3,3]),(11,1,[4,4,2]),(11,2,[4,5,1])] {
            let mut roles = [0,0,0];
            for slot in 1..size {
                roles[match role_anchor(size,form,slot).kind {
                    RoleKind::Def => 0, RoleKind::Mid => 1, RoleKind::Fwd => 2,
                    RoleKind::Gk => panic!("only slot 0 is the keeper"),
                }] += 1;
            }
            assert_eq!(roles, expected);
        }
    }

    #[test]
    fn all_restart_formations_are_distinct_in_own_half() {
        for size in [5,7,11] {
            for form in 0..n_formations(size) {
                for team in [0,1] {
                    let points: Vec<_> = (0..size).map(|slot| kickoff_pos(pitch_geometry(size, PITCH_VERSION), team,slot,size,form)).collect();
                    for (i, &(x,z)) in points.iter().enumerate() {
                        assert!(x.abs() < FIELD_HALF_X && z.abs() < FIELD_HALF_Z);
                        assert!(x * attack_goal_x(pitch_geometry(size, PITCH_VERSION), team) < 0.0);
                        for &(qx,qz) in &points[..i] { assert!(dist(x,z,qx,qz) > PLAYER_RADIUS*2.0); }
                    }
                    assert!(points[0].0.abs() > pitch_geometry(size, PITCH_VERSION).half_x * 0.9);
                    assert_eq!(points[0].1, 0.0);
                }
            }
        }
    }

    #[test]
    fn shot_power_requires_server_elapsed_windup() {
        assert_eq!(shot_charge(0, 20_000), 0.0);
        assert_eq!(shot_charge(1_000, 1_000), 0.0);
        assert_eq!(shot_charge(1_000, 1_350), 0.5);
        assert_eq!(shot_charge(1_000, 9_000), 1.0);
        let mut p = human(); p.aggression = 0.9;
        assert_eq!(bot_charge_ms(&p), MAX_CHARGE_MS);
    }
    fn test_ball(owner: Option<u64>) -> Ball {
        Ball { id: 0, x: 1.0, z: 0.0, y: 0.0, vx: 0.0, vz: 0.0, vy: 0.0,
            owner, last_touch: None, last_touch_ms: 0, lock_until_ms: 0,
            super_shot: false, server_time_ms: 0, spin: 0.0, steer_until_ms: 0 }
    }

    /// One shot at a lone computer keeper, stepped the way the match steps it. None means it was
    /// kept out or missed; `noise` stands in for the keeper's guess, -1..1.
    fn shoot_at_keeper(from: (f32, f32), at_z: f32, spin: f32, charge: f32, misread: f32, noise: f32, lift: bool) -> bool {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        let (dt, goal_x) = (1.0 / TICK_HZ as f32, attack_goal_x(pitch, 0));
        let aimed = aimed_shot(pitch, 0, from.0, from.1, (at_z - from.1).atan2(goal_x - from.0));
        let dir = if spin == 0.0 { aimed } else { curled_shot(pitch, 0, from.0, from.1, DRIBBLE_DIST, aimed, spin) };
        let power = KICK_POWER * (1.0 + charge * CHARGE_BONUS) * (1.0 - curl::PACE_COST * spin.abs()) * if lift { 1.0 - curl::LIFT_COST } else { 1.0 };
        let mut ball = test_ball(None);
        if lift { ball.vy = shot_reach(pitch, 0, from.0, from.1, aimed).map_or(LOFT_VY, |reach| curl::lift(power, reach, spin)); }
        (ball.x, ball.z) = (from.0 + dir.0 * DRIBBLE_DIST, from.1 + dir.1 * DRIBBLE_DIST);
        ball.last_touch_ms = 10_000;
        (ball.vx, ball.vz, ball.spin) = (dir.0 * power, dir.1 * power, spin);
        let line_x = goal_x * 0.965;
        let start = clampf(from.1 * 0.65, -(GOAL_HALF_Z - 1.0), GOAL_HALF_Z - 1.0);
        let (mut kx, mut kz, mut dive_until, mut ready, mut now) = (line_x, start, 0i64, 0i64, 10_000i64);
        let mut travel: Option<ai_keeper_dive::Travel> = None;
        for _ in 0..75 {
            now += 40;
            if now >= dive_until && now >= ready && vlen(ball.vx, ball.vz) > 26.0 && ball.vx > 1.0 {
                let (tt, pz) = curl::keeper_read(&ball, line_x);
                if tt > 0.0 && tt < 0.75 {
                    let aim = pz + noise * (2.5 + misread + curl::KEEPER_GUESS * ball.spin.abs());
                    if pz.abs() < GOAL_HALF_Z + 2.0 && (aim - kz).abs() > 1.5 && (spin == 0.0 || (aim - kz).abs() < KEEPER_BEND_DIVE) {
                        dive_until = now + SLIDE_MS; ready = now + KEEPER_DIVE_CD_MS;
                        travel = Some(ai_keeper_dive::Travel::commit(kx, kz, goal_x * 0.92, aim));
                    }
                }
            }
            if now < dive_until {
                if let Some(step) = travel.as_mut().and_then(|t| t.advance(kx, kz, BASE_SPEED * SLIDE_SPEED_MUL, dt)) { (kx, kz) = (step.x, step.z); }
            } else {
                let (dx, dz) = (line_x - kx, keeper_station(&ball, line_x, now) - kz);
                if vlen(dx, dz) >= 2.5 { let (nx, nz) = vnorm(dx, dz); let v = BASE_SPEED * SPRINT_MUL * dt; kx += nx * v; kz += nz * v; }
            }
            let motion = advance_free_ball(&mut ball, dt);
            let exit = first_field_exit(pitch, motion.start, motion.raw_endpoint);
            let reach = if now < dive_until { KEEPER_DIVE_REACH } else { KEEPER_REACH };
            let contact = swept_contact_fraction(motion.start, motion.raw_endpoint, (kx, kz), reach, None, CROSSBAR_HEIGHT - BALL_RADIUS, false);
            if let Some(exit) = exit {
                return contact.is_none_or(|c| c >= exit.fraction) && exit.scoring_team(Some(0)) == Some(0);
            }
            if contact.is_some() && dist(kx, kz, ball.x, ball.z) < reach { return false; }
        }
        false
    }

    /// Goals per shot over a spread of nearby spots, small aiming differences and keeper guesses.
    fn scoring_share(from: (f32, f32), at_z: f32, spin: f32, charge: f32, misread: f32, lift: bool) -> f32 {
        let spread = [-1.0f32, -0.5, 0.0, 0.5, 1.0];
        let (mut goals, mut shots) = (0, 0);
        for dx in spread { for dz in spread { for off in spread { for guess in 0..11 {
            shots += 1;
            let spot = (from.0 + dx * 1.5, from.1 + dz * 1.5);
            goals += shoot_at_keeper(spot, at_z + off, spin, charge, misread, guess as f32 / 5.0 - 1.0, lift) as i32;
        } } } }
        goals as f32 / shots as f32
    }

    /// A curler is worth learning against a lone keeper, and never a certainty over the spots
    /// people shoot from. Spinning it the wrong way, or from far out, is no better than hitting it.
    #[test]
    fn a_well_chosen_curl_beats_the_keeper_more_often_but_not_every_time() {
        let goal_x = attack_goal_x(pitch_geometry(5, PITCH_VERSION), 0);
        let average = |depths: &[f32], spins: &[f32], misread: f32| {
            let mut total = 0.0;
            for depth in depths { for z in [0.0f32, 10.0, 20.0] {
                // The better corner for whoever is choosing.
                total += [7.0f32, -7.0].iter().flat_map(|at| spins.iter().map(move |spin| (*at, *spin)))
                    .map(|(at, spin)| scoring_share((goal_x - depth, z), at, spin, 0.7, misread, false)).fold(0.0, f32::max);
            } }
            total / (depths.len() * 3) as f32
        };
        for misread in [0.0f32, 2.2] {
            let near = [13.0f32, 19.0, 26.0];
            let (straight, curled) = (average(&near, &[0.0], misread), average(&near, &[-1.0, 1.0], misread));
            assert!(curled > straight + 0.08, "a curl should be worth using: {curled} against {straight}");
            assert!(curled < 0.72, "a curl should not be a sure goal: {curled}");
            assert!(average(&[40.0, 46.0], &[-1.0, 1.0], misread) < 0.5, "nor from far out");
        }
    }

    /// Every lifted shot at goal clears a defender standing a few strides off and still dips under the bar,
    /// however long it was held, so lifting one is never a mistake of judgement.
    #[test]
    fn a_lifted_shot_clears_legs_and_drops_under_the_bar_from_anywhere() {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        for team in [0u8, 1] { for charge in [0.0f32, 0.35, 0.7, 1.0] { for spin in [-1.0f32, 0.0, 1.0] {
            for depth in [8.0f32, 14.0, 22.0, 30.0, 38.0, 46.0] { for z in [-12.0f32, 0.0, 12.0] {
                let goal_x = attack_goal_x(pitch, team);
                let x = goal_x - goal_x.signum() * depth;
                let facing = (5.0 - z).atan2(goal_x - x);
                let mut dir = aimed_shot(pitch, team, x, z, facing);
                let Some(reach) = shot_reach(pitch, team, x, z, dir) else { panic!("aimed at the goal") };
                if spin != 0.0 { dir = curled_shot(pitch, team, x, z, DRIBBLE_DIST, dir, spin); }
                let power = KICK_POWER * (1.0 + charge * CHARGE_BONUS) * (1.0 - curl::PACE_COST * spin.abs()) * (1.0 - curl::LIFT_COST);
                let mut ball = test_ball(None);
                (ball.x, ball.z) = (x + dir.0 * DRIBBLE_DIST, z + dir.1 * DRIBBLE_DIST);
                (ball.vx, ball.vz, ball.vy, ball.spin) = (dir.0 * power, dir.1 * power, curl::lift(power, reach, spin), spin);
                let mut crossed = None;
                for _ in 0..80 {
                    let before = (ball.x, ball.y);
                    advance_free_ball(&mut ball, 1.0 / TICK_HZ as f32);
                    if (ball.x - goal_x) * goal_x.signum() >= 0.0 {
                        crossed = Some(before.1 + (ball.y - before.1) * (goal_x - before.0) / (ball.x - before.0)); break;
                    }
                    let gone = dist(ball.x, ball.z, x, z);
                    if gone > 12.0 && gone < depth - 4.0 { assert!(ball.y > CONTROL_HEIGHT, "charge {charge} depth {depth}: only {} up after {gone}", ball.y); }
                }
                let height = crossed.expect("reaches the line");
                assert!((0.5..CROSSBAR_HEIGHT - BALL_RADIUS).contains(&height), "team {team} charge {charge} spin {spin} depth {depth} z {z}: {height}");
            } }
        } } }
    }

    /// Lift is for getting over people, not a cheat code against a keeper with a clear view.
    #[test]
    fn a_lifted_shot_is_no_sure_goal_against_a_lone_keeper() {
        let goal_x = attack_goal_x(pitch_geometry(5, PITCH_VERSION), 0);
        for misread in [0.0f32, 2.2] {
            let average = |lift: bool, spins: &[f32]| {
                let mut total = 0.0;
                for depth in [13.0f32, 19.0, 26.0] { for z in [0.0f32, 10.0, 20.0] {
                    total += [7.0f32, -7.0].iter().flat_map(|at| spins.iter().map(move |spin| (*at, *spin)))
                        .map(|(at, spin)| scoring_share((goal_x - depth, z), at, spin, 0.7, misread, lift)).fold(0.0, f32::max);
                } }
                total / 9.0
            };
            let (flat, lifted, both) = (average(false, &[0.0]), average(true, &[0.0]), average(true, &[-1.0, 1.0]));
            assert!((lifted - flat).abs() < 0.12, "lifted {lifted} against {flat}");
            assert!(both < 0.72, "both {both}");
        }
    }

    #[test]
    fn a_curled_shot_comes_back_to_the_point_aimed_at_from_either_end_and_either_side() {
        let pitch = pitch_geometry(5, PITCH_VERSION);
        for team in [0u8, 1] { for spin in [-1.0f32, -0.5, 0.5, 1.0] { for (depth, z) in [(15.0f32, 0.0f32), (25.0, 12.0), (38.0, -9.0)] {
            let goal_x = attack_goal_x(pitch, team);
            let (x, target) = (goal_x - goal_x.signum() * depth, 7.0f32);
            let aim = vnorm(goal_x - x, target - z);
            let dir = curled_shot(pitch, team, x, z, DRIBBLE_DIST, aim, spin);
            let mut ball = test_ball(None);
            (ball.x, ball.z) = (x + dir.0 * DRIBBLE_DIST, z + dir.1 * DRIBBLE_DIST);
            (ball.vx, ball.vz, ball.spin) = (dir.0 * 60.0, dir.1 * 60.0, spin);
            let mut widest = 0.0f32;
            for _ in 0..60 {
                let before = (ball.x, ball.z);
                advance_free_ball(&mut ball, 0.04);
                widest = widest.max(((ball.x - x) * aim.1 - (ball.z - z) * aim.0).abs());
                if (ball.x - goal_x) * goal_x.signum() >= 0.0 {
                    let f = (goal_x - before.0) / (ball.x - before.0);
                    let crossed = before.1 + (ball.z - before.1) * f;
                    assert!((crossed - target).abs() < 1.0, "team {team} spin {spin} depth {depth}: {crossed}");
                    break;
                }
            }
            assert!(widest > depth * depth * 0.036 * spin.abs() / 12.0, "it should visibly bend: {widest}");
        } } }
    }

    #[test]
    fn spin_keeps_pace_fades_and_leaves_straight_balls_alone() {
        let mut straight = test_ball(None); (straight.vx, straight.vz) = (40.0, 9.0);
        let mut bent = test_ball(None); (bent.vx, bent.vz, bent.spin) = (40.0, 9.0, 0.8);
        curl::turn(&mut straight, 0.04); curl::turn(&mut bent, 0.04);
        assert_eq!((straight.vx, straight.vz), (40.0, 9.0));
        assert!((vlen(bent.vx, bent.vz) - vlen(40.0, 9.0)).abs() < 0.001);
        assert!(bent.vz > 9.0 && bent.spin < 0.8 && bent.spin > 0.0);
        for bad in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] { assert_eq!(curl::amount(bad), 0.0); }
        assert_eq!((curl::amount(9.0), curl::amount(-9.0)), (1.0, -1.0));
        // Any blocking touch ends the bend.
        bent.steer_until_ms = 99_999;
        apply_shot_block(&mut bent, &human(), 1_000);
        assert_eq!((bent.spin, bent.steer_until_ms), (0.0, 0));
    }

    #[test]
    fn leaning_on_a_shot_needs_a_sideways_stick_and_soon_runs_out() {
        let lean = |input: (f32, f32), now: i64| {
            let mut ball = test_ball(None); (ball.vx, ball.steer_until_ms) = (50.0, 1_450);
            curl::steer(&mut ball, input, now, 0.04);
            ball.spin
        };
        assert!(lean((0.0, 1.0), 1_000) > 0.0 && lean((0.0, -1.0), 1_000) < 0.0);
        assert_eq!(lean((1.0, 0.0), 1_000), 0.0, "running straight on adds nothing");
        assert_eq!(lean((0.9, 0.42), 1_000), 0.0, "nor does the slant the shot was aimed with");
        assert_eq!(lean((0.0, 0.0), 1_000), 0.0);
        assert_eq!(lean((0.0, 1.0), 1_450), 0.0, "the moment has passed");
    }

    #[test]
    fn knock_on_requires_carrier_reach_and_uses_normalized_input() {
        let mut p = human(); p.id = 10; p.in_x = 3.0; p.in_z = 4.0;
        let mut b = test_ball(Some(p.id)); b.lock_until_ms = 9_000;
        assert!(knock_on(&mut p, &mut b, 2_000));
        assert_eq!((b.vx,b.vz), (KNOCK_ON_POWER*0.6,KNOCK_ON_POWER*0.8));
        assert_eq!((b.x,b.z,b.y),(1.0,0.0,0.0));
        assert_eq!(b.owner,None); assert_eq!(b.lock_until_ms,0);
        assert_eq!((p.action_kind,p.action_contact_ms),(ACTION_KICK,2_000));
        for mode in 0..5 {
            let mut p = human(); p.id=10;
            record_ball_action(&mut p,ACTION_HEADER,1_500);
            let mut b=test_ball(Some(p.id));
            match mode { 0=>b.owner=None,1=>b.owner=Some(11),2=>b.x=9.0,3=>b.y=2.0,_=>p.last_kick_ms=2_000 }
            assert!(!knock_on(&mut p,&mut b,2_000));
            assert_eq!((b.vx,b.vz),(0.0,0.0));
            assert_eq!((p.action_kind,p.action_contact_ms),(ACTION_HEADER,1_500),
                "a rejected attempt must not replace the athlete's actual contact");
        }
    }

    #[test]
    fn contact_metadata_is_independent_of_cooldowns_activity_and_replacement() {
        let mut player = human();
        assert_eq!((player.action_kind,player.action_contact_ms),(0,0));
        player.last_kick_ms = 1_900;
        player.last_input_ms = 1_500;
        player.charge_start_ms = 1_700;
        player.server_time_ms = 1_950;
        record_ball_action(&mut player,ACTION_HEADER,1_975);
        assert_eq!((player.last_kick_ms,player.last_input_ms,player.charge_start_ms,player.server_time_ms),
            (1_900,1_500,1_700,1_950),"cosmetic metadata must not alter gameplay timing");
        cancel_player_actions(&mut player);
        note_activity(&mut player,2_000);
        assert_eq!((player.action_kind,player.action_contact_ms),(ACTION_HEADER,1_975));
        let replacement = new_player(player.controller,player.name.clone(),player.team,player.slot,
            player.x,player.z,2_100,player.match_id);
        assert_eq!((replacement.action_kind,replacement.action_contact_ms),(0,0));
    }

    #[test]
    fn swept_contact_stamp_uses_capped_snapshot_interval() {
        for dt in [0.0,0.016,0.05,0.1] {
            let start = 10_000-(dt*1_000.0_f32).round() as i64;
            assert_eq!(swept_action_time(10_000,dt,0.0),start);
            assert_eq!(swept_action_time(10_000,dt,1.0),10_000);
            let middle = swept_action_time(10_000,dt,0.5);
            assert!(middle >= start && middle <= 10_000);
        }
        assert_eq!(swept_action_time(10_000,0.1,0.25),9_925);
    }

    #[test]
    fn switch_selection_predicts_play_and_excludes_reserved_athletes() {
        let mut mine=human();mine.id=10;
        let mut a=human();a.id=11;a.controller=None;a.x=20.0;a.slot=2;
        let mut b=a.clone();b.id=12;b.x=0.0;b.slot=3;
        let mut keeper=b.clone();keeper.id=13;keeper.slot=0;
        let mut ball=test_ball(None);ball.x=0.0;ball.vx=100.0;
        let mut candidates=vec![a,b,keeper];
        assert_eq!(switch_target(pitch_geometry(5, 0), &candidates,&mine,&ball,2_000).unwrap().id,11);
        candidates[0].controller=Some(Identity::ZERO);
        assert_eq!(switch_target(pitch_geometry(5, 0), &candidates,&mine,&ball,2_000).unwrap().id,12);
        candidates[1].downed_until_ms=3_000;
        assert_eq!(switch_target(pitch_geometry(5, 0), &candidates,&mine,&ball,2_000).unwrap().id,13);
        candidates[2].chat=true;
        assert!(switch_target(pitch_geometry(5, 0), &candidates,&mine,&ball,2_000).is_none());
    }

    #[test]
    fn control_transfer_preserves_person_and_physical_penalties_without_cooldown_bypass() {
        let mut mine=human();mine.goals=3;mine.dash_cd_ms=9_000;mine.stamina=0.2;
        let mut target=human();target.controller=None;target.goals=2;target.stamina=0.8;
        target.yellow=1;target.x=20.0;target.foul_cd_ms=10_000;target.charge_start_ms=1_000;
        record_ball_action(&mut mine,ACTION_KICK,1_850);
        record_ball_action(&mut target,ACTION_HEADER,1_700);
        mine.last_kick_ms=1_850;target.last_kick_ms=1_000;
        transfer_control(&mut mine,&mut target,2_000);
        assert_eq!(target.controller,Some(Identity::ZERO));assert_eq!(mine.controller,None);
        assert_eq!((target.goals,mine.goals),(3,2));
        assert_eq!((target.stamina,target.yellow,target.x),(0.8,1,20.0));
        assert_eq!((target.dash_cd_ms,target.foul_cd_ms),(9_000,10_000));
        assert_eq!(target.charge_start_ms,0);assert_eq!(target.last_input_ms,2_000);
        assert_eq!(target.last_kick_ms,1_850,"cooldown still follows the human");
        assert_eq!((mine.action_kind,mine.action_contact_ms),(ACTION_KICK,1_850));
        assert_eq!((target.action_kind,target.action_contact_ms),(ACTION_HEADER,1_700),
            "contact animation stays with the athlete who made contact");
    }

    fn cpu(id: u64, team: u8, slot: u8, x: f32, z: f32) -> Player {
        let mut p = new_player(None, format!("CPU {id}"), team, slot, x, z, 1_000, 0);
        p.id = id;
        p
    }

    #[test]
    fn defensive_threats_receive_unique_goal_side_markers() {
        let now = 2_000;
        let players = vec![
            cpu(1,0,0,-76.0,0.0), cpu(2,0,1,-45.0,-12.0), cpu(3,0,2,-45.0,12.0),
            cpu(4,0,3,5.0,-24.0), cpu(5,0,4,5.0,24.0),
            cpu(11,1,3,-60.0,-11.0), cpu(12,1,4,-50.0,10.0), cpu(13,1,2,10.0,0.0),
        ];
        let left = defensive_mark_target(pitch_geometry(5, 0), &players[1], &players, now, 0).unwrap();
        let right = defensive_mark_target(pitch_geometry(5, 0), &players[2], &players, now, 0).unwrap();
        assert_eq!(left.id, 11);
        assert_eq!(right.id, 12);
        assert_ne!(left.id, right.id, "two defenders cannot shadow the same threat");
        assert!(left.x < players[5].x && right.x < players[6].x,
            "marking positions stay between each attacker and the defending goal");
    }

    #[test]
    fn active_human_defender_does_not_consume_an_ai_marking_assignment() {
        let now = 2_000;
        let mut human_defender = cpu(2,0,1,-48.0,-10.0);
        human_defender.controller = Some(Identity::ZERO);
        human_defender.last_input_ms = now;
        let players = vec![
            cpu(1,0,0,-76.0,0.0), human_defender, cpu(3,0,2,-42.0,10.0),
            cpu(4,0,3,0.0,-20.0), cpu(5,0,4,0.0,20.0), cpu(11,1,4,-57.0,-9.0),
        ];
        assert_eq!(defensive_mark_target(pitch_geometry(5, 0), &players[2], &players, now, 0).unwrap().id, 11);
    }

    #[test]
    fn keeper_prefers_a_safe_fullback_then_falls_back_to_an_open_teammate() {
        let now = 2_000;
        let base = vec![
            cpu(1,0,0,-75.0,0.0), cpu(2,0,1,-46.0,-16.0), cpu(3,0,2,-46.0,16.0),
            cpu(4,0,3,-5.0,-20.0), cpu(5,0,4,-5.0,20.0),
            cpu(11,1,3,-45.0,-14.0), cpu(12,1,4,10.0,-20.0),
        ];
        assert_eq!(keeper_distribution_target(pitch_geometry(5, 0), &base[0], &base, now, 0).unwrap().id, 3,
            "the covered fullback is rejected and the open fullback beats a distant forward");

        let mut covered = base.clone();
        covered.push(cpu(13,1,2,-45.0,15.0));
        assert_eq!(keeper_distribution_target(pitch_geometry(5, 0), &covered[0], &covered, now, 0).unwrap().id, 5,
            "when both fullbacks are covered, distribution uses the safest open teammate");
    }

    #[test]
    fn through_ball_requires_a_live_line_breaking_run_and_targets_space() {
        let now = 2_000;
        let owner = cpu(5, 0, 4, 20.0, 0.0);
        let mut runner = cpu(4, 0, 3, 50.0, 0.0);
        runner.vx = 10.0;
        runner.in_x = 1.0;
        let players = vec![
            cpu(1, 0, 0, -75.0, 0.0),
            cpu(2, 0, 1, -35.0, -18.0),
            cpu(3, 0, 2, -35.0, 18.0),
            runner.clone(),
            owner.clone(),
            cpu(11, 1, 0, 75.0, 0.0),
            cpu(12, 1, 1, 56.0, 20.0),
            cpu(13, 1, 2, 48.0, -20.0),
            cpu(14, 1, 3, 5.0, 25.0),
            cpu(15, 1, 4, 5.0, -25.0),
        ];
        let target = through_ball_target(pitch_geometry(5, 0), &owner, &players, now, 0).unwrap();
        assert_eq!(target.id, runner.id);
        assert!(target.x > 56.0 && target.x > runner.x + 10.0,
            "the pass must enter space beyond the last outfield defender");
        assert!(should_attempt_through(0.75, 10.0, &target));

        let mut stationary = players.clone();
        stationary[3].vx = 0.0;
        stationary[3].in_x = 0.0;
        assert!(through_ball_target(pitch_geometry(5, 0), &owner, &stationary, now, 0).is_none(),
            "a stationary teammate is not mislabeled as a line-breaking run");
        let mut dismissed = players;
        dismissed[3].red = true;
        assert!(through_ball_target(pitch_geometry(5, 0), &owner, &dismissed, now, 0).is_none(),
            "a dismissed runner cannot receive a through-ball");
    }

    #[test]
    fn combination_choreography_moves_only_available_ai_participants() {
        let now = 2_000;
        let passer = cpu(5, 0, 4, 20.0, 0.0);
        let receiver = cpu(4, 0, 3, 34.0, 8.0);
        let combo = MatchCombinationV1 {
            scope_key: 0,
            match_id: 0,
            team: 0, kind: 1, passer_id: passer.id, receiver_id: receiver.id,
            target_x: 48.0, target_z: 8.0, return_x: 45.0, return_z: 0.0,
            started_ms: now, expires_ms: now + COMBINATION_MS,
        };
        let loose = test_ball(None);
        let first_run = combination_input(&receiver, &loose, &combo, now).unwrap();
        assert!(first_run.2 && first_run.0 > 0.99,
            "the intended wall player must attack the first pass");
        let pass_and_move = combination_input(&passer, &loose, &combo, now).unwrap();
        assert!(pass_and_move.2 && pass_and_move.0 > 0.99,
            "the original passer must start its run while the first pass is traveling");
        let return_ball = test_ball(Some(receiver.id));
        let return_run = combination_input(&passer, &return_ball, &combo, now + 400).unwrap();
        assert!(return_run.2 && return_run.0 > 0.99,
            "the original passer must sprint through for the return");

        let mut active_human = receiver.clone();
        active_human.controller = Some(Identity::ZERO);
        active_human.last_input_ms = now;
        assert!(combination_input(&active_human, &loose, &combo, now).is_none(),
            "server choreography cannot override an active human teammate");
        let mut downed = receiver;
        downed.downed_until_ms = now + 1_000;
        assert!(combination_input(&downed, &loose, &combo, now).is_none(),
            "a knocked-down runner cannot continue a combination");
        assert!(combination_input(&passer, &return_ball, &combo, combo.expires_ms).is_none(),
            "expired routines cannot keep steering players");
    }

    #[test]
    fn cross_plan_commits_two_distinct_ai_runs_and_chooses_finish_by_height() {
        let now=2_000;
        let crosser=cpu(5,0,4,45.0,28.0);
        let mut active_human=cpu(4,0,3,48.0,5.0);
        active_human.controller=Some(Identity::ZERO);active_human.last_input_ms=now;
        let players=vec![cpu(1,0,0,-75.0,0.0),cpu(2,0,1,30.0,10.0),cpu(3,0,2,34.0,-12.0),
            active_human,crosser.clone(),cpu(11,1,0,76.0,0.0),cpu(12,1,1,62.0,18.0),
            cpu(13,1,2,61.0,-20.0),cpu(14,1,3,30.0,32.0),cpu(15,1,4,30.0,-32.0)];
        let plan=cross_plan(pitch_geometry(5, 0), &crosser,&players,now,0,false).expect("wide final-third carrier should cross");
        assert_ne!(plan.near_id,plan.far_id);
        assert!(![crosser.id,4].contains(&plan.near_id) && ![crosser.id,4].contains(&plan.far_id),
            "cross choreography cannot override its crosser or an active human");
        assert!(plan.near_z>0.0 && plan.far_z<0.0);
        let mut routine=MatchCrossRoutineV1{scope_key:0,match_id:0,team:0,kind:0,crosser_id:crosser.id,near_id:plan.near_id,
            far_id:plan.far_id,near_x:plan.near_x,near_z:plan.near_z,far_x:plan.far_x,
            far_z:plan.far_z,target_x:plan.target_x,target_z:plan.target_z,serve_after_ms:now,
            started_ms:now,expires_ms:now+CROSS_ROUTINE_MS};
        let near=players.iter().find(|p|p.id==plan.near_id).unwrap();
        let far=players.iter().find(|p|p.id==plan.far_id).unwrap();
        let near_run=cross_run_input(near,&routine,now).unwrap();
        let far_run=cross_run_input(far,&routine,now).unwrap();
        assert!(near_run.2 && far_run.2 && near_run.1*far_run.1<0.0,
            "near and far runners must attack opposite post lanes");
        routine.kind=1;
        assert_eq!(cross_run_input(&crosser,&routine,now),Some((0.0,0.0,false)),
            "corner taker must hold the spot while both runners move");
        let mut claimed=(*near).clone();claimed.controller=Some(Identity::ZERO);claimed.last_input_ms=now;
        assert!(cross_run_input(&claimed,&routine,now).is_none(),
            "corner choreography cannot steer an active human after selection");
        assert!(cross_run_input(&near,&routine,routine.expires_ms).is_none(),
            "expired corner choreography cannot steer a runner");
        assert_eq!(cross_finish_kind(0.8),Some(0));
        assert_eq!(cross_finish_kind(2.0),Some(1));
        assert_eq!(cross_finish_kind(4.0),None);
        let velocity=cross_velocity((crosser.x,crosser.z),(plan.target_x,plan.target_z));
        assert!((PASS_POWER*0.85..=KICK_POWER).contains(&vlen(velocity.0,velocity.1)));
        let mut central=crosser;central.z=0.0;
        assert!(cross_plan(pitch_geometry(5, 0), &central,&players,now,0,false).is_none(),"central possession is not a cross");
    }

    #[test]
    fn passes_go_where_the_player_aims_and_arrive_at_a_playable_pace() {
        let now = 2_000;
        let mut me = cpu(1,0,1,0.0,0.0);
        me.facing = 0.0;
        let mut far = cpu(2,0,2,30.0,2.0);
        far.vz = 10.0;
        let players = vec![me.clone(), far.clone(), cpu(3,0,3,-8.0,0.0)];
        let (x, z, to) = aimed_pass_target(&me, &players, now).unwrap();
        assert!(to == 2 && x > 29.0 && z > 5.0, "the aimed team-mate gets it, led into their run, not the nearest one behind");
        me.facing = std::f32::consts::PI;
        assert!(aimed_pass_target(&me, &players, now).unwrap().0 < 0.0, "turning round picks the other one");
        me.facing = 0.0;
        let marked = vec![me.clone(), cpu(2,0,2,30.0,2.0), cpu(3,0,3,24.0,-13.0), cpu(4,0,4,-8.0,0.0), cpu(11,1,1,20.0,1.5)];
        assert!(aimed_pass_target(&me, &marked, now).unwrap().1 < -5.0, "the free one beside the marked one, not the one behind");
        me.facing = std::f32::consts::PI;
        for d in [8.0, 20.0, 40.0] {
            let arrive = pass_power(d) - d * BALL_FRICTION;
            assert!((15.0..CONTROL_TAKE_MAX).contains(&arrive), "{d}: arrives at {arrive}");
            assert!(pass_time(d, pass_power(d)) < 1.6);
        }
    }

    #[test]
    fn a_defender_in_the_lane_rules_out_the_pass() {
        let now = 2_000;
        let owner = cpu(1,0,1,0.0,0.0);
        let mate = cpu(2,0,3,30.0,0.0);
        let mut players = vec![owner.clone(), mate, cpu(11,1,1,15.0,1.0)];
        assert!(pass_target(pitch_geometry(5, 0), &owner, &players, now).is_none());
        players[2].z = 22.0;
        assert_eq!(pass_target(pitch_geometry(5, 0), &owner, &players, now).unwrap().id, 2);
        players[2].x = 40.0; players[2].z = 0.0;
        assert!(lane_clearance(0, (0.0,0.0), (30.0,0.0), &players, now) > 100.0,
            "an opponent past the receiver does not block the lane");
    }

    #[test]
    fn a_rolling_ball_is_met_ahead_of_where_it_is() {
        let mut ball = test_ball(None);
        ball.x = 0.0; ball.z = 0.0; ball.vx = 30.0; ball.vz = 0.0;
        let p = cpu(1,0,1,20.0,12.0);
        let (x, z, t) = meet_ball(&p, &ball);
        assert!(x > 8.0 && x < 32.0 && z.abs() < 0.01 && t > 0.2 && t < 1.5, "{x} {z} {t}");
        ball.vx = 0.0;
        assert!(meet_ball(&p, &ball).0.abs() < 0.01, "a still ball is met where it lies");
    }

    #[test]
    fn players_gather_speed_instead_of_snapping_to_it() {
        let step = 1.0 / TICK_HZ as f32;
        let mut v = (0.0, 0.0);
        let mut steps = 0;
        while v != (BASE_SPEED, 0.0) { v = approach_velocity(v, (BASE_SPEED, 0.0), RUN_ACCEL * step); steps += 1; assert!(steps < 20); }
        assert!((4..=6).contains(&steps), "full jog in about a fifth of a second, took {steps} steps");
        let turned = approach_velocity(v, (-BASE_SPEED, 0.0), RUN_ACCEL * step);
        assert!(turned.0 > 0.0, "a full reversal has to slow down first");
        assert!((0.3..0.7).contains(&(1.0 - (1.0 - ai_tackle_probability(0.5, step)).powi(TICK_HZ as i32))));
    }

    #[test]
    fn a_cup_run_draws_four_opponents_and_ends_on_the_first_defeat() {
        for nation in [0, N_COUNTRIES - 1] {
            let mut draw = cup_draw(nation, |n| n - 1);
            assert!(draw.len() == CUP_ROUNDS && !draw.contains(&nation));
            draw.sort_unstable(); draw.dedup();
            assert_eq!(draw.len(), CUP_ROUNDS, "no opponent twice");
        }
        let fresh = CupRunV1 { identity: Identity::ZERO, match_id: 0, playing: true, nation: 1, level: 0,
            opponents: vec![2,3,4,5], scores: vec![], state: CUP_ACTIVE, titles: 0, server_time_ms: 0 };
        let mut run = fresh.clone();
        for round in 0..CUP_ROUNDS {
            assert_eq!((cup_round(&run), run.state), (round, CUP_ACTIVE));
            record_cup_result(&mut run, 2, 1);
        }
        assert_eq!((run.state, run.titles, run.scores.len()), (CUP_CHAMPION, 1, 8));
        let mut run = fresh;
        record_cup_result(&mut run, 1, 0);
        record_cup_result(&mut run, 0, 3);
        assert_eq!((run.state, run.titles), (CUP_OUT, 0));
    }

    #[test]
    fn computer_opponents_ease_off_only_against_people() {
        let mut players = vec![cpu(1,0,1,0.0,0.0), cpu(2,0,2,5.0,0.0), cpu(11,1,1,9.0,0.0)];
        assert_eq!(computer_side(&players), None, "an all-computer match is full strength");
        players[0].controller = Some(Identity::ZERO);
        assert_eq!(computer_side(&players), Some(1));
        players[2].controller = Some(Identity::ONE);
        assert_eq!(computer_side(&players), None, "people on both sides get no help");
        let steps: Vec<_> = (0..N_LEVELS).map(|l| handicap(l as f32)).collect();
        for pair in steps.windows(2) {
            assert!(pair[1].pace > pair[0].pace && pair[1].bite > pair[0].bite && pair[1].wayward <= pair[0].wayward);
        }
        assert!(handicap(1.35).pace < handicap(2.0).pace, "an easy run's final stays below a hard friendly");
    }

    #[test]
    fn control_follows_a_completed_pass_for_a_lone_player() {
        let now = 20_000;
        let mut players = vec![cpu(1,0,1,0.0,0.0), cpu(2,0,2,20.0,0.0), cpu(3,0,0,-70.0,0.0), cpu(11,1,1,9.0,0.0)];
        players[0].controller = Some(Identity::ZERO);
        players[0].last_input_ms = now - 100;
        assert_eq!(follow_ball(&players, 2, now), Some((0, 1)));
        assert_eq!(follow_ball(&players, 1, now), None, "already there");
        assert_eq!(follow_ball(&players, 3, now), None, "the keeper distributes by itself");
        assert_eq!(follow_ball(&players, 11, now), None, "never to the other side");
        assert_eq!(follow_ball(&players, 2, now + AFK_MS * 2), None, "not for someone who has gone idle");
        players[1].controller = Some(Identity::ONE);
        players.push(cpu(4,0,3,30.0,0.0));
        assert_eq!(follow_ball(&players, 4, now), None, "two people on a side each keep their own");
    }

    #[test]
    fn a_pass_takes_the_person_to_its_receiver() {
        let now = 20_000;
        let mut me = cpu(1,0,1,0.0,0.0);
        me.controller = Some(Identity::ZERO);
        me.last_input_ms = now;
        let mate = cpu(2,0,2,20.0,0.0);
        assert!(pass_takes_control(&me, &mate, now));
        assert!(!pass_takes_control(&cpu(1,0,1,0.0,0.0), &mate, now), "computer passes move nobody");
        assert!(!pass_takes_control(&me, &cpu(3,0,0,-70.0,0.0), now), "the keeper distributes by itself");
        assert!(!pass_takes_control(&me, &Player { controller: Some(Identity::ONE), ..mate.clone() }, now), "another person keeps theirs");
        assert!(!pass_takes_control(&me, &Player { downed_until_ms: now + 1, ..mate.clone() }, now));

        (me.in_x, me.in_z, me.sprint, me.vx) = (0.0, 1.0, true, 7.0);
        let mut mate = Player { vx: 5.0, ..mate };
        hand_over(&mut me, &mut mate, now);
        assert_eq!((mate.controller, me.controller), (Some(Identity::ZERO), None));
        assert_eq!((mate.in_x, mate.in_z, mate.sprint), (0.0, 1.0, true), "still steering");
        assert_eq!((mate.vx, me.vx), (5.0, 7.0), "nobody stops dead");
    }

    #[test]
    fn the_receiver_meets_the_pass_until_steered_elsewhere() {
        let mut p = cpu(2,0,2,20.0,6.0);
        let ball = Ball { vx: 30.0, ..test_ball(None) };
        let run = PassRunV1 { identity: Identity::ZERO, match_id: 0, passer_id: 1, receiver_id: 2, steer_x: 1.0, steer_z: 0.0, through: false, facing: 0.0, until_ms: 9_000 };
        let (_, z, _) = meet_pass(&p, &ball, &run).unwrap();
        assert!(z < -0.5, "no keys held: comes across to the ball");
        p.in_x = 1.0;
        assert!(meet_pass(&p, &ball, &run).is_some(), "the direction held for the pass is not a new one");
        (p.in_x, p.in_z) = (0.0, 1.0);
        assert!(meet_pass(&p, &ball, &run).is_none(), "a new direction is the person's");
        (p.in_x, p.in_z) = (0.0, 0.0);
        // A through ball is met level with the runner or ahead of them, never on the way back.
        for start in [4.0, 30.0, 40.0] {
            let run = PassRunV1 { through: true, ..run.clone() };
            let (mut ball, mut runner) = (Ball { vx: THROUGH_POWER, ..test_ball(None) }, cpu(2,0,2,start,6.0));
            let caught = (0..60).any(|_| {
                let (x, z, sprint) = meet_pass(&runner, &ball, &run).unwrap();
                let pace = BASE_SPEED * if sprint { SPRINT_MUL } else { 1.0 } * 0.05;
                (runner.x, runner.z) = (runner.x + x * pace, runner.z + z * pace);
                advance_free_ball(&mut ball, 0.05);
                ball.vx < CONTROL_TAKE_MAX && dist(runner.x, runner.z, ball.x, ball.z) < CONTROL_RADIUS
            });
            assert!(caught && runner.x > start - 0.5, "from {start}: {caught} at {}", runner.x);
        }
        let still = PassRunV1 { steer_x: 0.0, ..run };
        p.in_x = 1.0;
        assert!(meet_pass(&p, &ball, &still).is_none(), "passed standing still, then steered");
    }

    #[test]
    fn a_shot_that_is_nearly_on_target_goes_just_inside_the_post() {
        let pitch = pitch_geometry(5, 0);
        let goal = attack_goal_x(pitch, 0);
        let (x, from) = (goal - 20.0, std::f32::consts::FRAC_PI_4);
        let lands = |d: (f32, f32), z: f32| z + d.1 / d.0 * 20.0;
        // Straight ahead from just outside the post: bent in. From the middle: untouched.
        let bent = lands(aimed_shot(pitch, 0, x, 12.0, 0.0), 12.0);
        assert!(bent > 5.0 && bent < GOAL_HALF_Z - 1.0, "{bent}");
        assert_eq!(aimed_shot(pitch, 0, x, 3.0, 0.0), (1.0, 0.0));
        // Diagonally out of the corner of the eight-way keyboard, still on the side aimed at.
        assert!(lands(aimed_shot(pitch, 0, x, -22.0, from), -22.0).abs() < GOAL_HALF_Z);
        assert!(lands(aimed_shot(pitch, 0, x, -5.0, from), -5.0) < GOAL_HALF_Z);
        // Clearly not a shot: across the pitch, away from goal, or from the other half.
        for (px, z, facing) in [(x, 0.0, std::f32::consts::FRAC_PI_2), (x, 12.0, std::f32::consts::PI), (-goal + 5.0, 12.0, 0.0)] {
            assert_eq!(aimed_shot(pitch, 0, px, z, facing), (facing.cos(), facing.sin()));
        }
        // The other side shoots the other way.
        assert!(aimed_shot(pitch, 1, -x, 12.0, std::f32::consts::PI).0 < 0.0);
    }

    #[test]
    fn athletes_on_their_feet_never_share_a_spot() {
        let (now, pitch) = (20_000, pitch_geometry(5, 0));
        let gap = |p: &[Player]| dist(p[0].x, p[0].z, p[1].x, p[1].z);
        let mut pair = vec![cpu(1,0,1,0.0,0.0), cpu(11,1,1,0.0,0.0)];
        for _ in 0..10 { keep_apart(pitch, &mut pair, now); }
        assert!(gap(&pair) > BODY_GAP * 0.95 && gap(&pair) <= BODY_GAP + 0.01, "{}", gap(&pair));
        let mut corner = vec![cpu(1,0,1,pitch.half_x,pitch.half_z), cpu(11,1,1,pitch.half_x,pitch.half_z)];
        for _ in 0..10 { keep_apart(pitch, &mut corner, now); }
        assert!(corner.iter().all(|p| p.x <= pitch.half_x - PLAYER_RADIUS && p.z <= pitch.half_z - PLAYER_RADIUS));
        let mut slide = vec![cpu(1,0,1,0.0,0.0), cpu(11,1,1,0.5,0.0)];
        slide[1].slide_until_ms = now + 200;
        keep_apart(pitch, &mut slide, now);
        assert_eq!(gap(&slide), 0.5, "a slide still goes through");
    }

    #[test]
    fn a_lone_player_left_far_behind_rejoins_play() {
        let now = 20_000;
        let pitch = pitch_geometry(5, 0);
        let mut players = vec![cpu(1,0,1,60.0,20.0), cpu(2,0,2,-30.0,0.0), cpu(3,0,0,-70.0,0.0), cpu(11,1,1,-20.0,0.0)];
        players[0].controller = Some(Identity::ZERO);
        players[0].last_input_ms = now - 100;
        let at = |x: f32, owner| Ball { x, z: 0.0, owner, ..test_ball(owner) };
        assert_eq!(rejoin_play(pitch, &players, &at(-20.0, Some(11)), now), Some((0, 1)));
        assert_eq!(rejoin_play(pitch, &players, &at(-20.0, None), now), Some((0, 1)), "a loose ball counts too");
        assert_eq!(rejoin_play(pitch, &players, &at(35.0, Some(11)), now), None, "still in the picture");
        assert_eq!(rejoin_play(pitch, &players, &Ball { vx: -30.0, ..at(-20.0, None) }, now), None, "a pass in flight has not settled anything");
        players[0].in_x = -1.0;
        assert_eq!(rejoin_play(pitch, &players, &at(-20.0, Some(11)), now), None, "already running back");
        players[0].in_x = 1.0;
        assert_eq!(rejoin_play(pitch, &players, &at(-20.0, Some(11)), now), Some((0, 1)), "running the other way");
        assert_eq!(rejoin_play(pitch, &players, &at(-30.0, Some(2)), now), None, "own side has it");
        assert_eq!(rejoin_play(pitch, &players, &at(-68.0, None), now), Some((0, 1)), "an outfielder, though the keeper is nearer");
        players[1].controller = Some(Identity::ONE);
        assert_eq!(rejoin_play(pitch, &players, &at(-20.0, None), now), None, "two people keep their own");
    }

    #[test]
    fn existing_stats_create_distinct_tactical_personalities() {
        assert!(should_press(1, 18.0, 0.90));
        assert!(!should_press(1, 18.0, 0.25));
        assert!(should_press(3, 13.0, 0.90));
        assert!(!should_press(3, 13.0, 0.60));
        assert!(personality_shoot_range(34.0, 0.35) > personality_shoot_range(34.0, 0.85) + 8.0);
        assert!(should_attempt_pass(0.85, 20.0, 14.0));
        assert!(!should_attempt_pass(0.35, 20.0, 14.0));
        assert!(off_ball_run_ahead(1.10) > off_ball_run_ahead(0.92) + 10.0);

        let ball = Ball { owner: Some(11), ..test_ball(Some(11)) };
        let mut high = cpu(4,0,3,0.0,18.0); high.aggression = 0.90;
        let mut low = high.clone(); low.aggression = 0.25;
        let players = vec![
            cpu(1,0,0,-75.0,0.0), cpu(2,0,1,-50.0,-15.0), cpu(3,0,2,-50.0,15.0),
            high.clone(), cpu(5,0,4,0.0,2.0), cpu(11,1,4,0.0,0.0),
        ];
        let pressing = bot_input(pitch_geometry(5, 0), &high, &ball, &players, 2_000, 0, 0);
        let holding = bot_input(pitch_geometry(5, 0), &low, &ball, &players, 2_000, 0, 0);
        assert!(pressing.2 && pressing.0 < -0.3 && pressing.1 < -0.5,
            "a second presser sprints to cover behind the first instead of joining the scrum");
        assert!(!holding.2 && holding.0 > 0.20,
            "the conservative player preserves its formation instead of copying the presser");
    }

    #[test]
    fn membership_release_accepts_legacy_none_but_rejects_a_different_projection() {
        let first = ConnectionId::from_u128(1);
        let second = ConnectionId::from_u128(2);
        let member = MatchMember { identity: Identity::ZERO, match_id: 7, player_id: 42,
            connection_id: first, joined_ms: 1_000 };
        let mut player = new_player(Some(Identity::ZERO), "Legacy".into(), 0, 1,
            0.0, 0.0, 1_000, 7);
        player.id = 42;
        assert!(membership_may_release_player(&player, &member),
            "a migrated pre-projection membership must be able to release its slot");
        player.connection_id = Some(first);
        assert!(membership_may_release_player(&player, &member));
        player.connection_id = Some(second);
        assert!(!membership_may_release_player(&player, &member),
            "a stale membership must not clear another connection's public ownership");
    }

    fn trace_shot_to_exit(
        team: u8,
        origin: (f32, f32),
        target_z: f32,
        cadence: f32,
    ) -> FieldExit {
        let direction = goal_shot_direction(pitch_geometry(5, 0), team, origin.0, origin.1, target_z);
        let mut position = (origin.0, 0.0, origin.1);
        let mut velocity = (direction.0 * KICK_POWER, direction.1 * KICK_POWER);
        for _ in 0..2_000 {
            let endpoint = (
                position.0 + velocity.0 * cadence,
                0.0,
                position.2 + velocity.1 * cadence,
            );
            if let Some(exit) = first_field_exit(pitch_geometry(5, 0), position, endpoint) { return exit; }
            position = endpoint;
            let decay = (1.0 - BALL_FRICTION * cadence).max(0.0);
            velocity.0 *= decay;
            velocity.1 *= decay;
        }
        panic!("shot never reached a field boundary");
    }

    #[test]
    fn ball_origin_shots_cross_the_requested_lane_at_capped_cadences() {
        // Run C's most acute miss began almost on the +x line and well outside the mouth.
        // Scalar drag changes arrival time, but not the ray or its crossing lane.
        for cadence in [0.016, 0.05, 0.10] {
            for (team, origin, target_z) in [
                (0, (79.0618, 12.3247), -7.5),
                (1, (-79.0618, 12.3247), -7.5),
                (0, (63.7002, 2.6551), 7.5),
                (1, (-63.7002, 2.6551), 7.5),
            ] {
                let exit = trace_shot_to_exit(team, origin, target_z, cadence);
                assert_eq!(exit.edge, FieldEdge::GoalLine);
                assert!((exit.z - target_z).abs() < 0.002, "cadence {cadence}: {exit:?}");
                assert_eq!(exit.scoring_team(Some(team)), Some(team));
            }
        }
    }

    #[test]
    fn first_exit_orders_cardinal_boundaries_and_preserves_raw_crossing_height() {
        let touchline_first = first_field_exit(pitch_geometry(5, 0), (78.0, 1.0, 48.0), (81.0, 1.0, 52.0)).unwrap();
        assert_eq!(touchline_first.edge, FieldEdge::Touchline);

        let corner_tie = first_field_exit(pitch_geometry(5, 0), (78.0, 1.0, 48.0), (82.0, 1.0, 52.0)).unwrap();
        assert_eq!(corner_tie.edge, FieldEdge::GoalLine,
            "the legacy both-out endpoint resolves an exact corner tie on the goal line");

        let dropping = first_field_exit(pitch_geometry(5, 0), (78.4, 6.0, 0.0), (80.4, -2.0, 0.0)).unwrap();
        assert!((dropping.fraction - 0.5).abs() < 1e-5);
        assert!((dropping.y - 2.0).abs() < 1e-5,
            "height must interpolate the raw endpoint before the ground clamp");
        assert_eq!(dropping.scoring_team(Some(0)), Some(0));
        assert_eq!(dropping.scoring_team(Some(1)), None, "own goals remain disabled");

        let post = first_field_exit(pitch_geometry(5, 0), (78.4, 1.0, 8.4), (80.4, 1.0, 8.4)).unwrap();
        assert_eq!(post.scoring_team(Some(0)), None, "the goal-mouth edge stays strict");
    }

    #[test]
    fn crossing_tick_contacts_must_become_eligible_before_the_line() {
        let start = (75.0, 3.0, 0.0);
        let endpoint = (81.0, 3.0, 0.0);
        let boundary = first_field_exit(pitch_geometry(5, 0), start, endpoint).unwrap();
        let pre_line = swept_contact_fraction(start, endpoint, (78.0, 0.0), KEEPER_REACH,
            None, CROSSBAR_HEIGHT - BALL_RADIUS, false).unwrap();
        assert!(pre_line < boundary.fraction,
            "a keeper whose reach starts in front of the line must retain the save");

        let dropping_start = (75.0, 5.0, 0.0);
        let dropping_endpoint = (81.0, 3.0, 0.0);
        let dropping_boundary = first_field_exit(pitch_geometry(5, 0), dropping_start, dropping_endpoint).unwrap();
        let post_line = swept_contact_fraction(dropping_start, dropping_endpoint, (78.0, 0.0),
            KEEPER_REACH, None, CROSSBAR_HEIGHT - BALL_RADIUS, false).unwrap();
        assert!(post_line > dropping_boundary.fraction,
            "a keeper reached early cannot touch a ball that remains above keeper height until after exit");

        let tie_fraction = dropping_boundary.fraction;
        let tie_end_y = (CROSSBAR_HEIGHT - BALL_RADIUS - dropping_start.1 * (1.0 - tie_fraction))
            / tie_fraction;
        let tied = swept_contact_fraction(dropping_start, (81.0, tie_end_y, 0.0),
            (78.0, 0.0), KEEPER_REACH, None, CROSSBAR_HEIGHT - BALL_RADIUS, false).unwrap();
        assert!((tied - tie_fraction).abs() < 1e-5);
        assert!(!(tied < tie_fraction), "an exact eligibility/boundary tie belongs to the boundary");
    }

    #[test]
    fn capped_fast_shot_keeps_a_swept_pre_line_keeper_save() {
        // A 120 u/s shot over the 100 ms cap ends six metres beyond this keeper, so an endpoint
        // distance check misses it even though the segment enters keeper reach well before the line.
        for sign in [-1.0, 1.0] {
            let mut ball = test_ball(None);
            ball.x = 70.0 * sign;
            ball.y = 1.0;
            ball.vx = 120.0 * sign;
            ball.last_touch = Some(7);
            let motion = advance_free_ball(&mut ball, 0.1);
            assert!(dist(76.0 * sign, 0.0, ball.x, ball.z) > KEEPER_REACH);
            let boundary = first_field_exit(pitch_geometry(5, 0), motion.start, motion.raw_endpoint).unwrap();
            let contact = swept_contact_fraction(motion.start, motion.raw_endpoint,
                (76.0 * sign, 0.0), KEEPER_REACH,
                None, CROSSBAR_HEIGHT - BALL_RADIUS, false).unwrap();
            assert!(contact < boundary.fraction,
                "swept keeper reach must survive the 100 ms crossing step: {contact} vs {}",
                boundary.fraction);

            rewind_ball_to_motion_fraction(&mut ball, motion, contact);
            let contact_x = ball.x;
            let keeper = cpu(99, if sign > 0.0 { 1 } else { 0 }, 0, 76.0 * sign, 0.0);
            apply_shot_block(&mut ball, &keeper, 2_000);
            let redirected = advance_free_ball(&mut ball, 0.1 * (1.0 - contact));
            assert!(first_field_exit(pitch_geometry(5, 0), redirected.start, redirected.raw_endpoint).is_none(),
                "damped remaining motion must stay in play instead of retaining the stale goal crossing");
            assert!((ball.x - contact_x) * sign > 0.0
                    && ball.x.abs() < FIELD_HALF_X - BALL_RADIUS,
                "the remainder advances without an artificial freeze");
            assert_eq!(ball.last_touch, Some(keeper.id));
            assert_eq!(ball.last_touch_ms, 2_000);
        }
    }

    #[test]
    fn swept_contact_respects_open_reach_and_keeper_height_boundaries() {
        let max_keeper_lift = CROSSBAR_HEIGHT - BALL_RADIUS;
        assert!(swept_contact_fraction((0.0, max_keeper_lift, 0.0),
            (4.0, max_keeper_lift, 0.0), (2.0, 0.0), 1.0,
            None, max_keeper_lift, false).is_none(),
            "a ball exactly at the keeper's strict height ceiling is not blockable");
        assert!(swept_contact_fraction((0.0, max_keeper_lift - 0.001, 0.0),
            (4.0, max_keeper_lift - 0.001, 0.0), (2.0, 0.0), 1.0,
            None, max_keeper_lift, false).is_some());

        assert!(swept_contact_fraction((0.0, 2.0, 0.0), (4.0, -0.4, 0.0),
            (2.0, 0.0), 1.0, Some(HEAD_MIN), HEAD_MAX, true).is_none(),
            "touching head height exactly when leaving the strict reach circle has no valid overlap");
    }

    #[test]
    fn crossing_header_order_requires_both_reach_and_head_height_before_exit() {
        let start = (75.0, 3.5, 0.0);
        let endpoint = (81.0, 2.0, 0.0);
        let boundary = first_field_exit(pitch_geometry(5, 0), start, endpoint).unwrap();
        let header = swept_contact_fraction(start, endpoint, (79.5, 0.0), HEADER_RANGE,
            Some(HEAD_MIN), HEAD_MAX, true).unwrap();
        assert!(header < boundary.fraction);

        let late = swept_contact_fraction((75.0, 4.0, 0.0), (81.0, HEAD_MAX, 0.0),
            (79.5, 0.0), HEADER_RANGE, Some(HEAD_MIN), HEAD_MAX, true);
        assert!(late.is_none(),
            "a single endpoint at the height-band surface has no nonzero contact interval");
    }

    #[test]
    fn pitch_versions_preserve_legacy_geometry_until_a_lobby_boundary() {
        for size in [5,7,11] {
            for phase in [PHASE_COUNTDOWN, PHASE_PLAYING, PHASE_CELEBRATION, PHASE_HALFTIME, PHASE_FULLTIME] {
                let mut game = geometry_test_game(size, phase);
                let before = pitch_for_game(&game);
                assert_eq!((before.half_x,before.half_z),(80.0,50.0));
                assert!(!adopt_lobby_geometry(&mut game));
                assert_eq!(game.geometry_version,0);
                assert_eq!(game.clock_ms,54321);
                assert_eq!((game.score0,game.score1),(2,3));
                assert_eq!(pitch_for_game(&game),before);
                game.phase=PHASE_LOBBY;
                assert!(adopt_lobby_geometry(&mut game));
                assert_eq!(game.geometry_version,PITCH_VERSION);
                assert_eq!(pitch_for_game(&game),pitch_geometry(size,PITCH_VERSION));
                assert!(!adopt_lobby_geometry(&mut game));
            }
        }
    }

    #[test]
    fn unsupported_persisted_geometry_is_not_reinterpreted_or_adopted() {
        for (size, version) in [(0,0),(0,1),(6,0),(6,1),(5,2),(7,2),(11,2)] {
            for phase in [PHASE_LOBBY, PHASE_PLAYING] {
                let mut game = geometry_test_game(size, phase);
                game.geometry_version = version;
                let before = spacetimedb::sats::bsatn::to_vec(&game).unwrap();
                assert_eq!(try_pitch_for_game(&game), Err(UNSUPPORTED_GEOMETRY.into()));
                assert!(!adopt_lobby_geometry(&mut game));
                assert_eq!(spacetimedb::sats::bsatn::to_vec(&game).unwrap(), before);
            }
        }
    }

    fn geometry_test_game(size:u8,phase:u8)->Game {
        Game { id:0,team0_country:0,team1_country:1,team0_custom:false,team1_custom:false,
            team0_kit:0,team1_kit:0,team0_animals:vec![],team1_animals:vec![],host:0,
            team0_name:String::new(),team1_name:String::new(),score0:2,score1:3,phase,half:1,
            clock_ms:54321,pause_until:0,overtime:false,cluster_ms:0,kaboom_cd_ms:0,last_tick_ms:0,
            server_time_ms:0,team_size:size,team0_formation:0,team1_formation:0,geometry_version:0, level:0, cup_side:0 }
    }

    #[test]
    fn every_scaled_pitch_spawns_distinct_sides_and_keeps_physical_goals() {
        for size in [5,7,11] {
            let pitch=pitch_geometry(size,PITCH_VERSION);
            for team in [0,1] {
                for form in 0..n_formations(size) {
                    let points:Vec<_>=(0..size).map(|slot|kickoff_pos(pitch,team,slot,size,form)).collect();
                    for (i,(x,z)) in points.iter().copied().enumerate() {
                        assert!(x.abs() <= pitch.half_x-PLAYER_RADIUS && z.abs() <= pitch.half_z-PLAYER_RADIUS);
                        assert!(x*attack_goal_x(pitch,team)<0.0);
                        for (qx,qz) in &points[..i] { assert!(dist(x,z,*qx,*qz)>2.0*PLAYER_RADIUS); }
                    }
                    assert_eq!(points[0].1,0.0);
                    assert!(points[0].0.abs()>pitch.half_x*0.9);
                }
                let sx=attack_goal_x(pitch,team).signum();
                let bound=pitch.half_x-BALL_RADIUS;
                let exit=first_field_exit(pitch,(sx*(bound-1.0),0.0,0.0),(sx*(bound+2.0),0.0,0.0)).unwrap();
                assert_eq!(exit.scoring_team(Some(team)),Some(team));
                let post=first_field_exit(pitch,(sx*(bound-1.0),0.0,GOAL_HALF_Z-BALL_RADIUS),(sx*(bound+2.0),0.0,GOAL_HALF_Z-BALL_RADIUS)).unwrap();
                assert_eq!(post.scoring_team(Some(team)),None);
                let high=first_field_exit(pitch,(sx*(bound-1.0),CROSSBAR_HEIGHT,0.0),(sx*(bound+2.0),CROSSBAR_HEIGHT,0.0)).unwrap();
                assert_eq!(high.scoring_team(Some(team)),None);
                let side=first_field_exit(pitch,(0.0,0.0,pitch.half_z-1.0),(0.0,0.0,pitch.half_z+1.0)).unwrap();
                assert_eq!(side.edge,FieldEdge::Touchline);
                let origin=(sx*(pitch.half_x-4.0),pitch.half_z-2.0,0.0);
                let target=clearance_target(pitch,&cpu(1,team,1,origin.0,origin.1),&[],2000,origin,LOFT_CLEAR_VY,KICK_POWER);
                let velocity=clearance_velocity(pitch,origin.0,origin.1,origin.2,LOFT_CLEAR_VY,target,KICK_POWER);
                assert!(clearance_stays_in_play(pitch,origin.0,origin.1,origin.2,velocity.0,velocity.1,LOFT_CLEAR_VY,&[0.016,0.1,0.04]));
                let mut red=cpu(2,team,1,0.0,0.0);
                assert_eq!(card_for_foul(pitch,&mut red,1.0,true),Some(EV_RED));
                assert_eq!(red.z,-(pitch.half_z+6.0));
                let mut victim=cpu(3,team,2,sx*(pitch.half_x-1.0),pitch.half_z-1.0);
                knock_down(pitch,&mut victim,0.0,0.0,1.0,2000);
                assert!(victim.x.abs()<=pitch.half_x-PLAYER_RADIUS && victim.z.abs()<=pitch.half_z-PLAYER_RADIUS);
            }
        }
    }

    #[test]
    fn off_ball_runs_stay_reachable_across_formats_versions_and_sides() {
        for size in [5,7,11] { for version in [0,PITCH_VERSION] { for team in [0,1] {
            let pitch=pitch_geometry(size,version);let forward=attack_goal_x(pitch,team).signum();
            for formation in 0..n_formations(size) { for slot in 1..size {
                let role=role_anchor(size,formation,slot);
                let mut ball=test_ball(None);ball.x=forward*pitch.half_x;ball.z=pitch.half_z;
                let (hx,hz)=home_pos(pitch,&role,team,&ball,true,1,size);
                for speed in [0.92,1.10] { for (x,z) in off_ball_candidates(pitch,hx,hz,forward,speed) {
                    assert!(x.abs()<=pitch.half_x-4.0 && z.abs()<=pitch.half_z-4.0);
                }}
            }}
        }}}
    }

}

#[cfg(test)]
#[path = "leaderboard_tests.rs"]
mod leaderboard_tests;
