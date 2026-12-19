# Recherche – Ergebnisse und abgeleitete Entscheidungen

Stand: Etappe 1. Kurzfassung; Quellen am Ende.

## 1. Ereignis-Systeme (Life in Adventure, Storylets)

**Befund**
- *Life in Adventure* (Studio Wheel): textbasiertes Fantasy-RPG mit Pixelbildern. Ereignisse mit Optionen, Ausgang hängt von Werten (Stärke, Geschick, Intelligenz, Charisma, Weisheit, Konstitution), Items und früheren Entscheidungen ab. Rundenkampf, Ranking per Punkte, mehrere Enden. Die meistgenannte Kritik: manche Ereignisse wiederholen sich zu oft, andere tauchen fast nie auf.
- Das Muster dahinter heißt in der Fachliteratur **Storylets** bzw. „quality-based narrative“ (Failbetter, Emily Short): kleine Texteinheiten mit *Voraussetzungen* (Wertebereiche, Merker) und *Folgen* (ändern Werte, schalten Neues frei). Auswahl entweder gewichtet zufällig (z. B. Ice-Bound) oder „salienzbasiert“ (das am besten passende Ereignis gewinnt).
- Erfolgsproben in ähnlichen Spielen: entweder harte Schwelle (Wert ≥ X) oder lineare Chance (Wert × Faktor, begrenzt).

**Entscheidung**
- Jedes Ereignis ist ein Storylet: `conditions` (Ort, Stufe, Merker, Items, Tageszeit, Wetter, Begleiter) → Optionen → `outcomes` (Effekte). Auswahl: Filtern nach Bedingungen, dann gewichtete Ziehung.
- Gegen das Wiederholungsproblem: Sperrliste der letzten 20 Ereignisse, Einmal-Ereignisse, Abklingzeit je Ereignis und eine Gewichtsabsenkung für häufig gesehene Ereignisse.
- Beides kombiniert: harte Schwellen für Optionen („erst ab Charisma 12“), lineare Chance für riskante Optionen (Formel in der Gliederung).

## 2. Abwehr-Minispiele (Super Mario RPG, Paper Mario, Clair Obscur)

**Befund**
- *Super Mario RPG*: Tastendruck kurz vor dem Treffer, zwei Güteklassen („gut“ und „perfekt“); nicht jeder Angriff ist abwehrbar, Spezialangriffe haben eigene Fenster.
- *Paper Mario TTYD*: „Guard“ (normales Fenster, weniger Schaden) und „Superguard“ (≈ ¼ s enger, kein Schaden, Rückstoßschaden). Abzeichen machen die Eingaben leichter oder schwerer – im Tausch gegen Belohnung.
- *Clair Obscur: Expedition 33*: Ausweichen mit großem Fenster, Parieren eng (laut Spielern ca. 9 Frames ≈ 150 ms); Parieren gibt Ressourcen und Gegenangriffe; Schwierigkeitsgrad verändert die Fenster. Häufigster Spielerwunsch: klare Ankündigung, wann das Fenster aufgeht.
- Rhythmus-Spiele: typische Fenster 200–400 ms (±100–200 ms) je nach Schwierigkeit; Android hat höhere, geräteabhängige Touch-Latenz → Kalibrierung (Versatz) ist üblich.

**Entscheidung**
- Zwei Stufen je Angriff: **Gut** (−60 % Schaden) und **Perfekt** (kein Schaden + Bonus: Gegenangriff oder +1 Mana). Perfekt ist deutlich enger.
- Jeder Angriff hat ein deutliches **Vorzeichen** (Aufblitzen, Ausholbewegung, Ton), damit es fair bleibt, aber verschiedene Rhythmen (Verzögerungen, Finten) gegen Eintönigkeit.
- Fenster werden mit der **Zeit der Eingabe** (`PointerEvent.timeStamp`) gemessen, nicht mit dem nächsten Frame. Dazu ein einstellbarer **Latenz-Versatz** (Kalibrierung in den Einstellungen) und ein Schwierigkeitsfaktor.
- Wie bei Paper Mario: Items erweitern Fenster, legendäre Items übernehmen begrenzt (Ladungen).

## 3. Pixelart 32×32, Palette, Animation, Ebenen

**Befund**
- Ebenen-Systeme („Paper Doll“) funktionieren, wenn alle Ebenen **identisches Frame-Layout** haben; Waffen/Bögen wechseln teils vor und hinter den Körper. Alle Kosmetik muss in **eine Palette** passen, sonst wirkt es uneinheitlich.
- Figuren in 32×32 belegen meist nur ca. 14–20 × 26–30 px – Rest ist Platz für Waffen und Bewegung.
- Wenige Frames wirken lebendig durch klare Schlüsselposen, ein „Smear“-Frame beim Schlag, Squash & Stretch und zusätzliche Code-Effekte (Wackeln, Aufblitzen, Verschieben).

