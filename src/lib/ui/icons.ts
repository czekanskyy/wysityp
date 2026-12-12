export type IconPath = { kind: "path"; d: string };
export type IconCircle = { kind: "circle"; cx: string; cy: string; r: string };
export type IconEllipse = {
  kind: "ellipse";
  cx: string;
  cy: string;
  rx: string;
  ry: string;
  transform?: string;
};
export type IconRect = {
  kind: "rect";
  x: string;
  y: string;
  width: string;
  height: string;
  rx?: string;
  strokeDasharray?: string;
};
export type IconPart = IconPath | IconCircle | IconEllipse | IconRect;

function path(d: string): IconPath {
  return { kind: "path", d };
}

function circle(cx: string, cy: string, r: string): IconCircle {
  return { kind: "circle", cx, cy, r };
}

function ellipse(
  cx: string,
  cy: string,
  rx: string,
  ry: string,
  transform?: string,
): IconEllipse {
  return { kind: "ellipse", cx, cy, rx, ry, transform };
}

function rect(
  x: string,
  y: string,
  width: string,
  height: string,
  rx?: string,
  strokeDasharray?: string,
): IconRect {
  return { kind: "rect", x, y, width, height, rx, strokeDasharray };
}

const sheet = rect("3", "4", "18", "16", "2");

