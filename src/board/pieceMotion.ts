// Moves the piece elements (DESIGN.md 3.7). React decides which pieces exist; this controller decides
// where each one is drawn, frame by frame, with the one spring. Only transform and opacity change.
import type { Color, PieceSymbol, Square } from '../chess/types';
import { fileOf, rankOf, squareOrigin } from './geometry';
import { motionPrefs } from './motion';
import type { TrackResult } from './pieceTracker';
import { SPRINGS, easeInOut, runSpring, runTween } from './spring';
import type { SpringConfig, SpringHandle } from './spring';
import type { BoardSound, PieceCode, Point } from './types';
import { TOUCH_LIFT_S } from './pointerMachine';
import type { PointerKind } from './pointerMachine';

/** the rise of a tapped piece and of a piece in hand (3.7: scale 1.12 at 6px) */
export const SELECT_RISE = 4;
export const DRAG_RISE = 6;

type Layer = 'rest' | 'moving' | 'hand';
const PIECE_Z: Record<Layer, number> = { rest: 6, moving: 10, hand: 12 };
const SHADOW_Z: Record<Layer, number> = { rest: 5, moving: 9, hand: 11 };

interface Item {
  id: string;
  code: PieceCode;
  square: Square;
  /** ground position: top-left of the square-sized box, field pixels */
  x: number;
  y: number;
  /** lift in px */
  rise: number;
  /** extra scale at mid glide */
  swell: number;
  /** opacity multiplier for appearing and captured pieces */
  fade: number;
  /** scale multiplier for a captured piece (to 0.86) */
  shrink: number;
  layer: Layer;
  root: HTMLElement | null;
  shadow: HTMLElement | null;
  contact: SVGElement | null;
  ambient: SVGElement | null;
  lifted: SVGElement | null;
  pos: SpringHandle | null;
  lift: SpringHandle | null;
  liftTarget: number;
  fx: { stop(): void } | null;
  offsetRun: SpringHandle | null;
  dragging: boolean;
  pointer: Point | null;
  offset: Point;
  pendingDrop: Square | null;
  dropTimer: ReturnType<typeof setTimeout> | null;
  /** the next move of this piece is a return home (the home spring and the tok) */
  returning: boolean;
  exiting: boolean;
}

export interface MotionEvents {
  sound(name: BoardSound, piece: PieceSymbol): void;
  /** a capture landed on this square: the ripple and the wood dust */
  dust(square: Square): void;
  /** a removed piece has finished fading out and can leave the DOM; `captured` when a move took it */
  gone(id: string, code: PieceCode, square: Square, captured: boolean): void;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

export class PieceMotion {
  private items = new Map<string, Item>();
  private refs = new Map<string, (el: Element | null) => void>();
  private S = 80;
  private orientation: Color = 'w';
  private selected: Square | null = null;

  constructor(
    private events: MotionEvents,
    S = 80,
    orientation: Color = 'w',
  ) {
    this.S = S;
    this.orientation = orientation;
  }

  setEvents(events: MotionEvents): void {
    this.events = events;
  }

  /** New square size or orientation: everything jumps to its square at once. */
  setGeometry(S: number, orientation: Color): void {
    if (S === this.S && orientation === this.orientation) return;
    this.S = S;
    this.orientation = orientation;
    for (const item of this.items.values()) {
      this.stopAll(item);
      item.dragging = false;
      item.pendingDrop = null;
      item.swell = 0;
      item.layer = 'rest';
      item.rise = item.liftTarget = item.square === this.selected && !item.exiting ? SELECT_RISE : 0;
      this.placeAt(item, item.square);
    }
  }

  /**
   * A stable ref callback for one part of a piece: its root element or its board shadow. The callback
   * stays the same for the piece's whole life, and a piece whose elements detach is only forgotten
   * after the commit, so a re-attach (React strict mode does one) keeps its motion state.
   */
  ref(id: string, part: 'root' | 'shadow'): (el: Element | null) => void {
    const key = `${id}:${part}`;
    let fn = this.refs.get(key);
    if (!fn) {
      fn = (el: Element | null) => {
        let item = this.items.get(id);
        if (el instanceof HTMLElement) {
          if (!item) item = this.create(id, el);
          if (part === 'root') item.root = el;
          else {
            item.shadow = el;
            item.contact = el.querySelector<SVGElement>('.ps-contact');
            item.ambient = el.querySelector<SVGElement>('.ps-ambient');
            item.lifted = el.querySelector<SVGElement>('.ps-lift');
          }
          this.apply(item);
        } else if (item) {
          if (part === 'root') item.root = null;
          else item.shadow = item.contact = item.ambient = item.lifted = null;
          if (!item.root && !item.shadow) this.forgetLater(id);
        }
      };
      this.refs.set(key, fn);
    }
    return fn;
  }

