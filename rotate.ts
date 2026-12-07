// Whole-cube rotations, used to solve the same cube with a different pair of
// opposite faces as the two-phase algorithm's up/down axis.
//
// A rotation is a signed permutation matrix on (x, y, z) (x right, y up,
// z towards F). Each facelet is identified by its 3D position plus its
// outward normal, so a rotation maps every facelet to exactly one other
// facelet. Rotating the positions permutes the centres, so the colours are
// then relabelled so the centres are canonical again (U on U, R on R, ...).
// The result is a valid cube string that the solver can take, and a solution
// of the rotated cube maps back to a solution of the original by the inverse
// face map (a rotation preserves clockwise-ness, so powers are unchanged).
//
// The three axes: id (U/D), yToX (R/L as up/down), yToZ (F/B as up/down).
// Verified: rotating a solved cube and relabelling returns the solved string,
// and solutions found on rotated cubes verify on the original cube.

import { FACES } from './cube.ts';

const NORMALS = [
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, 1],
  [0, -1, 0],
  [-1, 0, 0],
  [0, 0, -1],
];

// 3D position of facelet (face, row, col), faces U, R, F, D, L, B.
// Row 0 is the top row as the face is seen from outside with U up; F is at
// the bottom of U's picture and at the top of D's. Checked against the
// corner tables: URF is (U9, R1, F3), UFL is (U7, F1, L3), and so on.
function faceletPosition(face: number, row: number, col: number): number[] {
  if (face === 0) return [col - 1, 1, row - 1]; // U
  if (face === 1) return [1, 1 - row, 1 - col]; // R
  if (face === 2) return [col - 1, 1 - row, 1]; // F
  if (face === 3) return [col - 1, -1, 1 - row]; // D
  if (face === 4) return [-1, 1 - row, col - 1]; // L
  return [1 - col, 1 - row, -1]; // B
}

const keyOf = (p: number[], n: number[]): string => p.join(',') + '|' + n.join(',');

const FACELETS: { p: number[]; n: number[] }[] = [];
for (let f = 0; f < 6; f++)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) FACELETS.push({ p: faceletPosition(f, r, c), n: NORMALS[f] });

const LOOKUP = new Map(FACELETS.map((o, i) => [keyOf(o.p, o.n), i]));

const mul = (m: number[][], v: number[]): number[] => [0, 1, 2].map((a) => m[a][0] * v[0] + m[a][1] * v[1] + m[a][2] * v[2]);
const transpose = (m: number[][]): number[][] => [0, 1, 2].map((a) => [0, 1, 2].map((b) => m[b][a]));

interface Rotation {
  /** perm[i]: the facelet that moves to position i. */
  perm: number[];
  /** faceMap[f]: the original face of the face now at position f. */
  faceMap: number[];
}

function makeRotation(matrix: number[][]): Rotation {
  const inv = transpose(matrix);
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    perm[i] = LOOKUP.get(keyOf(mul(inv, FACELETS[i].p), mul(inv, FACELETS[i].n))) as number;
  }
  const faceMap = new Array(6);
  for (let f = 0; f < 6; f++) {
    const q = mul(inv, NORMALS[f]);
    faceMap[f] = NORMALS.findIndex((n) => n[0] === q[0] && n[1] === q[1] && n[2] === q[2]);
  }
  return { perm, faceMap };
}

const ROTATIONS: Record<string, Rotation> = {
  id: makeRotation([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]),
  yToX: makeRotation([
    [0, 1, 0],
    [-1, 0, 0],
    [0, 0, 1],
  ]),
  yToZ: makeRotation([
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ]),
};

export const AXES = ['id', 'yToX', 'yToZ'] as const;
export type Axis = (typeof AXES)[number];

/** The cube string after rotating the cube by `axis` and relabelling colours. */
export function axisTransform(s: string, axis: Axis): string {
  const { perm } = ROTATIONS[axis];
  let rotated = '';
  for (let i = 0; i < 54; i++) rotated += s[perm[i]];
  const centres = [rotated[4], rotated[13], rotated[22], rotated[31], rotated[40], rotated[49]];
  const relabel: Record<string, string> = {};
  centres.forEach((c, i) => {
    relabel[c] = FACES[i];
  });
  let out = '';
  for (const ch of rotated) out += relabel[ch];
  return out;
}

/** Map solution moves from the rotated frame back to the original cube. */
export function unrotateMoves(moves: number[], axis: Axis): string[] {
  const { faceMap } = ROTATIONS[axis];
  return moves.map((m) => FACES[faceMap[(m / 3) | 0]] + ['', '2', "'"][m % 3]);
}
