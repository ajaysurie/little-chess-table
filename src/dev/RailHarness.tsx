// The rail wired to its dev harness (railScenes.ts): every state of DESIGN.md 2.1 and 8 can be shown
// with ?harness=rail&scene=<name>, and every control does something believable.
import { useEffect, useMemo } from 'react';
import type { SoundName } from '../audio/types';
import type { Layout } from '../layout/computeLayout';
import { nudgePrompt, playAgainPrompt, practiceEndPrompt } from '../rail/PromptButtons';
import { Rail } from '../rail/Rail';
import type { RailProps } from '../rail/Rail';
import { OPPONENTS, tilesFor } from '../rail/railLogic';
import { TRAY_ORDER } from '../rail/SecretsTray';
import { logSound, useHarness } from './harnessStore';
import { SCENES, SCENE_PICKER_STYLE, capturedFromFen, harnessVoices, useRail } from './railScenes';
import type { SceneName } from './railScenes';

const play = (name: SoundName) => logSound(name);

export function RailHarness({ layout, initialScene, showPicker }: { layout: Layout; initialScene: SceneName | null; showPicker: boolean }) {
  const s = useRail();
  const fen = useHarness((h) => h.fen);
  const orientation = useHarness((h) => h.orientation);

  useEffect(() => {
    if (initialScene) useRail.getState().setScene(initialScene);
  }, [initialScene]);

  const captured = useMemo(() => capturedFromFen(fen, orientation), [fen, orientation]);
  const voices = useMemo(() => harnessVoices(), []);
  const settings = s.settings[s.mode];
  const opp = OPPONENTS[s.level];

  const props: RailProps = {
    layout,
    mode: s.mode,
    opponent: {
      level: s.level,
      name: opp.name,
      status: s.status,
      onTokenTap: s.practice === null ? s.tokenTap : undefined,
      practice: s.practice === null ? null : { filled: s.practice },
    },
    // practice is its own position: the live game's captures wait until it is back
    captured: s.practice === null ? { ...captured, onArrive: () => play('tray') } : null,
    card: {
      line: s.line,
      lineKey: s.lineKey,
      activeSentence: s.activeSentence,
      followUp: s.followUp ? { label: s.followUp, onPress: s.followUpPress } : null,
      sidePicker: s.sidePick ? { onPick: s.pickSide } : null,
      owl: { listening: s.listening, sentenceKey: s.sentenceKey || null, nodKey: s.nodKey || null, onTap: s.prompt === 'nudge' ? s.owlTap : undefined },
    },
    ask: {
      state: s.askState,
      micReady: s.micReady,
      tacticDot: s.mode === 'grownup' && settings.pointOutTactics,
      onTap: s.askTap,
      onHoldStart: s.askHoldStart,
      onHoldEnd: s.askHoldEnd,
      onStop: s.askStop,
    },
    prompt:
      s.prompt === 'nudge'
        ? nudgePrompt(s.nudgeRetry, s.nudgeAnyway)
        : s.prompt === 'practice-end'
          ? practiceEndPrompt(s.togglePractice, s.fiveMore)
          : s.prompt === 'play-again'
            ? playAgainPrompt(s.playAgain, s.celebrate)
            : null,
    shelf: {
      inPractice: s.practice !== null,
      newGameNeedsConfirm: s.newGameNeedsConfirm,
      secretsGlintKey: s.secretsGlintKey,
      onTakeBack: s.takeBack,
      onPractice: s.togglePractice,
      onSecrets: s.openTray,
      onNewGame: s.newGame,
    },
    quiet: {
      tiles: s.tilesOpen
        ? {
            tiles: tilesFor(s.mode, { opponentShortName: opp.shortName, opponentIsOllie: s.level === 5, opponentHasMoved: s.opponentMoved, piece: s.safePiece }),
            onTile: s.tile,
            onAsk: s.mode === 'grownup' ? s.askText : undefined,
          }
        : null,
      badge: s.badge ? { key: s.badge.key, title: s.badge.title, tuck: s.badge.tuck, onTap: s.badgeTap, onTucked: s.badgeTucked } : null,
      faceDown: s.faceDown ? { onTap: s.faceDownTap } : null,
      picker: s.pickerOpen ? { current: s.level, onPick: s.pickLevel } : null,
      ladder: s.ladder ? { current: s.level, offered: s.ladder.offered, onPick: s.pickLevel } : null,
      grownup:
        s.mode === 'grownup' && settings.moveList
          ? {
              opening: s.opening,
              moves: { moves: s.moves, viewing: s.viewing, onView: s.viewPly },
            }
          : null,
    },
    whisper: s.mode === 'grownup' && settings.whisperBar ? s.whisper : null,
    tray: s.trayOpen
      ? { secrets: TRAY_ORDER.map((t) => ({ ...t, found: s.found.includes(t.kind) })), onReplay: s.replay, onClose: s.closeTray }
      : null,
    knob: { open: s.cornerOpen, blockedDot: s.mic === 'blocked', onOpen: () => s.knob(true), onClose: () => s.knob(false) },
    corner: {
      opponent: 'computer',
      mode: s.mode,
      onMode: s.setMode,
      playerName: s.playerName,
      onPlayerName: (name) => useRail.setState({ playerName: name }),
      settings,
      onSetting: s.setSetting,
      voice: s.voice,
      onVoice: s.setVoice,
      mic: s.mic,
      voices,
      onPlaySample: (uri) => console.debug(`[voice] sample ${uri ?? 'best'}`),
      llm: s.llm,
      onLlm: s.setLlm,
      llmTest: s.llmTest,
      onTestLlm: s.testLlm,
      callsThisHour: s.callsThisHour,
      // the adapters' defaults (coach/llm/*.ts), shown as placeholders
      defaultModels: { anthropic: 'claude-opus-5-5', openai: 'gpt-6.1-terra', gemini: 'gemini-3.5-flash-lite' },
      canExport: true,
      onExportPgn: () => console.debug('[corner] export PGN'),
      onResetSecretsAndPractice: () => useRail.setState({ found: [] }),
      onResetEverything: () => useRail.getState().setScene('rest'),
      version: '1.0.0',
    },
    onSound: play,
  };

  return (
    <>
      <Rail {...props} />
      {showPicker && (
        <select
          aria-label="Rail scene"
          data-dev-scene-picker=""
          style={SCENE_PICKER_STYLE}
          value={s.scene}
          onChange={(e) => useRail.getState().setScene(e.target.value as SceneName)}
        >
          {SCENES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

/** ?scene=<name>, if it names a scene */
export function sceneFromUrl(params: URLSearchParams): SceneName | null {
  const name = params.get('scene');
  return name && (SCENES as readonly string[]).includes(name) ? (name as SceneName) : null;
}