**Entscheidung**
- **Eigene Palette mit 32 Farben** (Farbrampen für Haut, Haar, Metall, Leder, Stoff, Natur, Feuer, Eis, Untote, UI). Wird als `.gpl`/`.hex` mitgeliefert, damit sie in Aseprite geladen werden kann. Keine Fremdpalette → keine Lizenzfrage.
- Ebenen in fester Reihenfolge: hinterer Waffenarm/Nebenhand → Körper → Kleidung → Rüstung → Haare → Kopfschutz → Waffe. Jede Ebene ist ein eigenes Spritesheet mit gleichem Layout.
- Animationen (Frames): Ruhe 2, Schlag 3, Schuss 3, Zauber 3, Treffer 1, Block 1, Ausweichen 2, Tod 3 = 18 Frames. Der Rest kommt aus Code-Bewegung.
- Haar- und Stofffarben werden über **Paletten-Tausch** erzeugt (ein Sprite, viele Farben).

## 4. Scharfe Pixel auf dem Handy

**Befund**
- Pixel bleiben nur scharf, wenn jedes Quellpixel auf eine **ganzzahlige Anzahl Gerätepixel** fällt. `imageSmoothingEnabled = false` plus CSS `image-rendering: pixelated`.
- Das S24+ hat ein **nicht ganzzahliges devicePixelRatio** (Standard-Auflösung FHD+: 1080 px breit bei ~384 CSS-px → DPR ≈ 2,81). Ganzzahlig in CSS-Pixeln zu skalieren reicht dort *nicht*.

**Entscheidung**
- Canvas-Größe in **echten Gerätepixeln** (`devicePixelContentBox`, Fallback `CSS-Größe × DPR`, gerundet), Skalierungsfaktor ganzzahlig *in Gerätepixeln*, Rest als Rand. Gilt für Kampf-Canvas, Porträts und Ereignisbilder.
- Test im Browser bei 412 px und zusätzlich 384 px Breite (echte S24+-Breite) mit DPR 2,8125.

## 5. Touch-Steuerung

**Entscheidung**
- Pointer Events (`pointerdown/up/move`), `touch-action: none` nur auf der Kampffläche, sonst normales Scrollen.
- Wischen: Mindestweg 30 px, Richtung aus dem Winkel (4 Richtungen), Zeitpunkt = Start der Bewegung.
- Einhändig: alle wichtigen Knöpfe im unteren Drittel, Ziele ≥ 48 × 48 CSS-px, Abwehr-Eingaben überall auf der unteren Bildschirmhälfte möglich (kein Zielen nötig).
- Safe Areas per `env(safe-area-inset-*)` und `viewport-fit=cover`.
- Kurzes Vibrieren (`navigator.vibrate`) bei Perfekt-Abwehr, abschaltbar.

## 6. Chiptune mit der Web-Audio-API

**Befund**
- Zuverlässiges Timing: JavaScript-Timer (~25 ms) plant Noten mit ~100 ms Vorlauf auf der Audio-Uhr (`AudioContext.currentTime`) ein („A Tale of Two Clocks“).
- Rechteckwellen mit verschiedenen Pulsbreiten lassen sich über `PeriodicWave` bauen.

**Entscheidung**
- Kleiner Synthesizer im Stil alter Konsolen: 2 Pulskanäle (12,5 / 25 / 50 %), 1 Dreieck (Bass), 1 Rauschen (Schlagzeug). Lieder als Daten (Noten-Text im Tracker-Stil), Soundeffekte als kurze Parameterlisten.
- Audio startet erst nach der ersten Berührung (Browser-Regel). Getrennte Regler für Musik und Effekte, Stumm-Schalter.

## 7. Offline, PWA und Capacitor

**Befund**
- Capacitor packt die Web-Dateien in die APK → offline ohne Service Worker. Service Worker können in der Capacitor-WebView die Plugin-Einbindung stören.
- Für Spielstände in nativen Apps wird `@capacitor/preferences` (Android: SharedPreferences) empfohlen; WebView-Speicher (localStorage) gilt als weniger verlässlich.
- APK-Bau auf GitHub Actions: Checkout → Node → `npm ci` → Build → `npx cap sync android` → JDK 21 → `./gradlew assembleDebug` → APK als Artefakt hochladen. Ohne Fremddienst möglich.

**Entscheidung**
- Web: eigener kleiner Service Worker (vorab gecachte Build-Dateien), wird **nur im Browser** registriert, nicht in der App.
- Speicher-Schicht mit zwei Umsetzungen: Browser = localStorage (+ `navigator.storage.persist()`), App = Capacitor Preferences. Autospeichern nach jedem Ereignis und jeder Kampfrunde.
- Export/Import als `.json`-Datei. Browser: Download und Dateiauswahl. App: Datei schreiben + Teilen-Dialog (`@capacitor/filesystem`, `@capacitor/share`), Import über Dateiauswahl.
- Debug-APK über GitHub Actions (`workflow_dispatch` + bei Push auf `main`), Download als Artefakt.

## 8. Aseprite-Format

