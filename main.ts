// Rubik's cube solver: Herbert Kociemba's two-phase algorithm, implemented from
// scratch in this file. One run solves a whole set of 10 cubes (see /input).
// Deterministic by construction: every search is cut off by node counts, never
// by the clock, and no randomness is used anywhere, so two runs agree byte for
// byte. Node 22, erasable TypeScript only (this file is plain JavaScript),
// Node built-in modules only.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cube model (cubie form). Faces U, R, F, D, L, B; corners URF, UFL, ULB,
// UBR, DFR, DLF, DBL, DRB (0..7); edges UR, UF, UL, UB, DR, DF, DL, DB, FR,
// FL, BL, BR (0..11). A move is face*3 + power: power 0 quarter turn, 1 half
// turn, 2 counter-quarter turn. Multiplying a cube by a move follows the
// usual cubie rule: new.cp[to] = cp[m.cp[to]],
// new.co[to] = (co[m.cp[to]] + m.co[to]) mod 3 (and likewise for edges mod 2).
// ---------------------------------------------------------------------------

const FACES = 'URFDLB';
const MOVE_NAMES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'", 'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'"];

// The six face quarter-turns, as cubie permutations and orientation changes.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

function identityCubie() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

// this * m: apply move (or cubie) m after this.
function multiply(a, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[m.cp[i]]; co[i] = (a.co[m.cp[i]] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[m.ep[i]]; eo[i] = (a.eo[m.ep[i]] + m.eo[i]) % 2; }
  return { cp, co, ep, eo };
}

function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// The 18 moves: MOVE[face*3 + power], power 0/1/2 = quarter/half/counter.
const MOVE = [];
const INV_EP = []; // INV_EP[m][p] = position the edge at p moves to under move m
for (let f = 0; f < 6; f++) {
  let cur = identityCubie();
  for (let p = 0; p < 3; p++) {
    cur = multiply(cur, BASIC[f]);
    MOVE.push(cur);
    const inv = new Array(12);
    for (let to = 0; to < 12; to++) inv[cur.ep[to]] = to;
    INV_EP.push(inv);
  }
}

function applyMoves(cube, moves) {
  let c = cloneCubie(cube);
  for (const m of moves) c = multiply(c, MOVE[m]);
  return c;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Inverse of a cube (as a cubie): cp'[cp[i]] = i, co'[cp[i]] = -co[i] (mod 3),
// ep'[ep[i]] = i, eo'[ep[i]] = eo[i].
function invertCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

// Inverse of a move list: reverse order, invert each move's power.
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = (m - (m % 3)) + ((2 - (m % 3)) % 3);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Facelets: Kociemba order, faces U, R, F, D, L, B, nine facelets each, read
// row by row as the face is seen from outside (U up for R, F, L, B; F at the
// bottom of U's picture and at the top of D's). Solved cube is all U, then
// all R, and so on.
// ---------------------------------------------------------------------------

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function parseFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const L = [s[CORNER_FACELET[i][0]], s[CORNER_FACELET[i][1]], s[CORNER_FACELET[i][2]]];
    const sortedL = L.slice().sort().join('');
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k].split('').sort().join('') === sortedL) { j = k; break; }
    }
    if (j < 0) return null;
    const C = CORNER_COLOR[j];
    let r = -1;
    for (let t = 0; t < 3; t++) if (L[0] === C[t] && L[1] === C[(t + 1) % 3] && L[2] === C[(t + 2) % 3]) { r = t; break; }
    if (r < 0) return null;
    cp[i] = j;
    co[i] = (3 - r) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const L0 = s[EDGE_FACELET[i][0]], L1 = s[EDGE_FACELET[i][1]];
    let j = -1;
    for (let k = 0; k < 12; k++) {
      const C = EDGE_COLOR[k];
      if ((L0 === C[0] && L1 === C[1]) || (L0 === C[1] && L1 === C[0])) { j = k; break; }
    }
    if (j < 0) return null;
    ep[i] = j;
    eo[i] = L0 === EDGE_COLOR[j][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ---------------------------------------------------------------------------
// Coordinates. twist in 0..2186 (corner orientations, base 3, co[7] implied),
// flip in 0..2047 (edge orientations, base 2, eo[11] implied), slice
// combination in 0..494 (colex rank of the positions of the four UD-slice
// edges FR, FL, BL, BR; 494 = home positions 8,9,10,11). Phase 2: corner
// permutation 0..40319, UD-edge permutation 0..40319, slice permutation
// 0..23 (order of the slice edges at positions 8..11).
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 4; k++) BINOM[n].push(n < k || k < 0 ? 0 : FACT[n] / (FACT[k] * FACT[n - k]));
}
const binom = (n, k) => (n < 0 || k < 0 || k > n ? 0 : BINOM[n][k]);

