// Rubik's Cube solver — make.fun entry rubiks-cube-solver-01-run-20261206.
//
// A from-scratch Kociemba-style two-phase solver, written in this session.
// Cubie model (corner/edge permutation + orientation), twist/flip/slice
// coordinates for phase 1, corner/edge/slice permutation coordinates for
// phase 2, BFS pruning tables built at start-up, IDA* search with an
// improvement loop. All budgets are fixed node counts — never the clock —
// so two runs produce byte-identical output. Node 22, standard library only.

import * as fs from 'node:fs';
import * as path from 'node:path';

// ---------------------------------------------------------------- moves ----
// The six face turns (U R F D L B), clockwise as seen looking at the face,
// as cubie permutations and orientation changes. Convention (as in the
// kit's subject model): applying a move M to a cube C gives
//   newCp[to] = C.cp[M.cp[to]], newCo[to] = (C.co[M.cp[to]] + M.co[to]) % 3
// and likewise for the edges with % 2.
const B_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const B_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const B_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const B_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

const FACES = 'URFDLB';
const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + ['', '2', "'"][p]);
}

// Compose the 18 moves: move m = face*3 + power, power 0 = quarter turn,
// 1 = half turn, 2 = counter-quarter turn.
function composeCp(a: number[], b: number[]): number[] {
  const o = new Array<number>(8);
  for (let i = 0; i < 8; i++) o[i] = a[b[i]];
  return o;
}
function composeCo(a: number[], b: number[], bcp: number[]): number[] {
  const o = new Array<number>(8);
  for (let i = 0; i < 8; i++) o[i] = (a[bcp[i]] + b[i]) % 3;
  return o;
}
function composeEp(a: number[], b: number[]): number[] {
  const o = new Array<number>(12);
  for (let i = 0; i < 12; i++) o[i] = a[b[i]];
  return o;
}
function composeEo(a: number[], b: number[], bep: number[]): number[] {
  const o = new Array<number>(12);
  for (let i = 0; i < 12; i++) o[i] = (a[bep[i]] + b[i]) % 2;
  return o;
}
const MOVE_CP: number[][] = [];
const MOVE_CO: number[][] = [];
const MOVE_EP: number[][] = [];
const MOVE_EO: number[][] = [];
{
  const idC = [0, 1, 2, 3, 4, 5, 6, 7];
  const idO = [0, 0, 0, 0, 0, 0, 0, 0];
  const idE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const idF = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let f = 0; f < 6; f++) {
    let cp = idC.slice();
    let co = idO.slice();
    let ep = idE.slice();
    let eo = idF.slice();
    for (let p = 0; p < 3; p++) {
      cp = composeCp(cp, B_CP[f]);
      co = composeCo(co, B_CO[f], B_CP[f]);
      ep = composeEp(ep, B_EP[f]);
      eo = composeEo(eo, B_EO[f], B_EP[f]);
      MOVE_CP.push(cp.slice());
      MOVE_CO.push(co.slice());
      MOVE_EP.push(ep.slice());
      MOVE_EO.push(eo.slice());
    }
  }
}

// Phase-2 moves only: U U2 U' D D2 D' R2 L2 F2 B2 (move numbers).
const P2: number[] = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ------------------------------------------------------------ combinatorics ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) BINOM[n][k] = 1;
    else if (k > n) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

// Lehmer code (factorial number system) for a permutation of 0..n-1.
function permEncode(a: ArrayLike<number>, n: number): number {
  let c = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) s++;
    c += s * FACT[n - 1 - i];
  }
  return c;
}
function permDecode(idx: number, n: number, out: Int8Array): void {
  const rem: number[] = [];
  for (let i = 0; i < n; i++) rem.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = rem[d];
    rem.splice(d, 1);
  }
}