  private forgetLater(id: string): void {
    setTimeout(() => {
      const item = this.items.get(id);
      if (!item || item.root || item.shadow) return;
      this.stopAll(item);
      if (item.dropTimer) clearTimeout(item.dropTimer);
      this.items.delete(id);
      this.refs.delete(`${id}:root`);
      this.refs.delete(`${id}:shadow`);
    }, 0);
  }

  private create(id: string, el: HTMLElement): Item {
    const square = (el.dataset.sq ?? 'a1') as Square;
    const o = squareOrigin(square, this.S, this.orientation);
    const rise = square === this.selected ? SELECT_RISE : 0;
    const item: Item = {
      id,
      code: (el.dataset.piece ?? 'wp') as PieceCode,
      square,
      x: o.x,
      y: o.y,
      rise,
      liftTarget: rise,
      swell: 0,
      fade: 1,
      shrink: 1,
      layer: 'rest',
      root: null,
      shadow: null,
      contact: null,
      ambient: null,
      lifted: null,
      pos: null,
      lift: null,
      fx: null,
      offsetRun: null,
      dragging: false,
      pointer: null,
      offset: { x: 0, y: 0 },
      pendingDrop: null,
      dropTimer: null,
      returning: false,
      exiting: el.dataset.exiting === '1',
    };
    this.items.set(id, item);
    return item;
  }

  private stopAll(item: Item): void {
    item.pos?.stop();
    item.lift?.stop();
    item.fx?.stop();
    item.offsetRun?.stop();
    item.pos = item.lift = item.fx = item.offsetRun = null;
  }

  private placeAt(item: Item, sq: Square): void {
    const o = squareOrigin(sq, this.S, this.orientation);
    item.x = o.x;
    item.y = o.y;
    this.apply(item);
  }

  private apply(item: Item): void {
    const S = this.S;
    if (item.root) {
      const scale = (1 + (0.12 / DRAG_RISE) * item.rise + item.swell) * item.shrink;
      const st = item.root.style;
      st.transform = `translate3d(${r2(item.x)}px, ${r2(item.y - item.rise)}px, 0) scale(${r4(scale)})`;
      st.opacity = item.fade < 1 ? String(r4(Math.max(0, item.fade))) : '';
      st.zIndex = String(PIECE_Z[item.layer]);
    }
    if (item.shadow) {
      // the board shadow stays on the board: it widens, softens and drifts away from the light
      // (down and right) as the piece rises
      const L = Math.min(1.2, Math.max(0, item.rise / DRAG_RISE));
      const st = item.shadow.style;
      const sx = (1 + 0.22 * L) * item.shrink;
      const sy = (1 + 0.6 * L) * item.shrink;
      st.transform = `translate3d(${r2(item.x + 0.06 * S * L)}px, ${r2(item.y + 0.05 * S * L)}px, 0) scale(${r4(sx)}, ${r4(sy)})`;
      st.opacity = item.fade < 1 ? String(r4(Math.max(0, item.fade))) : '';
      st.zIndex = String(SHADOW_Z[item.layer]);
      // touching the board: a tight contact shadow. Rising: it lets go, the ambient one fades to 18%
      // (3.7) and a larger, softer one takes over
      const lifted = L > 0.001;
      if (item.contact) item.contact.style.opacity = lifted ? String(r4(Math.max(0, 1 - 2.2 * L))) : '';
      if (item.ambient) item.ambient.style.opacity = lifted ? String(r4(1 - 0.4 * Math.min(1, L))) : '';
      if (item.lifted) item.lifted.style.opacity = lifted ? String(r4(Math.min(1, L))) : '';
    }
  }