function permIndex(arr) {
  let idx = 0;
  const n = arr.length;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}

function permFromIndex(idx, n) {
  const rem = [];
  for (let i = 0; i < n; i++) rem.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx %= f;
    out[i] = rem.splice(d, 1)[0];
  }
  return out;
}

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}

function coFromTwist(t) {
  const co = new Array(8);
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}

function flipOf(eo) {
  let fl = 0;
  for (let i = 0; i < 11; i++) fl = fl * 2 + eo[i];
  return fl;
}

function eoFromFlip(fl) {
  const eo = new Array(12);
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = fl % 2; s += eo[i]; fl = (fl / 2) | 0; }
  eo[11] = s % 2;
  return eo;
}

// Colex rank of four sorted positions.
function combFromPositions(p) {
  return binom(p[0], 1) + binom(p[1], 2) + binom(p[2], 3) + binom(p[3], 4);
}

function positionsFromComb(c) {
  const p = new Array(4);
  for (let k = 3; k >= 1; k--) {
    let n = k;
    while (binom(n + 1, k + 1) <= c) n++;
    p[k] = n;
    c -= binom(n, k + 1);
  }
  p[0] = c;
  return p;
}

function sliceCombOf(ep) {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return combFromPositions(p);
}

function cpIndexOf(cp) { return permIndex(cp); }
function epIndexOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] < 8) seq.push(ep[i]);
  return permIndex(seq);
}
function spIndexOf(ep) {
  const seq = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) seq.push(ep[i] - 8);
  return permIndex(seq);
}

// ---------------------------------------------------------------------------
// Move tables (generated at startup; no tables are shipped).
// ---------------------------------------------------------------------------

// Phase-2 moves: U, U2, U', D, D2, D', R2, L2, F2, B2. These preserve corner
// and edge orientation and keep the slice edges in the middle layer.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = P2MOVES.map((m) => (m / 3) | 0);

const TWIST_MOVE = new Int16Array(2187 * 18);
const FLIP_MOVE = new Int16Array(2048 * 18);
const COMB_MOVE = new Int16Array(495 * 18);
const CP_MOVE = new Int32Array(40320 * 10);
const EP_MOVE = new Int32Array(40320 * 10);
const SP_MOVE = new Int8Array(24 * 10);

