// The Grown-Up corner. A wooden panel that slides over
// the rail while the board stays visible; it closes with the knob or a tap on the board. Every value
// is controlled: the corner shows what it is given and reports each change.
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { OPENING_LESSONS } from '../chess/openingLessons';
import type { OpeningLessonId } from '../chess/openingLessons';
import type { Mode } from '../coach/types';
import type { Opponent } from '../game/history';
import type { Rect } from '../layout/computeLayout';
import { rectStyle } from '../layout/computeLayout';
import { LEVELS, OPPONENTS } from '../rail/railLogic';
import type { Level } from '../rail/railLogic';
import { PlayIcon } from '../ui/icons';
import { Pressable } from '../ui/Pressable';
import '../styles/rail.css';
import '../styles/corner.css';

/** The per-mode settings the corner edits; the same fields as `Settings` in game/persistence.ts. */
export interface CornerSettings {
  nudge: boolean;
  nudgePawns: boolean;
  deeperTactics: boolean;
  keepItClose: boolean;
  speak: boolean;
  whisperBar: boolean;
  moveList: boolean;
  coordinates: boolean;
  pointOutTactics: boolean;
  volume: number;
  flipBoard: boolean;
  ollie: boolean;
  ollieWithFriend: boolean;
  flipEachTurn: boolean;
}

export type MicState = 'unsupported' | 'off' | 'ready' | 'blocked';
export type CornerProvider = 'none' | 'builtin' | 'anthropic' | 'openai' | 'gemini' | 'custom';

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
}

export interface CornerVoice {
  /** "Ollie can listen" */
  listen: boolean;
  voiceURI?: string;
  /** speed, multiplied into the mode's rate */
  rate: number;
}

export interface CornerLlm {
  provider: CornerProvider;
  key?: string;
  model?: string;
  url?: string;
}

export type LlmTest = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; message?: string } | { state: 'failed'; message: string };

export interface CornerProps {
  /** landscape: the rail; portrait: the card under the board */
  rect: Rect;
  layoutMode: 'landscape' | 'portrait';
  mode: Mode;
  onMode(mode: Mode): void;
  level?: Level;
  onLevel?(level: Level): void;
  /** who the current game is against: Ollie's switch is kept apart for the two */
  opponent: Opponent;
  onStartOpening?(id: OpeningLessonId): void;
  playerName: string;
  onPlayerName(name: string): void;
  settings: CornerSettings;
  onSetting<K extends keyof CornerSettings>(key: K, value: CornerSettings[K]): void;
  voice: CornerVoice;
  onVoice(patch: Partial<CornerVoice>): void;
  /** turning listening on runs a short test listen in the app; this shows what it found */
  mic: MicState;
  voices: readonly VoiceOption[];
  onPlaySample(voiceURI: string | undefined): void;
  llm: CornerLlm;
  onLlm(patch: Partial<CornerLlm>): void;
  llmTest: LlmTest;
  onTestLlm(): void;
  callsThisHour: number;
  callsPerHour?: number;
  /** shown in the model field when it is empty */
  defaultModels?: Partial<Record<CornerProvider, string>>;
  canExport: boolean;
  onExportPgn(): void;
  onResetSecretsAndPractice(): void;
  onResetEverything(): void;
  version: string;
  onClose(): void;
  exiting?: boolean;
}

const PROVIDERS: { value: CornerProvider; label: string }[] = [
  { value: 'builtin', label: 'Built-in (Ollie AI)' },
  { value: 'none', label: 'Off (offline only)' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'custom', label: 'Custom address' },
];