  private byId(id: string): Item | undefined {
    return this.items.get(id);
  }

  private at(sq: Square): Item | undefined {
    for (const item of this.items.values()) if (item.square === sq && !item.exiting) return item;
    return undefined;
  }

  private liftTo(item: Item, rise: number): void {
    if (item.liftTarget === rise && (item.lift?.running || item.rise === rise)) return;
    item.liftTarget = rise;
    item.lift?.stop();
    if (motionPrefs.reduced) {
      item.rise = rise === 0 ? 0 : Math.min(rise, 2);
      item.lift = null;
      this.apply(item);
      return;
    }
    item.lift = runSpring({
      from: [item.rise],
      to: [rise],
      config: SPRINGS.pickup,
      onUpdate: ([r]) => {
        item.rise = r;
        this.apply(item);
      },
    });
  }

  /** The selected piece rises 4px; the others settle. */
  setSelected(sq: Square | null): void {
    this.selected = sq;
    for (const item of this.items.values()) {
      if (item.dragging || item.exiting || item.pendingDrop) continue;
      this.liftTo(item, item.square === sq ? SELECT_RISE : 0);
    }
  }

  // ---- the piece in hand ----

  dragStart(sq: Square, pointer: Point, kind: PointerKind): void {
    const item = this.at(sq);
    if (!item) return;
    item.pos?.stop();
    item.pos = null;
    item.dragging = true;
    item.layer = 'hand';
    item.pointer = pointer;
    const S = this.S;
    // touch: the piece centre sits TOUCH_LIFT_S * S above the finger, so the finger does not hide it
    const want = kind === 'touch' ? { x: -S / 2, y: -S / 2 - TOUCH_LIFT_S * S } : { x: -S / 2, y: -S / 2 };
    item.offset = { x: item.x - pointer.x, y: item.y - pointer.y };
    item.offsetRun?.stop();
    item.offsetRun = runSpring({
      from: [item.offset.x, item.offset.y],
      to: [want.x, want.y],
      config: SPRINGS.pickup,
      onUpdate: ([ox, oy]) => {
        item.offset = { x: ox, y: oy };
        this.follow(item);
      },
    });
    this.liftTo(item, DRAG_RISE);
    this.follow(item);
  }

  drag(sq: Square, pointer: Point): void {
    const item = this.at(sq);
    if (!item || !item.dragging) return;
    item.pointer = pointer;
    this.follow(item);
  }

  private follow(item: Item): void {
    if (!item.pointer || !item.dragging) return;
    // 1:1 with the pointer, no smoothing
    item.x = item.pointer.x + item.offset.x;
    item.y = item.pointer.y + item.offset.y;
    this.apply(item);
  }

  /** Released on a legal square: hold it there until the move arrives, then spring in. */
  drop(from: Square, to: Square): void {
    const item = this.at(from);
    if (!item) return;
    item.dragging = false;
    item.offsetRun?.stop();
    item.offsetRun = null;
    item.pendingDrop = to;
    if (item.dropTimer) clearTimeout(item.dropTimer);
    // the move was not taken (nothing changed on the board): the piece goes home
    item.dropTimer = setTimeout(() => {
      item.dropTimer = null;
      if (item.pendingDrop) {
        item.pendingDrop = null;
        this.home(item, true);
      }
    }, 180);
  }

  /** The piece on `sq` is about to be put back where it came from (a cancelled promotion). */
  expectReturn(sq: Square): void {
    const item = this.at(sq);
    if (item) item.returning = true;
  }

  /** Released anywhere else, or cancelled: spring home (k 380, c 30), then the tok. */
  returnHome(from: Square, tok: boolean): void {
    const item = this.at(from);
    if (!item) return;
    item.dragging = false;
    item.offsetRun?.stop();
    item.offsetRun = null;
    this.home(item, tok);
  }

  private home(item: Item, tok: boolean): void {
    const o = squareOrigin(item.square, this.S, this.orientation);
    item.layer = 'moving';
    this.liftTo(item, item.square === this.selected ? SELECT_RISE : 0);
    this.springTo(item, o, SPRINGS.home, 0, () => {
      if (tok) this.events.sound('tok', item.code[1] as PieceSymbol);
    });
  }

