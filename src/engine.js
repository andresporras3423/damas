// Motor de damas con reglas clásicas en tablero de 10x10.
// Tablero: arreglo de SIZE*SIZE casillas (índice = fila * SIZE + columna).
// Fichas: 'r' / 'R' (rojas, peón / dama) y 'b' / 'B' (negras, peón / dama).
// Las rojas empiezan abajo y avanzan hacia arriba; las negras al revés.

export const SIZE = 10;
// Filas de fichas por bando al empezar (quedan dos filas vacías en medio).
const START_ROWS = SIZE / 2 - 1;
export const RED = 'r';
export const BLACK = 'b';
export const DRAW = 'draw';

// Jugadas seguidas de dama sin capturas tras las cuales la partida es tablas.
export const QUIET_LIMIT = 100; // 50 por lado

export const ownerOf = (piece) => (piece ? piece.toLowerCase() : null);
export const isKing = (piece) => piece === 'R' || piece === 'B';
export const opponent = (player) => (player === RED ? BLACK : RED);
export const isDark = (row, col) => (row + col) % 2 === 1;

export function initialState() {
  const board = new Array(SIZE * SIZE).fill(null);
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (!isDark(row, col)) continue;
      if (row < START_ROWS) board[row * SIZE + col] = BLACK;
      else if (row >= SIZE - START_ROWS) board[row * SIZE + col] = RED;
    }
  }
  return { board, turn: RED, chain: null, quiet: 0, reps: { [positionKey(board, RED)]: 1 } };
}

// Identifica una posición (tablero + turno) para detectar repeticiones.
export function positionKey(board, turn) {
  let key = turn;
  for (let i = 0; i < board.length; i++) key += board[i] || '.';
  return key;
}

// Veces que la posición actual ha aparecido en la partida.
function repetitions(state) {
  if (state.chain !== null || !state.reps) return 1;
  return state.reps[positionKey(state.board, state.turn)] || 1;
}

function directions(piece) {
  if (isKing(piece)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  return ownerOf(piece) === RED ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
}

const inside = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;

function capturesFrom(board, from) {
  const piece = board[from];
  const row = Math.floor(from / SIZE);
  const col = from % SIZE;
  const moves = [];
  for (const [dr, dc] of directions(piece)) {
    const midRow = row + dr;
    const midCol = col + dc;
    const toRow = row + 2 * dr;
    const toCol = col + 2 * dc;
    if (!inside(toRow, toCol)) continue;
    const mid = board[midRow * SIZE + midCol];
    if (mid && ownerOf(mid) !== ownerOf(piece) && !board[toRow * SIZE + toCol]) {
      moves.push({ from, to: toRow * SIZE + toCol, captured: midRow * SIZE + midCol });
    }
  }
  return moves;
}

function stepsFrom(board, from) {
  const piece = board[from];
  const row = Math.floor(from / SIZE);
  const col = from % SIZE;
  const moves = [];
  for (const [dr, dc] of directions(piece)) {
    const toRow = row + dr;
    const toCol = col + dc;
    if (inside(toRow, toCol) && !board[toRow * SIZE + toCol]) {
      moves.push({ from, to: toRow * SIZE + toCol, captured: null });
    }
  }
  return moves;
}

// Jugadas legales del jugador en turno. Capturar es obligatorio, y si una
// ficha está en medio de una captura múltiple solo ella puede seguir.
export function legalMoves(state) {
  const { board, turn, chain } = state;
  if (chain !== null) return capturesFrom(board, chain);

  const captures = [];
  const steps = [];
  for (let i = 0; i < board.length; i++) {
    if (ownerOf(board[i]) !== turn) continue;
    captures.push(...capturesFrom(board, i));
    if (captures.length === 0) steps.push(...stepsFrom(board, i));
  }
  return captures.length > 0 ? captures : steps;
}

export function applyMove(state, move) {
  const board = state.board.slice();
  let piece = board[move.from];
  const wasKing = isKing(piece);
  board[move.from] = null;
  if (move.captured !== null) board[move.captured] = null;

  const row = Math.floor(move.to / SIZE);
  const crowned =
    !wasKing && ((piece === RED && row === 0) || (piece === BLACK && row === SIZE - 1));
  if (crowned) piece = piece.toUpperCase();
  board[move.to] = piece;

  const reversible = move.captured === null && wasKing;
  const quiet = reversible ? state.quiet + 1 : 0;

  // Si capturó y puede seguir capturando (sin haber coronado), sigue su turno.
  if (move.captured !== null && !crowned && capturesFrom(board, move.to).length > 0) {
    return { board, turn: state.turn, chain: move.to, quiet, reps: {} };
  }

  // Tras una captura o un avance de peón ninguna posición anterior puede
  // repetirse, así que el registro de repeticiones empieza de cero.
  const turn = opponent(state.turn);
  const key = positionKey(board, turn);
  const previous = reversible && state.reps ? state.reps : {};
  const reps = { ...previous, [key]: (previous[key] || 0) + 1 };
  return { board, turn, chain: null, quiet, reps };
}

// Devuelve RED, BLACK, DRAW o null si la partida sigue.
export function winner(state) {
  const reason = endReason(state);
  if (reason === null) return null;
  if (reason === 'quiet') return DRAW;
  // Por repetición pierde quien hizo la jugada que repitió la posición por
  // tercera vez, es decir, gana quien tiene ahora el turno. Sin jugadas
  // posibles pierde quien tiene el turno.
  return reason === 'repetition' ? state.turn : opponent(state.turn);
}

// Motivo del final: 'repetition' (la misma posición tres veces), 'moves'
// (sin fichas o sin jugadas), 'quiet' (50 jugadas por lado sin capturas ni
// avances de peón; son tablas) o null si la partida sigue.
export function endReason(state) {
  if (repetitions(state) >= 3) return 'repetition';
  if (legalMoves(state).length === 0) return 'moves';
  if (state.quiet >= QUIET_LIMIT) return 'quiet';
  return null;
}

// ¿Perdería el jugador en turno por repetición si hace esta jugada?
export function losesByRepetition(state, move) {
  return repetitions(applyMove(state, move)) >= 3;
}

export function countPieces(board) {
  const counts = { r: 0, b: 0 };
  for (const piece of board) if (piece) counts[ownerOf(piece)]++;
  return counts;
}
