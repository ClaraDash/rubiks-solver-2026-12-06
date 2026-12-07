// Two-phase solver for the 3x3x3 cube (Herbert Kociemba's algorithm, my own
// implementation).
//
// Idea: phase 1 searches for a sequence taking the cube into the subgroup
// H = <U, D, R2, F2, L2, B2> (all corners and edges oriented, the four middle
// edges in the middle slice); phase 2 solves inside H. Both phases are
// iterative-deepening DFS (IDA*) guided by admissible pruning tables built at
// runtime by breadth-first search, so the search is exact and deterministic:
// it counts search nodes, never the wall clock.
//
// Coordinates (all read off a cubie state):
//   twist   0..2186   corner orientations (base 3, first 7 corners)
//   flip    0..2047   edge orientations (base 2, first 11 edges)
//   FRtoBR  0..11879  positions and order of the four middle edges
//   URFtoDLF 0..20159 positions and order of six corners
//   URtoDF  0..20159  positions and order of six edges
//   URtoUL  0..1319   positions and order of three edges (phase-1 helper)
//   UBtoDF  0..1319   positions and order of three edges (phase-1 helper)
// The slice coordinate is FRtoBR / 24 (which four slots hold middle edges);
// the slice permutation inside the slice is FRtoBR % 24.
//
// Pruning tables (BFS, built once by initTables):
//   twistSlice  twist x slice -> distance to H in the twist/slice coordinates
//   flipSlice   flip  x slice -> distance to H in the flip/slice coordinates
//   cornerSlice corner-perm x slice-perm x corner-parity -> phase-2 distance
//   edgeSlice   edge-perm   x slice-perm x corner-parity -> phase-2 distance
//
// solve() keeps searching after its first solution for shorter ones until a
// node budget is spent, and returns the shortest solution found.

import { BASIC, Cube } from './cube.ts';

// ---------------------------------------------------------------- combinatorics

const factorial = (n: number): number => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};

const cnk = (n: number, k: number): number => {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};

/**
 * Coordinate of a set of `tracked` cubies among `slots` positions.
 * get: a = combination index of the occupied slots (combinatorial number
 * system), b = Lehmer code of the tracked cubies in slot order;
 * coord = a * k! + b. set: the inverse. `perm` is the full permutation array
 * (cp or ep); `tracked` lists the cubie ids to track, in canonical order.
 *
 * Note the numbering: for the solved cube the four middle edges sit in slots
 * 8..11, so their combination index is C(8,1)+C(9,2)+C(10,3)+C(11,4) = 494,
 * and the solved FRtoBR coordinate is 494 * 24 + 0. The phase-1 pruning
 * tables therefore start their BFS at slice 494, not at 0.
 */
function permCoordGet(perm: number[], tracked: number[], slots: number): number {
  const k = tracked.length;
  const inSet = new Set(tracked);
  const seq: number[] = [];
  const pos: number[] = [];
  for (let s = 0; s < slots; s++) {
    if (inSet.has(perm[s])) {
      seq.push(perm[s]);
      pos.push(s);
    }
  }
  let a = 0;
  for (let i = 0; i < k; i++) a += cnk(pos[i], i + 1);
  let b = 0;
  const rest = tracked.slice();
  for (let j = 0; j < k; j++) {
    const r = rest.indexOf(seq[j]);
    b = b * (k - j) + r;
    rest.splice(r, 1);
  }
  return a * factorial(k) + b;
}

