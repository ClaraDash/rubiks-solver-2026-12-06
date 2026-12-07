// Rubik's Cube solver entry: answers every instance of a set in one run.
//
// Usage: node main.ts, reading /input/<id>/cube.txt and writing
// /output/<id>/solution.txt (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override
// the directories for local runs). Node 22, standard library only.
//
// Method: Kociemba's two-phase algorithm (see solver.ts), run on six views of
// each cube — three choices of up/down axis (U/D, R/L, F/B) times the cube
// and its inverse, since the two-phase search tree differs per view and the
// inverse's solution reverses to a solution of the original. Each view gets
// the same fixed node budget, so the run is deterministic: it counts nodes,
// never the wall clock. The best (shortest) solution found is written out.
// A solution of 18 moves or fewer ends the search for that cube early: the
// remaining views could only improve it by a move or two, and the saved nodes
// keep the whole set comfortably inside the 60-second wall budget.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, inverseMove } from './cube.ts';
import { initTables, solve } from './solver.ts';
import { AXES, axisTransform, unrotateMoves, type Axis } from './rotate.ts';

/** Search nodes spent on one view of one cube. */
const NODES_PER_VIEW = 5_000_000;
/** Stop searching further views of a cube once a solution this short is found. */
const GOOD_ENOUGH = 18;

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** The shortest solution found for one cube, as move names in the original frame. */
function solveCube(facelets: string): string[] {
  const original = Cube.fromFacelets(facelets);
  if (original === null) throw new Error('cube.txt names no cube');
  let bestMoves: number[] | null = null;
  let bestAxis: Axis = 'id';
  for (const axis of AXES as readonly Axis[]) {
    for (const inverted of [false, true]) {
      if (bestMoves !== null && bestMoves.length <= GOOD_ENOUGH) {
        return unrotateMoves(bestMoves, bestAxis);
      }
      const view = axisTransform(facelets, axis);
      let cube = Cube.fromFacelets(view);
      if (cube === null) throw new Error(`axis ${axis} names no cube`);
      if (inverted) cube = cube.invert();
      const { moves } = solve(cube, { maxLength: 22, nodes: NODES_PER_VIEW });
      if (moves === null) continue;
      const candidate = inverted ? moves.slice().reverse().map(inverseMove) : moves;
      if (bestMoves === null || candidate.length < bestMoves.length) {
        bestMoves = candidate;
        bestAxis = axis;
      }
    }
  }
  if (bestMoves === null) return [];
  return unrotateMoves(bestMoves, bestAxis);
}

initTables();
for (const id of readdirSync(INPUT).sort()) {
  const facelets = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
  const solution = solveCube(facelets);
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), solution.join(' ') + '\n');
}