export function Corner(p: CornerProps) {
  const s = p.settings;
  const set = p.onSetting;
  const ollieKey = p.opponent === 'friend' ? 'ollieWithFriend' : 'ollie';
  return (
    <>
      <div className={`corner-catcher${p.exiting ? ' exiting' : ''}`} aria-hidden="true" onPointerDown={() => p.onClose()} />
      <section
        className={`corner ${p.layoutMode}${p.exiting ? ' exiting' : ''}`}
        data-testid="corner"
        style={rectStyle(p.rect)}
        role="dialog"
        aria-label="Settings"
      >
        <span className="corner-grain" aria-hidden="true" />
        <header className="corner-head">
          <h2 className="corner-title">Settings</h2>
          <p className="corner-hint">Tap × to close.</p>
        </header>
        <div className="corner-scroll">
          <Section title="Mode & strength">
            <div className="who">
              <Pressable className={`who-button${p.mode === 'kid' ? ' on' : ''}`} aria-pressed={p.mode === 'kid'} testId="mode-kid" onPress={() => p.onMode('kid')}>
                {p.playerName.trim() || 'Kid'}
              </Pressable>
              <Pressable
                className={`who-button${p.mode === 'grownup' ? ' on' : ''}`}
                aria-pressed={p.mode === 'grownup'}
                testId="mode-grownup"
                onPress={() => p.onMode('grownup')}
              >
                Grown-up
              </Pressable>
            </div>
            {p.level !== undefined && p.onLevel && (
              <div className="corner-field">
                <span className="corner-field-label">Opponent strength</span>
                <div className="level-grid" role="group" aria-label="Opponent strength">
                  {LEVELS.map((lv) => (
                    <Pressable
                      key={lv}
                      className={`level-pill${p.level === lv ? ' on' : ''}`}
                      aria-pressed={p.level === lv}
                      testId={`corner-level-${lv}`}
                      onPress={() => p.onLevel?.(lv)}
                    >
                      <span className="level-pill-num">{lv === 6 ? 'Max' : `L${lv}`}</span>
                      <span className="level-pill-sub">{lv === 6 ? 'Full SF' : OPPONENTS[lv].subtitle}</span>
                    </Pressable>
                  ))}
                </div>
              </div>
            )}
            <label className="corner-field">
              <span className="corner-field-label">Player's name</span>
              <input
                className="text-input"
                type="text"
                value={p.playerName}
                placeholder="Optional"
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => p.onPlayerName(e.target.value)}
              />
            </label>
          </Section>

          {p.onStartOpening && (
            <Section title="Learn an opening">
              <p className="note">Walk through the first 4–5 moves of a classic opening, then play on from there.</p>
              <div className="lesson-grid" role="group" aria-label="Learn an opening">
                {OPENING_LESSONS.map((lesson) => (
                  <Pressable
                    key={lesson.id}
                    className="level-pill"
                    testId={`corner-lesson-${lesson.id}`}
                    onPress={() => p.onStartOpening?.(lesson.id)}
                  >
                    <span className="level-pill-num">{lesson.name}</span>
                    <span className="level-pill-sub">{lesson.side === 'w' ? 'White' : 'Black'} · {lesson.eco}</span>
                  </Pressable>
                ))}
              </div>
            </Section>
          )}

          <Section title="Ollie">
            <Toggle
              label="Ollie coaches"
              note={p.opponent === 'friend' ? 'With a friend, he helps the side that was picked at the start.' : 'Off: no hints, no nudges, only the board.'}
              on={s[ollieKey]}
              onChange={(v) => set(ollieKey, v)}
              testId="set-ollie"
            />
            {s[ollieKey] && <Toggle label="Look-closer nudge" on={s.nudge} onChange={(v) => set('nudge', v)} testId="set-nudge" />}
            {s[ollieKey] && s.nudge && (
              <div className="sub">
                <Segmented
                  value={s.nudgePawns ? 'pawns' : 'pieces'}
                  options={[
                    { value: 'pieces', label: 'Pieces only' },
                    { value: 'pawns', label: 'Pawns too' },
                  ]}
                  onChange={(v) => set('nudgePawns', v === 'pawns')}
                />
                <Toggle label="Deeper tactics" note="Also speaks up when a move loses a lot later on." on={s.deeperTactics} onChange={(v) => set('deeperTactics', v)} />
              </div>
            )}
            <Toggle label="Keep it close" note="Levels 1 and 2 go easier when the player falls behind." on={s.keepItClose} onChange={(v) => set('keepItClose', v)} />
            <Toggle label="Ollie's voice" on={s.speak} onChange={(v) => set('speak', v)} testId="set-voice" />
            {s.speak && (
              <div className="sub">
                <div className="voice-row">
                  <select
                    className="select"
                    aria-label="Voice"
                    value={p.voice.voiceURI ?? ''}
                    onChange={(e) => p.onVoice({ voiceURI: e.target.value || undefined })}
                  >
                    <option value="">Ollie's natural voice (default)</option>
                    {p.voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                  <Pressable className="small-button" aria-label="Play sample" onPress={() => p.onPlaySample(p.voice.voiceURI)}>
                    <PlayIcon size={18} stroke={2} />
                    Play sample
                  </Pressable>
                </div>
                <Slider label="Speed" min={0.7} max={1.3} step={0.05} value={p.voice.rate} onChange={(v) => p.onVoice({ rate: v })} format={(v) => `${v.toFixed(2)}x`} />
              </div>
            )}
            <Toggle
              label="Ollie can listen"
              on={p.voice.listen && p.mic !== 'unsupported'}
              disabled={p.mic === 'unsupported'}
              onChange={(v) => p.onVoice({ listen: v })}
              testId="set-listen"
              note={
                p.mic === 'unsupported'
                  ? 'This browser cannot listen. The question tiles do the work.'
                  : p.mic === 'blocked'
                    ? 'The microphone was blocked. Allow it for this site in Settings, then turn this on again.'
                    : undefined
              }
            />
            <p className="privacy">When Ollie listens, the browser may send the sound to its speech service to turn it into words. This app keeps no audio.</p>
            <Toggle label="Point out tactics" note="A small brass dot on Ask Ollie when a tactic is there." on={s.pointOutTactics} onChange={(v) => set('pointOutTactics', v)} />
          </Section>

          <Section title="Board">
            <Toggle label="Whisper bar" on={s.whisperBar} onChange={(v) => set('whisperBar', v)} testId="set-whisper" />
            <Toggle label="Move list and opening name" on={s.moveList} onChange={(v) => set('moveList', v)} testId="set-moves" />
            <Toggle label="Coordinates" on={s.coordinates} onChange={(v) => set('coordinates', v)} />
            <Toggle label="Flip board" on={s.flipBoard} onChange={(v) => set('flipBoard', v)} />
            <Toggle label="Flip each turn" note="With a friend: the board turns to face whoever moves next." on={s.flipEachTurn} onChange={(v) => set('flipEachTurn', v)} testId="set-flip-turn" />
            <Slider label="Sound volume" min={0} max={1} step={0.05} value={s.volume} onChange={(v) => set('volume', v)} format={(v) => `${Math.round(v * 100)}%`} />
          </Section>

          <Section title="Smarter Ollie">
            <p className="note">Optional. A language model words Ollie's answers more naturally. The facts still come from the engine.</p>
            <label className="corner-field">
              <span className="corner-field-label">Provider</span>
              <select className="select" value={p.llm.provider} onChange={(e) => p.onLlm({ provider: e.target.value as CornerProvider })} data-testid="llm-provider">
                {PROVIDERS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {p.llm.provider !== 'none' && (
              <>
                {p.llm.provider === 'builtin' ? (
                  <p className="note">Uses this site's built-in coach when online, and falls back to offline lines automatically.</p>
                ) : (
                  <>
                    {p.llm.provider === 'custom' && (
                      <label className="corner-field">
                        <span className="corner-field-label">Address</span>
                        <input
                          className="text-input"
                          type="url"
                          inputMode="url"
                          placeholder="https://..."
                          value={p.llm.url ?? ''}
                          autoComplete="off"
                          spellCheck={false}
                          onChange={(e) => p.onLlm({ url: e.target.value })}
                        />
                      </label>
                    )}
                    <label className="corner-field">
                      <span className="corner-field-label">Key</span>
                      <input
                        className="text-input"
                        type="password"
                        value={p.llm.key ?? ''}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => p.onLlm({ key: e.target.value })}
                      />
                    </label>
                    <p className="note">Use a key with a low spending limit. Anyone holding this device can use it.</p>
                    <label className="corner-field">
                      <span className="corner-field-label">Model</span>
                      <input
                        className="text-input"
                        type="text"
                        placeholder={p.defaultModels?.[p.llm.provider] ?? ''}
                        value={p.llm.model ?? ''}
                        autoComplete="off"
                        spellCheck={false}
                        onChange={(e) => p.onLlm({ model: e.target.value })}
                      />
                    </label>
                  </>
                )}
                <div className="test-row">
                  <Pressable className="small-button" disabled={p.llmTest.state === 'testing'} onPress={p.onTestLlm} testId="llm-test">
                    {p.llmTest.state === 'testing' ? 'Testing' : 'Test'}
                  </Pressable>
                  <span className={`test-result ${p.llmTest.state}`} role="status">
                    {p.llmTest.state === 'ok' ? (p.llmTest.message ?? 'It works.') : p.llmTest.state === 'failed' ? p.llmTest.message : ''}
                  </span>
                </div>
                <p className="note">
                  Calls this hour: {p.callsThisHour} of {p.callsPerHour ?? 40}
                </p>
              </>
            )}
          </Section>

          <Section title="Data">
            <Pressable className="small-button wide" disabled={!p.canExport} onPress={p.onExportPgn}>
              Export last game (PGN)
            </Pressable>
            <TwoTap label="Reset secrets and practice" onConfirm={p.onResetSecretsAndPractice} />
            <TwoTap label="Reset everything" onConfirm={p.onResetEverything} />
          </Section>

          <Section title="About">
            <p className="note">Little Chess Table, version {p.version}</p>
            <p className="note">
              Free software under GPL-3.0. Source:{' '}
              <a href="https://github.com/ajaysurie/little-chess-table" target="_blank" rel="noreferrer">
                github.com/ajaysurie/little-chess-table
              </a>
            </p>
            <ul className="licences">
              <li>
                <strong>Stockfish 19</strong>, GPL-3.0. Stockfish is free software: you can share and change it under the GNU General Public
                License, version 3, as published by the Free Software Foundation. It comes with no warranty.
              </li>
              <li>
                <strong>chess.js</strong>, BSD-2-Clause.
              </li>
              <li>
                <strong>Fraunces and Andika</strong> fonts, SIL Open Font License 1.1.
              </li>
              <li>
                <strong>Opening names</strong> from lichess chess-openings, CC0-1.0.
              </li>
              <li>The artwork and the pieces were made for this app.</li>
            </ul>
          </Section>
        </div>
      </section>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="corner-section">
      <h3 className="section-title">{title}</h3>
      {children}
    </section>
  );
}

function Toggle({ label, note, on, onChange, disabled, testId }: { label: string; note?: string; on: boolean; onChange(v: boolean): void; disabled?: boolean; testId?: string }) {
  return (
    <div className={`toggle-row${disabled ? ' disabled' : ''}`}>
      <div className="toggle-text">
        <span className="toggle-label">{label}</span>
        {note && <span className="toggle-note">{note}</span>}
      </div>
      <button
        type="button"
        className={on ? 'switch on' : 'switch'}
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        data-testid={testId}
        onClick={() => onChange(!on)}
      >
        <span className="switch-knob" />
      </button>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'seg on' : 'seg'} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, min, max, step, value, onChange, format }: { label: string; min: number; max: number; step: number; value: number; onChange(v: number): void; format(v: number): string }) {
  return (
    <label className="slider-row">
      <span className="toggle-label">{label}</span>
      <input
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="slider-value">{format(value)}</span>
    </label>
  );
}

/** A reset that needs a second tap within 3 seconds. */
function TwoTap({ label, onConfirm }: { label: string; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <Pressable
      className={armed ? 'small-button wide armed' : 'small-button wide'}
      onPress={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? 'Tap again to reset' : label}
    </Pressable>
  );
}
