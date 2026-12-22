// CPU de las damas: minimax (negamax) con poda alfa-beta.
//
// Para ir rápido no usa los estados inmutables del motor de reglas: trabaja
// sobre un único tablero numérico que modifica al jugar y restaura al
// deshacer (make / unmake), con las casillas vecinas precalculadas.
//
// Casillas: 0 vacía, 1 peón rojo, 2 dama roja, -1 peón negro, -2 dama negra.
// Turno: 1 rojas, -1 negras. Una jugada es un entero:
//   origen + destino * 128 + (capturada + 1) * 16384   (0 = sin captura)

import { BLACK, QUIET_LIMIT, RED, SIZE, legalMoves } from './engine.js';

const N = SIZE * SIZE;
const CAPTURE = 16384;
const WIN = 100000;
const MAX_PLY = 256;
const TIMEOUT = { timeout: true };

// Vecinos por dirección: 0 y 1 hacia arriba (avance de las rojas), 2 y 3
// hacia abajo. -1 si se sale del tablero.
const STEP = new Int16Array(N * 4).fill(-1);
const JUMP = new Int16Array(N * 4).fill(-1);
const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
for (let i = 0; i < N; i++) {
  const row = Math.floor(i / SIZE);
  const col = i % SIZE;
  DIRS.forEach(([dr, dc], d) => {
    const r1 = row + dr;
    const c1 = col + dc;
    const r2 = row + 2 * dr;
    const c2 = col + 2 * dc;
    if (r1 >= 0 && r1 < SIZE && c1 >= 0 && c1 < SIZE) STEP[i * 4 + d] = r1 * SIZE + c1;
    if (r2 >= 0 && r2 < SIZE && c2 >= 0 && c2 < SIZE) JUMP[i * 4 + d] = r2 * SIZE + c2;
  });
}

// Números aleatorios fijos (Zobrist) para identificar posiciones con dos
// enteros de 32 bits que se actualizan con cada jugada.
let seed = 0x9e3779b9;
function rand32() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
}
const Z1 = new Int32Array(N * 5).map(rand32);
const Z2 = new Int32Array(N * 5).map(rand32);
const ZT1 = rand32();
const ZT2 = rand32();
const hashKey = (h1, h2) => (h1 >>> 0) * 2097152 + (h2 & 0x1fffff);

const CODES = { r: 1, R: 2, b: -1, B: -2 };

// ---------- Posición de trabajo ----------

const board = new Int8Array(N);
let turn = 1;
let chain = -1;
let quiet = 0;
let h1 = 0;
let h2 = 0;

// Datos para deshacer, por profundidad.
const uPiece = new Int8Array(MAX_PLY);
const uCaptured = new Int8Array(MAX_PLY);
const uChain = new Int16Array(MAX_PLY);
const uQuiet = new Int16Array(MAX_PLY);
const uH1 = new Int32Array(MAX_PLY);
const uH2 = new Int32Array(MAX_PLY);
const lists = Array.from({ length: MAX_PLY }, () => new Int32Array(64));

// Estado de la búsqueda en curso.
let rootReps = new Map();
let path = new Map();
let deadline = Infinity;
let nodes = 0;

function load(state) {
  h1 = 0;
  h2 = 0;
  for (let i = 0; i < N; i++) {
    const piece = CODES[state.board[i]] || 0;
    board[i] = piece;
    if (piece) {
      h1 ^= Z1[i * 5 + piece + 2];
      h2 ^= Z2[i * 5 + piece + 2];
    }
  }
  turn = state.turn === RED ? 1 : -1;
  if (turn < 0) {
    h1 ^= ZT1;
    h2 ^= ZT2;
  }
  chain = state.chain === null ? -1 : state.chain;
  quiet = state.quiet;
}

// Convierte las claves de repetición del motor de reglas a claves numéricas.
function loadReps(reps) {
  const map = new Map();
  for (const key of Object.keys(reps || {})) {
    let a = key[0] === BLACK ? ZT1 : 0;
    let b = key[0] === BLACK ? ZT2 : 0;
    for (let i = 0; i < N; i++) {
      const piece = CODES[key[i + 1]];
      if (piece) {
        a ^= Z1[i * 5 + piece + 2];
        b ^= Z2[i * 5 + piece + 2];
      }
    }
    map.set(hashKey(a, b), reps[key]);
  }
  return map;
}

// ---------- Generación de jugadas ----------

function genCaptures(from, list, n) {
  const piece = board[from];
  const first = piece === 1 ? 0 : piece === -1 ? 2 : 0;
  const last = piece === 1 ? 1 : 3;
  for (let d = first; d <= last; d++) {
    const to = JUMP[from * 4 + d];
    if (to < 0 || board[to] !== 0) continue;
    const mid = STEP[from * 4 + d];
    if (board[mid] * piece < 0) list[n++] = from + to * 128 + (mid + 1) * CAPTURE;
  }
  return n;
}

