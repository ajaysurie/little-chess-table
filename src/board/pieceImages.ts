// The twelve Staunton pieces (DESIGN.md 3.4, Appendix A). Final artwork: never redrawn here.
import type { PieceSymbol } from '../chess/types';
import type { PieceCode } from './types';
import wk from '../assets/pieces/wk.svg';
import wq from '../assets/pieces/wq.svg';
import wr from '../assets/pieces/wr.svg';
import wb from '../assets/pieces/wb.svg';
import wn from '../assets/pieces/wn.svg';
import wp from '../assets/pieces/wp.svg';
import bk from '../assets/pieces/bk.svg';
import bq from '../assets/pieces/bq.svg';
import br from '../assets/pieces/br.svg';
import bb from '../assets/pieces/bb.svg';
import bn from '../assets/pieces/bn.svg';
import bp from '../assets/pieces/bp.svg';

export const PIECE_IMAGES: Record<PieceCode, string> = { wk, wq, wr, wb, wn, wp, bk, bq, br, bb, bn, bp };

/** base half-width in the 100-unit box (Appendix A); sets the width of the board shadow */
export const BASE_HALF_WIDTH: Record<PieceSymbol, number> = { k: 25, q: 24, r: 22, n: 22, b: 21, p: 19 };
