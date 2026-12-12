// Every coach mark (DESIGN.md 3.6) as SVG in two layers: one under the pieces (tints, glow, rings,
// dots, focus, box, legal dots) and one over them (guard lines, arrows, trail, step numbers, the
// shimmer's gleam). Sizes are fractions of S. Every coach mark has a cream casing and a soft shadow.
import type { Color, Square } from '../chess/types';
import type { Mark, MarkType } from '../coach/types';
import { arrowShape, outlineSegments, squareCentre, squareOrigin } from './geometry';
import type { LegalTarget } from './types';

const CREAM = '#FBF6EA';
const INK = '#33241A';
const SAGE = '#4E8059';
const TERRACOTTA = '#B8452F';
const BRASS = '#BF7C10';
const LAST_MOVE = 'rgba(236,186,92,0.30)';
/** the warm light around an idea arrow */
const GLOW = '#E9A93A';

/** shared SVG definitions; ids are made unique per board */
export interface MarkDefs {
  shadow: string;
  glow: string;
  dangerHalo: string;
  targetHalo: string;
  checkGlow: string;
  hoverDisc: string;
  shimmerBand: string;
  shimmerGlow: string;
}

export function markDefIds(uid: string): MarkDefs {
  const id = (n: string) => `${uid}-${n}`;
  return {
    shadow: id('shadow'),
    glow: id('glow'),
    dangerHalo: id('danger-halo'),
    targetHalo: id('target-halo'),
    checkGlow: id('check-glow'),
    hoverDisc: id('hover-disc'),
    shimmerBand: id('shimmer-band'),
    shimmerGlow: id('shimmer-glow'),
  };
}

/** The defs every mark refers to. Rendered once inside the board. */
export function MarkDefsSvg({ ids, S }: { ids: MarkDefs; S: number }) {
  const halo = (id: string, color: string) => (
    <radialGradient id={id}>
      <stop offset="0" stopColor={color} stopOpacity="0" />
      <stop offset="0.5" stopColor={color} stopOpacity="0.05" />
      <stop offset={0.39 / 0.47} stopColor={color} stopOpacity="0.42" />
      <stop offset="1" stopColor={color} stopOpacity="0" />
    </radialGradient>
  );
  return (
    <svg className="mark-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id={ids.shadow} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="1.5" stdDeviation="0.8" floodColor="#2A1B12" floodOpacity="0.35" />
        </filter>
        <filter id={ids.glow} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={Math.max(2.5, 0.085 * S)} />
        </filter>
        {halo(ids.dangerHalo, '#C8553D')}
        {halo(ids.targetHalo, BRASS)}
        <radialGradient id={ids.checkGlow}>
          <stop offset="0" stopColor={TERRACOTTA} stopOpacity="0.45" />
          <stop offset="0.55" stopColor={TERRACOTTA} stopOpacity="0.26" />
          <stop offset="1" stopColor={TERRACOTTA} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={ids.hoverDisc}>
          <stop offset="0" stopColor={INK} stopOpacity="0.12" />
          <stop offset="0.5" stopColor={INK} stopOpacity="0.11" />
          <stop offset="0.8" stopColor={INK} stopOpacity="0.05" />
          <stop offset="1" stopColor={INK} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ids.shimmerBand} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#DDEBD6" stopOpacity="0" />
          <stop offset="0.5" stopColor="#EAF3E4" stopOpacity="0.62" />
          <stop offset="1" stopColor="#DDEBD6" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={ids.shimmerGlow}>
          <stop offset="0" stopColor={SAGE} stopOpacity="0.34" />
          <stop offset="0.7" stopColor={SAGE} stopOpacity="0.16" />
          <stop offset="1" stopColor={SAGE} stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
}

const ARROWS: MarkType[] = ['arrow-idea', 'arrow-attack'];

