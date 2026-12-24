// Heavy note for the typeset page prototype (spec 0027, criterion 7).
// Everything is drawn by Typst itself: no package, no image file, no network.
#set text(lang: "pl")
#set heading(numbering: "1.")

// One chart: a grid, two curves of 1200 segments each and 150 markers.
#let wykres(faza, gestosc) = box(width: 16cm, height: 7cm, {
  for i in range(17) {
    place(top + left, line(start: (i * 1cm, 0cm), end: (i * 1cm, 7cm), stroke: 0.3pt + luma(200)))
  }
  for i in range(8) {
    place(top + left, line(start: (0cm, i * 1cm), end: (16cm, i * 1cm), stroke: 0.3pt + luma(200)))
  }
  let punkt(i, przesuniecie) = {
    let t = i / 1200
    (t * 16cm, 3.5cm - 3cm * calc.exp(-1.5 * t) * calc.sin(t * gestosc + faza + przesuniecie))
  }
  for (przesuniecie, kolor) in ((0, blue), (1.3, red)) {
    place(top + left, curve(
      stroke: 0.7pt + kolor,
      curve.move(punkt(0, przesuniecie)),
      ..range(1, 1201).map(i => curve.line(punkt(i, przesuniecie))),
    ))
  }
  for i in range(150) {
    let (x, y) = punkt(i * 8, 0)
    place(top + left, dx: x - 1pt, dy: y - 1pt, circle(radius: 1pt, fill: black))
  }
})

= Wprowadzenie

Notatki z całego semestru, pisane na żywo podczas wykładów. Zażółć gęślą jaźń, czyli próba wszystkich polskich liter na samym początku pliku.

#outline(title: [Spis treści])


= Drgania harmoniczne

W części 1.1 omawiamy zagadnienie "drgania harmoniczne". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 1.2 omawiamy zagadnienie "drgania harmoniczne". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 1.3 omawiamy zagadnienie "drgania harmoniczne". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_1 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(1 * 0.6, 21),
  caption: [Przebieg wychylenia i prędkości, przypadek 1.],
)

W części 1.4 omawiamy zagadnienie "drgania harmoniczne". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 1.5 omawiamy zagadnienie "drgania harmoniczne". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [101 g], [0,61 s], [bez tłumienia],
  [drugi], [201 g], [0,81 s], [słabe tłumienie],
  [trzeci], [301 g], [], [odrzucony],
)

W części 1.6 omawiamy zagadnienie "drgania harmoniczne". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Fale mechaniczne

W części 2.1 omawiamy zagadnienie "fale mechaniczne". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 2.2 omawiamy zagadnienie "fale mechaniczne". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 2.3 omawiamy zagadnienie "fale mechaniczne". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_2 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(2 * 0.6, 24),
  caption: [Przebieg wychylenia i prędkości, przypadek 2.],
)

W części 2.4 omawiamy zagadnienie "fale mechaniczne". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 2.5 omawiamy zagadnienie "fale mechaniczne". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [102 g], [0,62 s], [bez tłumienia],
  [drugi], [202 g], [0,82 s], [słabe tłumienie],
  [trzeci], [302 g], [], [odrzucony],
)

W części 2.6 omawiamy zagadnienie "fale mechaniczne". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.


= Termodynamika gazów

W części 3.1 omawiamy zagadnienie "termodynamika gazów". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.

W części 3.2 omawiamy zagadnienie "termodynamika gazów". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.



W części 3.3 omawiamy zagadnienie "termodynamika gazów". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_3 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(3 * 0.6, 27),
  caption: [Przebieg wychylenia i prędkości, przypadek 3.],
)

W części 3.4 omawiamy zagadnienie "termodynamika gazów". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.



W części 3.5 omawiamy zagadnienie "termodynamika gazów". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [103 g], [0,63 s], [bez tłumienia],
  [drugi], [203 g], [0,83 s], [słabe tłumienie],
  [trzeci], [303 g], [], [odrzucony],
)

W części 3.6 omawiamy zagadnienie "termodynamika gazów". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego.


= Elektrostatyka

W części 4.1 omawiamy zagadnienie "elektrostatyka". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.

W części 4.2 omawiamy zagadnienie "elektrostatyka". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.