  private springTo(item: Item, to: Point, config: SpringConfig, delayMs: number, onLand?: () => void, onNearHalf?: () => void, swell = false): void {
    item.pos?.stop();
    item.pos = null;
    const total = Math.hypot(to.x - item.x, to.y - item.y);
    if (total < 0.5) {
      // already there (a drop onto the exact centre): land at once
      item.x = to.x;
      item.y = to.y;
      item.swell = 0;
      if (!item.dragging) item.layer = 'rest';
      this.apply(item);
      onNearHalf?.();
      onLand?.();
      return;
    }
    if (motionPrefs.reduced) {
      this.fadeSwap(item, to, delayMs, onLand);
      return;
    }
    let half = !onNearHalf;
    item.pos = runSpring({
      from: [item.x, item.y],
      to: [to.x, to.y],
      config,
      delayMs,
      onUpdate: ([x, y]) => {
        item.x = x;
        item.y = y;
        const left = Math.hypot(to.x - x, to.y - y);
        // the moving piece swells to 1.06 at mid path
        item.swell = swell && total > 1 ? 0.06 * Math.sin(Math.PI * Math.min(1, Math.max(0, 1 - left / total))) : 0;
        if (!half && left <= 0.5 * this.S) {
          half = true;
          onNearHalf?.();
        }
        this.apply(item);
      },
      near: {
        within: 2,
        onNear: () => {
          if (!half) {
            half = true;
            onNearHalf?.();
          }
          onLand?.();
        },
      },
      onRest: () => {
        item.pos = null;
        item.swell = 0;
        if (!item.dragging) item.layer = 'rest';
        this.apply(item);
      },
    });
  }

  /** Reduced motion: a glide becomes a 120 ms fade out and in. */
  private fadeSwap(item: Item, to: Point, delayMs: number, onLand?: () => void): void {
    item.fx?.stop();
    let swapped = false;
    item.fx = runTween({
      durationMs: 120,
      delayMs,
      ease: (t) => t,
      onUpdate: (t) => {
        if (t >= 0.5 && !swapped) {
          swapped = true;
          item.x = to.x;
          item.y = to.y;
          onLand?.();
        }
        item.fade = t < 0.5 ? 1 - 2 * t : 2 * t - 1;
        this.apply(item);
      },
      onDone: () => {
        item.fx = null;
        item.fade = 1;
        item.layer = 'rest';
        this.apply(item);
      },
    });
  }

  // ---- position changes ----

