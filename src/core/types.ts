export type TaskId = 'balance' | 'drive' | 'charge' | 'mission';
export type Direction = 'forward' | 'back' | 'left' | 'right';
export type Motion = 'moving' | 'turning' | 'static' | 'recovering' | 'fallen' | 'lost';
export type Command = 'none' | 'forward' | 'back' | 'left' | 'right' | 'stop';

/** One telemetry packet, stamped with the app clock on arrival. */
export interface Telemetry {
  t: number;
  seq: number;
  uptimeMs: number;
  /** Degrees. Positive = leaning forward, 0 = balance point. */
  tiltDeg: number;
  /** Null = the robot does not measure it (yet). */
  batteryMv: number | null;
  batteryPct: number | null;
  charging: boolean | null;
  docked: boolean;
  motorsOn: boolean;
  fallen: boolean;
  command: Command;
}

/**
 * One camera measurement. Positions are metres on the floor plane.
 * Origin = where the robot stood at test start, x = the way it was facing, y = its left.
 */
export interface TrackPoint {
  t: number;
  robot: { x: number; y: number; yaw: number; tilt: number | null } | null;
  dock: { x: number; y: number } | null;
  /** Box centre in the robot's own frame. */
  box: { x: number; y: number; z: number } | null;
  motion: Motion;
  direction: Direction | null;
}

export interface TestLog {
  task: TaskId;
  /** Only for the drive task: what the operator asked for. */
  expected: Direction | null;
  /** App clock (ms). All other times in the log use the same clock. */
  startT: number;
  endT: number;
  endedBy: 'operator' | 'auto';
  telemetry: Telemetry[];
  track: TrackPoint[];
  /** Times at which the phone itself was moved. */
  phoneMoved: number[];
  /** Expected docked pose, copied from the robot profile when the test starts. */
  dock: { distanceM: number; tiltDeg: number };
}

export type CriterionId =
  | 'upright' | 'balanceTime' | 'direction' | 'distance' | 'turnAngle' | 'settled'
  | 'initialHold' | 'targetHold' | 'docked' | 'dockTilt' | 'chargeStart' | 'battery'
  | 'box' | 'link' | 'camera' | 'motors';

export interface Criterion {
  id: CriterionId;
  status: 'pass' | 'fail' | 'pending';
  /** Language-neutral measured value, e.g. "0.98 m". */
  measured: string;
  required: string;
}

export interface Evaluation {
  criteria: Criterion[];
  verdict: 'PASS' | 'FAIL';
  /** True once the end condition is reached and the test can stop by itself. */
  done: boolean;
  metrics: {
    durationS: number;
    distanceM: number | null;
    pathM: number;
    yawDeg: number | null;
    finalX: number | null;
    finalY: number | null;
    direction: Direction | null;
    maxTiltDeg: number | null;
    maxGapS: number;
    packets: number;
    chargeDelayS: number | null;
    boxState: 'on' | 'dropped' | 'unseen';
    trackedPct: number;
  };
  events: { t: number; id: string }[];
}

export type TelemetryKind = 'ble' | 'ws' | 'http' | 'sim';
export type VideoKind = 'camera' | 'sim';

export interface TestRecord {
  id: string;
  version: 1;
  index: number;
  /** Rule set used for the verdict (RULES_VERSION). */
  rules: number;
  createdAt: string;
  appVersion: string;
  device: string;
  sources: { telemetry: TelemetryKind; video: VideoKind; robotName: string; scenario: string | null };
  profile: import('../vision/markers').RobotProfile;
  focal: { value: number; calibrated: boolean };
  log: TestLog;
  evaluation: Evaluation;
  video: { mime: string; bytes: number; sha256: string } | null;
  snapshots: { start: string | null; end: string | null };
  prevHash: string;
}

export interface SealedRecord {
  record: TestRecord;
  hash: string;
  signature: string | null;
  publicKey: JsonWebKey | null;
}