W części 4.3 omawiamy zagadnienie "elektrostatyka". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_4 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(4 * 0.6, 30),
  caption: [Przebieg wychylenia i prędkości, przypadek 4.],
)

W części 4.4 omawiamy zagadnienie "elektrostatyka". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.



W części 4.5 omawiamy zagadnienie "elektrostatyka". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [104 g], [0,64 s], [bez tłumienia],
  [drugi], [204 g], [0,84 s], [słabe tłumienie],
  [trzeci], [304 g], [], [odrzucony],
)

W części 4.6 omawiamy zagadnienie "elektrostatyka". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy.

#figure(
  image(bytes("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 90'><rect x='2' y='2' width='196' height='86' fill='#eef3fb' stroke='#345' stroke-width='2'/><circle cx='50' cy='45' r='28' fill='#f4b400'/><path d='M90 70 L130 20 L170 70 Z' fill='#3367d6'/><path d='M10 80 C60 60 120 90 190 75' fill='none' stroke='#d93025' stroke-width='3'/></svg>"), format: "svg", width: 8cm),
  caption: [Szkic układu pomiarowego.],
)


= Prąd stały

W części 5.1 omawiamy zagadnienie "prąd stały". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 5.2 omawiamy zagadnienie "prąd stały". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 5.3 omawiamy zagadnienie "prąd stały". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_5 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(5 * 0.6, 33),
  caption: [Przebieg wychylenia i prędkości, przypadek 5.],
)

W części 5.4 omawiamy zagadnienie "prąd stały". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 5.5 omawiamy zagadnienie "prąd stały". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [105 g], [0,65 s], [bez tłumienia],
  [drugi], [205 g], [0,85 s], [słabe tłumienie],
  [trzeci], [305 g], [], [odrzucony],
)

W części 5.6 omawiamy zagadnienie "prąd stały". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Pole magnetyczne

W części 6.1 omawiamy zagadnienie "pole magnetyczne". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 6.2 omawiamy zagadnienie "pole magnetyczne". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 6.3 omawiamy zagadnienie "pole magnetyczne". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_6 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(6 * 0.6, 36),
  caption: [Przebieg wychylenia i prędkości, przypadek 6.],
)

W części 6.4 omawiamy zagadnienie "pole magnetyczne". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 6.5 omawiamy zagadnienie "pole magnetyczne". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [106 g], [0,66 s], [bez tłumienia],
  [drugi], [206 g], [0,86 s], [słabe tłumienie],
  [trzeci], [306 g], [], [odrzucony],
)

W części 6.6 omawiamy zagadnienie "pole magnetyczne". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.


= Indukcja elektromagnetyczna

W części 7.1 omawiamy zagadnienie "indukcja elektromagnetyczna". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.

W części 7.2 omawiamy zagadnienie "indukcja elektromagnetyczna". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.



W części 7.3 omawiamy zagadnienie "indukcja elektromagnetyczna". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_7 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(0 * 0.6, 39),
  caption: [Przebieg wychylenia i prędkości, przypadek 7.],
)

W części 7.4 omawiamy zagadnienie "indukcja elektromagnetyczna". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.



W części 7.5 omawiamy zagadnienie "indukcja elektromagnetyczna". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [107 g], [0,67 s], [bez tłumienia],
  [drugi], [207 g], [0,87 s], [słabe tłumienie],
  [trzeci], [307 g], [], [odrzucony],
)

W części 7.6 omawiamy zagadnienie "indukcja elektromagnetyczna". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego.


= Obwody zmienne

W części 8.1 omawiamy zagadnienie "obwody zmienne". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.

W części 8.2 omawiamy zagadnienie "obwody zmienne". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.



W części 8.3 omawiamy zagadnienie "obwody zmienne". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_8 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(1 * 0.6, 42),
  caption: [Przebieg wychylenia i prędkości, przypadek 8.],
)

W części 8.4 omawiamy zagadnienie "obwody zmienne". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.



W części 8.5 omawiamy zagadnienie "obwody zmienne". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [108 g], [0,68 s], [bez tłumienia],
  [drugi], [208 g], [0,88 s], [słabe tłumienie],
  [trzeci], [308 g], [], [odrzucony],
)

W części 8.6 omawiamy zagadnienie "obwody zmienne". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy.


= Optyka geometryczna