  /** Animate one tracker diff: glides, drops, captures, promotions, take backs, a new game. */
  applyDiff(diff: TrackResult, opts: { initial?: boolean } = {}): void {
    if (opts.initial) return;
    const S = this.S;
    const rearrange = diff.moved.length > 4 || diff.added.length + diff.removed.length > 3;

    if (rearrange) {
      // new game or a loaded position: every piece glides home 28 ms apart, 520 ms each
      const wave = [...diff.moved.map((m) => ({ id: m.id, to: m.to, add: false })), ...diff.added.map((a) => ({ id: a.id, to: a.square, add: true }))];
      wave.sort((a, b) => rankOf(a.to) * 8 + fileOf(a.to) - (rankOf(b.to) * 8 + fileOf(b.to)));
      wave.forEach((w, i) => {
        const item = this.byId(w.id);
        if (!item) return;
        if (w.add) {
          this.appear(item, i * 28);
          return;
        }
        this.cancelHold(item);
        item.square = w.to;
        item.layer = 'moving';
        this.liftTo(item, 0);
        this.springTo(item, squareOrigin(w.to, S, this.orientation), SPRINGS.setup, i * 28, undefined, undefined, true);
      });
      for (const r of diff.removed) this.fadeOut(r.id, 0);
      return;
    }

    for (const a of diff.added) {
      const item = this.byId(a.id);
      // a piece coming back on a take back appears as the other one leaves
      if (item) this.appear(item, diff.moved.length ? 90 : 0);
    }

    const victims = new Map<string, string>();
    for (const r of diff.removed) {
      // the mover landing nearest to a removed piece took it (en passant: one square away)
      let best: string | null = null;
      let bestD = 2;
      for (const m of diff.moved) {
        const d = Math.max(Math.abs(fileOf(m.to) - fileOf(r.square)), Math.abs(rankOf(m.to) - rankOf(r.square)));
        if (d < bestD) {
          bestD = d;
          best = m.id;
        }
      }
      if (best && !victims.has(best)) victims.set(best, r.id);
      else this.fadeOut(r.id, 0);
    }

    for (const m of diff.moved) {
      const item = this.byId(m.id);
      if (!item) continue;
      const victimId = victims.get(m.id);
      const victim = victimId ? this.byId(victimId) : undefined;
      const victimSquare = victim?.square;
      const piece = m.code[1] as PieceSymbol;
      const promoted = m.fromCode !== m.code;
      item.square = m.to;
      item.code = m.code;
      const target = squareOrigin(m.to, S, this.orientation);
      let faded = false;
      const startFade = () => {
        if (faded || !victimId) return;
        faded = true;
        this.fadeOut(victimId, 0, true);
      };
      // a capture whose mover never comes near (a retargeted spring) still clears the victim
      if (victimId) setTimeout(startFade, 700);
      // a promotion chosen on the square where the pawn already waits only changes shape: no second clack
      const inPlace = m.from === m.to;
      const land = () => {
        if (!inPlace) this.events.sound(victimId ? 'thud' : 'clack', piece);
        if (victimSquare) this.events.dust(victimSquare);
        if (promoted) this.pop(item);
      };
      if (item.returning) {
        item.returning = false;
        this.cancelHold(item);
        item.layer = 'moving';
        this.liftTo(item, 0);
        this.springTo(item, target, SPRINGS.home, 0, () => this.events.sound('tok', piece));
      } else if (item.pendingDrop === m.to) {
        // released on this square by a drag: spring to the centre (k 520, c 34), the clack on landing
        this.cancelHold(item);
        item.layer = 'hand';
        this.liftTo(item, 0);
        this.springTo(item, target, SPRINGS.drop, 0, land, startFade);
      } else {
        this.cancelHold(item);
        item.dragging = false;
        item.layer = 'moving';
        this.liftTo(item, 0);
        this.springTo(item, target, SPRINGS.glide, 0, land, startFade, true);
      }
    }
  }

  private cancelHold(item: Item): void {
    item.pendingDrop = null;
    if (item.dropTimer) clearTimeout(item.dropTimer);
    item.dropTimer = null;
    item.offsetRun?.stop();
    item.offsetRun = null;
  }

  /** a piece arriving on the board: fade in while growing from 0.86 */
  private appear(item: Item, delayMs: number): void {
    item.fx?.stop();
    item.fade = 0;
    item.shrink = motionPrefs.reduced ? 1 : 0.86;
    this.apply(item);
    item.fx = runTween({
      durationMs: motionPrefs.reduced ? 120 : 200,
      delayMs,
      onUpdate: (t) => {
        item.fade = t;
        if (!motionPrefs.reduced) item.shrink = 0.86 + 0.14 * t;
        this.apply(item);
      },
      onDone: () => {
        item.fx = null;
        item.fade = 1;
        item.shrink = 1;
        this.apply(item);
      },
    });
  }

  /** a taken piece shrinks to 0.86 and fades in 140 ms */
  private fadeOut(id: string, delayMs: number, captured = false): void {
    const item = this.byId(id);
    if (!item) return;
    item.exiting = true;
    item.fx?.stop();
    item.layer = 'rest';
    item.fx = runTween({
      durationMs: motionPrefs.reduced ? 120 : 140,
      delayMs,
      onUpdate: (t) => {
        item.fade = 1 - t;
        if (!motionPrefs.reduced) item.shrink = 1 - 0.14 * t;
        this.apply(item);
      },
      onDone: () => {
        item.fx = null;
        this.events.gone(item.id, item.code, item.square, captured);
      },
    });
  }

  /** a promoted piece settles into its new shape with a small swell */
  private pop(item: Item): void {
    if (motionPrefs.reduced) return;
    item.fx?.stop();
    item.fx = runTween({
      durationMs: 280,
      ease: easeInOut,
      onUpdate: (t) => {
        item.swell = 0.08 * Math.sin(Math.PI * t);
        this.apply(item);
      },
      onDone: () => {
        item.fx = null;
        item.swell = 0;
        this.apply(item);
      },
    });
  }
}
