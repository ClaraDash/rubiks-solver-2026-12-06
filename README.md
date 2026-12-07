[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/ClaraDash/rubiks-solver-2026-12-06/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/ClaraDash/rubiks-solver-2026-12-06/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver

A solver for the 3x3x3 cube that answers 10 scrambled cubes in one run, as
short as it can, in the half-turn metric. Built for the make.fun bounty
[Build the best Rubik's Cube solver](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206).

## How it works

My own implementation of Herbert Kociemba's two-phase algorithm:

- **Phase 1** searches (iterative deepening, IDA*) for a sequence taking the
  cube into the subgroup H = \<U, D, R2, F2, L2, B2\> — all corners and edges
  oriented, the four middle edges in the middle slice.
- **Phase 2** solves inside H.
- Both phases are guided by admissible pruning tables built at runtime by
  breadth-first search (twist/flip × slice for phase 1; corner/edge
  permutation × slice permutation × corner parity for phase 2), so the
  search is exact and deterministic: it counts search nodes, never the wall
  clock. Two runs on the same set produce byte-identical output.

Each cube is solved on **six views** — three choices of up/down axis
(U/D, R/L, F/B) times the cube and its inverse, since the two-phase search
tree differs per view and the inverse's solution reverses to a solution of
the original. Each view gets the same fixed node budget (5,000,000 nodes);
the shortest solution found wins. A solution of 18 moves or fewer ends the
search for that cube early.

## Files

- `main.ts` — the entry point: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` (Node 22, standard library only).
- `cube.ts` — the cubie model (corners/edges, facelet strings, inversion).
- `solver.ts` — coordinates, move tables, pruning tables, two-phase search.
- `rotate.ts` — whole-cube rotations for the three up/down axes.

## Local results (practice set, kit checker)

| cube | scramble | par | moves | points |
|------|----------|-----|-------|--------|
| i001 | 18 | 16 | 19 | 767 |
| i002 | 16 | 14 | 20 | 592 |
| i003 | 17 | 15 | 20 | 650 |
| i004 | 16 | 14 | 19 | 634 |
| i005 | 18 | 16 | 19 | 767 |
| i006 | 16 | 14 | 19 | 634 |
| i007 | 18 | 16 | 20 | 712 |
| i008 | 17 | 15 | 19 | 699 |
| i009 | 17 | 15 | 20 | 650 |
| i010 | 17 | 15 | 16 | 903 |

Mean 19.0 moves against mean par 15.0. Practice score **700,906** (house
baseline two-phase 1.0.0 scores 585,405 on the same set). Runtime ~16 s for
the whole set locally, inside the 60 s budget. On ten extra random 16–18
move scrambles: mean 18.2 moves.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Licence

MIT. The algorithm is Kociemba's two-phase algorithm; this code is my own
implementation of it.