export const icons = {
  // Szukaj
  search: [circle("11", "11", "6.5"), path("m20 20-4.2-4.2")],
  // Kod, also Źródło
  code: [path("m9 8-4 4 4 4"), path("m15 8 4 4-4 4")],
  // Jasny
  light: [
    circle("12", "12", "4"),
    path(
      "M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4",
    ),
  ],
  // Lista
  bulletList: [
    path("M9 6h11"),
    path("M9 12h11"),
    path("M9 18h11"),
    circle("4.5", "6", ".75"),
    circle("4.5", "12", ".75"),
    circle("4.5", "18", ".75"),
  ],
  // Eksportuj do PDF
  export: [path("M12 4v11"), path("m7 10 5 5 5-5"), path("M5 20h14")],
  // Eksport PDF
  pdf: [
    path("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"),
    path("M14 3v5h5"),
    path("M12 11v6"),
    path("m9.5 14.5 2.5 2.5 2.5-2.5"),
  ],
  // Strona
  page: [
    path("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"),
    circle("12", "12", "3"),
  ],
  // Podział
  split: [sheet, path("M12 4v16")],
  // Zmień nazwę
  rename: [path("M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"), path("m13.5 6.5 4 4")],
  // Przenieś do
  folder: [
    path(
      "M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v6.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z",
    ),
  ],
  // Wzór, Wzór w linii
  inlineMath: [path("M18 5H7l6 7-6 7h11")],
  // Ponów
  redo: [path("m15 14 5-5-5-5"), path("M20 9H9.5a5.5 5.5 0 0 0 0 11H13")],
  // Ustawienia
  settings: [
    circle("12", "12", "3"),
    path(
      "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    ),
  ],
  // disclosure chevron
  chevronDown: [path("m6 9 6 6 6-6")],
  // Schowaj pasek boczny
  chevronLeft: [path("m15 6-6 6 6 6")],
  // Zwiń wszystkie
  chevronUp: [path("m6 15 6-6 6 6")],
  // Nowy folder
  folderPlus: [
    path(
      "M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v6.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z",
    ),
    path("M12 10.5v5"),
    path("M9.5 13h5"),
  ],
  // Usuń
  delete: [
    path("M4 7h16"),
    path("M10 11v6M14 11v6"),
    path("M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"),
    path("M9 7V4h6v3"),
  ],
  // Ciemny
  dark: [path("M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z")],
  // Zapisz
  save: [
    path("M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"),
    path("M8 3v5h7V3"),
    path("M8 21v-7h8v7"),
  ],
  // Tabela
  table: [sheet, path("M3 10h18"), path("M3 15h18"), path("M10 4v16")],
  // Skróty klawiszowe
  keyboard: [
    rect("3", "6", "18", "12", "2"),
    path("M7 10h.01M11 10h.01M15 10h.01M8 14h8"),
  ],
  // Cofnij
  undo: [path("M9 14 4 9l5-5"), path("M4 9h10.5a5.5 5.5 0 0 1 0 11H11")],
  // Nowa notatka
  plus: [path("M12 5v14"), path("M5 12h14")],
  // close mark
  close: [path("M6 6l12 12"), path("M18 6 6 18")],
  // Kursywa
  italic: [path("M14 5h-4"), path("M14 19h-4"), path("M14 5 10 19")],
  // Pogrubienie
  bold: [
    path("M7 5h6a3.5 3.5 0 0 1 0 7H7z"),
    path("M7 12h7a3.5 3.5 0 0 1 0 7H7z"),
  ],
  // Więcej
  more: [
    circle("5.5", "12", "1"),
    circle("12", "12", "1"),
    circle("18.5", "12", "1"),
  ],
  // Nagłówek
  heading: [path("M6 5v14"), path("M18 5v14"), path("M6 12h12")],
  // note file
  note: [
    path("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"),
    path("M14 3v5h5"),
    path("M9 13h6"),
    path("M9 17h4"),
  ],
  // Panel
  panel: [sheet, path("M9 4v16")],
  // Cytat
  quote: [
    path("M4 18h5v-5H5.5C5.5 9.5 7 8 9 7.5"),
    path("M14 18h5v-5h-3.5c0-3.5 1.5-5 3.5-5.5"),
  ],
  // Obraz
  image: [sheet, circle("9", "10", "1.75"), path("m21 16-5-5-9 9")],
  // disclosure chevron, right
  chevronRight: [path("m9 6 6 6-6 6")],
  // Odnośnik
  link: [
    path("M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"),
    path("M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"),
  ],
  // Otwórz folder
  openFolder: [
    path("M3 17V7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h6A2.5 2.5 0 0 1 19.5 10v.5"),
    path(
      "M3 17l2.4-5.6A2 2 0 0 1 7.2 10.2H20a1 1 0 0 1 .9 1.4L18.6 17.8A2 2 0 0 1 16.8 19H5a2 2 0 0 1-2-2z",
    ),
  ],
  // Wzór blokowy
  blockMath: [sheet, path("M15 8H9l3.5 4L9 16h6")],
  // Przekreślenie
  strike: [
    path("M5 12h14"),
    path("M16 7a4 3 0 0 0-4-2c-2.5 0-4 1.3-4 3 0 1 .5 1.8 1.5 2.4"),
    path("M8 17a4 3 0 0 0 4 2c2.5 0 4-1.3 4-3"),
  ],
  // Lista numerowana
  numberedList: [
    path("M10 6h10"),
    path("M10 12h10"),
    path("M10 18h10"),
    path("M4 5l1.5-1v5"),
    path("M3.5 14.5a1.5 1.5 0 1 1 2.6 1L3.5 19H6.5"),
  ],
  // Podkreślenie
  underline: [path("M7 5v6a5 5 0 0 0 10 0V5"), path("M5 20h14")],
  // Indeks górny
  superscript: [
    path("m4 8 8 10"),
    path("m12 8-8 10"),
    path("M16 5.5a2 2 0 1 1 3.5 1.4L16 10h4"),
  ],
  // Indeks dolny
  subscript: [
    path("m4 6 8 10"),
    path("m12 6-8 10"),
    path("M16 15.5a2 2 0 1 1 3.5 1.4L16 20h4"),
  ],
  // Zakreślenie
  highlight: [
    path("m9 11-5 5v3h3l5-5"),
    path("m9 11 6-6 4 4-6 6z"),
    path("M14 20h6"),
  ],
  // Kolor tekstu
  textColor: [path("m6 16 6-12 6 12"), path("M8.5 11h7"), path("M4 20h16")],
  // Lista terminów
  termList: [
    path("M4 6h7"),
    path("M8 10h12"),
    path("M4 14h7"),
    path("M8 18h12"),
  ],
  // Zmniejsz wcięcie
  outdent: [
    path("M20 6H10"),
    path("M20 12h-8"),
    path("M20 18H10"),
    path("m7 9-3 3 3 3"),
  ],
  // Zwiększ wcięcie
  indent: [
    path("M20 6H10"),
    path("M20 12h-8"),
    path("M20 18H10"),
    path("m4 9 3 3-3 3"),
  ],
  // Wyrównanie
  align: [
    path("M4 6h16"),
    path("M4 10h10"),
    path("M4 14h16"),
    path("M4 18h10"),
  ],
  // Symbol
  symbol: [path("M5 19h4v-2a6 6 0 1 1 6 0v2h4")],
  // Kształt
  shape: [circle("8", "15", "5"), path("M13 4h7v7h-7z")],
  // Przypis
  footnote: [
    path("M4 7h10"),
    path("M4 12h10"),
    path("M4 17h6"),
    path("M18 4v5"),
    path("M16.5 5.5 18 4"),
  ],
  // Odsyłacz
  mention: [
    circle("12", "12", "3.5"),
    path("M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.5 6.9"),
  ],
  // Bloki
  blocks: [rect("4", "4", "16", "16", "2"), path("M8 9h8"), path("M8 13h5")],
  // Blok kodu
  codeBlock: [sheet, path("m10 10-2 2 2 2"), path("m14 10 2 2-2 2")],
  // Wygląd
  palette: [
    path(
      "M12 3a9 9 0 1 0 0 18c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5C21 6.5 17 3 12 3z",
    ),
    circle("7.5", "11", "1"),
    circle("10.5", "7.5", "1"),
    circle("15", "7.5", "1"),
  ],
  // Systemowy
  monitor: [rect("3", "4", "18", "12", "2"), path("M8 20h8M12 16v4")],
  // Strona (settings section)
  type: [path("M5 7V5h14v2"), path("M12 5v14"), path("M9 19h6")],
  // Pakiety Typst (settings section)
  package: [
    path("M12 3 4 7v10l8 4 8-4V7z"),
    path("m4 7 8 4 8-4"),
    path("M12 11v10"),
  ],
  // warning mark
  warning: [
    path(
      "M10.3 4.3 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z",
    ),
    path("M12 9.5v4"),
    circle("12", "17", ".5"),
  ],
  // Prywatność (settings section)
  shield: [
    path("M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6z"),
    path("m9 12 2 2 4-4"),
  ],
  // toast ok mark
  check: [path("m5 12.5 4.5 4.5L19 7.5")],
  // toast error mark
  error: [
    circle("12", "12", "8.5"),
    path("M12 7.5v5"),
    circle("12", "16", ".5"),
  ],
  // O programie (settings section)
  info: [circle("12", "12", "8.5"), path("M12 11v5"), circle("12", "8", ".5")],
  // Zwykły akapit
  pilcrow: [
    path("M13 4v16"),
    path("M17 4v16"),
    path("M19 4H9.5a4.5 4.5 0 0 0 0 9H13"),
  ],
  // Wyczyść formatowanie
  eraser: [
    path(
      "m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21",
    ),
    path("M22 21H7"),
    path("m5 11 9 9"),
  ],
  alignCenter: [
    path("M4 6h16"),
    path("M7 10h10"),
    path("M4 14h16"),
    path("M7 18h10"),
  ],
  alignRight: [
    path("M4 6h16"),
    path("M10 10h10"),
    path("M4 14h16"),
    path("M10 18h10"),
  ],
  alignJustify: [
    path("M4 6h16"),
    path("M4 10h16"),
    path("M4 14h16"),
    path("M4 18h16"),
  ],
  // Podział strony
  pagebreak: [
    path("M6 3v5h12V3"),
    path("M6 21v-5h12v5"),
    path("M3 12h2M8 12h3M13 12h3M19 12h2"),
  ],
  // Data
  clock: [circle("12", "12", "8.5"), path("M12 7.5V12l3 2")],
  // Widok: strona
  eye: [
    path("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"),
    circle("12", "12", "3"),
  ],
  // Kopiuj ścieżkę
  copy: [
    rect("8", "8", "12", "12", "2"),
    path("M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"),
  ],
  // Pokaż w drzewie
  reveal: [
    path(
      "M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v6.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z",
    ),
    path("M12 11v5"),
    path("m9.5 13.5 2.5-2.5 2.5 2.5"),
  ],
  // Strona startowa
  home: [
    path(
      "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z",
    ),
  ],
  // Wróć do kart
  arrowLeft: [path("M19 12H5"), path("m11 6-6 6 6 6")],
  // Pomniejsz
  minus: [path("M5 12h14")],
  // Strona na pełną szerokość
  fitWidth: [
    rect("3", "5", "18", "14", "2"),
    path("M7 12h10"),
    path("m9 10-2 2 2 2"),
    path("m15 10 2 2-2 2"),
  ],
  // Pokaż całą stronę
  fitPage: [
    rect("6", "3", "12", "18", "1.5"),
    path("M9 8h6"),
    path("M9 11.5h6"),
    path("M9 15h4"),
  ],
  // Tło wokół strony w kolorze strony
  surround: [
    rect("3", "3", "18", "18", "2", "2.5 2.5"),
    rect("7.5", "6.5", "9", "11", "1"),
  ],
  // Zaokrąglone rogi strony
  corner: [
    path("M4 20v-9a7 7 0 0 1 7-7h9"),
    path("M4 4h.01"),
    path("M20 20h.01"),
  ],
  // Przypięty panel (spec 0020)
  pin: [
    path("M12 17v5"),
    path(
      "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
    ),
  ],
  // Odpięty panel (spec 0020)
  pinOff: [
    path("M12 17v5"),
    path("M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"),
    path("m2 2 20 20"),
    path(
      "M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11",
    ),
  ],
  // Ikony notatek, folderów i trybów palety (spec 0021)
  book: [
    path("M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2"),
    path("M12 6.5c1.5-1.5 4-2 8-2v13c-4 0-6.5.5-8 2"),
    path("M12 6.5v13"),
  ],
  bookmark: [path("M6.5 4h11v16.5L12 16.5l-5.5 4z")],
  sigma: [path("M17.5 6V4.5h-11l6 7.5-6 7.5h11V18")],
  func: [
    path("M16 4.5c-2.6 0-3.3 1.4-3.7 3.6L10.6 16c-.5 2.2-1.1 3.5-3.6 3.5"),
    path("M8.5 10h7"),
  ],
  grid: [rect("4", "4", "16", "16", "2"), path("M4 12h16"), path("M12 4v16")],
  atom: [
    circle("12", "12", "1.2"),
    ellipse("12", "12", "9", "3.6"),
    ellipse("12", "12", "9", "3.6", "rotate(60 12 12)"),
    ellipse("12", "12", "9", "3.6", "rotate(120 12 12)"),
  ],
  flask: [
    path("M9.5 3.5h5"),
    path(
      "M10.5 3.5v5.2L5.2 18a1.6 1.6 0 0 0 1.4 2.5h10.8a1.6 1.6 0 0 0 1.4-2.5l-5.3-9.3V3.5",
    ),
    path("M7.6 14h8.8"),
  ],
  chart: [path("M4 4v16h16"), path("m7.5 15 4-5 3 3 5-6")],
  globe: [
    circle("12", "12", "8.5"),
    path("M3.5 12h17"),
    path(
      "M12 3.5c2.5 2.5 3.5 5.5 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.5-3.5-8.5s1-6 3.5-8.5z",
    ),
  ],
  bulb: [
    path("M9.5 18h5"),
    path("M10.5 21h3"),
    path(
      "M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z",
    ),
  ],
  star: [
    path("m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"),
  ],
  heart: [
    path(
      "M12 19.5s-7.5-4.5-7.5-10A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.5c0 5.5-7.5 10-7.5 10z",
    ),
  ],
  flag: [path("M5.5 21V4"), path("M5.5 4.5h12l-2.5 4 2.5 4h-12")],
  calendar: [
    rect("4", "5", "16", "15", "2"),
    path("M4 10h16"),
    path("M8.5 3v4"),
    path("M15.5 3v4"),
  ],
  cap: [
    path("m2.5 9.5 9.5-5 9.5 5-9.5 5z"),
    path("M6.5 11.6V16c1.5 1.5 3.5 2.3 5.5 2.3s4-.8 5.5-2.3v-4.4"),
    path("M21.5 9.5v5"),
  ],
  tag: [
    path("M3.5 12.5V5a1.5 1.5 0 0 1 1.5-1.5h7.5L21 12l-8.5 8.5z"),
    circle("8", "8", "1.25"),
  ],
  command: [
    path("M9 6v12M15 6v12M6 9h12M6 15h12"),
    path(
      "M9 9H7.5A1.5 1.5 0 1 1 9 7.5zM15 9h1.5A1.5 1.5 0 1 0 15 7.5zM9 15H7.5A1.5 1.5 0 1 0 9 16.5zM15 15h1.5a1.5 1.5 0 1 1-1.5 1.5z",
    ),
  ],
  lineNum: [
    path("M4 6h3v12"),
    path("M4 18h6"),
    path("M14 8h6"),
    path("M14 12h6"),
    path("M14 16h4"),
  ],
  sparkle: [
    path(
      "M12 3.5 13.9 10.1 20.5 12 13.9 13.9 12 20.5 10.1 13.9 3.5 12 10.1 10.1Z",
    ),
    path("M19 3v3"),
    path("M17.5 4.5h3"),
  ],
  terminal: [
    rect("3", "4", "18", "16", "2"),
    path("m7 9 3 3-3 3"),
    path("M13 15h4"),
  ],
} as const satisfies Record<string, readonly IconPart[]>;

export type IconId = keyof typeof icons;
