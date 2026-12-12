// Ollie on his card (DESIGN.md 3.8). A window of the owl photo, 640 source pixels tall from y 212 and
// centred on x 516, feathered into the card with an elliptical mask so no rectangle edge shows: the
// card's cream is the photo's own studio backdrop, so the owl stands on the card. He moves a little as
// one image: he breathes, tilts while listening, dips at the start of each spoken sentence and nods
// for quiet praise. If the photo fails, the card shows his name in Fraunces.
import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import { motionPrefs } from '../board/motion';
import { OWL_PHOTO, OWL_SOURCES, useArtwork } from '../ui/artwork';

export interface OwlWindowProps {
  /** the window, in CSS pixels */
  width: number;
  height: number;
  /** the height the photo is drawn for; a smaller `height` scales the owl down smoothly (196 -> 140) */
  baseHeight?: number;
  /** tilts 2 degrees while the microphone is open */
  listening?: boolean;
  /** a new value dips the owl 3px: once at the start of each spoken sentence */
  sentenceKey?: number | null;
  /** a new value nods the owl: down 5px and back in 260 ms (quiet praise) */
  nodKey?: number | null;
  /** tapping the owl (during a nudge: show the marks) */
  onTap?(): void;
}

const P = OWL_PHOTO;

export function OwlWindow({ width, height, baseHeight = height, listening, sentenceKey, nodKey, onTap }: OwlWindowProps) {
  const art = useArtwork(OWL_SOURCES);
  const bob = useRef<HTMLDivElement>(null);
  const s = baseHeight / P.windowHeight;
  const k = height / baseHeight;
  const img = P.size * s;
  const imgLeft = width / 2 - P.centreX * s;
  const imgTop = -P.windowTop * s;
  const baseY = (P.baseY - P.windowTop) * s;

  // the photo's own left and right edges, where they fall inside the window, fade to nothing
  const left = Math.max(0, imgLeft);
  const right = Math.min(width, imgLeft + img);
  const fade = Math.max(14, Math.round(width * 0.09));
  const mask = [
    `linear-gradient(to right, transparent ${left}px, #000 ${left + fade}px, #000 ${right - fade}px, transparent ${right}px)`,
    // top 8%; a short fade at the bottom so the base and its contact shadow stay solid
    'linear-gradient(to bottom, transparent 0, #000 8%, #000 95%, transparent 100%)',
    'radial-gradient(ellipse 50% 57.5% at 50% 51.5%, #000 80%, transparent 100%)',
  ].join(', ');
  const photoStyle: CSSProperties = { WebkitMaskImage: mask, maskImage: mask };

  useEffect(() => {
    if (sentenceKey === null || sentenceKey === undefined || motionPrefs.reduced || motionPrefs.fast) return;
    bob.current?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(3px)', offset: 0.35 }, { transform: 'translateY(0)' }], {
      duration: 420,
      easing: 'ease-in-out',
    });
  }, [sentenceKey]);

  useEffect(() => {
    if (nodKey === null || nodKey === undefined || motionPrefs.reduced || motionPrefs.fast) return;
    bob.current?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(5px)', offset: 0.45 }, { transform: 'translateY(0)' }], {
      duration: 260,
      easing: 'ease-in-out',
    });
  }, [nodKey]);

  const origin = `${width / 2}px ${baseY}px`;
  // the tap area: the owl himself plus a margin, kept inside the window
  const hitW = Math.min(width, (P.owlRight - P.owlLeft) * s * k + 24);
  const hitTop = Math.max(0, (P.owlTop - P.windowTop) * s * k - 8);
  const hitH = Math.min(height - hitTop, baseY * k + 6 - hitTop);

  return (
    <div className="owl-window" style={{ width, height }}>
      {art.failed ? (
        <div className="owl-fallback" style={{ fontSize: Math.max(24, Math.round(height * 0.2)) }}>
          Ollie
        </div>
      ) : (
        <>
          <span className="owl-contact" aria-hidden="true" style={contactStyle(width, baseY * k, s * k)} />
          <div className="owl-photo" style={photoStyle}>
            <div className="owl-scale" style={{ transform: k === 1 ? undefined : `scale(${k})`, transformOrigin: '50% 0' }}>
              <div className={listening ? 'owl-pose listening' : 'owl-pose'} style={{ transformOrigin: origin }}>
                <div className="owl-bob" ref={bob}>
                  <div className="owl-breathe" style={{ transformOrigin: origin }}>
                    {art.src && (
                      <img
                        className="owl-img"
                        src={art.src}
                        alt=""
                        draggable={false}
                        style={{ left: imgLeft, top: imgTop, width: img, height: img }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
      {onTap && (
        <button
          type="button"
          className="owl-hit"
          data-testid="owl"
          data-kid-target=""
          aria-label="Ollie"
          style={{ left: (width - hitW) / 2, top: hitTop, width: hitW, height: hitH }}
          onClick={onTap}
        />
      )}
      {!onTap && <span className="owl-hit owl-hit-idle" data-testid="owl" style={{ left: (width - hitW) / 2, top: hitTop, width: hitW, height: hitH }} />}
    </div>
  );
}

/** a soft contact shadow under the base, a little to the right (the light comes from the left) */
function contactStyle(width: number, baseY: number, s: number): CSSProperties {
  const w = 250 * s;
  const h = 30 * s;
  return { left: width / 2 - w / 2 + 14 * s, top: baseY - h * 0.55, width: w, height: h };
}
