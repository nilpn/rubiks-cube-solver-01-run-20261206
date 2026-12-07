// A 3x3x3 cube in cubie form, after the state of the art as used by Kociemba's two-phase solvers and the kit's cube model
// (program/generator/subject/cube.mjs: the facelet order, the 18 face turns, the checker's replay). Corners are numbered
// URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR; a cubie array holds,
// for each position, the cubie there and its orientation (corners 0..2, edges 0..1). The moves use the kit's numbering:
// face (U, R, F, D, L, B) x 3 + power (0 a quarter turn, 1 a half, 2 a counter-quarter).

// Where each corner's colours sit among the digits U=0 R=1 F=2 D=3 L=4 B=5, in the order the kit's CORNER_FACELET lists
// them, and every corner in solved order: the digit positions of CORNER_COLOR's names.
const CORNER_COLOR = [[0, 1, 2], [0, 2, 4], [0, 4, 5], [0, 5, 1], [3, 2, 1], [3, 4, 2], [3, 5, 4], [3, 1, 5]].map((c) => c.map((d) => 'URFDLB'[d]));
const EDGE_COLOR = [[0, 1], [0, 2], [0, 4], [0, 5], [3, 1], [3, 2], [3, 4], [3, 5], [2, 1], [2, 4], [5, 4], [5, 1]].map((e) => e.map((d) => 'URFDLB'[d]));
// The kit's facelet digits each corner and edge occupies, in order (program/generator/subject/cube.mjs: CORNER_FACELET,
// EDGE_FACELET, with the kit's D digit 3 and U 0): the sticker order is the colour order above.
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
// The eighteen turns as cubie permutations (kit's BASIC): cp[to] is the position each target corner comes from, co[to] the
// twist it gains; ep, eo for the edges.
const BASIC = [
  [[3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]],
  [[0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]],
];

export const FACES = 'URFDLB';

/** A cube in cubie form: cp/co (8 corners), ep/eo (12 edges), each an Array; solved as the identity. */
export class Cube {
  #cp = [0, 1, 2, 3, 4, 5, 6, 7];
  #co = [0, 0, 0, 0, 0, 0, 0, 0];
  #ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  #eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  get cp() { return this.#cp; }
  set cp(v) { this.#cp = v; }
  get co() { return this.#co; }
  set co(v) { this.#co = v; }
  get ep() { return this.#ep; }
  set ep(v) { this.#ep = v; }
  get eo() { return this.#eo; }
  set eo(v) { this.#eo = v; }

  clone() {
    const c = new Cube();
    return c.copy(this);
  }

  copy(o) {
    for (let i = 0; i < 8; i++) { this.cp[i] = o.cp[i]; this.co[i] = o.co[i]; }
    for (let i = 0; i < 12; i++) { this.ep[i] = o.ep[i]; this.eo[i] = o.eo[i]; }
    return this;
  }

  multiply(m) {
    const cp = this.cp.slice(), co = this.co.slice();
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp; this.co = co;
    const ep = this.ep.slice(), eo = this.eo.slice();
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) & 1;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }

  /** The kit's BASIC turns as cubie moves ({cp, co, ep, eo}), so multiply() takes either. */
  turn(m) {
    const [cp, co, ep, eo] = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.multiply({ cp, co, ep, eo });
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  /** The facelet string (the kit's header), whose D digit is 3 and U 0, as the kit writes it. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
}

/** The cube a facelet string names, or null when it names none (the kit's fromFacelets, cubie by cubie). */
export function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = new Cube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const ud = s[CORNER_FACELET[i][ori]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === ud && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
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
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (c.toFacelets() !== s) return null;
  return c;
}

/** The name of move number m: U, U2, U', R, ... */
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** A move string as move numbers, or null when a token is no move. */
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}