/** At most 3 danger rings, 2 arrows, 4 guard lines and 8 dots at once (3.6). */
export function limitMarks(marks: readonly Mark[]): Mark[] {
  const counts = { danger: 0, arrow: 0, guard: 0, dot: 0 };
  const out: Mark[] = [];
  for (const m of marks) {
    if (m.type === 'danger' && counts.danger++ >= 3) continue;
    if (ARROWS.includes(m.type) && counts.arrow++ >= 2) continue;
    if (m.type === 'guard' && counts.guard++ >= 4) continue;
    if ((m.type === 'safe' || m.type === 'unsafe') && counts.dot++ >= 8) continue;
    out.push(m);
  }
  return out;
}

export function markKey(m: Mark): string {
  return `${m.type}:${m.from ?? ''}:${m.to ?? ''}:${m.square ?? ''}:${m.squares?.join(',') ?? ''}:${m.n ?? ''}:${m.piece ?? ''}:${m.faint ? 'f' : ''}`;
}

interface Geo {
  S: number;
  orientation: Color;
}

function centre(sq: Square, g: Geo) {
  return squareCentre(sq, g.S, g.orientation);
}

// ---------- under the pieces ----------

export interface MarksUnderProps extends Geo {
  ids: MarkDefs;
  marks: readonly Mark[];
  lastMove?: { from: Square; to: Square } | null;
  check?: Square | null;
  selected?: Square | null;
  legal?: readonly LegalTarget[];
  hover?: Square | null;
}

export function MarksUnder({ S, orientation, ids, marks, lastMove, check, selected, legal, hover }: MarksUnderProps) {
  const g = { S, orientation };
  const size = 8 * S;
  const checks = new Set<Square>();
  if (check) checks.add(check);
  for (const m of marks) if (m.type === 'check' && m.square) checks.add(m.square);
  const coach = marks.filter((m) => m.type !== 'check');
  return (
    <svg className="marks marks-under" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {lastMove &&
        [lastMove.from, lastMove.to].map((sq) => {
          const o = squareOrigin(sq, S, orientation);
          return <rect key={`last-${sq}`} className="last-move" x={o.x} y={o.y} width={S} height={S} fill={LAST_MOVE} />;
        })}
      {[...checks].map((sq) => {
        const c = centre(sq, g);
        return <circle key={`check-${sq}`} className="mark-fade check-glow" data-square={sq} cx={c.x} cy={c.y} r={0.5 * S} fill={`url(#${ids.checkGlow})`} />;
      })}
      {selected && <SelectionRing square={selected} g={g} shadow={ids.shadow} />}
      <g filter={`url(#${ids.shadow})`}>
        {coach.map((m) => (
          <UnderMark key={markKey(m)} m={m} g={g} ids={ids} />
        ))}
      </g>
      {hover && (
        <circle className="hover-disc" cx={centre(hover, g).x} cy={centre(hover, g).y} r={0.95 * S} fill={`url(#${ids.hoverDisc})`} />
      )}
      {legal?.map((t) => {
        const c = centre(t.to, g);
        const big = t.to === hover;
        return t.capture ? (
          <g key={`legal-${t.to}`} data-testid={`legal-${t.to}`} className="legal legal-ring mark-fade" data-square={t.to}>
            <circle cx={c.x} cy={c.y} r={0.44 * S} fill="none" stroke={CREAM} strokeOpacity={0.55} strokeWidth={(big ? 0.12 : 0.095) * S} />
            <circle cx={c.x} cy={c.y} r={0.44 * S} fill="none" stroke={BRASS} strokeOpacity={big ? 0.9 : 0.68} strokeWidth={(big ? 0.085 : 0.065) * S} />
          </g>
        ) : (
          <circle key={`legal-${t.to}`} data-testid={`legal-${t.to}`} className="legal legal-dot mark-fade" data-square={t.to} cx={c.x} cy={c.y} r={(big ? 0.14 * 1.4 : 0.14) * S} fill={INK} fillOpacity={0.22} />
        );
      })}
    </svg>
  );
}

