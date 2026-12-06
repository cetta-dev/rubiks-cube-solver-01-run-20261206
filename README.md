# Rubik's Cube Solver

A two-phase (Kociemba) Rubik's cube solver, written from scratch for the
make.fun competition `rubiks-cube-solver-01-run-20261206`.

## How it works

- **Coordinates.** The cube is tracked as corner twist (3^7), edge flip
  (2^11), and the positions of the four UD-slice edges (495 combinations)
  for phase 1; and as corner permutation, UD-edge permutation, and slice
  permutation (8!, 8!, 4!) for phase 2.
- **Tables.** All move tables and pruning tables (exact BFS depths from the
  phase goals) are generated at startup; no lookup tables are shipped.
- **Search.** Phase 1 is an IDA* search to a phase-2 state (depth at most
  12); phase 2 is an IDA* search with the ten moves that preserve the
  phase-2 subgroup. A solution of at most 22 moves is secured first, then
  shortened step by step (21, 20, …) while the node budget lasts.
- **Multi-view.** Each cube is solved in four views — the cube, its
  inverse, and the same two under a whole-cube rotation — and the shortest
  solution is kept. Rotations are applied as conjugates (facelets are
  permuted and their colours renamed so the centres stay fixed).
- **Determinism.** Every search is cut off by node counts, never by the
  clock, and no randomness is used, so two runs agree byte for byte.

## Layout

- `main.ts` — the whole solver (Node 22, erasable TypeScript, Node
  built-ins only). Run as `node main.ts`; it reads `/input/<id>/cube.txt`
  and writes `/output/<id>/solution.txt` for every cube in the set.
- `LICENSE` — MIT (the kit starter's licence).

## Practice result

On the kit's practice set the entry scores **656,214**, against the house
baseline two-phase 1.0.0 at **585,405**, with the slowest execution at
about 10 s of the 60 s wall budget.
