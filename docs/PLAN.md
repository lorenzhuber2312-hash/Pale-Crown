# Technischer Plan

## Architektur

```
pale-crown/
  CLAUDE.md
  index.html                 single page, viewport-fit=cover
  src/
    engine/                  pure game logic, no DOM (runs in Node for tests/sim)
      rng.ts                 seeded RNG (state stored in save)
      state.ts               run state, hero, flags, inventory
      stats.ts               formulas (HP, mana, damage, chances)
      events/select.ts       weighted pick among eligible events
      events/resolve.ts      options, checks, effects
      combat/battle.ts       turn logic, AI, loot
      combat/defense.ts      timing judgement (pure, input = timestamps)
      score.ts, progression.ts
    ui/                      DOM screens (title, hero select, event card, inventory, ...)
    render/                  canvas: sprite loader (Aseprite JSON), layer compositor,
                             battle view, event scene composer, integer scaling
    audio/                   synth (pulse/triangle/noise), sfx, music sequencer
    platform/                storage (web/Capacitor), file export/import, haptics
  data/                      authored content (see below)
  assets/sprites/            generated PNG + Aseprite JSON from LPC parts (tools/sprites.yaml)
  assets/palette/            palette .gpl / .hex (UI, scenes, VFX)
  tools/                     build-data, validate, simulate, gen-sprites, screenshots
  tests/                     vitest
  android/                   Capacitor project (stage 7)
  .github/workflows/         APK build
```

Regel: `engine/` importiert nie aus `ui/`, `render/`, `audio/`, `platform/`. Die UI ruft die Engine und zeichnet deren Zustand.

## Datenformat für Inhalte

Inhalte liegen als Dateien in `data/`. Vorschlag: **YAML** für Ereignisse (lange deutsche Texte, Kommentare möglich, wenig Klammern), wird beim Bauen in JSON umgewandelt und geprüft. Für Tabellen (Gegner, Items, Skills) ebenfalls YAML; JSON wird genauso akzeptiert.

Beispiel eines Ereignisses:

```yaml
- id: moor_peat_cutter_bones
  title: Der Torfstecher
  image: { scene: moor_bog, motifs: [npc_peasant, prop_skull] }
  when:
    region: fennmoor
    time: [morning, day]
    notFlags: [peat_cutter_done]
  weight: 10
  text: |
    Ein alter Mann steht bis zu den Knien im schwarzen Wasser und starrt auf
    seinen Spaten. Daran hängt ein Fetzen Stoff – und eine Hand, braun wie Leder.
  options:
    - text: Ihm helfen, die Leiche zu bergen.
      check: { stat: STR, difficulty: 8 }
      success:
        text: Gemeinsam zieht ihr den Körper heraus ...
        effects: [ { flag: peat_body_found }, { xp: 15 } ]
      failure:
        text: Der Boden gibt nach ...
        effects: [ { hp: -6 } ]
    - text: Das Gebet für Ertrunkene sprechen.
      requires: { item: pilgrim_lantern }      # hidden without the item
      effects: [ { flag: peat_body_blessed }, { journal: "..." } ]
    - text: Weitergehen.
      effects: []
```

Effekte (Auswahl): `hp`, `mana`, `gold`, `xp`, `item`, `removeItem`, `flag`, `clearFlag`, `combat`, `companion`, `travel`, `time`, `journal`, `chain` (Folge-Ereignis nach N Ereignissen), `unlockSlot`, `score`, `achievement`.

## Prüfskript (`npm run validate`)

- Schema: Pflichtfelder, Typen, unbekannte Schlüssel.
- Verweise: Items, Gegner, Skills, Regionen, Bilder, Begleiter existieren.
- Merker: jeder abgefragte Merker wird irgendwo gesetzt (sonst „unmögliche Bedingung“).
- Ausgänge: jedes Ereignis hat mindestens eine Option ohne Sperre oder Probe (kein Festsitzen); jede Probe hat `success` und `failure`.
- Ketten: Ziele existieren, keine Kreise ohne Ausgang.
- Hauptstorys: alle 7 Etappen jeder Story und jeder Nebenstrang sind erreichbar (Simulation der Merker-Kette).
- Erreichbarkeit: Zahl passender Nebenereignisse je Region und Stufe ≥ Mindestwert (sonst Warnung).
- Texte: keine leeren Texte, typografische Anführungszeichen, Längenwarnung.
- Beutetabellen: Chancen 0–100 %, Items existieren.
- Item-Sprites: jedes `sprite` eines Items existiert für seinen Platz im Sprite-Manifest.

## Ereignis-Auswahl

1. Hat eine Kette ein fälliges Folge-Ereignis → dieses.
2. Sind seit der letzten Hauptstory-Etappe ≥ Ziel (6–10, zufällig pro Abschnitt, Wert in den Daten) Nebenereignisse vergangen und die nächste Etappe erfüllt ihre Bedingungen → Etappe.
3. Sonst: alle Nebenereignisse filtern (Bedingungen, nicht in den letzten 20, Einmal-Ereignisse nicht erledigt, Abklingzeit) → gewichtete Ziehung. Gewicht sinkt mit jeder Wiederholung.
4. Gibt es nichts → Rückfall-Ereignis der Region (Reise, Rast, Zufallskampf).

## Etappen

1. **Recherche, Plan, Gliederung** ✓
2. ✓ **Gerüst:** Vite/TS, Engine-Grundlagen, Datenformat + Prüfskript, Speichern + Export/Import, UI-Rahmen (Titel, Menü, Einstellungen), PWA/Offline, Screenshot-Skript.
3. ✓ **Kampf-Prototyp:** ein Held, ein Gegner, alle 4 Abwehr-Minispiele, Animationen, Sound, Musik.
4. ✓ **Inventar, Ausrüstung, Seltenheiten, Skills, Mana, Ebenen-Sprites.**
5. **Ereignis-System, Story-Wahl, eine komplette Hauptstory, Nebenstrang-Ziehung mit ersten Strängen, ca. 30 Nebenereignisse.**
6. **Inhalte:** 20 Helden, 50 Gegner (inkl. Zwischenbosse), 5 Endbosse, restliche 4 Hauptstorys, 20 Nebenstränge, Begleiter, Handel, Schmieden, Rast, Wetter, Geheimnisse, Bestiarium, Tagebuch, Erfolge, Ruhmeshalle.
7. **Balance-Simulation, Politur, APK (Capacitor + GitHub Actions), Installationsanleitung.**

Nach jeder Etappe: lauffähig, Commit, Bericht, Auswahlfrage.

## Prüfen

- `npm test` – Logik (Formeln, Auswahl, Kampf, Speichern).
- `npm run validate` – Daten.
- `npm run shots` – Playwright, 412×915 und 384×832 (DPR 2,8125), Screenshots nach `screenshots/`.
- `npm run sim` – Balance (ab Etappe 3 erste Version).