function SelectionRing({ square, g, shadow }: { square: Square; g: Geo; shadow: string }) {
  const o = squareOrigin(square, g.S, g.orientation);
  // inset 3px, radius 6, stroke 4px, brass at 90%; drawn on the stroke centre line
  const inset = 3 + 2;
  return (
    <g className="selection-ring mark-fade" data-square={square} filter={`url(#${shadow})`}>
      <rect x={o.x + inset} y={o.y + inset} width={g.S - 2 * inset} height={g.S - 2 * inset} rx={4} fill="none" stroke={CREAM} strokeOpacity={0.75} strokeWidth={6.5} />
      <rect x={o.x + inset} y={o.y + inset} width={g.S - 2 * inset} height={g.S - 2 * inset} rx={4} fill="none" stroke={BRASS} strokeOpacity={0.9} strokeWidth={4} />
    </g>
  );
}

function UnderMark({ m, g, ids }: { m: Mark; g: Geo; ids: MarkDefs }) {
  const S = g.S;
  switch (m.type) {
    case 'danger':
    case 'target': {
      if (!m.square) return null;
      const c = centre(m.square, g);
      const danger = m.type === 'danger';
      const color = danger ? TERRACOTTA : BRASS;
      return (
        <g className={`mark-fade mark-ring mark-${m.type}`} data-testid={`mark-${m.type}`} data-square={m.square}>
          <g className={danger ? 'ring-breathe' : undefined} style={{ transformOrigin: `${c.x}px ${c.y}px` }}>
            <circle cx={c.x} cy={c.y} r={0.47 * S} fill={`url(#${danger ? ids.dangerHalo : ids.targetHalo})`} />
            <circle cx={c.x} cy={c.y} r={0.43 * S} fill="none" stroke={CREAM} strokeWidth={0.075 * S} />
            <circle cx={c.x} cy={c.y} r={0.43 * S} fill="none" stroke={color} strokeWidth={0.045 * S} />
          </g>
        </g>
      );
    }
    case 'safe': {
      if (!m.square) return null;
      const c = centre(m.square, g);
      return (
        <g className="mark-fade mark-dot" data-testid="mark-safe" data-square={m.square}>
          <circle cx={c.x} cy={c.y} r={0.18 * S} fill={CREAM} />
          <circle cx={c.x} cy={c.y} r={0.15 * S} fill={SAGE} />
        </g>
      );
    }
    case 'unsafe': {
      if (!m.square) return null;
      const c = centre(m.square, g);
      return (
        <g className="mark-fade mark-dot" data-testid="mark-unsafe" data-square={m.square}>
          <circle cx={c.x} cy={c.y} r={0.15 * S} fill="none" stroke={CREAM} strokeWidth={0.1 * S} />
          <circle cx={c.x} cy={c.y} r={0.15 * S} fill="none" stroke={TERRACOTTA} strokeWidth={0.04 * S} />
        </g>
      );
    }
    case 'focus': {
      if (!m.square) return null;
      const o = squareOrigin(m.square, S, g.orientation);
      const inset = 5;
      const rect = { x: o.x + inset, y: o.y + inset, width: S - 2 * inset, height: S - 2 * inset, rx: 5 };
      return (
        <g className="mark-fade mark-focus" data-testid="mark-focus" data-square={m.square}>
          <rect {...rect} className="focus-glow" fill="none" stroke={GLOW} strokeWidth={0.1 * S} filter={`url(#${ids.glow})`} />
          <rect {...rect} fill="none" stroke={CREAM} strokeWidth={7.5} />
          <rect {...rect} fill="none" stroke={BRASS} strokeWidth={4.5} />
        </g>
      );
    }
    case 'box': {
      const squares = m.squares ?? (m.square ? [m.square] : []);
      if (!squares.length) return null;
      const segs = outlineSegments(squares, S, g.orientation);
      return (
        <g className="mark-fade mark-box" data-testid="mark-box">
          {squares.map((sq) => {
            const o = squareOrigin(sq, S, g.orientation);
            return <rect key={sq} x={o.x} y={o.y} width={S} height={S} fill={SAGE} fillOpacity={0.05} />;
          })}
          {segs.map(([x1, y1, x2, y2], i) => (
            <line key={`c${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={CREAM} strokeWidth={0.11 * S} strokeLinecap="round" />
          ))}
          {segs.map(([x1, y1, x2, y2], i) => (
            <line key={`s${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={SAGE} strokeWidth={0.055 * S} strokeLinecap="round" />
          ))}
        </g>
      );
    }
    case 'shimmer': {
      const squares = m.squares ?? (m.square ? [m.square] : []);
      return (
        <g className="mark-shimmer-glow" data-testid="mark-shimmer">
          {squares.map((sq, i) => {
            const c = centre(sq, g);
            return (
              <circle key={sq} className="shimmer-glow" style={{ animationDelay: `${i * 70}ms` }} cx={c.x} cy={c.y} r={0.5 * S} fill={`url(#${ids.shimmerGlow})`} />
            );
          })}
        </g>
      );
    }
    default:
      return null;
  }
}

// ---------- over the pieces ----------

export interface MarksOverProps extends Geo {
  ids: MarkDefs;
  uid: string;
  marks: readonly Mark[];
}

export function MarksOver({ S, orientation, ids, uid, marks }: MarksOverProps) {
  const g = { S, orientation };
  const size = 8 * S;
  const order: MarkType[] = ['guard', 'arrow-attack', 'arrow-idea', 'trail', 'step', 'shimmer'];
  const sorted = [...marks].filter((m) => order.includes(m.type)).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
  return (
    <svg className="marks marks-over" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      {sorted.map((m) => (
        <OverMark key={markKey(m)} m={m} g={g} ids={ids} uid={uid} />
      ))}
    </svg>
  );
}

function OverMark({ m, g, ids, uid }: { m: Mark; g: Geo; ids: MarkDefs; uid: string }) {
  const S = g.S;
  switch (m.type) {
    case 'arrow-idea':
    case 'arrow-attack': {
      if (!m.from || !m.to || m.from === m.to) return null;
      const kind = m.type === 'arrow-idea' ? 'idea' : 'attack';
      const color = kind === 'idea' ? BRASS : TERRACOTTA;
      const a = arrowShape(m.from, m.to, S, g.orientation);
      const w = 0.15 * S;
      const casing = 0.035 * S;
      const headOrigin = { transformOrigin: `${a.base.x}px ${a.base.y}px` };
      return (
        <g
          className={`mark-arrow arrow-${kind}${m.faint ? ' arrow-faint' : ''}`}
          data-testid="mark-arrow"
          data-kind={kind}
          data-from={m.from}
          data-to={m.to}
          data-faint={m.faint ? 'true' : undefined}
          opacity={m.faint ? 0.42 : undefined}
        >
          {kind === 'idea' && !m.faint && (
            <g className="arrow-glow" filter={`url(#${ids.glow})`}>
              <path d={a.shaft} fill="none" stroke={GLOW} strokeWidth={w + 6 * casing} strokeLinecap="round" strokeLinejoin="round" />
              <path d={a.head} fill={GLOW} stroke={GLOW} strokeWidth={6 * casing} strokeLinejoin="round" />
            </g>
          )}
          <g filter={`url(#${ids.shadow})`}>
            <path className="arrow-shaft" pathLength={1} d={a.shaft} fill="none" stroke={CREAM} strokeWidth={w + 2 * casing} strokeLinecap="round" strokeLinejoin="round" />
            <path className="arrow-head" style={headOrigin} d={a.head} fill={CREAM} stroke={CREAM} strokeWidth={2 * casing + 0.02 * S} strokeLinejoin="round" />
            <path className="arrow-shaft" pathLength={1} d={a.shaft} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
            <path className="arrow-head" style={headOrigin} d={a.head} fill={color} stroke={color} strokeWidth={0.02 * S} strokeLinejoin="round" />
          </g>
        </g>
      );
    }
    case 'guard': {
      if (!m.from || !m.to) return null;
      const a = centre(m.from, g);
      const b = centre(m.to, g);
      const d = `M${a.x},${a.y} L${b.x},${b.y}`;
      return (
        <g className="mark-guard" data-testid="mark-guard" data-from={m.from} data-to={m.to} filter={`url(#${ids.shadow})`}>
          <path className="guard-line" pathLength={1} d={d} stroke={CREAM} strokeWidth={0.13 * S} strokeLinecap="round" fill="none" />
          <path className="guard-line" pathLength={1} d={d} stroke={SAGE} strokeWidth={0.075 * S} strokeLinecap="round" fill="none" />
          {[a, b].map((p, i) => (
            <g key={i} className={i === 0 ? 'guard-knot' : 'guard-knot guard-knot-end'} style={{ transformOrigin: `${p.x}px ${p.y}px` }}>
              <circle cx={p.x} cy={p.y} r={0.085 * S + 0.03 * S} fill={CREAM} />
              <circle cx={p.x} cy={p.y} r={0.085 * S} fill={SAGE} />
            </g>
          ))}
        </g>
      );
    }
    case 'trail': {
      if (!m.from || !m.to) return null;
      const a = centre(m.from, g);
      const b = centre(m.to, g);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(2, Math.round(len / (0.25 * S)));
      const dots = [];
      for (let i = 0; i <= n; i++) dots.push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
      return (
        <g className="mark-trail" data-testid="mark-trail" data-from={m.from} data-to={m.to} filter={`url(#${ids.shadow})`}>
          {dots.map((p, i) => (
            <g key={i} className="trail-dot" style={{ animationDelay: `${i * 45}ms` }}>
              <circle cx={p.x} cy={p.y} r={0.07 * S} fill={CREAM} />
              <circle cx={p.x} cy={p.y} r={0.046 * S} fill="#6B5644" />
            </g>
          ))}
        </g>
      );
    }
    case 'step': {
      if (!m.square) return null;
      const o = squareOrigin(m.square, S, g.orientation);
      const c = { x: o.x + 0.2 * S, y: o.y + 0.2 * S };
      return (
        <g className="mark-fade mark-step" data-testid="mark-step" data-square={m.square} filter={`url(#${ids.shadow})`} style={{ transformOrigin: `${c.x}px ${c.y}px` }}>
          <circle cx={c.x} cy={c.y} r={0.19 * S} fill={CREAM} />
          <circle cx={c.x} cy={c.y} r={0.16 * S} fill={BRASS} />
          <text x={c.x} y={c.y} dy="0.35em" textAnchor="middle" className="step-numeral" fontSize={0.21 * S} fill={CREAM}>
            {m.n ?? 1}
          </text>
        </g>
      );
    }
    case 'shimmer': {
      const squares = m.squares ?? (m.square ? [m.square] : []);
      return (
        <g className="mark-shimmer">
          {squares.map((sq, i) => {
            const o = squareOrigin(sq, S, g.orientation);
            const clip = `${uid}-shimmer-${sq}`;
            return (
              <g key={sq}>
                <clipPath id={clip}>
                  <rect x={o.x + 2} y={o.y + 2} width={S - 4} height={S - 4} rx={6} />
                </clipPath>
                <g clipPath={`url(#${clip})`}>
                  <rect
                    className="shimmer-band"
                    style={{ animationDelay: `${i * 70}ms`, transformOrigin: `${o.x}px ${o.y}px` }}
                    x={o.x - 0.35 * S}
                    y={o.y - 0.5 * S}
                    width={0.7 * S}
                    height={2 * S}
                    fill={`url(#${ids.shimmerBand})`}
                  />
                </g>
              </g>
            );
          })}
        </g>
      );
    }
    default:
      return null;
  }
}
