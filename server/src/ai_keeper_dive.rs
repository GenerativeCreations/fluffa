//! Travel committed by an AI keeper at one sampled crossing point.
//! This budget is independent of the public slide pose, reach and cooldown.

#[derive(Clone, Copy, Debug)]
pub(crate) struct Travel {
    pub target_x: f32,
    pub target_z: f32,
    pub dir_x: f32,
    pub dir_z: f32,
    pub remaining: f32,
    pub expected_x: f32,
    pub expected_z: f32,
}

#[derive(Debug)]
pub(crate) struct Step {
    pub x: f32,
    pub z: f32,
    pub vx: f32,
    pub vz: f32,
}

impl Travel {
    pub fn commit(x: f32, z: f32, target_x: f32, target_z: f32) -> Self {
        let dx = target_x - x;
        let dz = target_z - z;
        let distance = dx.hypot(dz);
        let (dir_x, dir_z) = if distance > 0.0 {
            (dx / distance, dz / distance)
        } else {
            (0.0, 0.0)
        };
        Self {
            target_x,
            target_z,
            dir_x,
            dir_z,
            remaining: distance,
            expected_x: x,
            expected_z: z,
        }
    }

    /// Reject external displacement instead of snapping back to the old target.
    /// Exact equality is intentional: expected positions are the last values written by this action.
    pub fn advance(&mut self, x: f32, z: f32, speed: f32, dt: f32) -> Option<Step> {
        if x != self.expected_x
            || z != self.expected_z
            || ![
                x,
                z,
                speed,
                dt,
                self.target_x,
                self.target_z,
                self.dir_x,
                self.dir_z,
                self.remaining,
            ]
            .iter()
            .all(|v| v.is_finite())
            || dt < 0.0
            || speed < 0.0
            || self.remaining < 0.0
        {
            return None;
        }
        let step = (speed * dt).min(self.remaining);
        let (nx, nz) = if step == self.remaining && step > 0.0
            // Only round the final step to the target if it is already within this step.
            // 1e-5 is float coordinate rounding, not extra gameplay travel.
            && (self.target_x - x).hypot(self.target_z - z) <= step + 1e-5
        {
            (self.target_x, self.target_z)
        } else {
            (x + self.dir_x * step, z + self.dir_z * step)
        };
        self.remaining = (self.remaining - step).max(0.0);
        self.expected_x = nx;
        self.expected_z = nz;
        Some(Step {
            x: nx,
            z: nz,
            vx: if dt > 0.0 { (nx - x) / dt } else { 0.0 },
            vz: if dt > 0.0 { (nz - z) / dt } else { 0.0 },
        })
    }
}

#[cfg(test)]
#[path = "pitch_geometry.rs"]
mod test_pitch_geometry;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn committed_distance_bounds_mirrored_formats_and_variable_ticks() {
        for size in [5, 7, 11] {
            let half_x = super::test_pitch_geometry::pitch_geometry(
                size,
                super::test_pitch_geometry::PITCH_VERSION,
            )
            .half_x;
            for mirror in [-1.0, 1.0] {
                for offset in [0.01_f32, 0.2, 4.370956, 12.0] {
                    for ticks in [
                        vec![0.040; 12],
                        vec![0.100; 4],
                        vec![0.0, 0.043, 0.040, 0.1, 0.041, 0.042, 0.043, 0.05],
                    ] {
                        let start = (mirror * half_x * 0.965, 2.0);
                        let target = (mirror * half_x * 0.92, 2.0 - offset);
                        let mut travel = Travel::commit(start.0, start.1, target.0, target.1);
                        let committed = travel.remaining;
                        let (mut x, mut z, mut total) = (start.0, start.1, 0.0_f32);
                        for dt in ticks {
                            let step = travel.advance(x, z, 29.4, dt).unwrap();
                            let displacement = (step.x - x).hypot(step.z - z);
                            total += displacement;
                            assert!(displacement <= 29.4 * dt + 1e-5);
                            assert!(total <= committed + 5e-5);
                            if dt > 0.0 {
                                assert!((step.vx * dt - (step.x - x)).abs() < 1e-5);
                                assert!((step.vz * dt - (step.z - z)).abs() < 1e-5);
                            } else {
                                assert_eq!((step.vx, step.vz), (0.0, 0.0));
                            }
                            (x, z) = (step.x, step.z);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn short_target_stays_stationary_for_remaining_pose_ticks() {
        let mut travel = Travel::commit(2.0, 3.0, 2.02, 3.01);
        let first = travel.advance(2.0, 3.0, 29.4, 0.04).unwrap();
        assert_eq!((first.x, first.z), (2.02, 3.01));
        assert_eq!(travel.remaining, 0.0);
        for _ in 0..9 {
            let later = travel.advance(first.x, first.z, 29.4, 0.04).unwrap();
            assert_eq!(
                (later.x, later.z, later.vx, later.vz),
                (first.x, first.z, 0.0, 0.0)
            );
        }
    }

    #[test]
    fn displaced_or_invalid_state_never_teleports_to_target() {
        let original = Travel::commit(52.109997, 2.0, 49.68, -2.370956);
        let mut travel = original;
        assert!(travel.advance(51.0, 2.0, 29.4, 0.1).is_none());
        assert_eq!(travel.remaining, original.remaining);
        for invalid in [f32::NAN, f32::INFINITY, -1.0] {
            let mut travel = original;
            assert!(
                travel
                    .advance(original.expected_x, original.expected_z, 29.4, invalid)
                    .is_none()
            );
        }
    }

    #[test]
    fn observed_case10_has_old_overshoot_but_capped_travel() {
        let start = (52.109997_f32, 2.0_f32);
        let target = (49.68_f32, -2.370956_f32);
        let mut travel = Travel::commit(start.0, start.1, target.0, target.1);
        let committed = travel.remaining;
        assert!(29.4 * 0.36 > committed * 2.0);
        let (mut x, mut z) = start;
        for _ in 0..9 {
            let step = travel.advance(x, z, 29.4, 0.042).unwrap();
            (x, z) = (step.x, step.z);
        }
        assert_eq!((x, z), target);
        assert_eq!(travel.remaining, 0.0);
    }
}
