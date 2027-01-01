//! Spin on a struck ball. The bend is measured per unit of ground covered, not per second, so a
//! curling ball draws the same line however hard it was hit and the client can draw that line first
//! (client/src/state/curl.ts mirrors `path`; keep the two in step).

use super::Ball;

/// Turn in radians per unit travelled at full spin, and how much of the spin each unit rubs off.
pub(crate) const BEND: f32 = 0.036;
pub(crate) const FADE: f32 = 0.012;
/// Heavy spin takes pace off the strike.
pub(crate) const PACE_COST: f32 = 0.16;
/// For this long after a shot its kicker can lean on it by holding sideways...
pub(crate) const STEER_MS: i64 = 450;
/// ...adding this much spin a second, but only when the stick points well across the ball's path.
const STEER_RATE: f32 = 1.3;
const STEER_ACROSS: f32 = 0.6;
/// How much of a bend a keeper allows for when setting off for a shot, and the furthest the rest
/// can fool them.
const KEEPER_SEES: f32 = 0.5;
const KEEPER_FOOLED: f32 = 1.5;
/// Extra guesswork in a keeper's dive at a fully bent ball, in pitch units either way.
pub(crate) const KEEPER_GUESS: f32 = 3.0;
const STEP: f32 = 1.0;
/// Getting under the ball takes pace off the strike too.
pub(crate) const LIFT_COST: f32 = 0.05;
/// How high a lifted shot is when it reaches the goal: above every leg, below the bar.
pub(crate) const LIFT_AT_GOAL: f32 = 2.7;
/// The most and least a boot can lift it, so close shots do not balloon and none skims the grass.
const LIFT_MOST: f32 = 26.0;
const LIFT_LEAST: f32 = 11.0;
/// Extra ground, per unit of reach, that full spin adds to a shot.
const LONGER: f32 = 0.0022;

/// Whatever a client sends, as a usable amount of spin.
pub(crate) fn amount(spin: f32) -> f32 {
    if spin.is_finite() { spin.clamp(-1.0, 1.0) } else { 0.0 }
}

/// Turn the ball for the ground it covers in `dt`. Leaves a ball without spin exactly as it was.
pub(crate) fn turn(ball: &mut Ball, dt: f32) {
    if ball.spin == 0.0 { return; }
    let ground = ball.vx.hypot(ball.vz) * dt;
    let (sin, cos) = (ball.spin * BEND * ground).sin_cos();
    (ball.vx, ball.vz) = (ball.vx * cos - ball.vz * sin, ball.vx * sin + ball.vz * cos);
    ball.spin *= (1.0 - FADE * ground).max(0.0);
    if ball.spin.abs() < 0.01 { ball.spin = 0.0; }
}

/// How far round from its launch direction the ball has come after `reach` units as the crow flies,
/// when it is struck `boot` units in front of where that is measured from.
/// Striking it this much the other way brings it back to the point aimed at.
pub(crate) fn lead(spin: f32, boot: f32, reach: f32) -> f32 {
    let (mut x, mut z, mut heading, mut spin) = (boot, 0.0f32, 0.0f32, spin);
    for _ in 0..120 {
        let left = reach - x.hypot(z);
        if left <= 0.001 { break; }
        let step = STEP.min(left);
        let turn = spin * BEND * step;
        x += (heading + turn * 0.5).cos() * step;
        z += (heading + turn * 0.5).sin() * step;
        heading += turn;
        spin *= 1.0 - FADE * step;
    }
    z.atan2(x)
}

/// Upward speed that brings a ball struck at `power` down under the bar after `reach` units of flight.
/// Harder shots and closer goals need a different arc, so the player never has to judge it.
pub(crate) fn lift(power: f32, reach: f32, spin: f32) -> f32 {
    // A bent path is longer than the straight one to the same point.
    let reach = reach * (1.0 + LONGER * spin * spin * reach);
    // Pace fades at AIR_DRAG a second in the air, so the ground covered is (power / drag)(1 - e^-dt).
    let time = -(1.0 - super::AIR_DRAG * reach.max(0.0) / power.max(1.0)).max(0.05).ln() / super::AIR_DRAG;
    let time = time.max(0.05);
    // The match falls in steps, which costs half a step of gravity on top.
    let step = 1.0 / super::TICK_HZ as f32;
    (LIFT_AT_GOAL / time + super::GRAVITY * 0.5 * (time + step)).clamp(LIFT_LEAST, LIFT_MOST)
}

/// Turn a direction by an angle.
pub(crate) fn rotate((x, z): (f32, f32), by: f32) -> (f32, f32) {
    let (sin, cos) = by.sin_cos();
    (x * cos - z * sin, x * sin + z * cos)
}

/// The kicker leaning on a shot just after striking it.
pub(crate) fn steer(ball: &mut Ball, (in_x, in_z): (f32, f32), now: i64, dt: f32) {
    let speed = ball.vx.hypot(ball.vz);
    if now >= ball.steer_until_ms || speed < 1.0 { return; }
    let across = (ball.vx * in_z - ball.vz * in_x) / speed;
    if across.abs() > STEER_ACROSS {
        ball.spin = amount(ball.spin + across.signum() * STEER_RATE * dt);
    }
}

/// When a loose ball reaches the line at `line_x`, and where a keeper expects it to cross: a
/// straight ball exactly, a bending one still some way out towards where it first set off.
pub(crate) fn keeper_read(ball: &Ball, line_x: f32) -> (f32, f32) {
    let time = (line_x - ball.x) / ball.vx;
    let straight = ball.z + ball.vz * time;
    if ball.spin == 0.0 || time <= 0.0 { return (time, straight); }
    let speed = ball.vx.hypot(ball.vz);
    let (mut x, mut z, mut heading, mut spin) = (ball.x, ball.z, ball.vz.atan2(ball.vx), ball.spin);
    let side = (line_x - ball.x).signum();
    for _ in 0..120 {
        if (line_x - x) * side <= 0.0 { break; }
        let mid = heading + spin * BEND * STEP * 0.5;
        let step = STEP.min((line_x - x) * side / mid.cos().abs().max(0.05)).max(0.001);
        x += mid.cos() * step;
        z += mid.sin() * step;
        heading += spin * BEND * step;
        spin *= 1.0 - FADE * step;
    }
    let ground = (x - ball.x).hypot(z - ball.z);
    (ground / speed, z + ((straight - z) * (1.0 - KEEPER_SEES)).clamp(-KEEPER_FOOLED, KEEPER_FOOLED))
}