W części 9.1 omawiamy zagadnienie "optyka geometryczna". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 9.2 omawiamy zagadnienie "optyka geometryczna". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 9.3 omawiamy zagadnienie "optyka geometryczna". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_9 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(2 * 0.6, 45),
  caption: [Przebieg wychylenia i prędkości, przypadek 9.],
)

W części 9.4 omawiamy zagadnienie "optyka geometryczna". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 9.5 omawiamy zagadnienie "optyka geometryczna". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [109 g], [0,69 s], [bez tłumienia],
  [drugi], [209 g], [0,89 s], [słabe tłumienie],
  [trzeci], [309 g], [], [odrzucony],
)

W części 9.6 omawiamy zagadnienie "optyka geometryczna". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Interferencja światła

W części 10.1 omawiamy zagadnienie "interferencja światła". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 10.2 omawiamy zagadnienie "interferencja światła". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 10.3 omawiamy zagadnienie "interferencja światła". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_10 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(3 * 0.6, 48),
  caption: [Przebieg wychylenia i prędkości, przypadek 10.],
)

W części 10.4 omawiamy zagadnienie "interferencja światła". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 10.5 omawiamy zagadnienie "interferencja światła". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [110 g], [0,70 s], [bez tłumienia],
  [drugi], [210 g], [0,90 s], [słabe tłumienie],
  [trzeci], [310 g], [], [odrzucony],
)

W części 10.6 omawiamy zagadnienie "interferencja światła". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.


= Dyfrakcja

W części 11.1 omawiamy zagadnienie "dyfrakcja". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.

W części 11.2 omawiamy zagadnienie "dyfrakcja". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.



W części 11.3 omawiamy zagadnienie "dyfrakcja". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_11 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(4 * 0.6, 51),
  caption: [Przebieg wychylenia i prędkości, przypadek 11.],
)

W części 11.4 omawiamy zagadnienie "dyfrakcja". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.



W części 11.5 omawiamy zagadnienie "dyfrakcja". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [111 g], [0,71 s], [bez tłumienia],
  [drugi], [211 g], [0,91 s], [słabe tłumienie],
  [trzeci], [311 g], [], [odrzucony],
)

W części 11.6 omawiamy zagadnienie "dyfrakcja". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego.


= Fizyka kwantowa

W części 12.1 omawiamy zagadnienie "fizyka kwantowa". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.

W części 12.2 omawiamy zagadnienie "fizyka kwantowa". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.



W części 12.3 omawiamy zagadnienie "fizyka kwantowa". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_12 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(5 * 0.6, 54),
  caption: [Przebieg wychylenia i prędkości, przypadek 12.],
)

W części 12.4 omawiamy zagadnienie "fizyka kwantowa". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.



W części 12.5 omawiamy zagadnienie "fizyka kwantowa". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [112 g], [0,72 s], [bez tłumienia],
  [drugi], [212 g], [0,92 s], [słabe tłumienie],
  [trzeci], [312 g], [], [odrzucony],
)

W części 12.6 omawiamy zagadnienie "fizyka kwantowa". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy.


= Atom wodoru

W części 13.1 omawiamy zagadnienie "atom wodoru". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 13.2 omawiamy zagadnienie "atom wodoru". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 13.3 omawiamy zagadnienie "atom wodoru". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_13 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(6 * 0.6, 57),
  caption: [Przebieg wychylenia i prędkości, przypadek 13.],
)

W części 13.4 omawiamy zagadnienie "atom wodoru". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 13.5 omawiamy zagadnienie "atom wodoru". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [113 g], [0,73 s], [bez tłumienia],
  [drugi], [213 g], [0,93 s], [słabe tłumienie],
  [trzeci], [313 g], [], [odrzucony],
)

W części 13.6 omawiamy zagadnienie "atom wodoru". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Jądro atomowe

W części 14.1 omawiamy zagadnienie "jądro atomowe". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 14.2 omawiamy zagadnienie "jądro atomowe". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 14.3 omawiamy zagadnienie "jądro atomowe". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_14 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(0 * 0.6, 60),
  caption: [Przebieg wychylenia i prędkości, przypadek 14.],
)

W części 14.4 omawiamy zagadnienie "jądro atomowe". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 14.5 omawiamy zagadnienie "jądro atomowe". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [114 g], [0,74 s], [bez tłumienia],
  [drugi], [214 g], [0,94 s], [słabe tłumienie],
  [trzeci], [314 g], [], [odrzucony],
)

