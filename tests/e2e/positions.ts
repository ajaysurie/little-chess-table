// Positions from DESIGN.md 10.1 / 10.2, each checked with chess.js.
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** Ng5 hangs the knight to Qxg5 */
export const U1 = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
/** Nxe4 wins a free knight */
export const U4 = 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4';
/** exd6 en passant is legal */
export const U5 = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
/** O-O is legal and is the plain hint move */
export const U6 = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
/** e7-e8 promotes */
export const U7 = '8/4P1k1/8/8/8/8/6K1/8 w - - 0 1';
/** the g5 knight is in danger from the d8 queen */
export const E13 = 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4';
/** the f3 knight is attacked by the g4 bishop and guarded by g2 and d1 */
export const GUARDED = 'rn1qkbnr/ppp2ppp/3p4/4p3/4P1b1/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 1 4';
/** Ra8 is mate */
export const MATE_IN_1 = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