function hasCapture(from) {
  const piece = board[from];
  const first = piece === 1 ? 0 : piece === -1 ? 2 : 0;
  const last = piece === 1 ? 1 : 3;
  for (let d = first; d <= last; d++) {
    const to = JUMP[from * 4 + d];
    if (to >= 0 && board[to] === 0 && board[STEP[from * 4 + d]] * piece < 0) return true;
  }
  return false;
}

// Llena `list` con las jugadas legales y devuelve cuántas hay. Si hay
// capturas solo devuelve capturas (son obligatorias).
function generate(list) {
  if (chain >= 0) return genCaptures(chain, list, 0);
  let n = 0;
  for (let i = 0; i < N; i++) {
    if (board[i] * turn > 0) n = genCaptures(i, list, n);
  }
  if (n > 0) return n;
  for (let i = 0; i < N; i++) {
    const piece = board[i];
    if (piece * turn <= 0) continue;
    const first = piece === 1 ? 0 : piece === -1 ? 2 : 0;
    const last = piece === 1 ? 1 : 3;
    for (let d = first; d <= last; d++) {
      const to = STEP[i * 4 + d];
      if (to >= 0 && board[to] === 0) list[n++] = i + to * 128;
    }
  }
  return n;
}

// ---------- Jugar y deshacer ----------

function make(move, ply) {
  const from = move & 127;
  const to = (move >> 7) & 127;
  const mid = Math.floor(move / CAPTURE) - 1;
  const piece = board[from];

  uPiece[ply] = piece;
  uChain[ply] = chain;
  uQuiet[ply] = quiet;
  uH1[ply] = h1;
  uH2[ply] = h2;

  board[from] = 0;
  h1 ^= Z1[from * 5 + piece + 2];
  h2 ^= Z2[from * 5 + piece + 2];
  if (mid >= 0) {
    const captured = board[mid];
    uCaptured[ply] = captured;
    board[mid] = 0;
    h1 ^= Z1[mid * 5 + captured + 2];
    h2 ^= Z2[mid * 5 + captured + 2];
  }

  const row = Math.floor(to / SIZE);
  const crowned = (piece === 1 && row === 0) || (piece === -1 && row === SIZE - 1);
  const placed = crowned ? piece * 2 : piece;
  board[to] = placed;
  h1 ^= Z1[to * 5 + placed + 2];
  h2 ^= Z2[to * 5 + placed + 2];

  quiet = mid < 0 && (piece === 2 || piece === -2) ? quiet + 1 : 0;

  // Si capturó y puede seguir capturando (sin haber coronado), sigue su turno.
  if (mid >= 0 && !crowned && hasCapture(to)) {
    chain = to;
  } else {
    chain = -1;
    turn = -turn;
    h1 ^= ZT1;
    h2 ^= ZT2;
  }
}

function unmake(move, ply, previousTurn) {
  const from = move & 127;
  const to = (move >> 7) & 127;
  const mid = Math.floor(move / CAPTURE) - 1;
  board[to] = 0;
  board[from] = uPiece[ply];
  if (mid >= 0) board[mid] = uCaptured[ply];
  chain = uChain[ply];
  quiet = uQuiet[ply];
  h1 = uH1[ply];
  h2 = uH2[ply];
  turn = previousTurn;
}

// ---------- Evaluación ----------

const squares = new Int16Array(N);

// Puntaje de la posición desde el punto de vista de quien tiene el turno.
function evaluate() {
  let score = 0; // positivo = mejor para las rojas
  let count = 0;
  for (let i = 0; i < N; i++) {
    const piece = board[i];
    if (piece === 0) continue;
    squares[count++] = i;
    const row = Math.floor(i / SIZE);
    const col = i % SIZE;
    let value;
    if (piece === 2 || piece === -2) {
      value = 175;
    } else {
      const advance = piece === 1 ? SIZE - 1 - row : row;
      value = 100 + advance * 4;
      // Mantener la fila de atrás dificulta que el rival corone.
      if (advance === 0) value += 8;
    }
    if (col >= 2 && col <= SIZE - 3 && row >= 2 && row <= SIZE - 3) value += 4;
    score += piece > 0 ? value : -value;
  }

  // En finales, quien va ganando debe acercar sus damas al rival en vez de
  // dar vueltas; quien va perdiendo prefiere mantenerse lejos.
  if (count <= 8 && score !== 0) {
    const ahead = score > 0 ? 1 : -1;
    let distance = 0;
    for (let a = 0; a < count; a++) {
      const i = squares[a];
      if (board[i] !== ahead * 2) continue;
      let nearest = SIZE;
      for (let b = 0; b < count; b++) {
        const j = squares[b];
        if (board[j] * ahead > 0) continue;
        const d = Math.max(
          Math.abs(Math.floor(i / SIZE) - Math.floor(j / SIZE)),
          Math.abs((i % SIZE) - (j % SIZE)),
        );
        if (d < nearest) nearest = d;
      }
      distance += nearest;
    }
    score -= ahead * distance * 3;
  }
  return score * turn;
}