W części 14.6 omawiamy zagadnienie "jądro atomowe". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.


= Mechanika płynów

W części 15.1 omawiamy zagadnienie "mechanika płynów". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.

W części 15.2 omawiamy zagadnienie "mechanika płynów". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.



W części 15.3 omawiamy zagadnienie "mechanika płynów". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_15 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(1 * 0.6, 63),
  caption: [Przebieg wychylenia i prędkości, przypadek 15.],
)

W części 15.4 omawiamy zagadnienie "mechanika płynów". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.



W części 15.5 omawiamy zagadnienie "mechanika płynów". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [115 g], [0,75 s], [bez tłumienia],
  [drugi], [215 g], [0,95 s], [słabe tłumienie],
  [trzeci], [315 g], [], [odrzucony],
)

W części 15.6 omawiamy zagadnienie "mechanika płynów". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego.


= Szczególna teoria względności

W części 16.1 omawiamy zagadnienie "szczególna teoria względności". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.

W części 16.2 omawiamy zagadnienie "szczególna teoria względności". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.



W części 16.3 omawiamy zagadnienie "szczególna teoria względności". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_16 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(2 * 0.6, 66),
  caption: [Przebieg wychylenia i prędkości, przypadek 16.],
)

W części 16.4 omawiamy zagadnienie "szczególna teoria względności". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.



W części 16.5 omawiamy zagadnienie "szczególna teoria względności". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [116 g], [0,76 s], [bez tłumienia],
  [drugi], [216 g], [0,96 s], [słabe tłumienie],
  [trzeci], [316 g], [], [odrzucony],
)

W części 16.6 omawiamy zagadnienie "szczególna teoria względności". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy.


= Ciało doskonale czarne

W części 17.1 omawiamy zagadnienie "ciało doskonale czarne". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 17.2 omawiamy zagadnienie "ciało doskonale czarne". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 17.3 omawiamy zagadnienie "ciało doskonale czarne". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_17 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(3 * 0.6, 69),
  caption: [Przebieg wychylenia i prędkości, przypadek 17.],
)

W części 17.4 omawiamy zagadnienie "ciało doskonale czarne". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 17.5 omawiamy zagadnienie "ciało doskonale czarne". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [117 g], [0,77 s], [bez tłumienia],
  [drugi], [217 g], [0,97 s], [słabe tłumienie],
  [trzeci], [317 g], [], [odrzucony],
)

W części 17.6 omawiamy zagadnienie "ciało doskonale czarne". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Półprzewodniki

W części 18.1 omawiamy zagadnienie "półprzewodniki". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 18.2 omawiamy zagadnienie "półprzewodniki". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 18.3 omawiamy zagadnienie "półprzewodniki". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_18 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(4 * 0.6, 72),
  caption: [Przebieg wychylenia i prędkości, przypadek 18.],
)

W części 18.4 omawiamy zagadnienie "półprzewodniki". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 18.5 omawiamy zagadnienie "półprzewodniki". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [118 g], [0,78 s], [bez tłumienia],
  [drugi], [218 g], [0,98 s], [słabe tłumienie],
  [trzeci], [318 g], [], [odrzucony],
)

W części 18.6 omawiamy zagadnienie "półprzewodniki". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.


= Nadprzewodnictwo

W części 19.1 omawiamy zagadnienie "nadprzewodnictwo". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.

W części 19.2 omawiamy zagadnienie "nadprzewodnictwo". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.



W części 19.3 omawiamy zagadnienie "nadprzewodnictwo". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_19 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(5 * 0.6, 75),
  caption: [Przebieg wychylenia i prędkości, przypadek 19.],
)

W części 19.4 omawiamy zagadnienie "nadprzewodnictwo". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.



W części 19.5 omawiamy zagadnienie "nadprzewodnictwo". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [119 g], [0,79 s], [bez tłumienia],
  [drugi], [219 g], [0,99 s], [słabe tłumienie],
  [trzeci], [319 g], [], [odrzucony],
)

W części 19.6 omawiamy zagadnienie "nadprzewodnictwo". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego.


= Akustyka

W części 20.1 omawiamy zagadnienie "akustyka". Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika.

