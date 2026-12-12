// One idea line per opening family for Grown-Up Mode, offline (DESIGN.md Appendix C). The family is the
// part of the table's name before the colon. Families not listed, such as "Queen's Pawn Game", get no line.

const KINGS_GAMBIT =
  "White offers the f-pawn to pull Black's e-pawn away and open the f-file. Play is sharp, and White's own king is exposed.";
const PIRC_MODERN = 'Black lets White take the centre, puts the bishop on g7, and strikes back later with ...e5 or ...c5.';
const SLAV = "Black holds d5 with ...c6. In the Slav the c8 bishop's diagonal stays open.";
const RETI_ZUKERTORT = 'White brings out the knight first and keeps the centre pawns flexible.';

export const OPENING_IDEAS: Readonly<Record<string, string>> = {
  'Italian Game': 'White aims the bishop at f7 and prepares c3 and d4. Black develops and keeps an eye on the centre.',
  'Ruy Lopez':
    'White presses the knight that guards e5 and builds slowly with c3 and d4. Black usually chases the bishop with ...a6 and ...b5.',
  'Scotch Game': 'White opens the centre at once with d4. The game is open and both sides must develop fast.',
  'Four Knights Game': 'Both sides bring out their knights first. It is solid, and the fight starts over d4 or the pin with Bb5.',
  "Petrov's Defense":
    'Black attacks e4 instead of guarding e5. After 3.Nxe5, play ...d6 first: taking on e4 at once runs into Qe2.',
  'Philidor Defense': 'Black guards e5 with the d-pawn. Solid but cramped, with the f8 bishop shut inside the pawns.',
  "Bishop's Opening": 'White puts the bishop on c4 before the knight comes out. It often turns into an Italian or a Vienna.',
  'Vienna Game': "White brings out the queen's knight first and keeps f4 in reserve.",
  'Center Game': 'White trades the d-pawn at once and the queen comes out early. Black gains time by attacking her with ...Nc6.',
  "King's Gambit": KINGS_GAMBIT,
  "King's Gambit Accepted": KINGS_GAMBIT,
  "King's Gambit Declined": KINGS_GAMBIT,
  'Sicilian Defense':
    'Black fights for d4 from the side with the c-pawn. After d4 and ...cxd4, Black has a half-open c-file and White has more space.',
  'French Defense': "Black builds e6 and d5, then attacks White's centre with ...c5. Black's c8 bishop is hard to bring out.",
  'Caro-Kann Defense': 'Black supports d5 with the c-pawn, so the c8 bishop can still come out. Solid.',
  'Scandinavian Defense': 'Black hits e4 at once. After exd5 Qxd5, Nc3 gains time on the queen.',
  'Pirc Defense': PIRC_MODERN,
  'Modern Defense': PIRC_MODERN,
  'Alekhine Defense': 'Black tempts the e-pawn forward and then attacks the pawns White has pushed.',
  "Queen's Gambit": "White offers the c-pawn to pull Black's d-pawn off the centre. The pawn is usually won back.",
  "Queen's Gambit Declined": 'Black holds d5 with ...e6. Solid, but the c8 bishop is shut in for a while.',
  "Queen's Gambit Accepted":
    'Black takes on c4. White wins the pawn back with e3 or e4 and Bxc4, and gets a free hand in the centre.',
  'Slav Defense': SLAV,
  'Semi-Slav Defense': SLAV,
  'London System': 'White plays d4, Bf4, e3, Nf3 and c3 against almost anything. Easy to learn and solid.',
  "King's Indian Defense": 'Black gives White the centre, castles behind the g7 bishop, then attacks with ...e5 or ...c5.',
  'Nimzo-Indian Defense': "Black pins the c3 knight to stop e4. Black often gives up the bishop to double White's c-pawns.",
  'Grünfeld Defense': 'Black lets White build a big centre, then attacks it with ...c5 and the g7 bishop.',
  'Dutch Defense': "Black's f-pawn fights for e4. It leads to kingside play and loosens Black's own king.",
  'English Opening': 'White claims d5 from the side with the c-pawn. It is often a Sicilian with colours reversed.',
  'Réti Opening': RETI_ZUKERTORT,
  'Zukertort Opening': RETI_ZUKERTORT,
  'Catalan Opening': "A Queen's Gambit with the bishop on g2, pressing on d5 and the long diagonal.",
};

/**
 * Kid-friendly 1-sentence explanations for classic chess openings, paired with the real opening name.
 * Every line stays within kid length limits (<= 2 sentences, <= 28 words, no coordinates).
 */