function buildMoveTables() {
  for (let t = 0; t < 2187; t++) {
    const co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const nc = new Array(8);
      for (let i = 0; i < 8; i++) nc[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      TWIST_MOVE[t * 18 + m] = twistOf(nc);
    }
  }
  for (let fl = 0; fl < 2048; fl++) {
    const eo = eoFromFlip(fl);
    for (let m = 0; m < 18; m++) {
      const mv = MOVE[m];
      const ne = new Array(12);
      for (let i = 0; i < 12; i++) ne[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      FLIP_MOVE[fl * 18 + m] = flipOf(ne);
    }
  }
  for (let c = 0; c < 495; c++) {
    const p = positionsFromComb(c);
    for (let m = 0; m < 18; m++) {
      const np = [INV_EP[m][p[0]], INV_EP[m][p[1]], INV_EP[m][p[2]], INV_EP[m][p[3]]].sort((a, b) => a - b);
      COMB_MOVE[c * 18 + m] = combFromPositions(np);
    }
  }
  for (let idx = 0; idx < 40320; idx++) {
    const cp = permFromIndex(idx, 8);
    const ep = permFromIndex(idx, 8);
    for (let k = 0; k < 10; k++) {
      const mv = MOVE[P2MOVES[k]];
      const nc = new Array(8);
      for (let i = 0; i < 8; i++) nc[i] = cp[mv.cp[i]];
      CP_MOVE[idx * 10 + k] = permIndex(nc);
      const ne = new Array(8);
      for (let i = 0; i < 8; i++) ne[i] = ep[mv.ep[i]];
      EP_MOVE[idx * 10 + k] = permIndex(ne);
    }
  }
  for (let idx = 0; idx < 24; idx++) {
    const sp = permFromIndex(idx, 4);
    for (let k = 0; k < 10; k++) {
      const mv = MOVE[P2MOVES[k]];
      const ns = new Array(4);
      for (let i = 0; i < 4; i++) ns[i] = sp[mv.ep[8 + i] - 8];
      SP_MOVE[idx * 10 + k] = permIndex(ns);
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables: exact BFS depths from the phase goal, generated at startup.
// TWIST_COMB_PRUNE[twist*495 + comb]: moves to reach twist 0 and slice edges
// home (comb 494), ignoring flip. FLIP_COMB_PRUNE likewise for flip.
// CORNER_SLICE_PRUNE[sp*40320 + cp] and EDGE_SLICE_PRUNE[sp*40320 + ep]:
// phase-2 moves to reach the solved state, ignoring the other coordinate.
// ---------------------------------------------------------------------------

const TWIST_COMB_PRUNE = new Int8Array(2187 * 495);
const FLIP_COMB_PRUNE = new Int8Array(2048 * 495);
const CORNER_SLICE_PRUNE = new Int8Array(24 * 40320);
const EDGE_SLICE_PRUNE = new Int8Array(24 * 40320);

function buildPruneTables() {
  // Twist + slice combination, 18 moves, goal (twist 0, comb 494).
  {
    const table = TWIST_COMB_PRUNE, N = 2187 * 495;
    table.fill(-1);
    const q = new Int32Array(N);
    let head = 0, tail = 0;
    q[tail++] = 494;
    table[494] = 0;
    while (head < tail) {
      const s = q[head++];
      const d = table[s];
      const twist = (s / 495) | 0, comb = s % 495;
      const tb = twist * 18, cb = comb * 18;
      for (let m = 0; m < 18; m++) {
        const ns = TWIST_MOVE[tb + m] * 495 + COMB_MOVE[cb + m];
        if (table[ns] < 0) { table[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
  // Flip + slice combination, goal (flip 0, comb 494).
  {
    const table = FLIP_COMB_PRUNE, N = 2048 * 495;
    table.fill(-1);
    const q = new Int32Array(N);
    let head = 0, tail = 0;
    q[tail++] = 494;
    table[494] = 0;
    while (head < tail) {
      const s = q[head++];
      const d = table[s];
      const flip = (s / 495) | 0, comb = s % 495;
      const fb = flip * 18, cb = comb * 18;
      for (let m = 0; m < 18; m++) {
        const ns = FLIP_MOVE[fb + m] * 495 + COMB_MOVE[cb + m];
        if (table[ns] < 0) { table[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
  // Phase 2: corner permutation + slice permutation, 10 moves, goal (0, 0).
  {
    const table = CORNER_SLICE_PRUNE, N = 24 * 40320;
    table.fill(-1);
    const q = new Int32Array(N);
    let head = 0, tail = 0;
    q[tail++] = 0;
    table[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const d = table[s];
      const sp = (s / 40320) | 0, cp = s % 40320;
      const cb = cp * 10, sb = sp * 10;
      for (let k = 0; k < 10; k++) {
        const ns = SP_MOVE[sb + k] * 40320 + CP_MOVE[cb + k];
        if (table[ns] < 0) { table[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
  // Phase 2: UD-edge permutation + slice permutation, goal (0, 0).
  {
    const table = EDGE_SLICE_PRUNE, N = 24 * 40320;
    table.fill(-1);
    const q = new Int32Array(N);
    let head = 0, tail = 0;
    q[tail++] = 0;
    table[0] = 0;
    while (head < tail) {
      const s = q[head++];
      const d = table[s];
      const sp = (s / 40320) | 0, ep = s % 40320;
      const eb = ep * 10, sb = sp * 10;
      for (let k = 0; k < 10; k++) {
        const ns = SP_MOVE[sb + k] * 40320 + EP_MOVE[eb + k];
        if (table[ns] < 0) { table[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
}

let TABLES_READY = false;
function initTables() {
  if (TABLES_READY) return;
  buildMoveTables();
  buildPruneTables();
  TABLES_READY = true;
}

// ---------------------------------------------------------------------------
// Search. Budgets are node counts only, never the clock, so a run is fully
// deterministic. ctx carries the shared counter for one cube: nodes used so
// far, the hard cap for the whole cube, and the soft cap for the current
// attempt. dfs functions return true when a solution was found (and stored
// in ctx.result) or when the attempt must stop (abort / phase-1 cap).
// ---------------------------------------------------------------------------

const P1_MAX_DEPTH = 12;
// No practical cap on phase-1 states tried per depth: qualifying states can
// be a few hundred in, and the node budget, not a count, is the limiter.
const P1_SOLUTIONS_PER_DEPTH = 1000000;
const P2_ATTEMPT_CAP = 300000;

function makeCtx(hardLimit) {
  return { nodes: 0, hardLimit, softLimit: hardLimit, abort: false, stopP1: false, result: null, p2Cap: Infinity, p2Abort: false, d1Limit: Infinity, d1Abort: false };
}

function phase1Heuristic(twist, flip, comb) {
  const a = TWIST_COMB_PRUNE[twist * 495 + comb];
  const b = FLIP_COMB_PRUNE[flip * 495 + comb];
  return a > b ? a : b;
}

function phase2Heuristic(cp, ep, sp) {
  const a = CORNER_SLICE_PRUNE[sp * 40320 + cp];
  const b = EDGE_SLICE_PRUNE[sp * 40320 + ep];
  return a > b ? a : b;
}

// Phase-2 depth-first search with pruning. moves accumulates P2MOVES entries.
// Aborts on the global budget (ctx.abort) or on the per-attempt cap
// (ctx.p2Abort): a single stubborn phase-1 state must not eat the budget,
// because the next phase-1 state may solve in a few thousand nodes.
function dfs2(cp, ep, sp, depth, maxD, lastFace, moves, ctx) {
  if (++ctx.nodes > ctx.softLimit) { ctx.abort = true; return false; }
  if (ctx.nodes > ctx.d1Limit) { ctx.d1Abort = true; return false; }
  if (ctx.nodes > ctx.p2Cap) { ctx.p2Abort = true; return false; }
  if (depth === maxD) return cp === 0 && ep === 0 && sp === 0;
  if (depth + phase2Heuristic(cp, ep, sp) > maxD) return false;
  const cb = cp * 10, eb = ep * 10, sb = sp * 10;
  for (let k = 0; k < 10; k++) {
    const f = P2_FACE[k];
    if (f === lastFace) continue;
    moves.push(P2MOVES[k]);
    if (dfs2(CP_MOVE[cb + k], EP_MOVE[eb + k], SP_MOVE[sb + k], depth + 1, maxD, f, moves, ctx)) return true;
    moves.pop();
    if (ctx.abort || ctx.d1Abort || ctx.p2Abort) return false;
  }
  return false;
}

// Phase 2: iterative deepening from the heuristic lower bound to limit.
function solvePhase2(cp, ep, sp, limit, ctx) {
  const h0 = phase2Heuristic(cp, ep, sp);
  const moves = [];
  ctx.p2Cap = ctx.nodes + P2_ATTEMPT_CAP;
  ctx.p2Abort = false;
  for (let d = h0; d <= limit; d++) {
    if (dfs2(cp, ep, sp, 0, d, -1, moves, ctx)) { ctx.p2Cap = Infinity; return moves.slice(); }
    if (ctx.abort || ctx.d1Abort || ctx.p2Abort) break;
    moves.length = 0;
  }
  ctx.p2Cap = Infinity;
  return null;
}

// Phase-1 depth-first search. On reaching a phase-1 goal state at exactly
// maxD, ctx.onP1(moves) is called; returning true unwinds with a solution.
function dfs1(twist, flip, comb, depth, maxD, lastFace, moves, ctx) {
  if (++ctx.nodes > ctx.softLimit) { ctx.abort = true; return false; }
  if (ctx.nodes > ctx.d1Limit) { ctx.d1Abort = true; return false; }
  if (depth === maxD) {
    if (twist === 0 && flip === 0 && comb === 494) return ctx.onP1(moves);
    return false;
  }
  if (depth + phase1Heuristic(twist, flip, comb) > maxD) return false;
  const tb = twist * 18, fb = flip * 18, cb = comb * 18;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    moves.push(m);
    if (dfs1(TWIST_MOVE[tb + m], FLIP_MOVE[fb + m], COMB_MOVE[cb + m], depth + 1, maxD, f, moves, ctx)) return true;
    moves.pop();
    if (ctx.abort || ctx.d1Abort || ctx.stopP1) return false;
  }
  return false;
}

// Full two-phase solve of one cube within maxLength moves, or null. Phase-1
// depths are tried from 12 down: at a large phase-1 depth the phase-2 limit
// is small, so a phase-2 attempt is cheap to settle, and many phase-1 states
// can be tried. Each phase-1 depth gets its own node cap (perD1Cap) so that
// one depth cannot eat the whole attempt and shallower depths, where a
// solution may be cheaper to reach, still get tried. For each phase-1
// solution found it attempts phase 2 with the remaining length; a phase-2
// attempt that hits its node cap is abandoned and the next phase-1 state is
// tried instead.
function solveTwoPhase(cube, maxLength, ctx, perD1Cap) {
  const t0 = twistOf(cube.co), f0 = flipOf(cube.eo), c0 = sliceCombOf(cube.ep);
  const h1 = phase1Heuristic(t0, f0, c0);
  const p1moves = [];
  let tried = 0;
  ctx.stopP1 = false;
  ctx.onP1 = (p1) => {
    if (tried >= P1_SOLUTIONS_PER_DEPTH) { ctx.stopP1 = true; return false; }
    tried++;
    const after = applyMoves(cube, p1);
    const p2 = solvePhase2(cpIndexOf(after.cp), epIndexOf(after.ep), spIndexOf(after.ep), maxLength - p1.length, ctx);
    if (p2) { ctx.result = p1.slice().concat(p2); return true; }
    if (ctx.abort || ctx.d1Abort) return true; // unwind: move to the next depth
    ctx.p2Abort = false; // attempt cap hit: try the next phase-1 state
    return false;
  };
  for (let d1 = P1_MAX_DEPTH; d1 >= h1; d1--) {
    ctx.stopP1 = false;
    ctx.d1Abort = false;
    ctx.d1Limit = Math.min(ctx.softLimit, ctx.nodes + perD1Cap);
    tried = 0;
    p1moves.length = 0;
    dfs1(t0, f0, c0, 0, d1, -1, p1moves, ctx);
    if (ctx.result) break; // a solution was found
    if (ctx.abort) break; // global budget exhausted
    ctx.d1Abort = false; // this depth's cap hit (or its states ran out); try the next depth
  }
  ctx.d1Limit = Infinity;
  const r = ctx.result;
  ctx.result = null;
  ctx.onP1 = null;
  return r;
}

// Solve one cube: first secure a solution of at most 22 moves, then shorten
// it step by step while the node budget lasts. Solutions at or under par
// (14..16) already score the maximum, so there is no point going below 14.
function solveCube(cube, perCubeBudget, firstAttemptCap, firstD1Cap, attemptCap, shortenD1Cap) {
  const ctx = makeCtx(perCubeBudget);
  ctx.softLimit = Math.min(perCubeBudget, firstAttemptCap);
  let best = solveTwoPhase(cube, 22, ctx, firstD1Cap);
  if (!best) {
    // Safety net: a longer first solution is far better than none.
    ctx.abort = false;
    ctx.softLimit = Math.min(perCubeBudget, ctx.nodes + firstAttemptCap);
    best = solveTwoPhase(cube, 24, ctx, firstD1Cap);
    if (!best) return null;
  }
  while (best.length > 14 && ctx.nodes < perCubeBudget) {
    ctx.abort = false;
    ctx.softLimit = Math.min(perCubeBudget, ctx.nodes + attemptCap);
    const shorter = solveTwoPhase(cube, best.length - 1, ctx, shortenD1Cap);
    if (!shorter) break;
    best = shorter;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Entry point: solve every cube in the input directory. Budgets are node
// counts per cube (deterministic); the whole set shares one table build.
// ---------------------------------------------------------------------------

const PER_CUBE_BUDGET = 32000000;
const FIRST_ATTEMPT_CAP = 4000000;
const FIRST_D1_CAP = 2000000;
const ATTEMPT_CAP = 2500000;
const SHORTEN_D1_CAP = 800000;

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = parseFacelets(s);
    let moves = null;
    if (cube) moves = solveCubeMultiView(cube, PER_CUBE_BUDGET);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map((m) => MOVE_NAMES[m]).join(' ') + '\n');
  }
}

export {
  parseFacelets, toFacelets, applyMoves, invertCubie, invertMoves, isSolved,
  twistOf, flipOf, sliceCombOf, cpIndexOf, epIndexOf, spIndexOf,
  initTables, solveCube, solveTwoPhase, MOVE, MOVE_NAMES,
  TWIST_COMB_PRUNE, FLIP_COMB_PRUNE, CORNER_SLICE_PRUNE, EDGE_SLICE_PRUNE,
  TWIST_MOVE, FLIP_MOVE, COMB_MOVE, CP_MOVE, EP_MOVE, SP_MOVE, P2MOVES,
  coFromTwist, eoFromFlip, positionsFromComb, combFromPositions, permIndex, permFromIndex,
  makeCtx, dfs1, solvePhase2, phase1Heuristic, phase2Heuristic,
  faceletPerm, relabelFacelets, relabelFaceletsWithColor, rotationSigma, rotationFaceMap, mapMovesBack,
  solveCubeMultiView, ROT_X, ROT_Y,
};

// ---------------------------------------------------------------------------
// Whole-cube rotations, for multi-view solving (v2). A rotation is a 3x3
// matrix (signed permutation, determinant +1) acting on facelet position
// vectors. Face normals and the right/down axes of each face as seen from
// outside: U right +x down +z; R right -z down -y; F right +x down -y;
// D right +x down -z; L right +z down -y; B right -x down -y.
// Solving a rotated (or inverted) copy of the cube searches a different
// tree; the moves map back to the original cube through the face map.
// ---------------------------------------------------------------------------

const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const FACE_RIGHT = [[1, 0, 0], [0, 0, -1], [1, 0, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0]];
const FACE_DOWN = [[0, 0, 1], [0, -1, 0], [0, -1, 0], [0, 0, -1], [0, -1, 0], [0, -1, 0]];

const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const matVec = (M, v) => [dot3(M[0], v), dot3(M[1], v), dot3(M[2], v)];

function faceOfNormal(n) {
  for (let f = 0; f < 6; f++) {
    if (FACE_NORMAL[f][0] === n[0] && FACE_NORMAL[f][1] === n[1] && FACE_NORMAL[f][2] === n[2]) return f;
  }
  return -1;
}

// perm[oldIdx] = newIdx: where the facelet at oldIdx moves under rotation M.
function faceletPerm(M) {
  const perm = new Array(54);
  for (let f = 0; f < 6; f++) {
    const n2 = matVec(M, FACE_NORMAL[f]);
    const f2 = faceOfNormal(n2);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const pos = [
          FACE_NORMAL[f][0] + FACE_RIGHT[f][0] * (c - 1) + FACE_DOWN[f][0] * (r - 1),
          FACE_NORMAL[f][1] + FACE_RIGHT[f][1] * (c - 1) + FACE_DOWN[f][1] * (r - 1),
          FACE_NORMAL[f][2] + FACE_RIGHT[f][2] * (c - 1) + FACE_DOWN[f][2] * (r - 1),
        ];
        const np = matVec(M, pos);
        const off = [np[0] - n2[0], np[1] - n2[1], np[2] - n2[2]];
        const c2 = dot3(off, FACE_RIGHT[f2]) + 1;
        const r2 = dot3(off, FACE_DOWN[f2]) + 1;
        perm[9 * f + 3 * r + c] = 9 * f2 + 3 * r2 + c2;
      }
    }
  }
  return perm;
}

function relabelFacelets(s, perm) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = s[i];
  return out.join('');
}

// The face permutation of a rotation M: sigma[f] is the face the face f is
// sent to (its normal M * normal[f]). A whole-cube rotation, as a facelet
// move, also permutes the colours; renaming each colour by sigma keeps the
// centres fixed, which is what makes the rotated cube a real cube state
// (the conjugate of the original) instead of an unreachable arrangement.
function rotationSigma(M) {
  const sigma = new Array(6);
  for (let f = 0; f < 6; f++) sigma[f] = faceOfNormal(matVec(M, FACE_NORMAL[f]));
  return sigma;
}

function relabelFaceletsWithColor(s, perm, sigma) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = FACES[sigma[FACES.indexOf(s[i])]];
  return out.join('');
}

// For a rotation M, the face a move on face f' of the rotated cube maps to
// in the original cube: the face whose normal is M^-1 * normal[f'] (M^-1 is
// the transpose for a rotation matrix).
function rotationFaceMap(M) {
  const Mt = [[M[0][0], M[1][0], M[2][0]], [M[0][1], M[1][1], M[2][1]], [M[0][2], M[1][2], M[2][2]]];
  const map = new Array(6);
  for (let f2 = 0; f2 < 6; f2++) map[f2] = faceOfNormal(matVec(Mt, FACE_NORMAL[f2]));
  return map;
}

function mapMovesBack(moves, faceMap) {
  return moves.map((m) => faceMap[(m / 3) | 0] * 3 + (m % 3));
}

// Rotation about the R-L axis sending U->F, F->D, D->B, B->U (R, L fixed).
const ROT_X = [[1, 0, 0], [0, 0, -1], [0, 1, 0]];
// Rotation about the U-D axis sending F->R, R->B, B->L, L->F (U, D fixed).
const ROT_Y = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];

// Solve one cube in several views and keep the shortest solution. Views:
// the cube itself, its inverse, and the same two under whole-cube rotations.
// Each view gets an equal share of the per-cube budget; a view that reaches
// 14 moves (already the maximum score) ends the search for that cube.
function solveCubeMultiView(cube, perCubeBudget) {
  const views = [];
  views.push({ cube, mapBack: (mv) => mv });
  views.push({ cube: invertCubie(cube), mapBack: (mv) => invertMoves(mv) });
  {
    const perm = faceletPerm(ROT_X);
    const faceMap = rotationFaceMap(ROT_X);
    const sigma = rotationSigma(ROT_X);
    const rotCube = parseFacelets(relabelFaceletsWithColor(toFacelets(cube), perm, sigma));
    if (rotCube) {
      views.push({ cube: rotCube, mapBack: (mv) => mapMovesBack(mv, faceMap) });
      views.push({ cube: invertCubie(rotCube), mapBack: (mv) => mapMovesBack(invertMoves(mv), faceMap) });
    }
  }
  const viewBudget = Math.floor(perCubeBudget / views.length);
  const firstAttemptCap = viewBudget;
  const firstD1Cap = Math.floor(viewBudget / 2);
  const attemptCap = Math.floor(viewBudget / 3);
  const shortenD1Cap = Math.floor(viewBudget / 6);
  let best = null;
  for (const v of views) {
    if (best && best.length <= 14) break;
    const sol = solveCube(v.cube, viewBudget, firstAttemptCap, firstD1Cap, attemptCap, shortenD1Cap);
    if (!sol) continue;
    const mapped = v.mapBack(sol);
    if (!best || mapped.length < best.length) best = mapped;
  }
  return best;
}

// Run main() only when this file is the entry point (not when imported for
// tests). Placed last so every const above is initialised first.
if (process.argv[1] && process.argv[1].endsWith('main.ts')) main();