W części 20.2 omawiamy zagadnienie "akustyka". Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności.



W części 20.3 omawiamy zagadnienie "akustyka". Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud. Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_20 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(6 * 0.6, 78),
  caption: [Przebieg wychylenia i prędkości, przypadek 20.],
)

W części 20.4 omawiamy zagadnienie "akustyka". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.



W części 20.5 omawiamy zagadnienie "akustyka". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [120 g], [0,80 s], [bez tłumienia],
  [drugi], [220 g], [0,100 s], [słabe tłumienie],
  [trzeci], [320 g], [], [odrzucony],
)

W części 20.6 omawiamy zagadnienie "akustyka". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy.


= Astrofizyka gwiazd

W części 21.1 omawiamy zagadnienie "astrofizyka gwiazd". Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje. Żeby to sprawdzić, wystarczy porównać okresy dla dwóch różnych amplitud.

W części 21.2 omawiamy zagadnienie "astrofizyka gwiazd". Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Gdy tłumienie jest silne, układ pełznie do zera i wcale nie oscyluje.



W części 21.3 omawiamy zagadnienie "astrofizyka gwiazd". Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki. Źródło energii ładuje układ tylko na początku, później nic już nie dostarczamy. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_21 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(0 * 0.6, 81),
  caption: [Przebieg wychylenia i prędkości, przypadek 21.],
)

W części 21.4 omawiamy zagadnienie "astrofizyka gwiazd". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.



W części 21.5 omawiamy zagadnienie "astrofizyka gwiazd". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [121 g], [0,81 s], [bez tłumienia],
  [drugi], [221 g], [0,101 s], [słabe tłumienie],
  [trzeci], [321 g], [], [odrzucony],
)

W części 21.6 omawiamy zagadnienie "astrofizyka gwiazd". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne.


= Powtórzenie przed egzaminem

W części 22.1 omawiamy zagadnienie "powtórzenie przed egzaminem". Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija. Ćwiczenie domowe polega na wyprowadzeniu tej zależności z drugiej zasady dynamiki.

W części 22.2 omawiamy zagadnienie "powtórzenie przed egzaminem". Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Ciężarek zawieszony na sprężynie wraca do położenia równowagi, a potem je mija.



W części 22.3 omawiamy zagadnienie "powtórzenie przed egzaminem". Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi. Wynik nie zależy od masy, co na pierwszy rzut oka wydaje się dość dziwne. Zapisujemy to jako $omega = sqrt(k / m)$ i od razu sprawdzamy jednostki.

$ x(t) = A_22 e^(-gamma t) cos(omega t + phi), quad omega = sqrt(omega_0^2 - gamma^2) $

== Najważniejsze punkty

- amplituda *maleje* wykładniczo z czasem, co widać na wykresie
- okres nie zależy od _początkowego_ wychylenia
- energia układu spada dwa razy szybciej niż amplituda

+ zapisz równanie ruchu
+ podstaw rozwiązanie próbne
+ wyznacz stałe z warunków początkowych

#figure(
  wykres(1 * 0.6, 84),
  caption: [Przebieg wychylenia i prędkości, przypadek 22.],
)

W części 22.4 omawiamy zagadnienie "powtórzenie przed egzaminem". Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń. Łatwo pomylić częstość z częstotliwością, a różni je czynnik dwa pi.



W części 22.5 omawiamy zagadnienie "powtórzenie przed egzaminem". Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks. Prowadzący podkreślił, że wzór ma sens wyłącznie dla małych wychyleń.

#table(
  columns: 4,
  [Pomiar], [Masa], [Okres], [Uwagi],
  [pierwszy], [122 g], [0,82 s], [bez tłumienia],
  [drugi], [222 g], [0,102 s], [słabe tłumienie],
  [trzeci], [322 g], [], [odrzucony],
)

W części 22.6 omawiamy zagadnienie "powtórzenie przed egzaminem". Na wykładzie zaczęliśmy od przykładu, który każdy zna z życia codziennego. Jeśli zwiększymy sztywność, częstość rośnie jak pierwiastek z tej sztywności. Zakładamy, że opór powietrza można pominąć, choć w rzeczywistości nigdy nie znika. Pomiar w laboratorium dał błąd rzędu trzech procent, głównie przez refleks.

Koniec notatek. Ostatni akapit przed przerwą świąteczną.
