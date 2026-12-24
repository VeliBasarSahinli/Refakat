/**
 * Every threshold used for a verdict lives here.
 * [SPEC] = taken from the course specification (24 Sep 2026).
 * [TEAM] = the specification gives no number; chosen by the team.
 */
/** Raise this whenever a threshold or the evaluation changes, so older reports are not re-judged by new rules. */
export const RULES_VERSION = 4;

export const RULES = {
  /** [SPEC 5.2] Static balance time. */
  balanceS: 30,
  /** [SPEC 5.2] Accepted travel distance. */
  distanceMin: 0.8,
  distanceMax: 1.2,
  /** [SPEC 8, O2] "About 90 degrees"; tolerance is [TEAM]. */
  turnMin: 70,
  turnMax: 110,
  /** [SPEC 8, O1] Hold still after the move. */
  settleS: 3,
  /** [TEAM] A balancing robot sways: it stands still while it stays this close to one place and heading. */
  stillM: 0.08,
  stillDeg: 15,
  /** [SPEC 5.3] Balance before the integrated mission. */
  initialHoldS: 5,
  /** [SPEC 8, O5] Hold at the target. */
  targetHoldS: 5,
  /** [SPEC 4.3] Charging starts at most this long after docking. */
  chargeWithinS: 5,
  /** [SPEC 5.2] Longest allowed silence on the robot link. */
  maxGapS: 2,
  /** [TEAM] Tilt that counts as a fall. */
  fallTiltDeg: 35,
  /** [TEAM] Box is lost when it sinks this far relative to the robot, or slides that far sideways, for this long.
   * A box that falls always sinks; the sideways distance is measured less exactly by one camera. */
  boxShiftM: 0.1,
  boxSlideM: 0.2,
  boxShiftS: 0.8,
  /** [TEAM] The box must have been seen this recently when the test ends. */
  boxSeenWithinS: 6,
  /** [TEAM] Share of the test in which the camera must have seen the robot. */
  trackedMin: 0.7,
  /** [TEAM] How far the docked robot may be from its expected distance to the station tag. */
  dockSlackM: 0.06,
  /** [TEAM] How far the docked tilt may be from the expected lean (8.1 degrees in the drawing). */
  dockTiltSlack: 4,
  /** [TEAM] Tilt may not vary more than this while docked. */
  dockTiltSpread: 6,
  /** [TEAM] Charging must hold this long before the test ends by itself. */
  chargeConfirmS: 3,
  /** Tests stop by themselves after this long. [TEAM] */
  timeoutS: { balance: 40, drive: 60, charge: 90, mission: 180 },
} as const;
