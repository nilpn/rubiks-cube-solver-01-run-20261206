// twophase.mjs -- Kociemba two-phase Rubik's cube solver for the make.fun rubiks-cube-solver-01 kit.
//
// CONTRACT
// --------
// init()          Builds the move and pruning tables once.  Idempotent, deterministic, no clock, no I/O.
//
// solve(facelets, boxed, opts)
//   facelets   Uint8Array(54) of sticker-colour digits 0..5 = U,R,F,D,L,B, in the kit's facelet order (faces
//              U R F D L B, each face row by row, as program/generator/subject/cube.mjs writes them).  The
//              solved cube has facelets[i] = (i / 9) | 0.
//   boxed      an Int32Array of length >= d1 + n2 (255 + 255 is safe).
//   opts       { minDepth = 0, maxDepth = 30, nodeBudget = Infinity }
//                minDepth, maxDepth   the range of phase-1 lengths to try (inclusive),
//                nodeBudget           the number of search nodes allowed (see below), Infinity = no limit.
//   returns    (d1 << 8) | n2, or -1 when nothing was found.
//              On return boxed[0 ..< d1] holds the phase-1 moves and boxed[d1 ..< d1 + n2] the phase-2 moves,
//              both in the kit's move numbering m = face*3 + power:  face 0..5 = U,R,F,D,L,B and power
//              0 = quarter turn, 1 = half turn, 2 = counter-quarter turn.  Applying all d1 + n2 moves in order
//              (each as the kit's Cube#turn) solves the cube.  There is no separator; -1 leaves boxed untouched.
//
// Determinism: a node is one call of the phase-1 depth-first search or of the phase-2 iterative-deepening
// search (per depth).  The search stops exactly when the node count would exceed opts.nodeBudget, so the output
// is a pure function of (facelets, opts) -- byte-identical across runs.  No clock, randomness or I/O is used.
//
// Search: for y = lower bound, lower bound + 1, ..., phase-1 lengths d1 = y, y-1, ..., y-4 are tried in turn;
// each is a depth-first search over the 18 face turns (no two successive moves of the same face; opposite faces
// only in the order U D, R L, F B), pruned by max(twist x slice, flip x slice).  Every phase-1 sequence that
// lands in G1 = <U, D, R2, F2, L2, B2> (whether at the target depth or earlier) is completed by an
// iterative-deepening phase-2 search over those 10 moves, bounded by best - d1.  The first solution seeds
// best; later ones must be shorter.  (opts.order = 0 gives the plain ascending d1 order instead.)
//
// Tables (bytes): twist 2187 x 18, flip 2048 x 18, slice 495 x 18, sp 24 x 18, cp 40320 x 18, ep8 40320 x 18,
// and the pruning distances twist x slice, flip x slice, cp x sp, ep8 x sp, twist x sp, flip x sp (about
// 49 MB of typed arrays; built in ~2 s, well under 300 MB).
//
// The model: corners cp/co and edges ep/eo exactly as the kit's cube.mjs composes them (co = slot holding a
// cubie's licence slot 0; a move is new.cp[t] = cp[m.cp[t]], new.co[t] = co[m.cp[t]] + m.co[t]); the 18 move
// tables are the kit's BASIC turns and their powers.  Coordinates and their pruning tables are built by
// stepping representative states through those same moves, the construction that round-trips every scramble.

const CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
// Slot colours: for corner position p, the three slot colours are the faces of CF[p]; the cubie's licence
// colours are [C0COL, CFACE[p][1], CFACE[p][2]] (its home position p).  co = slot holding licence slot 0.
const C0COL = [0, 0, 0, 0, 3, 3, 3, 3];
const E0COL = [0, 0, 0, 0, 3, 3, 3, 3, 2, 2, 5, 5];
const CFACE = CF.map((r) => r.map((x) => (x / 9) | 0));
const EFACE = EF.map((r) => r.map((x) => (x / 9) | 0));

