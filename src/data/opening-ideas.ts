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