function permCoordSet(perm: number[], tracked: number[], slots: number, coord: number): void {
  const k = tracked.length;
  const f = factorial(k);
  let a = (coord / f) | 0;
  let b = coord % f;
  // Decode the combination: positions of the tracked cubies, largest first.
  const pos: number[] = [];
  let rem = a;
  let top = slots - 1;
  for (let i = k; i >= 1; i--) {
    while (cnk(top, i) > rem) top--;
    pos.unshift(top);
    rem -= cnk(top, i);
    top--;
  }
  // Decode the Lehmer code: order of the tracked cubies in slot order.
  const rest = tracked.slice();
  const seq: number[] = [];
  for (let j = 0; j < k; j++) {
    const d = (b / factorial(k - 1 - j)) | 0;
    b %= factorial(k - 1 - j);
    seq.push(rest[d]);
    rest.splice(d, 1);
  }
  // Fill the tracked slots; the remaining slots take the other cubies in order.
  const others = perm.filter((p) => !tracked.includes(p));
  let oi = 0;
  const posSet = new Set(pos);
  for (let s = 0; s < slots; s++) {
    if (posSet.has(s)) perm[s] = seq[pos.indexOf(s)];
    else perm[s] = others[oi++];
  }
}

/** Like permCoordSet, but only writes the tracked slots, leaving the other
 * slots of `perm` untouched (used to merge two partial coordinates). */
function permCoordSetInto(perm: number[], tracked: number[], slots: number, coord: number): void {
  const k = tracked.length;
  const f = factorial(k);
  let a = (coord / f) | 0;
  let b = coord % f;
  const pos: number[] = [];
  let rem = a;
  let top = slots - 1;
  for (let i = k; i >= 1; i--) {
    while (cnk(top, i) > rem) top--;
    pos.unshift(top);
    rem -= cnk(top, i);
    top--;
  }
  const rest = tracked.slice();
  const seq: number[] = [];
  for (let j = 0; j < k; j++) {
    const d = (b / factorial(k - 1 - j)) | 0;
    b %= factorial(k - 1 - j);
    seq.push(rest[d]);
    rest.splice(d, 1);
  }
  for (let i = 0; i < k; i++) perm[pos[i]] = seq[i];
}

// ---------------------------------------------------------------- coordinates

const COORD = {
  twist: {
    get(c: Cube): number {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
      return v;
    },
    set(c: Cube, v: number): void {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        c.co[i] = v % 3;
        parity += c.co[i];
        v = (v / 3) | 0;
      }
      c.co[7] = (3 - (parity % 3)) % 3;
    },
  },
  flip: {
    get(c: Cube): number {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
      return v;
    },
    set(c: Cube, v: number): void {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        c.eo[i] = v % 2;
        parity += c.eo[i];
        v = (v / 2) | 0;
      }
      c.eo[11] = (2 - (parity % 2)) % 2;
    },
  },
  FRtoBR: {
    get: (c: Cube): number => permCoordGet(c.ep, [8, 9, 10, 11], 12),
    set: (c: Cube, v: number): void => permCoordSet(c.ep, [8, 9, 10, 11], 12, v),
  },
  URFtoDLF: {
    get: (c: Cube): number => permCoordGet(c.cp, [0, 1, 2, 3, 4, 5], 8),
    set: (c: Cube, v: number): void => permCoordSet(c.cp, [0, 1, 2, 3, 4, 5], 8, v),
  },
  URtoDF: {
    get: (c: Cube): number => permCoordGet(c.ep, [0, 1, 2, 3, 4, 5], 12),
    set: (c: Cube, v: number): void => permCoordSet(c.ep, [0, 1, 2, 3, 4, 5], 12, v),
  },
  URtoUL: {
    get: (c: Cube): number => permCoordGet(c.ep, [0, 1, 2], 12),
    set: (c: Cube, v: number): void => permCoordSet(c.ep, [0, 1, 2], 12, v),
  },
  UBtoDF: {
    get: (c: Cube): number => permCoordGet(c.ep, [3, 4, 5], 12),
    set: (c: Cube, v: number): void => permCoordSet(c.ep, [3, 4, 5], 12, v),
  },
};

const cornerParity = (c: Cube): number => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880;
const N_SLICE = 495;
const N_SLICE_PERM = 24;
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Faces allowed after a move of face `last` (6 = start): never the same face
 * twice running, and opposite faces only in the order U D, R L, F B, so
 * commuting pairs are only ever tried once. */