// ------------------------------------------------------------ coordinates ----
// twist: sum co[i]*3^i, i = 0..6 (co[7] is determined). 2187 values.
// flip:  sum eo[i]*2^i, i = 0..10 (eo[11] is determined). 2048 values.
// slice: combination index of the positions of the 4 middle-slice edges
// (values 8..11) among the 12 edge slots; solved = {8,9,10,11} -> 494.
// corner perm: Lehmer code of cp. 40320 values.
// edge perm (phase 2): Lehmer code of ep[0..7]. 40320 values.
// slice perm (phase 2): Lehmer code of ep[8..11] - 8. 24 values.
const SLICE_SOLVED = 494;

function twistOf(co: ArrayLike<number>): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: ArrayLike<number>): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function sliceOf(ep: ArrayLike<number>): number {
  const p: number[] = [];
  for (let s = 0; s < 12; s++) if (ep[s] >= 8) p.push(s);
  return BINOM[p[0]][1] + BINOM[p[1]][2] + BINOM[p[2]][3] + BINOM[p[3]][4];
}
function slicePositions(idx: number): number[] {
  const p = [0, 0, 0, 0];
  let x = idx;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (n + 1 <= 11 && BINOM[n + 1][k] <= x) n++;
    p[k - 1] = n;
    x -= BINOM[n][k];
  }
  return p;
}
function cornerPermOf(cp: ArrayLike<number>): number {
  return permEncode(cp, 8);
}
function edgePerm8Of(ep: ArrayLike<number>): number {
  return permEncode(ep, 8);
}
function slicePermOf(ep: ArrayLike<number>): number {
  let c = 0;
  for (let i = 0; i < 4; i++) {
    let s = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) s++;
    c += s * FACT[3 - i];
  }
  return c;
}

// ------------------------------------------------------------ move tables ----
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const cornerMove = new Uint16Array(40320 * 18);
const edge8Move = new Uint16Array(40320 * 10); // phase-2 moves only
const slicePermMove = new Uint8Array(24 * 10); // phase-2 moves only

function buildMoveTables(): void {
  const co = new Int8Array(8);
  const nco = new Int8Array(8);
  for (let t = 0; t < 2187; t++) {
    let x = t;
    let s = 0;
    for (let i = 0; i < 7; i++) {
      co[i] = x % 3;
      s += co[i];
      x = (x / 3) | 0;
    }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CP[m];
      const mo = MOVE_CO[m];
      for (let to = 0; to < 8; to++) nco[to] = (co[mc[to]] + mo[to]) % 3;
      let nt = 0;
      for (let i = 6; i >= 0; i--) nt = nt * 3 + nco[i];
      twistMove[t * 18 + m] = nt;
    }
  }
  const eo = new Int8Array(12);
  const neo = new Int8Array(12);
  for (let f = 0; f < 2048; f++) {
    let x = f;
    let s = 0;
    for (let i = 0; i < 11; i++) {
      eo[i] = x % 2;
      s += eo[i];
      x = (x / 2) | 0;
    }
    eo[11] = s % 2;
    for (let m = 0; m < 18; m++) {
      const me = MOVE_EP[m];
      const mo = MOVE_EO[m];
      for (let to = 0; to < 12; to++) neo[to] = (eo[me[to]] + mo[to]) % 2;
      let nf = 0;
      for (let i = 10; i >= 0; i--) nf = nf * 2 + neo[i];
      flipMove[f * 18 + m] = nf;
    }
  }
  const ep = new Int8Array(12);
  const nep = new Int8Array(12);
  for (let s = 0; s < 495; s++) {
    const p = slicePositions(s);
    let v = 0;
    for (let slot = 0; slot < 12; slot++) {
      if (v < 4 && p[v] === slot) {
        ep[slot] = 8 + v;
        v++;
      } else {
        ep[slot] = -1; // filled below
      }
    }
    let w = 0;
    for (let slot = 0; slot < 12; slot++) {
      if (ep[slot] === -1) ep[slot] = w++;
    }
    for (let m = 0; m < 18; m++) {
      const me = MOVE_EP[m];
      for (let to = 0; to < 12; to++) nep[to] = ep[me[to]];
      sliceMove[s * 18 + m] = sliceOf(nep);
    }
  }
  const cp = new Int8Array(8);
  const ncp = new Int8Array(8);
  for (let c = 0; c < 40320; c++) {
    permDecode(c, 8, cp);
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CP[m];
      for (let to = 0; to < 8; to++) ncp[to] = cp[mc[to]];
      cornerMove[c * 18 + m] = permEncode(ncp, 8);
    }
  }
  const e8 = new Int8Array(8);
  const ne8 = new Int8Array(8);
  const sp = new Int8Array(4);
  const nsp = new Int8Array(4);
  for (let c = 0; c < 40320; c++) {
    permDecode(c, 8, e8);
    for (let j = 0; j < 10; j++) {
      const m = P2[j];
      const me = MOVE_EP[m];
      for (let to = 0; to < 8; to++) ne8[to] = e8[me[to]];
      edge8Move[c * 10 + j] = permEncode(ne8, 8);
    }
  }
  for (let c = 0; c < 24; c++) {
    permDecode(c, 4, sp);
    for (let j = 0; j < 10; j++) {
      const m = P2[j];
      const me = MOVE_EP[m];
      for (let to = 0; to < 4; to++) nsp[to] = sp[me[8 + to] - 8];
      slicePermMove[c * 10 + j] = permEncode(nsp, 4);
    }
  }
}