export const KID_OPENING_LINES: Readonly<Record<string, string>> = {
  "King's Pawn Opening": "Play the King's Pawn Opening! Claim the center and open lines for your bishop and queen.",
  "Queen's Pawn Opening": "Play the Queen's Pawn Opening! Claim the center with a protected pawn and free your bishop.",
  'Italian Game': 'Play the Italian Game! Develop your bishop to aim at their weak pawn and prepare to castle.',
  'Ruy Lopez': 'Play the Ruy Lopez! Develop your bishop to pressure the knight guarding the center.',
  'Scotch Game': 'Play the Scotch Game! Open up the center right away so your pieces can jump into battle.',
  'Four Knights Game': 'Play the Four Knights Game! Develop your knight to join the fight for the center.',
  "Petrov's Defense": "Play Petrov's Defense! Counterattack their center pawn right away with your knight.",
  'Philidor Defense': 'Play the Philidor Defense! Back up your center pawn solidly with another pawn.',
  "Bishop's Opening": "Play the Bishop's Opening! Bring your bishop out early to aim at their king's side.",
  'Vienna Game': 'Play the Vienna Game! Develop your knight to guard the center and stay flexible.',
  'Center Game': 'Play the Center Game! Strike at the center right away to open lines for your pieces.',
  "King's Gambit": "Play the King's Gambit! Offer a wing pawn to pull their pawn out of the center.",
  'Sicilian Defense': 'Play the Sicilian Defense! Fight for the center from the side with your wing pawn.',
  'French Defense': 'Play the French Defense! Prepare to challenge the center solidly on the next move.',
  'Caro-Kann Defense': 'Play the Caro-Kann Defense! Support a strong center push while keeping your bishop free.',
  'Scandinavian Defense': 'Play the Scandinavian Defense! Challenge their center pawn right away.',
  'Pirc Defense': 'Play the Pirc Defense! Let them take the center first, then strike back at it.',
  'Modern Defense': 'Play the Modern Defense! Prepare to put your bishop on the long diagonal.',
  'Alekhine Defense': 'Play the Alekhine Defense! Attack their center pawn with your knight right away.',
  "Queen's Gambit": "Play the Queen's Gambit! Offer a side pawn to win control of the center.",
  "Queen's Gambit Declined": "Play the Queen's Gambit Declined! Defend your center pawn solidly.",
  "Queen's Gambit Accepted": "Play the Queen's Gambit Accepted! Capture the offered pawn and stay active.",
  'Slav Defense': 'Play the Slav Defense! Guard your center pawn while keeping your bishop free.',
  'Semi-Slav Defense': 'Play the Semi-Slav Defense! Build a rock-solid pawn triangle in the center.',
  'London System': 'Play the London System! Develop your bishop outside the pawns for a solid setup.',
  "King's Indian Defense": "Play the King's Indian Defense! Develop smoothly and prepare to strike at the center.",
  'Nimzo-Indian Defense': 'Play the Nimzo-Indian Defense! Pin their knight to control the middle squares.',
  'Grünfeld Defense': 'Play the Grünfeld Defense! Fight back against the center with active pieces.',
  'Dutch Defense': 'Play the Dutch Defense! Claim center control from the side for a kingside attack.',
  'English Opening': 'Play the English Opening! Control the center from the flank with your pawn.',
  'Réti Opening': 'Play the Réti Opening! Develop your knight first to control the center.',
  'Zukertort Opening': 'Play the Zukertort Opening! Develop your knight first and stay flexible.',
  'Catalan Opening': 'Play the Catalan Opening! Put your bishop on the long diagonal aimed at the center.',
  "King's Knight Opening": "Play the King's Knight Opening! Develop your knight and attack their center pawn.",
};

/** Kid-friendly opening explanation for a named opening, or undefined if not in our family list. */
export function kidOpeningLine(name: string): string | undefined {
  const family = openingFamily(name);
  for (const key of [family, family.split(',')[0].trim()]) {
    if (Object.hasOwn(KID_OPENING_LINES, key)) return KID_OPENING_LINES[key];
  }
  return undefined;
}

/** The family of an opening name: the part before the colon ("Italian Game: Two Knights Defense" -> "Italian Game"). */
export function openingFamily(name: string): string {
  return name.split(':')[0].trim();
}

/**
 * The idea line for an opening name, or undefined when its family is not listed. A family written with
 * a trailing qualifier, such as "London System, with Be2", falls back to the part before the comma.
 */
export function openingIdea(name: string): string | undefined {
  const family = openingFamily(name);
  for (const key of [family, family.split(',')[0].trim()]) {
    if (Object.hasOwn(OPENING_IDEAS, key)) return OPENING_IDEAS[key];
  }
  return undefined;
}