const NEXT1: Int8Array[] = [];
const NEXT2: Int8Array[] = [];
for (let last = 0; last <= 6; last++) {
  const a1: number[] = [];
  const a2: number[] = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) a1.push(face * 3 + p);
    }
  }
  for (const m of MOVES2) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) a2.push(m);
  }
  NEXT1.push(Int8Array.from(a1));
  NEXT2.push(Int8Array.from(a2));
}

interface Tables {
  twist: Int32Array;
  flip: Int32Array;
  frtoBr: Int32Array;
  urftodlf: Int32Array;
  urtodf: Int32Array;
  urtoul: Int32Array;
  ubtodf: Int32Array;
  pruneTwistSlice: Uint8Array;
  pruneFlipSlice: Uint8Array;
  pruneCorner: Uint8Array;
  pruneEdge: Uint8Array;
  ready: boolean;
}

const T: Tables = {
  twist: null as unknown as Int32Array,
  flip: null as unknown as Int32Array,
  frtoBr: null as unknown as Int32Array,
  urftodlf: null as unknown as Int32Array,
  urtodf: null as unknown as Int32Array,
  urtoul: null as unknown as Int32Array,
  ubtodf: null as unknown as Int32Array,
  pruneTwistSlice: null as unknown as Uint8Array,
  pruneFlipSlice: null as unknown as Uint8Array,
  pruneCorner: null as unknown as Uint8Array,
  pruneEdge: null as unknown as Uint8Array,
  ready: false,
};