**Befund**
- Aseprite exportiert JSON mit `frames` (als Array oder Hash; je Frame `frame{x,y,w,h}`, `duration`) und `meta.frameTags` (`name`, `from`, `to`, `direction`). Tags nur mit „List Tags“ bzw. `--list-tags`.

**Entscheidung**
- Unser Generator schreibt **genau dieses Format** (Array-Variante). Der Loader liest Frames und Tags aus dem JSON, nicht aus dem Code. Wer in Aseprite neu exportiert („Array“, „Tags“ an), ersetzt Grafiken ohne Code-Änderung. Der Loader akzeptiert zur Sicherheit auch die Hash-Variante.

## 9. Technik-Entscheidung

- **TypeScript + Vite, kein UI-Framework.** Vite ist nur Werkzeug (Entwicklungsserver, Build); im Spiel landet reines JavaScript. TypeScript fängt Fehler in der datengetriebenen Engine früh ab.
- **DOM + CSS für Menüs und Ereigniskarten** (Text scharf, Scrollen, Barrierefreiheit), **Canvas für Kampf, Porträts und Ereignisbilder**.
- **Engine ohne DOM**: Ereignisse, Kampf, Werte, Punkte sind reine Funktionen mit gesetztem Zufallsgenerator. Dadurch laufen Prüfskript, Tests und Balance-Simulation in Node ohne Browser.
- **Gesetzter Zufall (Seed) im Spielstand**: Neu-Laden würfelt nicht neu – passt zum endgültigen Tod.
- Tests: Vitest (Logik), Playwright (Screenshots im Handy-Format, vorinstalliertes Chromium).
- Abhängigkeiten zur Laufzeit: nur Capacitor-Plugins in der App. Zum Bauen: Vite, TypeScript, Vitest, `yaml`, `pngjs`.

## Quellen

- Life in Adventure: [Hardcore Droid Review](https://www.hardcoredroid.com/life-in-adventure-review/), [TapTap](https://www.taptap.io/app/204242)
- Storylets: [Emily Short – Storylets: You Want Them](https://emshort.blog/tag/quality-based-narrative/), [Beyond Branching](https://emshort.blog/2016/04/12/beyond-branching-quality-based-and-salience-based-narrative-structures/), [Kreminski & Wardrip-Fruin – Sketching a Map of the Storylets Design Space](https://mkremins.github.io/publications/Storylets_SketchingAMap.pdf)
- Ereignisproben: [Mewgenics Adventure Events Guide](https://mewgenicswiki.org/articles/adventure-events-guide)
- Abwehr: [MarioWiki – Action Command](https://www.mariowiki.com/action_command), [MarioWiki – Superguard](https://www.mariowiki.com/Superguard), [Nintendo – Battling in Super Mario RPG](https://nintendo.com/us/whatsnew/heres-all-you-need-to-know-about-battling-in-super-mario-rpg), [Push Square – Clair Obscur Parry Guide](https://www.pushsquare.com/guides/clair-obscur-expedition-33-how-to-improve-parry-timing-and-make-parrying-easier), [Steam-Diskussion Parry-Fenster](https://steamcommunity.com/app/1903340/discussions/0/592895445665143471)
- Touch-Latenz: [Rhythm Quest Devlog – Latency Calibration](https://ddrkirbyisq.medium.com/rhythm-quest-devlog-10-latency-calibration-fb6f1a56395c), [Wireframe – Latency](https://wireframe.raspberrypi.com/articles/latency-what-it-is-and-how-to-minimise-it)
- Pixelart/Ebenen: [Soulbound – Pixel Art Character and Cosmetic System](https://soulbound.game/news/how-we-built-a-pixel-art-character-and-cosmetic-system/), [Seliel – Character Base](https://seliel-the-shaper.itch.io/character-base)
- Scharfe Pixel: [MDN – Crisp pixel art look](https://developer.mozilla.org/en-US/docs/Games/Techniques/Crisp_pixel_art_look), [web.dev – devicePixelContentBox](https://web.dev/articles/device-pixel-content-box), [web.dev – High DPI Canvas](https://web.dev/articles/canvas-hidipi)
- Audio: [web.dev – A tale of two clocks](https://web.dev/articles/audio-scheduling), [MDN – Advanced techniques](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Advanced_techniques)
- Capacitor: [Capacitor Preferences](https://capacitorjs.com/docs/v7/apis/preferences), [Capgo – Offline first](https://skills.sh/cap-go/capgo-skills/capacitor-offline-first), [Ionic – Build Android with GitHub Actions](https://ionic.io/docs/tutorials/integrations/github-actions/build-android), [DEV – Capacitor + GitHub Actions](https://dev.to/narottam04/seamlessly-convert-web-apps-to-android-app-automate-with-capacitor-and-github-actions-4e26)
- Aseprite: [Aseprite Community – JSON export](https://community.aseprite.org/t/what-exactly-does-the-data-in-exported-json-represent/28435), [aseprite-atlas Typen](https://app.unpkg.com/aseprite-atlas@3.0.0/files/dist/types/Aseprite.d.ts)
