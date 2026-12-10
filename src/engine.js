// Motor de damas clásicas 8x8.
// Tablero: arreglo de 64 casillas (índice = fila * 8 + columna).
// Fichas: 'r' / 'R' (rojas, peón / dama) y 'b' / 'B' (negras, peón / dama).
// Las rojas empiezan abajo y avanzan hacia arriba; las negras al revés.

export const SIZE = 8;
export const RED = 'r';
export const BLACK = 'b';
export const DRAW = 'draw';

// Jugadas seguidas de dama sin capturas tras las cuales la partida es tablas.
const QUIET_LIMIT = 80;

export const ownerOf = (piece) => (piece ? piece.toLowerCase() : null);
export const isKing = (piece) => piece === 'R' || piece === 'B';
export const opponent = (player) => (player === RED ? BLACK : RED);
export const isDark = (row, col) => (row + col) % 2 === 1;

export function initialState() {
  const board = new Array(SIZE * SIZE).fill(null);
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (!isDark(row, col)) continue;
      if (row < 3) board[row * SIZE + col] = BLACK;
      else if (row > 4) board[row * SIZE + col] = RED;
    }
  }
  return { board, turn: RED, chain: null, quiet: 0 };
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

  const quiet = move.captured === null && wasKing ? state.quiet + 1 : 0;

  // Si capturó y puede seguir capturando (sin haber coronado), sigue su turno.
  if (move.captured !== null && !crowned && capturesFrom(board, move.to).length > 0) {
    return { board, turn: state.turn, chain: move.to, quiet };
  }
  return { board, turn: opponent(state.turn), chain: null, quiet };
}

// Devuelve RED, BLACK, DRAW o null si la partida sigue.
export function winner(state) {
  if (legalMoves(state).length === 0) return opponent(state.turn);
  if (state.quiet >= QUIET_LIMIT) return DRAW;
  return null;
}

export function countPieces(board) {
  const counts = { r: 0, b: 0 };
  for (const piece of board) if (piece) counts[ownerOf(piece)]++;
  return counts;
}

// ---------- CPU: minimax con poda alfa-beta ----------

function evaluate(board, me) {
  let score = 0;
  for (let i = 0; i < board.length; i++) {
    const piece = board[i];
    if (!piece) continue;
    const row = Math.floor(i / SIZE);
    const col = i % SIZE;
    let value;
    if (isKing(piece)) {
      value = 175;
    } else {
      const advance = ownerOf(piece) === RED ? SIZE - 1 - row : row;
      value = 100 + advance * 4;
      // Mantener la fila de atrás dificulta que el rival corone.
      if (advance === 0) value += 8;
    }
    if (col >= 2 && col <= 5 && row >= 2 && row <= 5) value += 4;
    score += ownerOf(piece) === me ? value : -value;
  }
  return score;
}

function search(state, depth, alpha, beta, me) {
  const moves = legalMoves(state);
  if (moves.length === 0) {
    // Quien no puede mover pierde; se prefiere ganar pronto y perder tarde.
    return state.turn === me ? -100000 - depth : 100000 + depth;
  }
  if (state.quiet >= QUIET_LIMIT) return 0;
  if (depth <= 0 && state.chain === null) return evaluate(state.board, me);

  if (state.turn === me) {
    let best = -Infinity;
    for (const move of moves) {
      best = Math.max(best, search(applyMove(state, move), depth - 1, alpha, beta, me));
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const move of moves) {
    best = Math.min(best, search(applyMove(state, move), depth - 1, alpha, beta, me));
    beta = Math.min(beta, best);
    if (alpha >= beta) break;
  }
  return best;
}

export function chooseMove(state, depth = 6, random = Math.random) {
  const moves = legalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const me = state.turn;
  let bestScore = -Infinity;
  let bestMoves = [];
  for (const move of moves) {
    // Ventana completa en la raíz para poder comparar empates con exactitud.
    const score = search(applyMove(state, move), depth - 1, -Infinity, Infinity, me);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [move];
    } else if (score === bestScore) {
      bestMoves.push(move);
    }
  }
  return bestMoves[Math.floor(random() * bestMoves.length)];
}
