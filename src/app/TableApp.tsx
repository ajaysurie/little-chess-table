// The real table: the board and the rail, read from the game store and Ollie's store.
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Board } from '../board/Board';
import { Rail } from '../rail/Rail';
import type { RailProps } from '../rail/Rail';
import { nudgePrompt, playAgainPrompt, practiceEndPrompt } from '../rail/PromptButtons';
import type { PromptModel } from '../rail/PromptButtons';
import { tilesFor } from '../rail/railLogic';
import { TRAY_ORDER } from '../rail/SecretsTray';
import { STAMP_CATALOG } from '../chess/concepts';
import { useLayout } from '../layout/useLayout';
import { motionPrefs } from '../board/motion';
import { playSound } from '../audio/sound';
import { useCoach } from '../coach/coachStore';
import type { Tile } from '../coach/intents';
import { boardFen, boardTargets, capturedOf, handOf, lastMoveOf, ollieOn, opponentOf, orientationOf, statusWord, useGame } from '../game/gameStore';
import { STORAGE_KEY } from '../game/persistence';
import { positionStatus, currentFen, toPgn } from '../game/history';
import { SIDE_NAME, lastMoveWords, resultWords, setupWords } from '../game/tableTalk';
import type { Color, Square } from '../chess/types';
import { openingFor } from '../chess/openings';
import type { Opening, OpeningTable } from '../chess/openings';
import { openingIdea } from '../data/opening-ideas';
import { opposite, tryLoad } from '../chess/rules';
import type { PieceSymbol } from '../chess/types';
import { voiceControls } from './voice';
import type { CornerProvider } from '../grownup/Corner';

let openingTable: OpeningTable | null = null;

function useOpenings(enabled: boolean): OpeningTable | null {
  const [table, setTable] = useState<OpeningTable | null>(openingTable);
  useEffect(() => {
    if (!enabled || table) return;
    let live = true;
    void import('../data/openings.json').then((m) => {
      openingTable = (m.default ?? m) as unknown as OpeningTable;
      if (live) setTable(openingTable);
    });
    return () => {
      live = false;
    };
  }, [enabled, table]);
  return table;
}

/** The board turns only after the moved piece has landed. */
const TURN_SETTLE_MS = 700;

function useSettled(side: Color, waits: boolean): Color {
  const [settled, setSettled] = useState(side);
  useEffect(() => {
    const t = setTimeout(() => setSettled(side), waits && !motionPrefs.fast ? TURN_SETTLE_MS : 0);
    return () => clearTimeout(t);
  }, [side, waits]);
  return waits ? settled : side;
}