/** Move table for one coordinate: table[i * 18 + m] is the coordinate after move m. */
function buildMoveTable(
  coord: { get: (c: Cube) => number; set: (c: Cube, v: number) => void },
  size: number,
  corners: boolean,
): Int32Array {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    coord.set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = coord.get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

/** Breadth-first distances from index `start` over a coordinate's move graph. */
function bfsPruning(size: number, moves: readonly number[], next: (i: number, m: number) => number, start = 0): Uint8Array {
  const table = new Uint8Array(size).fill(255);
  table[start] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

/** New corner parity after move m: quarter turns flip it, half turns keep it. */
const parityAfter = (parity: number, m: number): number => (m % 3 === 1 ? parity : parity ^ 1);

/** Builds every table once. */
export function initTables(): void {
  if (T.ready) return;
  T.twist = buildMoveTable(COORD.twist, N_TWIST, true);
  T.flip = buildMoveTable(COORD.flip, N_FLIP, false);
  T.frtoBr = buildMoveTable(COORD.FRtoBR, N_FRTOBR, false);
  T.urftodlf = buildMoveTable(COORD.URFtoDLF, N_URFTODLF, true);
  T.urtodf = buildMoveTable(COORD.URtoDF, N_URTODF, false);
  T.urtoul = buildMoveTable(COORD.URtoUL, N_URTOUL, false);
  T.ubtodf = buildMoveTable(COORD.UBtoDF, N_UBTODF, false);

  const allMoves = Array.from({ length: 18 }, (_, m) => m);
  // The slice coordinate of the solved cube (middle edges in slots 8..11).
  const sliceSolved = (COORD.FRtoBR.get(new Cube()) / N_SLICE_PERM) | 0;
  // Phase 1: twist/flip combined with the slice coordinate (FRtoBR / 24).
  // BFS starts at the solved state: twist/flip 0, slice = sliceSolved.
  T.pruneTwistSlice = bfsPruning(
    N_SLICE * N_TWIST,
    allMoves,
    (i, m) => {
      const slice = i % N_SLICE;
      const twist = (i / N_SLICE) | 0;
      return T.twist[twist * 18 + m] * N_SLICE + ((T.frtoBr[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
    },
    sliceSolved,
  );
  T.pruneFlipSlice = bfsPruning(
    N_SLICE * N_FLIP,
    allMoves,
    (i, m) => {
      const slice = i % N_SLICE;
      const flip = (i / N_SLICE) | 0;
      return T.flip[flip * 18 + m] * N_SLICE + ((T.frtoBr[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0);
    },
    sliceSolved,
  );
  // Phase 2: corner/edge permutation combined with the slice permutation
  // inside the slice (FRtoBR % 24) and the corner parity. The slice position
  // never changes under phase-2 moves, so the slice permutation's move table
  // is read off the FRtoBR table at the solved slice position.
  const sliceBase = sliceSolved * N_SLICE_PERM;
  T.pruneCorner = bfsPruning(N_SLICE_PERM * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_PERM;
    const c = (i / 2 / N_SLICE_PERM) | 0;
    return (T.urftodlf[c * 18 + m] * N_SLICE_PERM + (T.frtoBr[(sliceBase + slice) * 18 + m] % N_SLICE_PERM)) * 2 + parityAfter(parity, m);
  });
  T.pruneEdge = bfsPruning(N_SLICE_PERM * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE_PERM;
    const c = (i / 2 / N_SLICE_PERM) | 0;
    return (T.urtodf[c * 18 + m] * N_SLICE_PERM + (T.frtoBr[(sliceBase + slice) * 18 + m] % N_SLICE_PERM)) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

export interface SolveOptions {
  maxLength?: number;
  nodes?: number;
  first?: boolean;
}

/**
 * The shortest solution of `cube` the search finds within `maxLength` moves
 * and `nodes` search nodes: phase 1 by iterative deepening into the subgroup
 * H, then for each phase-1 solution phase 2 inside the moves left. With
 * `first` it stops at its first solution; otherwise it keeps searching for
 * shorter ones until the node budget is spent. {moves, nodes}; moves is null
 * when none fits maxLength. Deterministic: it counts nodes, never the clock.
 */
export function solve(cube: Cube, { maxLength = 22, nodes = Infinity, first = false }: SolveOptions = {}): {
  moves: number[] | null;
  nodes: number;
} {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtoBr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtoBr0 / N_SLICE_PERM) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip: number, twist: number, slice: number): number =>
    Math.max(T.pruneFlipSlice[N_SLICE * flip + slice], T.pruneTwistSlice[N_SLICE * twist + slice]);
  const dist2 = (urtodf: number, urftodlf: number, frtoBr: number, parity: number): number =>
    Math.max(
      T.pruneEdge[(N_SLICE_PERM * urtodf + (frtoBr % N_SLICE_PERM)) * 2 + parity],
      T.pruneCorner[(N_SLICE_PERM * urftodlf + (frtoBr % N_SLICE_PERM)) * 2 + parity],
    );

  function phase2(depth: number, togo: number, urtodf: number, urftodlf: number, frtoBr: number, parity: number, last: number): boolean {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtoBr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtoBr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.urtodf[urtodf * 18 + m],
          T.urftodlf[urftodlf * 18 + m],
          T.frtoBr[frtoBr * 18 + m],
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      )
        return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    let urftodlf = urftodlf0;
    let frtoBr = frtoBr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.urftodlf[urftodlf * 18 + m];
      frtoBr = T.frtoBr[frtoBr * 18 + m];
      parity = parityAfter(parity, m);
      urtoul = T.urtoul[urtoul * 18 + m];
      ubtodf = T.ubtodf[ubtodf * 18 + m];
    }
    // URtoDF from URtoUL + UBtoDF: place edges 0..2 by the first and 3..5 by
    // the second into an otherwise empty edge array, then read the combined
    // coordinate. (URtoDF.get only reads the slots holding edges 0..5.)
    const probe = new Cube();
    probe.ep.fill(-1);
    permCoordSetInto(probe.ep, [0, 1, 2], 12, urtoul);
    permCoordSetInto(probe.ep, [3, 4, 5], 12, ubtodf);
    const urtodf = COORD.URtoDF.get(probe);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtoBr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtoBr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth: number, togo: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        (T.frtoBr[slice * N_SLICE_PERM * 18 + m] / N_SLICE_PERM) | 0,
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}
