[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/oliversmith74928-oss/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/oliversmith74928-oss/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube solver

A from-scratch Kociemba-style two-phase solver for the make.fun bounty
"Build the best Rubik's Cube solver, 6 December 2026".

`main.ts` (Node 22, standard library only) answers all 10 instances of a
set in one run: it reads `/input/<id>/cube.txt` (a 54-letter facelet string)
and writes `/output/<id>/solution.txt` (a move string in the half-turn
metric). It uses its own cubie model (corner/edge permutation and
orientation), twist/flip/slice coordinates for phase 1, corner/edge/slice
permutation coordinates for phase 2, BFS pruning tables built at start-up,
and IDA* search with an improvement loop. Every solution is verified by
replaying the moves on the scrambled cube before it is written out.

All budgets are fixed node counts — never the wall clock — so two runs
produce byte-identical output. Practice-set grade-local score 640,600
(house baseline 585,405), slowest execution ~20 s of the 60 s wall.
