import assert from 'node:assert/strict';
import {
  initialState, legalMoves, applyMove, winner, countPieces, endReason, losesByRepetition, positionKey,
  RED, BLACK, DRAW, SIZE,
} from '../src/engine.js';
import { chooseMove, fastMoves } from '../src/ai.js';

const slowMoves = (state) => legalMoves(state)
  .map((m) => `${m.from}-${m.to}-${m.captured === null ? 'x' : m.captured}`).sort();

const empty = () => new Array(SIZE * SIZE).fill(null);
const at = (row, col) => row * SIZE + col;

// Posición inicial: 20 fichas por lado y 9 jugadas posibles para las rojas.
let s = initialState();
assert.deepEqual(countPieces(s.board), { r: 20, b: 20 });
assert.equal(legalMoves(s).length, 9);
assert.equal(s.board.length, 100);
assert.equal(s.board[at(9, 0)], 'r');
assert.equal(s.board[at(0, 9)], 'b');
assert.ok(s.board.slice(at(4, 0), at(6, 0)).every((p) => p === null));
assert.equal(winner(s), null);

// Captura obligatoria: si hay captura, es la única jugada.
let b = empty();
b[at(5, 2)] = 'r'; b[at(4, 3)] = 'b'; b[at(5, 6)] = 'r'; b[at(0, 1)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
let moves = legalMoves(s);
assert.equal(moves.length, 1);
assert.deepEqual(moves[0], { from: at(5, 2), to: at(3, 4), captured: at(4, 3) });

// Los peones no capturan hacia atrás.
b = empty();
b[at(3, 2)] = 'r'; b[at(4, 3)] = 'b'; b[at(0, 7)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
assert.ok(legalMoves(s).every((m) => m.captured === null));

// Salto doble: el turno no cambia hasta terminar la cadena.
b = empty();
b[at(7, 0)] = 'r'; b[at(6, 1)] = 'b'; b[at(4, 3)] = 'b'; b[at(0, 7)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
s = applyMove(s, legalMoves(s)[0]);
assert.equal(s.turn, RED);
assert.equal(s.chain, at(5, 2));
assert.equal(legalMoves(s).length, 1);
s = applyMove(s, legalMoves(s)[0]);
assert.equal(s.turn, BLACK);
assert.equal(s.chain, null);
assert.deepEqual(countPieces(s.board), { r: 1, b: 1 });

// Coronación, y la coronación termina el turno aunque hubiera otra captura.
b = empty();
b[at(2, 1)] = 'r'; b[at(1, 2)] = 'b'; b[at(1, 4)] = 'b'; b[at(7, 0)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
s = applyMove(s, legalMoves(s)[0]);
assert.equal(s.board[at(0, 3)], 'R');
assert.equal(s.turn, BLACK);

// Las negras coronan en la última fila (la 9), no antes.
b = empty();
b[at(7, 2)] = 'b'; b[at(0, 9)] = 'r';
s = { board: b, turn: BLACK, chain: null, quiet: 0 };
s = applyMove(s, legalMoves(s)[0]);
assert.ok(s.board.includes('b') && !s.board.includes('B'));
b = empty();
b[at(8, 1)] = 'b'; b[at(0, 9)] = 'r';
s = { board: b, turn: BLACK, chain: null, quiet: 0 };
s = applyMove(s, legalMoves(s)[0]);
assert.ok(s.board.includes('B'));

// La dama se mueve y captura hacia atrás.
b = empty();
b[at(2, 3)] = 'R'; b[at(3, 4)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
assert.deepEqual(legalMoves(s), [{ from: at(2, 3), to: at(4, 5), captured: at(3, 4) }]);

// Sin jugadas (bloqueado o sin fichas) = derrota.
b = empty();
b[at(0, 1)] = 'b'; b[at(1, 0)] = 'r'; b[at(1, 2)] = 'r'; b[at(2, 3)] = 'r';
s = { board: b, turn: BLACK, chain: null, quiet: 0 };
assert.equal(winner(s), RED);

// Tablas por repetición de jugadas de dama sin capturas.
b = empty();
b[at(0, 1)] = 'B'; b[at(7, 6)] = 'R';
s = { board: b, turn: RED, chain: null, quiet: 99 };
assert.equal(winner(s), null);
s = { board: b, turn: RED, chain: null, quiet: 100 };
assert.equal(winner(s), DRAW);
assert.equal(endReason(s), 'quiet');

// Triple repetición: pierde quien repite la posición por tercera vez
// (aquí las negras, que son quienes vuelven a la posición inicial).
b = empty();
b[at(0, 1)] = 'B'; b[at(7, 6)] = 'R';
s = { board: b, turn: RED, chain: null, quiet: 0, reps: { [positionKey(b, RED)]: 1 } };
const shuffle = [[at(7, 6), at(6, 5)], [at(0, 1), at(1, 2)], [at(6, 5), at(7, 6)], [at(1, 2), at(0, 1)]];
let shuffled = 0;
while (winner(s) === null) {
  const [from, to] = shuffle[shuffled++ % 4];
  const move = legalMoves(s).find((m) => m.from === from && m.to === to);
  assert.equal(losesByRepetition(s, move), shuffled === 8);
  s = applyMove(s, move);
  assert.ok(shuffled < 20, 'la repetición no se detecta');
}
assert.equal(winner(s), RED);
assert.equal(endReason(s), 'repetition');
assert.equal(shuffled, 8);

// La CPU no hace la jugada que la haría perder por repetición.
b = empty();
b[at(0, 1)] = 'B'; b[at(7, 6)] = 'R';
s = { board: b, turn: RED, chain: null, quiet: 0, reps: { [positionKey(b, RED)]: 1 } };
for (let i = 0; i < 7; i++) {
  const [from, to] = shuffle[i % 4];
  s = applyMove(s, legalMoves(s).find((m) => m.from === from && m.to === to));
}
assert.equal(s.turn, BLACK);
for (let i = 0; i < 20; i++) assert.equal(losesByRepetition(s, chooseMove(s)), false);

// Una captura reinicia el registro de repeticiones.
b = empty();
b[at(4, 3)] = 'R'; b[at(3, 4)] = 'b'; b[at(0, 1)] = 'B';
s = { board: b, turn: RED, chain: null, quiet: 30, reps: { x: 2 } };
s = applyMove(s, legalMoves(s)[0]);
assert.equal(s.quiet, 0);
assert.equal(Object.keys(s.reps).length, 1);

// Con dos damas contra una, la CPU gana en vez de dar vueltas.
b = empty();
b[at(7, 0)] = 'B'; b[at(6, 3)] = 'B'; b[at(1, 6)] = 'R';
s = { board: b, turn: BLACK, chain: null, quiet: 0 };
let endgame = 0;
while (winner(s) === null && endgame < 200) { s = applyMove(s, chooseMove(s)); endgame++; }
console.log(`final 2 damas vs 1: ${winner(s)} (${endReason(s)}) en ${endgame} jugadas`);

// No evalúa en mitad de un intercambio: aun mirando una sola jugada, la
// CPU ve que avanzar a (5,4) regala la ficha, porque la búsqueda sigue
// mientras haya capturas pendientes.
b = empty();
b[at(6, 3)] = 'r'; b[at(9, 8)] = 'r'; b[at(4, 5)] = 'b'; b[at(0, 1)] = 'b';
s = { board: b, turn: RED, chain: null, quiet: 0 };
assert.ok(legalMoves(s).some((m) => m.to === at(5, 4)));
for (let i = 0; i < 20; i++) assert.notEqual(chooseMove(s, 1, Math.random, Infinity).to, at(5, 4));

// La CPU toma una captura gratis y evita regalar fichas.
b = empty();
b[at(2, 3)] = 'b'; b[at(3, 4)] = 'r'; b[at(7, 0)] = 'r'; b[at(0, 7)] = 'b';
s = { board: b, turn: BLACK, chain: null, quiet: 0 };
assert.equal(chooseMove(s).captured, at(3, 4));

// Partidas completas CPU contra CPU: siempre terminan, sin estados inválidos.
let seed = 12345;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
let slowest = 0;
for (let game = 0; game < 6; game++) {
  s = initialState();
  let plies = 0;
  while (winner(s) === null) {
    const t = Date.now();
    const move = chooseMove(s, game < 2 ? 8 : 4, rand, game < 2 ? 700 : Infinity);
    slowest = Math.max(slowest, Date.now() - t);
    // El generador rápido de la CPU debe coincidir siempre con las reglas.
    assert.deepEqual(fastMoves(s), slowMoves(s));
    assert.ok(legalMoves(s).some((m) => m.from === move.from && m.to === move.to));
    s = applyMove(s, move);
    const c = countPieces(s.board);
    assert.ok(c.r <= 20 && c.b <= 20);
    assert.ok(++plies < 2000, 'la partida no termina');
  }
  console.log(`partida ${game + 1}: ${winner(s)} (${endReason(s)}) en ${plies} jugadas`);
}
console.log(`jugada más lenta de la CPU: ${slowest} ms`);
console.log('OK');