// ---------- Búsqueda ----------

// Valor de la posición para quien tiene el turno, mirando `depth` jugadas.
function search(depth, alpha, beta, ply) {
  // Corta la búsqueda si se acabó el tiempo (se revisa cada 1024 nodos).
  if ((++nodes & 1023) === 0 && Date.now() > deadline) throw TIMEOUT;

  const list = lists[ply];
  const n = generate(list);
  // Quien no puede mover pierde; se prefiere ganar pronto y perder tarde.
  if (n === 0) return ply - WIN;
  if (quiet >= QUIET_LIMIT) return 0;

  // Al llegar al límite no se evalúa en mitad de un intercambio: mientras
  // haya capturas pendientes (son obligatorias) se sigue jugando.
  const captures = list[0] >= CAPTURE;
  if ((depth <= 0 && !captures) || ply >= MAX_PLY - 2) return evaluate();

  let best = -Infinity;
  for (let i = 0; i < n; i++) {
    const score = searchMove(list[i], depth, alpha, beta, ply);
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

// Valor de una jugada para quien la hace.
function searchMove(move, depth, alpha, beta, ply) {
  const mover = turn;
  const piece = board[move & 127];
  // Solo una jugada de dama sin captura puede repetir una posición.
  const reversible = move < CAPTURE && (piece === 2 || piece === -2);

  make(move, ply);
  let score;
  if (turn === mover) {
    // Captura múltiple: sigue el mismo jugador, sin gastar profundidad.
    score = search(depth, alpha, beta, ply + 1);
  } else if (reversible) {
    const key = hashKey(h1, h2);
    const onPath = path.get(key) || 0;
    if ((rootReps.get(key) || 0) + onPath + 1 >= 3) {
      // Tercera repetición: pierde quien acaba de mover.
      score = ply - WIN;
    } else {
      path.set(key, onPath + 1);
      score = -search(depth - 1, -beta, -alpha, ply + 1);
      path.set(key, onPath);
    }
  } else {
    score = -search(depth - 1, -beta, -alpha, ply + 1);
  }
  unmake(move, ply, mover);
  return score;
}

// Elige la jugada de la CPU profundizando poco a poco (1, 2, 3… jugadas)
// hasta maxDepth o hasta agotar timeMs. Si se le pasa `info`, deja ahí la
// profundidad completada y los nodos visitados.
export function chooseMove(state, maxDepth = 30, random = Math.random, timeMs = 700, info = null) {
  const moves = legalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  load(state);
  rootReps = loadReps(state.reps);
  nodes = 0;

  const rootList = new Int32Array(64);
  const count = generate(rootList);
  let ordered = Array.from(rootList.subarray(0, count), (move) => ({ move, score: 0 }));
  let bestMoves = ordered.map((entry) => entry.move);
  let reached = 0;
  const start = Date.now();

  for (let depth = 1; depth <= maxDepth; depth++) {
    // Las dos primeras profundidades siempre se completan.
    deadline = depth <= 2 ? Infinity : start + timeMs;
    path = new Map();
    let bestScore = -Infinity;
    let candidates = [];
    try {
      for (const entry of ordered) {
        // Ventana (mejor - 1, infinito): descarta rápido lo peor, pero da el
        // valor exacto de las jugadas que igualan a la mejor.
        entry.score = searchMove(entry.move, depth, bestScore - 1, Infinity, 0);
        if (entry.score > bestScore) {
          bestScore = entry.score;
          candidates = [entry.move];
        } else if (entry.score === bestScore) {
          candidates.push(entry.move);
        }
      }
    } catch (error) {
      if (error !== TIMEOUT) throw error;
      break; // se queda con el resultado de la profundidad anterior
    }
    bestMoves = candidates;
    reached = depth;
    // Con victoria o derrota forzada a la vista no hace falta mirar más lejos.
    if (Math.abs(bestScore) >= WIN - MAX_PLY) break;
    // Las mejores primero: la siguiente vuelta poda mucho más.
    ordered = ordered.slice().sort((x, y) => y.score - x.score);
  }

  if (info) {
    info.depth = reached;
    info.nodes = nodes;
  }
  const chosen = bestMoves[Math.floor(random() * bestMoves.length)];
  const from = chosen & 127;
  const to = (chosen >> 7) & 127;
  return moves.find((move) => move.from === from && move.to === to);
}

// Solo para pruebas: jugadas legales según el generador rápido, como texto.
export function fastMoves(state) {
  load(state);
  const list = new Int32Array(64);
  const n = generate(list);
  return Array.from(list.subarray(0, n), (move) => {
    const mid = Math.floor(move / CAPTURE) - 1;
    return `${move & 127}-${(move >> 7) & 127}-${mid < 0 ? 'x' : mid}`;
  }).sort();
}
