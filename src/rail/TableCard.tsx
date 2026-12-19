// The card beside the board when Ollie is switched off: the last move or the result in plain words, and
// the start of a game. No owl, no questions, no advice.
import type { CSSProperties, ReactNode } from 'react';
import { PIECE_IMAGES } from '../board/pieceImages';
import type { TableWords } from '../game/tableTalk';

export interface TableCardProps {
  words: TableWords;
  /** landscape sits in the rail's column; portrait fills the card under the board */
  arrangement: 'landscape' | 'portrait';
  style?: CSSProperties;
  /** the Grown-Up move list, under the words */
  children?: ReactNode;
  /** the two kings or the play again button, at the bottom */
  footer?: ReactNode;
}

export function TableCard({ words, arrangement, style, children, footer }: TableCardProps) {
  return (
    <div className={`coach-card table-card ${arrangement}${arrangement === 'landscape' ? ' flow' : ''}`} data-testid="table-card" style={style}>
      <div className="table-card-words" role="status">
        {words.piece && !children && <img className="table-card-piece" src={PIECE_IMAGES[words.piece]} alt="" draggable={false} />}
        <p className="table-card-title">{words.title}</p>
        {words.detail && <p className="table-card-detail">{words.detail}</p>}
      </div>
      {children}
      {footer && <div className="table-card-foot">{footer}</div>}
    </div>
  );
}