// ------------------------------------------------------------ pruning tables ----
// BFS from the solved state; entries hold the distance (0..18). Unreached
// entries (none expected for reachable coordinates) are set to 0, which
// only ever underestimates — never over-prunes.
function bfsPrun(
  size: number,
  start: number,
  moves: number[],
  next: (cur: number, m: number) => number,
): Int8Array {
  const t = new Int8Array(size);
  t.fill(-1);
  const q = new Int32Array(size);
  let qh = 0;
  let qt = 0;
  t[start] = 0;
  q[qt++] = start;
  while (qh < qt) {
    const cur = q[qh++];
    const d = t[cur] + 1;
    for (let k = 0; k < moves.length; k++) {
      const ni = next(cur, moves[k]);
      if (t[ni] < 0) {
        t[ni] = d;
        q[qt++] = ni;
      }
    }
  }
  for (let i = 0; i < size; i++) if (t[i] < 0) t[i] = 0;
  return t;
}

let prun1a: Int8Array; // slice x twist
let prun1b: Int8Array; // slice x flip
let prun2a: Int8Array; // slicePerm x cornerPerm
let prun2b: Int8Array; // slicePerm x edgePerm

function buildPruningTables(): void {
  prun1a = bfsPrun(495 * 2187, SLICE_SOLVED * 2187, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], (cur, m) => {
    const slice = (cur / 2187) | 0;
    const twist = cur - slice * 2187;
    return sliceMove[slice * 18 + m] * 2187 + twistMove[twist * 18 + m];
  });
  prun1b = bfsPrun(495 * 2048, SLICE_SOLVED * 2048, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], (cur, m) => {
    const slice = (cur / 2048) | 0;
    const flip = cur - slice * 2048;
    return sliceMove[slice * 18 + m] * 2048 + flipMove[flip * 18 + m];
  });
  const p2moves = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]; // indices into P2
  prun2a = bfsPrun(24 * 40320, 0, p2moves, (cur, j) => {
    const sp = (cur / 40320) | 0;
    const cp = cur - sp * 40320;
    return slicePermMove[sp * 10 + j] * 40320 + cornerMove[cp * 18 + P2[j]];
  });
  prun2b = bfsPrun(24 * 40320, 0, p2moves, (cur, j) => {
    const sp = (cur / 40320) | 0;
    const ep = cur - sp * 40320;
    return slicePermMove[sp * 10 + j] * 40320 + edge8Move[ep * 10 + j];
  });
}

// ------------------------------------------------------------ facelets ----
const CORNER_FACELET: number[][] = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];
const EDGE_FACELET: number[][] = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie {
  cp: Int8Array;
  co: Int8Array;
  ep: Int8Array;
  eo: Int8Array;
}

function fromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Int8Array(8);
  const co = new Int8Array(8);
  const ep = new Int8Array(12);
  const eo = new Int8Array(12);
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[CORNER_FACELET[i][ori]];
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Replay a move list on a cubie state; true when it ends solved.
function verifySolve(s: string, moves: number[]): boolean {
  const c = fromFacelets(s);
  if (!c) return false;
  const ncp = new Int8Array(8);
  const nco = new Int8Array(8);
  const nep = new Int8Array(12);
  const neo = new Int8Array(12);
  for (const m of moves) {
    const mc = MOVE_CP[m];
    const mo = MOVE_CO[m];
    const me = MOVE_EP[m];
    const mf = MOVE_EO[m];
    for (let to = 0; to < 8; to++) {
      ncp[to] = c.cp[mc[to]];
      nco[to] = (c.co[mc[to]] + mo[to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      nep[to] = c.ep[me[to]];
      neo[to] = (c.eo[me[to]] + mf[to]) % 2;
    }
    c.cp.set(ncp);
    c.co.set(nco);
    c.ep.set(nep);
    c.eo.set(neo);
  }
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ------------------------------------------------------------ search ----
// Fixed work budgets (node counts), never the clock.
const NODE_LIMIT = 7500000; // per cube, phase 1 + phase 2 together
const P2_CALL_LIMIT = 200000; // nodes spent on one phase-2 call
const FIRST_CAP = 24; // first solution must be shorter than this
const RETRY_CAP = 30;
const RETRY_LIMIT = 3000000;

let nodes = 0;
let nodeLimit = NODE_LIMIT;
let stop = false;
let p2nodes = 0;
let p2abort = false;
let bestLen = FIRST_CAP;
const bestMoves: number[] = new Array<number>(48).fill(0);

const cpA = new Int8Array(8);
const epA = new Int8Array(12);
let tw = 0;
let fl = 0;
let sl = 0;
const stack1 = new Int8Array(24);
const stack2 = new Int8Array(24);
let curD1 = 0;
let p2cp = 0;
let p2ep = 0;
let p2sp = 0;

const saveCp = new Int8Array(24 * 8);
const saveEp = new Int8Array(24 * 12);
const tmpCp2 = new Int8Array(8);
const tmpEp2 = new Int8Array(12);

function applyMove1(m: number): void {
  tw = twistMove[tw * 18 + m];
  fl = flipMove[fl * 18 + m];
  sl = sliceMove[sl * 18 + m];
  const mc = MOVE_CP[m];
  const me = MOVE_EP[m];
  for (let to = 0; to < 8; to++) tmpCp2[to] = cpA[mc[to]];
  cpA.set(tmpCp2);
  for (let to = 0; to < 12; to++) tmpEp2[to] = epA[me[to]];
  epA.set(tmpEp2);
}

function dfs2(depthLeft: number, lastFace: number, used2: number): boolean {
  if (stop) return false;
  nodes++;
  p2nodes++;
  if (nodes >= nodeLimit || p2nodes >= P2_CALL_LIMIT) {
    if (p2nodes >= P2_CALL_LIMIT) p2abort = true;
    if (nodes >= nodeLimit) stop = true;
    return false;
  }
  const pa = prun2a[p2sp * 40320 + p2cp];
  const pb = prun2b[p2sp * 40320 + p2ep];
  const h = pa > pb ? pa : pb;
  if (h > depthLeft) return false;
  if (depthLeft === 0) {
    if (p2cp === 0 && p2ep === 0 && p2sp === 0) {
      const total = curD1 + used2;
      if (total < bestLen) {
        bestLen = total;
        for (let i = 0; i < curD1; i++) bestMoves[i] = stack1[i];
        for (let i = 0; i < used2; i++) bestMoves[curD1 + i] = stack2[i];
      }
      return true;
    }
    return false;
  }
  for (let j = 0; j < 10; j++) {
    const m = P2[j];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
    const ocp = p2cp;
    const oep = p2ep;
    const osp = p2sp;
    p2cp = cornerMove[p2cp * 18 + m];
    p2ep = edge8Move[p2ep * 10 + j];
    p2sp = slicePermMove[p2sp * 10 + j];
    stack2[used2] = m;
    if (dfs2(depthLeft - 1, face, used2 + 1)) return true;
    p2cp = ocp;
    p2ep = oep;
    p2sp = osp;
    if (stop || p2abort) return false;
  }
  return false;
}

function phase2(d1: number, lastFace: number): void {
  const maxD = bestLen - d1 - 1;
  if (maxD < 0) return;
  const cp0 = cornerPermOf(cpA);
  const ep0 = edgePerm8Of(epA);
  const sp0 = slicePermOf(epA);
  const la = prun2a[sp0 * 40320 + cp0];
  const lb2 = prun2b[sp0 * 40320 + ep0];
  const lb = la > lb2 ? la : lb2;
  for (let d = lb; d <= maxD; d++) {
    p2cp = cp0;
    p2ep = ep0;
    p2sp = sp0;
    p2nodes = 0;
    p2abort = false;
    if (dfs2(d, lastFace, 0)) return;
    if (stop) return;
  }
}

function dfs1(depthLeft: number, lastFace: number, depthUsed: number): void {
  if (stop) return;
  nodes++;
  if (nodes >= nodeLimit) {
    stop = true;
    return;
  }
  const h1 = prun1a[sl * 2187 + tw];
  const h2 = prun1b[sl * 2048 + fl];
  const h = h1 > h2 ? h1 : h2;
  if (h > depthLeft) return;
  if (depthLeft === 0) {
    if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) phase2(depthUsed, lastFace);
    return;
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
    saveCp.set(cpA, depthUsed * 8);
    saveEp.set(epA, depthUsed * 12);
    const otw = tw;
    const ofl = fl;
    const osl = sl;
    applyMove1(m);
    stack1[depthUsed] = m;
    dfs1(depthLeft - 1, face, depthUsed + 1);
    cpA.set(saveCp.subarray(depthUsed * 8, depthUsed * 8 + 8));
    epA.set(saveEp.subarray(depthUsed * 12, depthUsed * 12 + 12));
    tw = otw;
    fl = ofl;
    sl = osl;
    if (stop) return;
  }
}

function searchOnce(cap: number, limit: number): void {
  bestLen = cap;
  nodes = 0;
  nodeLimit = limit;
  stop = false;
  const lb1 = Math.max(prun1a[sl * 2187 + tw], prun1b[sl * 2048 + fl]);
  for (let d1 = lb1; d1 <= 12; d1++) {
    if (stop) break;
    if (d1 >= bestLen) break;
    curD1 = d1;
    dfs1(d1, -1, 0);
  }
}

function solveCube(facelets: string): number[] | null {
  const cube = fromFacelets(facelets);
  if (!cube) return null;
  cpA.set(cube.cp);
  epA.set(cube.ep);
  tw = twistOf(cube.co);
  fl = flipOf(cube.eo);
  sl = sliceOf(cube.ep);
  // Search with the normal cap and budget; retry once, wider, if nothing
  // was found at all (still fully deterministic: fixed budgets only).
  searchOnce(FIRST_CAP, NODE_LIMIT);
  if (bestLen >= FIRST_CAP) searchOnce(RETRY_CAP, RETRY_LIMIT);
  if (bestLen >= RETRY_CAP) return null;
  return bestMoves.slice(0, bestLen);
}

// The sandbox mounts the set at /input and takes answers at /output; the
// process driver (local grading) stands those mounts in with the
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR variables, the same on both
// executions, so reading them adds no variation. Fall back to the mounts.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ------------------------------------------------------------ main ----
function main(): void {
  buildMoveTables();
  buildPruningTables();
  for (let k = 1; k <= 10; k++) {
    const id = 'i' + String(k).padStart(3, '0');
    const text = fs.readFileSync(path.join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const moves = solveCube(text);
    const outDir = path.join(OUTPUT_DIR, id);
    fs.mkdirSync(outDir, { recursive: true });
    let out = '';
    if (moves && verifySolve(text, moves)) {
      out = moves.map((m) => MOVE_NAMES[m]).join(' ');
    }
    fs.writeFileSync(path.join(outDir, 'solution.txt'), out, 'utf8');
  }
}

main();