export function TableApp() {
  const layout = useLayout();
  const g = useGame();
  const coach = useCoach(
    useShallow((c) => ({
      phase: c.phase,
      tiles: c.tiles,
      line: c.line,
      concept: c.concept,
      lineKey: c.lineKey,
      activeSentence: c.activeSentence,
      sentenceKey: c.sentenceKey,
      nodKey: c.nodKey,
      marks: c.marks,
      followUp: c.followUp,
      canWatch: c.canWatch,
      mic: c.mic,
    })),
  );
  const voice = voiceControls();

  const fen = boardFen(g);
  const status = useMemo(() => positionStatus(fen), [fen]);
  const friend = opponentOf(g) === 'friend';
  const ollie = ollieOn(g);
  const facing = orientationOf(g);
  const orientation = useSettled(facing, friend && g.settings.flipEachTurn && (g.machine === 'playerTurn' || g.machine === 'friendTurn'));
  const opponentSide = g.record?.playerColour === 'b' ? 'White' : 'Black';
  const grown = g.mode === 'grownup';
  const table = useOpenings(grown && g.settings.moveList);

  const opening: Opening | undefined = useMemo(() => {
    if (!table || !g.record) return undefined;
    return openingFor([g.record.startFen, ...g.record.plies.map((p) => p.fenAfter)], table);
  }, [table, g.record]);

  const selectedPiece: PieceSymbol | undefined = g.selected ? tryLoad(fen)?.get(g.selected)?.type : undefined;
  const opponentHasMoved = !!g.record?.plies.some((p) => p.by === 'opponent');

  const inGame = !!g.record && !g.practice;
  const practice = g.practice;
  const practicePos = practice?.positions[practice.index];

  let prompt: PromptModel | null = null;
  if (g.machine === 'nudgeOpen') prompt = nudgePrompt(g.nudgeRetry, g.nudgeAnyway);
  else if (practice?.phase === 'done') prompt = practiceEndPrompt(g.togglePractice, g.practiceMore);
  else if (practice && practicePos?.type === 'safe-or-not' && practice.phase === 'waiting')
    prompt = {
      main: { label: 'Safe', onPress: () => g.practiceSafe(true), testId: 'practice-safe' },
      second: { label: 'Not safe', onPress: () => g.practiceSafe(false), testId: 'practice-unsafe' },
    };
  else if (g.machine === 'gameOver' && !g.demo) {
    prompt = playAgainPrompt(g.newGame, g.result?.winner === 'player' || (friend && g.result?.kind === 'checkmate'), ollie && g.bestMove ? g.replayBestMove : undefined);
  }

  const toggleVoice = () => {
    const next = !g.settings.speak;
    g.setSetting('speak', next);
    if (next && coach.line) useCoach.getState().speakCurrent();
  };

  const ended = g.record && g.result ? resultWords(g.record, g.result) : null;
  const friendHeader =
    friend && !practice
      ? {
          level: g.level,
          king: g.result?.winner === 'opponent' ? opposite(handOf(g)) : handOf(g),
          name: ended?.title ?? (g.record ? `${SIDE_NAME[handOf(g)]}'s move` : 'Two players'),
          status: g.result?.kind === 'checkmate' ? 'Checkmate' : g.result?.kind === 'stalemate' ? 'Stalemate' : g.record ? 'Two players' : 'Pick your pieces',
        } as const
      : null;
  const tableWords = ollie ? null : (ended ?? (g.record ? lastMoveWords(g.record) : setupWords(g.nextOpponent)));

  const props: RailProps = {
    layout,
    mode: g.mode,
    opponent: friendHeader ?? {
      level: g.level,
      name: opponentSide,
      status: practice ? 'Practice' : `${g.level === 6 && !layout.compact ? 'Level 6 · Max' : `Level ${g.level}`} · ${statusWord(g)}`,
      onTokenTap: practice ? undefined : g.togglePicker,
      practice: practice ? { filled: practice.filled } : null,
    },
    captured: inGame ? { ...capturedOf(g), onArrive: () => playSound('tray') } : null,
    card: {
      line: coach.line,
      concept: coach.concept,
      lineKey: coach.lineKey,
      activeSentence: coach.activeSentence,
      voiceOn: g.settings.speak,
      onToggleVoice: toggleVoice,
      followUp: coach.followUp ? { label: coach.followUp.label, onPress: () => useCoach.getState().showMe() } : null,
      onWatch: coach.canWatch ? () => useCoach.getState().watch() : null,
      sidePicker:
        g.machine === 'setup' && !practice
          ? {
              opponent: {
                value: g.nextOpponent,
                onChange: g.chooseOpponent,
                ollieHelps: g.settings.ollieWithFriend,
                onOllieHelps: (on) => g.setSetting('ollieWithFriend', on),
              },
              onPick: g.chooseSide,
              onPickOpening: !friend && ollie ? g.startOpeningLesson : undefined,
            }
          : null,
      idleHint: g.machine === 'friendTurn' ? `${SIDE_NAME[handOf(g)]} is thinking. Ollie waits for your turn.` : undefined,
      owl: {
        listening: coach.phase === 'listening',
        sentenceKey: coach.sentenceKey || null,
        nodKey: coach.nodKey || null,
        onTap: g.machine === 'nudgeOpen' ? g.nudgeShow : undefined,
      },
    },
    table: tableWords,
    ask: {
      state: coach.phase === 'listening' ? 'listening' : coach.phase === 'thinking' ? 'thinking' : coach.phase === 'speaking' ? 'speaking' : 'idle',
      micReady: coach.mic === 'ready',
      tacticDot: grown && g.settings.pointOutTactics,
      onTap: () => useCoach.getState().askTap(),
      onHoldStart: voice.holdStart,
      onHoldEnd: voice.holdEnd,
      onStop: () => useCoach.getState().stop(),
    },
    dock:
      inGame && ollie && g.machine !== 'setup'
        ? {
            tiles: tilesFor(g.mode, { piece: selectedPiece, opponentShortName: opponentSide, opponentIsOllie: false, opponentHasMoved }),
            thinking: coach.phase === 'thinking',
            listening: coach.phase === 'listening',
            resting: g.machine === 'friendTurn',
            onTile: (id) => useCoach.getState().tile(id as Tile),
            onVoiceTap: voice.toggleListen,
          }
        : null,
    prompt,
    shelf: {
      inPractice: !!practice,
      newGameNeedsConfirm: !!g.record && g.machine !== 'gameOver' && g.record.plies.length > 0,
      takeBackDisabled: !practice && (!g.record || g.record.plies.length === 0),
      secretsGlintKey: g.secretsGlintKey,
      onTakeBack: g.takeBack,
      onPractice: g.togglePractice,
      onSecrets: () => g.openTray(!g.trayOpen),
      onNewGame: g.newGame,
    },
    quiet: {
      tiles:
        coach.tiles && inGame && ollie
          ? {
              tiles: tilesFor(g.mode, { piece: selectedPiece, opponentShortName: opponentSide, opponentIsOllie: false, opponentHasMoved }),
              onTile: (id) => useCoach.getState().tile(id as Tile),
              onAsk: (text) => useCoach.getState().ask(text),
            }
          : null,
      badge: g.badge && !practice ? { key: g.badge.key, title: g.badge.title, kicker: g.badge.kicker, tuck: g.badge.tuck, onTap: g.badgeTap, onTucked: g.badgeTucked } : null,
      faceDown: g.faceDown && !practice ? { onTap: g.faceDownTap } : null,
      picker: g.pickerOpen && !practice && !friend ? { current: g.level, onPick: g.pickLevel } : null,
      ladder: g.ladderOffer && g.machine === 'setup' && !friend ? { current: g.level, offered: g.ladderOffer, onPick: g.pickLevel } : null,
      grownup:
        grown && g.settings.moveList && g.record && !practice
          ? {
              opening: opening ? { name: opening.name, eco: opening.eco, idea: openingIdea(opening.name) } : null,
              moves: {
                moves: g.record.plies.map((p) => ({ san: p.san })),
                startMove: Number(g.record.startFen.split(' ')[5] ?? 1) || 1,
                blackFirst: g.record.startFen.split(' ')[1] === 'b',
                viewing: g.viewPly,
                onView: (ply) => g.viewMove(ply),
              },
            }
          : null,
    },
    whisper: grown && g.settings.whisperBar ? (g.whisper ?? { share: 0.5, score: '+0.0' }) : null,
    tray: g.trayOpen
      ? {
          secrets: TRAY_ORDER.map((t) => ({ ...t, found: !!g.secrets.records[t.kind] })),
          stamps: STAMP_CATALOG.map((st) => ({ ...st, found: !!g.saved.stamps?.[st.kind] })),
          onReplay: g.replaySecret,
          onClose: () => g.openTray(false),
        }
      : null,
    knob: { open: g.cornerOpen, blockedDot: coach.mic === 'blocked', onOpen: () => g.setCorner(true), onClose: () => g.setCorner(false) },
    corner: {
      mode: g.mode,
      onMode: g.setMode,
      level: g.level,
      onLevel: g.pickLevel,
      opponent: opponentOf(g),
      onStartOpening: g.settings.ollie ? g.startOpeningLesson : undefined,
      playerName: g.saved.playerName,
      onPlayerName: g.setPlayerName,
      settings: g.settings,
      onSetting: (key, value) => g.setSetting(key, value),
      voice: g.saved.voice,
      onVoice: voice.onVoice,
      mic: coach.mic,
      voices: voice.voices,
      onPlaySample: voice.playSample,
      llm: { ...g.saved.llm, provider: g.saved.llm.provider as CornerProvider },
      onLlm: (patch) => g.updateSaved((s) => ({ ...s, llm: { ...s.llm, ...patch } })),
      llmTest: voice.llmTest,
      onTestLlm: voice.testLlm,
      callsThisHour: voice.callsThisHour(),
      defaultModels: voice.defaultModels,
      canExport: !!g.record && g.record.plies.length > 0,
      onExportPgn: () => exportPgn(),
      onResetSecretsAndPractice: () => {
        g.updateSaved((s) => ({ ...s, secrets: {}, practice: { tiers: {}, pool: [], ready: [] } }));
        useGame.setState((st) => ({ secrets: { ...st.secrets, records: {} } }));
      },
      onResetEverything: () => {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          /* blocked storage: nothing to clear */
        }
        location.reload();
      },
      version: '1.0.0',
    },
    onSound: (name) => playSound(name),
  };

  const interactive =
    orientation === facing &&
    (g.machine === 'playerTurn' || g.machine === 'friendTurn' || g.machine === 'nudgeOpen' || (!!practice && practice.phase === 'waiting')) && !g.demo && !g.cornerOpen;

  return (
    <main className="table" data-layout={layout.mode} style={layout.viewport}>
      <Board
        fen={fen}
        orientation={orientation}
        S={layout.S}
        frame={layout.frame}
        x={layout.board.x}
        y={layout.board.y}
        interactive={interactive}
        selected={g.selected}
        legalTargets={(from: Square) => boardTargets(useGame.getState(), from)}
        isOwnPiece={(sq: Square) => {
          const piece = tryLoad(fen)?.get(sq);
          if (!piece) return false;
          if (practice) return piece.color === fen.split(' ')[1];
          return piece.color === handOf(g);
        }}
        onSelect={(sq) => {
          if (!sq) useCoach.getState().boardTap();
          g.select(sq);
        }}
        onMove={g.move}
        onSound={(name, piece) => playSound(name, piece ? { piece } : undefined)}
        lastMove={lastMoveOf(g)}
        check={status.check}
        marks={coach.marks}
        coordinates={g.settings.coordinates}
        promotion={g.promotion}
        onPromote={g.promote}
        demo={g.demo}
        onDemoEnd={g.endDemo}
        wobble={g.wobble}
        tipped={g.tipped}
        sparkle={g.sparkle}
      />
      <Rail {...props} />
    </main>
  );
}

function exportPgn(): void {
  const rec = useGame.getState().record;
  if (!rec) return;
  const blob = new Blob([toPgn(rec)], { type: 'application/x-chess-pgn' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `little-chess-table-${new Date().toISOString().slice(0, 10)}.pgn`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// keep the board's current FEN reachable for helpers that only have the store
export function liveFen(): string {
  const r = useGame.getState().record;
  return r ? currentFen(r) : '';
}
