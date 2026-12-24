/** Nine tags from the standard ArUco DICT_4X4_50 set, at least 6 bits apart in every rotation. */
export const CODES: Record<number, string> = {
  6: '1001111000101110', 12: '0000111010110111', 16: '0100011001100101',
  21: '1011000000101011', 23: '1101110110000010', 24: '1111111001000111',
  36: '0001100001110101', 39: '0001110001011010', 43: '0011100010110010',
};

export type V3 = [number, number, number];

/** Object frame: x forward, y left, z up. */
export interface TagFace { id: number; normal: V3; center: V3; size: number }

export interface RobotProfile {
  robotTag: number; robotLength: number; robotWidth: number; robotTagHeight: number;
  boxTag: number; boxLength: number; boxWidth: number;
  dockTag: number;
  /** Docked robot's centre to the station tag, along the floor. */
  dockDistance: number;
  /** Tilt of the docked robot, degrees. */
  dockTilt: number;
}

/**
 * Metres, from the chassis drawing v3 (12 Dec 2026): plates 120 x 170 mm, plate 1 underside at 60.3 mm,
 * plate 3 top at 187.3 mm, docked lean 8.1 degrees. The 7.5 cm tags sit on card panels fixed to the plate edges,
 * the box carries a 7 cm paper cube, and the station tag stands above the IR post at the back of the station.
 */
export const DEFAULT_PROFILE: RobotProfile = {
  robotTag: 0.075, robotLength: 0.124, robotWidth: 0.174, robotTagHeight: 0.124,
  boxTag: 0.05, boxLength: 0.07, boxWidth: 0.07,
  dockTag: 0.075, dockDistance: 0.17, dockTilt: 8.1,
};

export const TAG_LABELS: { id: number; key: 'robotFront' | 'robotRight' | 'robotBack' | 'robotLeft' | 'dock' | 'boxFront' | 'boxRight' | 'boxBack' | 'boxLeft'; kind: 'robotTag' | 'dockTag' | 'boxTag' }[] = [
  { id: 6, key: 'robotFront', kind: 'robotTag' }, { id: 12, key: 'robotRight', kind: 'robotTag' },
  { id: 16, key: 'robotBack', kind: 'robotTag' }, { id: 21, key: 'robotLeft', kind: 'robotTag' },
  { id: 23, key: 'dock', kind: 'dockTag' },
  { id: 24, key: 'boxFront', kind: 'boxTag' }, { id: 36, key: 'boxRight', kind: 'boxTag' },
  { id: 39, key: 'boxBack', kind: 'boxTag' }, { id: 43, key: 'boxLeft', kind: 'boxTag' },
];

function prism(ids: [number, number, number, number], length: number, width: number, size: number): TagFace[] {
  const l = length / 2, w = width / 2;
  return [
    { id: ids[0], normal: [1, 0, 0], center: [l, 0, 0], size },
    { id: ids[1], normal: [0, -1, 0], center: [0, -w, 0], size },
    { id: ids[2], normal: [-1, 0, 0], center: [-l, 0, 0], size },
    { id: ids[3], normal: [0, 1, 0], center: [0, w, 0], size },
  ];
}

export const robotFaces = (p: RobotProfile) => prism([6, 12, 16, 21], p.robotLength, p.robotWidth, p.robotTag);
export const boxFaces = (p: RobotProfile) => prism([24, 36, 39, 43], p.boxLength, p.boxWidth, p.boxTag);
export const dockFaces = (p: RobotProfile): TagFace[] => [{ id: 23, normal: [1, 0, 0], center: [0, 0, 0], size: p.dockTag }];

/** Marker's right and down directions, as seen by someone looking at it. */
export function faceAxes(n: V3): { right: V3; down: V3 } {
  // right = look x up, with look = -normal and up = z
  return { right: [-n[1], n[0], 0], down: [0, 0, -1] };
}

/** Corners in the object frame: top-left, top-right, bottom-right, bottom-left. */
export function faceCorners(f: TagFace): V3[] {
  const { right: r, down: d } = faceAxes(f.normal), h = f.size / 2, c = f.center;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) =>
    [c[0] + h * (a * r[0] + b * d[0]), c[1] + h * (a * r[1] + b * d[1]), c[2] + h * (a * r[2] + b * d[2])] as V3);
}
