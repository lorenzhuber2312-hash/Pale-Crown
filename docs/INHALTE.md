# Inhalte schreiben

Alle Inhalte liegen in `data/` als YAML. Nach jeder Änderung: `npm run validate` (muss **0 Fehler** melden). Im laufenden `npm run dev` lädt das Spiel geänderte Daten automatisch neu.

## Wo liegt was?

| Ordner/Datei | Inhalt |
|---|---|
| `config.yaml` | Spielkonstanten (Ereignisse zwischen Etappen, Zahl der Nebenstränge …) |
| `strings.yaml` | Oberflächentexte |
| `classes.yaml`, `heroes.yaml`, `skills.yaml`, `regions.yaml`, `companions.yaml` | Tabellen |
| `items/*.yaml`, `enemies/*.yaml` | Items und Gegner, beliebig auf Dateien verteilt |
| `events/*.yaml` | einzelne Nebenereignisse (Liste) |
| `stories/*.yaml` | eine Hauptstory pro Datei: Kopf + `stages` (Etappen in Reihenfolge) + `subEvents` |
| `strands/*.yaml` | ein Nebenstrang pro Datei: Kopf + `steps` (Schritte in Reihenfolge) + `subEvents` |

## Ein Ereignis

```yaml
- id: tinker_at_crossroads        # a–z, 0–9, _ ; eindeutig
  title: Der Kesselflicker
  image: { scene: road, motifs: [npc_tinker] }   # Szenen: moor, road, fields, forest, snow, volcano, ashland (+ _night)
  when: { time: [morning, day], region: grenzmark }   # wann es gezogen werden darf (optional)
  weight: 8          # Häufigkeit, Standard 10
  once: true         # nur einmal pro Lauf
  cooldown: 30       # frühestens nach 30 Ereignissen wieder
  text: |
    Absätze durch Leerzeile trennen. Wörtliche Rede mit „…“.
  options:           # 2 bis 5
    - text: Einen Heiltrank kaufen (20 Gold).
      cost: { gold: 20 }                 # wird abgezogen; ohne genug Gold gesperrt
      result: { text: …, effects: [ { item: healing_potion } ] }
    - text: Um den Preis feilschen.
      check: { stat: cha, difficulty: 9 }  # riskant: Chance wird angezeigt
      success: { text: …, effects: [ … ] }
      failure: { text: … }
    - text: Mit ihm über alte Zeiten reden.
      requires: { stats: { cha: 12 } }   # sichtbar, aber gesperrt mit Hinweis
    - text: Ins Jagdhorn stoßen.
      when: { items: [stag_horn] }       # ohne das Item unsichtbar
    - text: Weitergehen.                 # mindestens eine Option ohne Bedingung/Kosten
```

**Werte:** `str` Stärke, `dex` Geschick, `man` Mana, `int` Intelligenz, `wis` Weisheit, `cha` Charisma.
**Schwierigkeit:** 5 leicht · 10 mittel · 15 schwer · 20 sehr schwer · 25 heroisch. Chance = 50 % + 5 % × (Wert − Schwierigkeit), 5–95 %.

## Bedingungen (`when`)

`region`, `story`, `minStage`/`maxStage`, `minLevel`/`maxLevel`, `flags` (alle gesetzt), `anyFlags`, `notFlags`, `items`, `notItems`, `class`, `time` (`morning day evening night`), `weather` (`clear rain fog storm snow ash`), `companion` (id, `any`, `none`), `stats` (Mindestwerte), `minGold`.

## Effekte (`effects`)

| Effekt | Beispiel |
|---|---|
| Lebenspunkte, Mana, Gold, Erfahrung | `{ hp: -5 }`, `{ mana: 3 }`, `{ gold: 10 }`, `{ xp: 15 }` |
| Item geben/nehmen | `{ item: healing_potion, count: 2 }`, `{ removeItem: lockpicks }` |
| Merker | `{ flag: wm_saw_children }`, `{ clearFlag: … }` |
| Kampf | `{ combat: { enemies: [grey_one], win: { text: …, effects: […] }, flee: { … }, canFlee: false } }` |
| Zufallskampf | `{ combat: { encounter: { family: [beast], count: [1, 2], danger: 1 }, win: … } }` – Gegner der Region, Gefahrstufe nach Etappe (`dangerByStage` in `config.yaml`); Familien: beast, human, undead, spirit, grey |
| Begleiter | `{ companion: ilka }`, `{ removeCompanion: true }` |
| Reisen, Zeit, Rast | `{ travel: grenzmark }`, `{ time: 2 }`, `{ rest: true }` |
| Tagebuch | `{ journal: "Text" }` |
| Folge-Ereignis später | `{ chain: { event: some_id, after: [3, 6] } }` |
| Inventar erweitern | `{ unlockSlot: head }`, `{ bagSlots: 2 }` |
| Punkte, Erfolg, Geheimnis | `{ score: 100, reason: Rätsel }`, `{ achievement: … }`, `{ secret: old_well }` |
| Skill lernen | `{ learnSkill: fireball }` |
| Strang/Etappe | `{ strandFail: true }` (Strang scheitert), `{ hold: true }` (Schritt zählt noch nicht) |
| Spielende (Sieg) | `{ endRun: wm_all_saved }` (Ende muss in der Story stehen) |

Ein Ausgang kann mit `next: event_id` sofort in eine weitere Karte (ein `subEvent`) übergehen.

## Was das Prüfskript findet

Tippfehler in Schlüsseln, fehlende Items/Gegner/Regionen/Skills, Merker, die abgefragt, aber nie gesetzt werden, Ereignisse ohne freien Ausgang, Proben ohne `success`/`failure`, `next`-Kreise, unerreichbare Werte, gerade Anführungszeichen, zu wenige Nebenereignisse pro Region.
