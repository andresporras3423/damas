import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  BLACK, DRAW, RED, SIZE,
  applyMove, countPieces, endReason, initialState, isDark, isKing, legalMoves, losesByRepetition, ownerOf,
  winner,
} from './src/engine';
import { chooseMove } from './src/ai';

const CPU = BLACK;
const NAMES = { r: 'Rojas', b: 'Negras' };
// Niveles de la CPU: tiempo máximo para pensar cada jugada, en milisegundos.
// Cada nivel piensa el doble que el anterior.
const LEVELS = [62.5, 125, 250, 500, 1000];
const levelLabel = (ms) => (ms >= 1000 ? `${ms / 1000} s` : `${Math.round(ms)} ms`);

const C = {
  bg: '#1c1714',
  panel: '#2a221d',
  text: '#f3e9dc',
  muted: '#a8998a',
  accent: '#e0a83a',
  light: '#e6cfa3',
  dark: '#8a5a36',
  frame: '#4a2f1c',
  red: '#c9382c',
  redEdge: '#8f2118',
  black: '#2b2724',
  blackEdge: '#0f0d0c',
};

export default function App() {
  return (
    <SafeAreaProvider>
      <Game />
    </SafeAreaProvider>
  );
}

function Game() {
  const { width, height } = useWindowDimensions();
  const [mode, setMode] = useState('cpu'); // 'cpu' | '2p'
  const [level, setLevel] = useState(2); // índice en LEVELS
  const [history, setHistory] = useState(() => [{ state: initialState(), last: null }]);
  const [selected, setSelected] = useState(null);

  const { state, last } = history[history.length - 1];
  const moves = useMemo(() => legalMoves(state), [state]);
  const result = useMemo(() => winner(state), [state]);
  const counts = useMemo(() => countPieces(state.board), [state]);

  const cpuTurn = mode === 'cpu' && state.turn === CPU && result === null;
  const mustCapture = moves.length > 0 && moves[0].captured !== null;
  // En medio de una captura múltiple la ficha queda seleccionada sola.
  const active = state.chain !== null ? state.chain : selected;
  const movable = useMemo(() => new Set(moves.map((m) => m.from)), [moves]);
  const targets = useMemo(
    () => new Map(moves.filter((m) => m.from === active).map((m) => [m.to, m])),
    [moves, active],
  );

  const play = (move) => {
    setHistory((h) => [...h, { state: applyMove(state, move), last: move }]);
    setSelected(null);
  };

  useEffect(() => {
    if (!cpuTurn) return undefined;
    const timer = setTimeout(() => {
      const move = chooseMove(state, 30, Math.random, LEVELS[level]);
      if (move) play(move);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cpuTurn, state, level]);

  const onSquare = (index) => {
    if (result !== null || cpuTurn) return;
    const move = targets.get(index);
    if (move) {
      play(move);
    } else if (state.chain === null) {
      setSelected(movable.has(index) && index !== selected ? index : null);
    }
  };

  const newGame = (nextMode = mode) => {
    setMode(nextMode);
    setHistory([{ state: initialState(), last: null }]);
    setSelected(null);
  };

  // Contra la CPU se deshace hasta la última jugada propia.
  const undoTo = useMemo(() => {
    for (let i = history.length - 2; i >= 0; i--) {
      const s = history[i].state;
      if (mode === '2p' || (s.turn !== CPU && s.chain === null)) return i;
    }
    return -1;
  }, [history, mode]);

  const undo = () => {
    if (undoTo < 0) return;
    setHistory((h) => h.slice(0, undoTo + 1));
    setSelected(null);
  };

  // Jugadas que harían perder por repetir la posición por tercera vez.
  const repeatRisk = useMemo(
    () => result === null && !cpuTurn && moves.some((m) => losesByRepetition(state, m)),
    [state, moves, result, cpuTurn],
  );

  let status;
  if (result === DRAW) status = 'Tablas: 50 jugadas sin capturas';
  else if (result !== null) {
    const how = endReason(state) === 'repetition' ? ' por repetición' : '';
    if (mode === 'cpu') status = result === CPU ? `Ganó la CPU${how}` : `¡Ganaste${how}!`;
    else status = `¡Ganan las ${NAMES[result].toLowerCase()}${how}!`;
  } else if (cpuTurn) status = 'La CPU está pensando…';
  else if (state.chain !== null) status = 'Sigue capturando';
  else if (mustCapture) status = 'Captura obligatoria';
  else if (repeatRisk) status = 'Ojo: repetir otra vez pierde';
  else status = mode === 'cpu' ? 'Tu turno' : `Turno de las ${NAMES[state.turn].toLowerCase()}`;

  // Alto que ocupan los demás elementos de la pantalla (la fila de niveles
  // solo aparece contra la CPU).
  const chrome = mode === 'cpu' ? 400 : 345;
  const boardSize = Math.floor(Math.min(width - 24, height - chrome, 560) / SIZE) * SIZE;
  const cell = boardSize / SIZE;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />

      <View style={styles.header}>
        <Text style={styles.title}>Damas</Text>
        <View style={styles.segment}>
          {[['cpu', 'Contra CPU'], ['2p', '2 jugadores']].map(([key, label]) => (
            <Pressable
              key={key}
              testID={`mode-${key}`}
              onPress={() => key !== mode && newGame(key)}
              style={[styles.segmentItem, mode === key && styles.segmentItemOn]}
            >
              <Text style={[styles.segmentText, mode === key && styles.segmentTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {mode === 'cpu' && (
        <View style={styles.levels}>
          <Text style={styles.levelsLabel}>Nivel</Text>
          {LEVELS.map((ms, index) => (
            <Pressable
              key={ms}
              testID={`level-${index + 1}`}
              onPress={() => setLevel(index)}
              style={[styles.levelItem, level === index && styles.segmentItemOn]}
            >
              <Text style={[styles.segmentText, level === index && styles.segmentTextOn]}>{index + 1}</Text>
            </Pressable>
          ))}
          <Text style={styles.levelsTime}>{levelLabel(LEVELS[level])}</Text>
        </View>
      )}

      <PlayerRow
        player={BLACK}
        label={mode === 'cpu' ? 'CPU' : 'Negras'}
        count={counts.b}
        active={result === null && state.turn === BLACK}
      />

      <View style={[styles.frame, { width: boardSize + 12, height: boardSize + 12 }]}>
        <View style={{ width: boardSize, height: boardSize, flexDirection: 'row', flexWrap: 'wrap' }}>
          {state.board.map((piece, index) => {
            const row = Math.floor(index / SIZE);
            const col = index % SIZE;
            const dark = isDark(row, col);
            const isTarget = targets.has(index);
            const isLast = last && (last.from === index || last.to === index);
            const canMove = !cpuTurn && result === null && movable.has(index);
            return (
              <Pressable
                key={index}
                testID={`sq-${row}-${col}`}
                disabled={!dark}
                onPress={() => onSquare(index)}
                style={[
                  styles.square,
                  { width: cell, height: cell, backgroundColor: dark ? C.dark : C.light },
                  isLast && styles.squareLast,
                  active === index && styles.squareSelected,
                ]}
              >
                {piece && (
                  <Piece
                    piece={piece}
                    size={cell * 0.78}
                    hint={canMove && mustCapture && active !== index}
                  />
                )}
                {isTarget && (
                  <View
                    style={[
                      styles.target,
                      { width: cell * 0.32, height: cell * 0.32, borderRadius: cell * 0.16 },
                    ]}
                  />
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      <PlayerRow
        player={RED}
        label={mode === 'cpu' ? 'Tú' : 'Rojas'}
        count={counts.r}
        active={result === null && state.turn === RED}
      />

      <Text testID="status" style={[styles.status, result !== null && styles.statusEnd]}>
        {status}
      </Text>

      <View style={styles.actions}>
        <Button testID="undo" label="Deshacer" onPress={undo} disabled={undoTo < 0} />
        <Button testID="new-game" label="Nueva partida" onPress={() => newGame()} primary />
      </View>
    </SafeAreaView>
  );
}

function Piece({ piece, size, hint }) {
  const red = ownerOf(piece) === RED;
  return (
    <View
      style={[
        styles.piece,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: red ? C.red : C.black,
          borderColor: hint ? C.accent : red ? C.redEdge : C.blackEdge,
        },
      ]}
    >
      <View
        style={[
          styles.pieceInner,
          {
            width: size * 0.66,
            height: size * 0.66,
            borderRadius: size * 0.33,
            borderColor: isKing(piece) ? C.accent : red ? '#e2675c' : '#4a4440',
          },
        ]}
      >
        {isKing(piece) && <Text style={{ color: C.accent, fontSize: size * 0.36, lineHeight: size * 0.44 }}>★</Text>}
      </View>
    </View>
  );
}

function PlayerRow({ player, label, count, active }) {
  return (
    <View style={[styles.player, active && styles.playerActive]}>
      <View
        style={[
          styles.playerDot,
          { backgroundColor: player === RED ? C.red : C.black, borderColor: player === RED ? C.redEdge : '#5a534e' },
        ]}
      />
      <Text style={styles.playerName}>{label}</Text>
      <Text style={styles.playerCount}>
        {count} {count === 1 ? 'ficha' : 'fichas'}
      </Text>
    </View>
  );
}

function Button({ label, onPress, primary, disabled, testID }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary && styles.buttonPrimary,
        disabled && styles.buttonDisabled,
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[styles.buttonText, primary && styles.buttonTextPrimary]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 12 },
  header: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: C.text, fontSize: 28, fontWeight: '800' },
  segment: { flexDirection: 'row', backgroundColor: C.panel, borderRadius: 10, padding: 3 },
  segmentItem: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  segmentItemOn: { backgroundColor: C.accent },
  segmentText: { color: C.muted, fontSize: 14, fontWeight: '600' },
  segmentTextOn: { color: C.bg },
  levels: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: C.panel, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 14,
  },
  levelsLabel: { color: C.text, fontSize: 15, fontWeight: '700', marginRight: 4 },
  levelItem: { minWidth: 40, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  levelsTime: { color: C.muted, fontSize: 14, marginLeft: 'auto', fontVariant: ['tabular-nums'] },
  player: {
    alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: C.panel, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14,
    borderWidth: 2, borderColor: 'transparent',
  },
  playerActive: { borderColor: C.accent },
  playerDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  playerName: { color: C.text, fontSize: 16, fontWeight: '700', flex: 1 },
  playerCount: { color: C.muted, fontSize: 15, fontVariant: ['tabular-nums'] },
  frame: { backgroundColor: C.frame, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  square: { alignItems: 'center', justifyContent: 'center' },
  squareLast: { backgroundColor: '#a5733f' },
  squareSelected: { backgroundColor: '#b98a2e' },
  target: { position: 'absolute', backgroundColor: C.accent, opacity: 0.9 },
  piece: {
    alignItems: 'center', justifyContent: 'center', borderWidth: 3,
    elevation: 4, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 3, shadowOffset: { width: 0, height: 2 },
  },
  pieceInner: { alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  status: { color: C.text, fontSize: 18, fontWeight: '600', minHeight: 26 },
  statusEnd: { color: C.accent, fontSize: 22, fontWeight: '800' },
  actions: { alignSelf: 'stretch', flexDirection: 'row', gap: 10 },
  button: {
    flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center',
    borderRadius: 12, backgroundColor: C.panel,
  },
  buttonPrimary: { backgroundColor: C.accent },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: C.text, fontSize: 16, fontWeight: '700' },
  buttonTextPrimary: { color: C.bg },
});