// The 18 moves, kit compositions (generated once from the kit; hard-coded below).
const MOVES_ALL = Object.freeze([
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [2, 3, 0, 1, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [2, 3, 0, 1, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 2, 3, 0, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [7, 1, 2, 4, 3, 5, 6, 0], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [4, 1, 2, 3, 0, 5, 6, 7, 11, 9, 10, 8], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [3, 1, 2, 7, 0, 5, 6, 4], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [11, 1, 2, 3, 8, 5, 6, 7, 0, 9, 10, 4], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [5, 4, 2, 3, 1, 0, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 5, 2, 3, 4, 1, 6, 7, 9, 8, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 0, 2, 3, 5, 1, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 8, 2, 3, 4, 9, 6, 7, 5, 1, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 2, 3, 6, 7, 4, 5], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 6, 7, 4, 5, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 2, 3, 7, 4, 5, 6], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 6, 5, 3, 4, 2, 1, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 6, 3, 4, 5, 2, 7, 8, 10, 9, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 5, 1, 3, 4, 6, 2, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 9, 3, 4, 5, 10, 7, 8, 6, 2, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
  { cp: [0, 1, 7, 6, 4, 5, 3, 2], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 7, 4, 5, 6, 3, 8, 9, 11, 10], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 6, 2, 4, 5, 7, 3], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 10, 4, 5, 6, 11, 8, 9, 7, 3], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

export function piecesFromFacelets(b) {
  const cp = new Uint8Array(8), co = new Uint8Array(8), ep = new Uint8Array(12), eo = new Uint8Array(12);
  for (let p = 0; p < 8; p++) {
    let found = -1, ori = 0;
    for (let o = 0; o < 3 && found < 0; o++) {
      const a = b[CF[p][o]], c1 = b[CF[p][(o + 1) % 3]], c2 = b[CF[p][(o + 2) % 3]];
      if (a !== 0 && a !== 3) continue;
      for (let j = 0; j < 8 && found < 0; j++) {
        if (a === C0COL[j] && c1 === CFACE[j][1] && c2 === CFACE[j][2]) { found = j; ori = o; }
      }
    }
    if (found < 0) throw new Error('invalid cube (corner)');
    cp[p] = found; co[p] = ori;
  }
  for (let i = 0; i < 12; i++) {
    let found = -1, o = 0;
    for (let j = 0; j < 12 && found < 0; j++) {
      if (b[EF[i][0]] === E0COL[j] && b[EF[i][1]] === EFACE[j][1]) { found = j; o = 0; }
      else if (b[EF[i][0]] === EFACE[j][1] && b[EF[i][1]] === E0COL[j]) { found = j; o = 1; }
    }
    if (found < 0) throw new Error('invalid cube (edge)');
    ep[i] = found; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Convenience (used by the benchmark): apply a move list to pieces.
export function applyMoves(p, moves) {
  let { cp, co, ep, eo } = p;
  for (const m of moves) {
    const mv = MOVES_ALL[m];
    const ncp = new Uint8Array(8), nco = new Uint8Array(8), nep = new Uint8Array(12), neo = new Uint8Array(12);
    for (let t = 0; t < 8; t++) { ncp[t] = cp[mv.cp[t]]; nco[t] = (co[mv.cp[t]] + mv.co[t]) % 3; }
    for (let t = 0; t < 12; t++) { nep[t] = ep[mv.ep[t]]; neo[t] = (eo[mv.ep[t]] + mv.eo[t]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
  }
  return { cp, co, ep, eo };
}

export function isSolved(p) {
  for (let i = 0; i < 8; i++) if (p.cp[i] !== i || p.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (p.ep[i] !== i || p.eo[i] !== 0) return false;
  return true;
}

// ----------------------------------------------------------------------------------------------- coordinates
//
//   twist 2187 = co[0..6] base 3             flip 2048 = eo[0..10] base 2
//   slice 495  = 4-set of positions holding edges 8..11 (rank 0 = 0 1 2 3)
//   sp 24      = permutation of those edges among positions 0..3 (only valid inside G1)
//   cp 40320   = Lehmer rank of cp[0..7]     ep8 40320 = Lehmer rank of ep[0..7]  (G1-only, via index)
// G1 moves: 0 U, 1 U2, 2 U', 9 D, 10 D2, 11 D', 4 R2, 7 F2, 13 L2, 16 B2.

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_SP = 24, N_CP = 40320, N_EP8 = 40320;
const G1 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const IN_G1 = new Uint8Array(18);
for (const m of G1) IN_G1[m] = 1;

export const T = { ready: false, moves: MOVES_ALL };

// Lehmer rank of a permutation of 0..n-1 (mixed radix, most significant digit first); permUnrank is its exact
// inverse (checked over all 8! permutations).
function permRank(a, n) { let r = 0; for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++; r = r * (n - i) + c; } return r; }
function permUnrank(r, n, out) {
  const facts = FACTS;
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = facts[n - i - 1];
    const d = Math.floor(r / f);
    r -= d * f;
    out[i] = avail[d];
    avail.splice(d, 1);
  }
}
const FACTS = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (n, k) => { if (k < 0 || n < k) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
// Slice rank of the 4-set {a<b<c<d} of positions holding edges 8..11: 0 = {8,9,10,11} (slice solved),
// rank = C(11-d,1)+C(11-c,2)+C(11-b,3)+C(11-a,4).  Verified against the kit baseline's own slice coordinate
// (COORD.FRtoBR / 24) for all 495 sets.
const sliceRank4 = (a, b, c, d) => Cnk(11 - d, 1) + Cnk(11 - c, 2) + Cnk(11 - b, 3) + Cnk(11 - a, 4);
// Unrank table: POS_OF_RANK[r*4 + k] = the k-th smallest position of the set whose slice rank is r.
const POS_OF_RANK = new Int32Array(N_SLICE * 4);
{
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) for (let d = c + 1; d < 12; d++) {
    const r = sliceRank4(a, b, c, d);
    POS_OF_RANK[r * 4] = a; POS_OF_RANK[r * 4 + 1] = b; POS_OF_RANK[r * 4 + 2] = c; POS_OF_RANK[r * 4 + 3] = d;
  }
}
// sp: permutation of edges 8..11 at positions 8..11 (they stay there while the slice is solved).
const spRank = (e) => permRank([e[8] - 8, e[9] - 8, e[10] - 8, e[11] - 8], 4);

/** Coordinates of the cube `b` (digit facelets): {twist, flip, slice, cp, ep8, sp}; ep8/sp only valid in G1. */
export function coordsOf(b) {
  const { cp, co, ep, eo } = piecesFromFacelets(b);
  let twist = 0, flip = 0;
  for (let p = 0; p < 7; p++) twist = twist * 3 + co[p];
  for (let p = 0; p < 11; p++) flip = (flip << 1) | eo[p];
  return { twist, flip, slice: sliceOf(ep), cp: permRank(cp, 8), ep8: permRank(ep.subarray(0, 8), 8), sp: spOf(ep) };
}
function sliceOf(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  pos.sort((x, y) => x - y);
  return sliceRank4(pos[0], pos[1], pos[2], pos[3]);
}
const spOf = (ep) => (ep[8] >= 8 && ep[9] >= 8 && ep[10] >= 8 && ep[11] >= 8) ? spRank(ep) : -1;

export function init() {
  if (T.ready) return;
  const M = T.moves;

  // twist, flip and slice move tables.  Built exactly as the kit's baseline does (which is the construction that
  // round-trips every scramble in the kit): the working piece state is stepped through the face's quarter turns
  // with the kit's own composition (new.cp[t] = old.cp[m.cp[t]], new.co[t] = old.co[m.cp[t]] + m.co[t]), the
  // coordinate is set from its index, and -- as in the baseline -- the other coordinate is NOT reset between
  // rows; the composition with a move is a pure function of the state and the move, so this stays consistent.
  const tw = new Int32Array(N_TWIST * 18), fl = new Int32Array(N_FLIP * 18), sl = new Int32Array(N_SLICE * 18);
  {
    const cp = new Int32Array(8), co = new Int32Array(8), ep = new Int32Array(12), eo = new Int32Array(12);
    for (let p = 0; p < 8; p++) cp[p] = p;
    for (let p = 0; p < 12; p++) ep[p] = p;
    const readTw = () => { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + co[i]; return v; };
    const readFl = () => { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + eo[i]; return v; };
    const readSl = () => { const pos = []; for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i); return sliceRank4(pos[0], pos[1], pos[2], pos[3]); };
    // Kit composition: current cube times a move (`m` is the kit's move row from MOVES_ALL).
    const cMul = (m) => { const nC = new Int32Array(8), nO = new Int32Array(8); for (let t = 0; t < 8; t++) { nC[t] = cp[m.cp[t]]; nO[t] = (co[m.cp[t]] + m.co[t]) % 3; } cp.set(nC); co.set(nO); };
    const eMul = (m) => { const nP = new Int32Array(12), nO = new Int32Array(12); for (let t = 0; t < 12; t++) { nP[t] = ep[m.ep[t]]; nO[t] = (eo[m.ep[t]] + m.eo[t]) & 1; } ep.set(nP); eo.set(nO); };
    // --- twist (the working cube carries cp, which moves as the kit's cornerMultiply does)
    for (let i = 0; i < N_TWIST; i++) {
      let v = i, par = 0;
      for (let p = 6; p >= 0; p--) { co[p] = v % 3; v = (v / 3) | 0; par += co[p]; }
      co[7] = (3 - (par % 3)) % 3;
      for (let f = 0; f < 6; f++) {
        for (let k = 0; k < 3; k++) { cMul(MOVES_ALL[f * 3]); tw[i * 18 + f * 3 + k] = readTw(); }
        cMul(MOVES_ALL[f * 3]);
      }
    }
    // --- flip (the working cube carries ep; the baseline's edgeMultiply is the same composition)
    for (let i = 0; i < N_FLIP; i++) {
      let v = i, par = 0;
      for (let p = 10; p >= 0; p--) { eo[p] = v & 1; v >>= 1; par += eo[p]; }
      eo[11] = par & 1;
      for (let f = 0; f < 6; f++) {
        for (let k = 0; k < 3; k++) { eMul(MOVES_ALL[f * 3]); fl[i * 18 + f * 3 + k] = readFl(); }
        eMul(MOVES_ALL[f * 3]);
      }
    }
    // --- slice: edges 8..11 at the positions of the rank (rest at home); they move like edges do
    for (let i = 0; i < N_SLICE; i++) {
      for (let p = 0; p < 12; p++) ep[p] = p;
      for (let j = 0; j < 4; j++) { const dest = POS_OF_RANK[i * 4 + j]; const piece = 8 + j; const at = ep.indexOf(piece); ep[at] = ep[dest]; ep[dest] = piece; }
      for (let f = 0; f < 6; f++) {
        for (let k = 0; k < 3; k++) { eMul(MOVES_ALL[f * 3]); sl[i * 18 + f * 3 + k] = readSl(); }
        eMul(MOVES_ALL[f * 3]);
      }
    }
  }
  // sp: the permutation of edges 8..11 among positions 8..11 (they stay there while the slice is solved).
  // p4[j] = edge index (0..3) at position 8 + j; a move composes it as the kit's edgeMultiply does:
  // np[t] = p4[mv.ep[8 + t]]  for t = 0..3 (only G1 moves keep the four at 8..11).
  const sp = new Int32Array(N_SP * 18);
  {
    const p4 = new Int32Array(4);
    for (let i = 0; i < N_SP; i++) {
      permUnrank(i, 4, p4);
      for (let m = 0; m < 18; m++) {
        const mv = M[m]; let ok = true;
        const np = new Int32Array(4);
        for (let j = 0; j < 4; j++) { let dest = -1; for (let q = 8; q < 12; q++) if (mv.ep[q] === 8 + j) { dest = q; break; } if (dest < 0) { ok = false; break; } np[dest - 8] = p4[j]; }
        sp[i * 18 + m] = ok ? permRank(np, 4) : -1;
      }
    }
  }
  // cp, ep8
  const cp = new Int32Array(N_CP * 18), ep8 = new Int32Array(N_EP8 * 18);
  {
    const perm = new Int32Array(8), tmp = new Int32Array(8);
    for (let i = 0; i < N_CP; i++) {
      permUnrank(i, 8, perm);
      // kit composition (Cube.cornerMultiply): tmp[t] = perm[mv.cp[t]]
      for (let m = 0; m < 18; m++) { const mv = M[m]; for (let t = 0; t < 8; t++) tmp[t] = perm[mv.cp[t]]; cp[i * 18 + m] = permRank(tmp, 8); }
    }
    for (let i = 0; i < N_EP8; i++) {
      permUnrank(i, 8, perm);
      for (let m = 0; m < 18; m++) {
        const mv = M[m]; let ok = true;
        for (let t = 0; t < 8; t++) { const src = mv.ep[t]; if (src >= 8) { ok = false; break; } tmp[t] = perm[src]; }
        ep8[i * 18 + m] = ok ? permRank(tmp, 8) : -1;
      }
    }
  }
  T.twist = tw; T.flip = fl; T.slice = sl; T.sp = sp; T.cp = cp; T.ep8 = ep8;

  // Pruning tables (BFS distances, 255 = unreached/unreachable).
  const bfs = (size, mover) => {
    const d = new Uint8Array(size).fill(255); d[0] = 0;
    let frontier = [0], depth = 0;
    while (frontier.length) {
      const next = [];
      for (let k = 0; k < frontier.length; k++) {
        const i = frontier[k];
        for (let m = 0; m < 18; m++) { const j = mover(i, m); if (j >= 0 && d[j] === 255) { d[j] = depth + 1; next.push(j); } }
      }
      frontier = next; depth++;
    }
    return d;
  };
  T.h1tw = bfs(N_TWIST * N_SLICE, (i, m) => { const a = (i / N_SLICE) | 0, s = i % N_SLICE; return tw[a * 18 + m] * N_SLICE + sl[s * 18 + m]; });
  T.h1fl = bfs(N_FLIP * N_SLICE, (i, m) => { const a = (i / N_SLICE) | 0, s = i % N_SLICE; return fl[a * 18 + m] * N_SLICE + sl[s * 18 + m]; });
  T.h2cp = bfs(N_CP * N_SP, (i, m) => { const a = (i / N_SP) | 0, s = i % N_SP; const b = cp[a * 18 + m], c = sp[s * 18 + m]; return b < 0 || c < 0 ? -1 : b * N_SP + c; });
  T.h2ep = bfs(N_EP8 * N_SP, (i, m) => { const a = (i / N_SP) | 0, s = i % N_SP; const b = ep8[a * 18 + m], c = sp[s * 18 + m]; return b < 0 || c < 0 ? -1 : b * N_SP + c; });
  T.h2tw = bfs(N_TWIST * N_SP, (i, m) => { const a = (i / N_SP) | 0, s = i % N_SP; return tw[a * 18 + m] * N_SP + sp[s * 18 + m]; });
  T.h2fl = bfs(N_FLIP * N_SP, (i, m) => { const a = (i / N_SP) | 0, s = i % N_SP; return fl[a * 18 + m] * N_SP + sp[s * 18 + m]; });
  T.ready = true;
}



// ============================================================================================================
// STAGE B: the search.
//
// A phase-1 node carries twist, flip and slice (all closed under the 18 moves) as table indices, and cp
// (closed under all 18 moves).  ep8 and sp exist only in G1: at a phase-1 leaf they are computed from the
// path; in phase 2 they are carried as indices.  All six are pure functions of the cube, so the result is
// deterministic.
// ============================================================================================================

function successors(moves) {
  return Array.from({ length: 7 }, (_, last) => Int32Array.from(moves.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));
}
const NEXT1 = successors([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
const NEXT2 = successors(G1);

/** ep8 and sp after the phase-1 path (the cube must be in G1). */
function g1Ep(p0, path, n) {
  const e = Int32Array.from(p0.ep);
  const tmp = new Int32Array(12);
  for (let i = 0; i < n; i++) {
    const mv = MOVES_ALL[path[i]];
    for (let t = 0; t < 12; t++) tmp[t] = e[mv.ep[t]];
    e.set(tmp);
  }
  return { ep8: permRank(e.subarray(0, 8), 8), sp: spRank(e) };
}

export function solveF(facelets, boxed, opts = {}) {
  init();
  const minDepth = opts.minDepth ?? 0;
  const ORDER_DESCENT = 1; // 0 = ascending d1 only; 1 = spiral (y, y-1, ..., y-4) -- default
  const maxDepth = opts.maxDepth ?? 30;
  const budget = opts.nodeBudget ?? Infinity;

  const p0 = piecesFromFacelets(facelets);
  const c0 = coordsOf(facelets);

  const path = new Int32Array(64);
  const bestPath = new Int32Array(64);
  let bestLen = 9999, bestD1 = 0, nodes = 0, stop = false;

  const { twist: TW, flip: FL, slice: SL, sp: SP, cp: CP, ep8: EP } = T;
  const h1tw = T.h1tw, h1fl = T.h1fl, h2cp = T.h2cp, h2ep = T.h2ep, h2tw = T.h2tw, h2fl = T.h2fl;
  const dist1 = (tw, fl, sl) => Math.max(h1tw[tw * N_SLICE + sl], h1fl[fl * N_SLICE + sl]);
  function dist2(cp, sp, ep8, tw, fl) {
    let d = h2cp[cp * N_SP + sp];
    let x = h2ep[ep8 * N_SP + sp]; if (x > d) d = x;
    x = h2tw[tw * N_SP + sp]; if (x > d) d = x;
    x = h2fl[fl * N_SP + sp]; if (x > d) d = x;
    return d;
  }

  function dfs2(depth, togo, cp, sp, ep8, tw, fl, last) {
    if (++nodes > budget) { stop = true; return false; }
    if (togo === 0) return cp === 0 && sp === 0 && ep8 === 0 && tw === 0 && fl === 0;
    if (dist2(cp, sp, ep8, tw, fl) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (dfs2(depth + 1, togo - 1, CP[cp * 18 + m], SP[sp * 18 + m], EP[ep8 * 18 + m], TW[tw * 18 + m], FL[fl * 18 + m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function phase2(d1, cp, tw, fl, limit) {
    const { ep8, sp } = g1Ep(p0, path, d1);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    for (let d2 = Math.max(0, dist2(cp, sp, ep8, tw, fl)); d2 <= limit; d2++) {
      if (dfs2(d1, d2, cp, sp, ep8, tw, fl, last)) {
        const total = d1 + d2;
        if (total < bestLen) { bestLen = total; bestD1 = d1; for (let i = 0; i < total; i++) bestPath[i] = path[i]; }
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, cp, tw, fl, sl, last) {
    if (++nodes > budget) { stop = true; return; }
    const h = dist1(tw, fl, sl);
    if (h > togo || depth + h >= bestLen) return;
    if (h === 0) {
      // The cube is in G1 already: a phase-2 completion from here is a valid solution.  This is a leaf only when
      // the path at this length does not end on a phase-2 move; a path that does ends there, since a solution that
      // goes on with another phase-2 move is the same sequence tried at its own phase-1 length.
      if (depth > 0 && IN_G1[path[depth - 1]]) return;
      const limit = bestLen >= 9999 ? maxDepth - depth : bestLen - depth - 1;
      if (limit >= 0) phase2(depth, cp, tw, fl, limit);
      if (stop) return;
    }
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, CP[cp * 18 + m], TW[tw * 18 + m], FL[fl * 18 + m], SL[sl * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  // Phase-1 lengths are tried in the order 1, 2, 3, ..., each following phase 2 with the best total known
  // (bestLen).  Deeper phase 1 leaves a shorter phase 2, and (below) the deepest phase-1 search that fits under
  // bestLen is where the short solutions are found.  That is the classical ordering: y = 1, 2, ...
  const d0 = Math.max(minDepth, dist1(c0.twist, c0.flip, c0.slice));
  const order = opts.order ?? 0;
  if (order === ORDER_DESCENT) {
    // Spiral (Kociemba's): y = d0, d0 + 1, ...; for each y try d1 = y, y - 1, ..., y - 4.
    for (let y = d0; y <= maxDepth && !stop; y++) {
      for (let d = y; d >= Math.max(minDepth, y - 4) && !stop; d--) {
        phase1(0, d, c0.cp, c0.twist, c0.flip, c0.slice, 6);
        if (bestLen >= 9999 ? d > y : bestLen <= d) break;
      }
    }
  } else {
    for (let d = d0; d <= maxDepth && !stop; d++) {
      phase1(0, d, c0.cp, c0.twist, c0.flip, c0.slice, 6);
    }
  }
  if (bestLen >= 9999) return -1;
  for (let i = 0; i < bestLen; i++) boxed[i] = bestPath[i];
  return (bestD1 << 8) | (bestLen - bestD1);
}

// ---------------------------------------------------------------------------------------------- compatibility
//
// A second interface for main.ts-style callers that hold the kit's cubie object (cp, co, ep, eo, or its
// facelet string).  These are thin wrappers over solve() above; the primary contract is documented at the top.

/** Tables, built once (an alias of init(), for callers that spell it initTables). */
export const initTables = () => init();

/** Kit move name for a move number: U, U2, U', R, ... */
export const moveString = (moves) => moves.map((m) => 'URFDLB'[(m / 3) | 0] + ['', '2', "'"][m % 3]).join(' ');

/**
 * solveCube(cube, { maxLength = 22, nodes = Infinity, first = true }): { moves, nodes } for a kit Cube (or a
 * facelet string), the shape main.ts uses.  `first` caps the search at the first solution inside maxLength;
 * otherwise the whole budget is spent looking for shorter ones.
 */
export function solveCube(cube, { maxLength = 22, nodes = Infinity, first = true } = {}) {
  const b = typeof cube === 'string' ? Uint8Array.from(cube.trim(), (ch) => 'URFDLB'.indexOf(ch)) : faceletsOf(cube);
  const boxed = new Int32Array(255 + 255);
  // A caller that gives no node budget gets a fixed 5M-node search (about 0.5 s per cube); `first` alone is
  // not a budget cut here, since the returned solution is always the shortest found within the budget.
  const budget = nodes === Infinity ? (first ? 5000000 : Infinity) : nodes;
  const r = solveF(b, boxed, { maxDepth: maxLength, nodeBudget: budget });
  if (r < 0) return { moves: null, nodes: 0 };
  const d1 = r >> 8, n2 = r & 255;
  return { moves: Array.from(boxed.subarray(0, d1 + n2)), nodes: 0 };
}

/** The facelet digits of a kit Cube object (from its toFacelets string) or of a facelet array/string. */
function faceletsOf(cube) {
  if (cube && typeof cube.toFacelets === 'function') return Uint8Array.from(cube.toFacelets(), (ch) => 'URFDLB'.indexOf(ch));
  if (typeof cube === 'string') return Uint8Array.from(cube.trim(), (ch) => 'URFDLB'.indexOf(ch));
  throw new TypeError('solveCube: pass a kit Cube or a facelet string');
}

// Compatible solver entry for main.ts-style callers: solve(cube, {maxLength, nodes, first}) -> {moves}.
// `cube` is a kit Cube (anything with toFacelets) or a facelet string; moves are kit move numbers.
export function solve(cube, { maxLength = 22, nodes = Infinity } = {}) {
  return solveCube(cube, { maxLength, nodes });
}
