# Credits

Texts, music, sound effects, UI graphics and weather overlays are made for this project (generated in code or written by hand).

## Character sprites (heroes, humanoid enemies)
Composed by `tools/gen-sprites.ts` from the **Universal LPC Spritesheet Character Generator**
(https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator, commit `5062450da9533a28e24c80fb5da959af3c225b82`),
based on the Liberated Pixel Cup art. Layers were combined, recoloured with the LPC palettes and
re-arranged into 128×128 frames.

- Licenses (each file under one or more of): CC-BY 4.0, CC-BY-SA 3.0, CC0, GPL 2.0, GPL 3.0, OGA-BY 3.0, OGA-BY 3.0+
- Authors: Benjamin K. Smith (BenCreating), bluecarrot16, Carlo Enrico Victoria (Nemisys), dalonedrau, DarkwallLKE, Dr. Jamgo, Durrani, Eliza Wyatt (ElizaWy), ElizaWy, Evert, JaidynReiman, Joe White, Johannes Sjölund (wulax), kheftel, laetissima, Luke Mehl, Manuel Riecke (MrBeast), Matthew Krohn (makrohn), Michael Whitlock (bigbeargames), MuffinElZangano, Napsio, Nila122, Pierre Vigier (pvigier), Sander Frenken (castelonia), Stephen Challener (Redshrike), Thane Brimhall (pennomi), TheraHedwig, Tuomo Untinen (reemax)
- Exact list per file with author, license and source URLs: `assets/sprites/CREDITS.csv`
- Since parts are CC-BY-SA / GPL, the generated sprite sheets in `assets/sprites/` are shared under the same terms.

## Creatures (beasts and bosses)
Cut 1:1 from LPC-style sheets by `tools/lib/creatures.ts` (`tools/creatures.yaml`), partly recoloured;
shared under the same terms. Per-file list in `assets/sprites/CREDITS.csv`.
- **LPC Wolf Animation**, **LPC Golem**, **LPC Spider** by Stephen "Redshrike" Challener, contributed by William.Thompsonj – CC-BY 3.0 / GPL 3.0 –
  https://opengameart.org/content/lpc-wolf-animation · https://opengameart.org/content/lpc-golem · https://opengameart.org/content/lpc-spider
- **Rodents – rat rework** by Tuomo Untinen (Reemax), Jordan Irwin (AntumDeluge) – CC-BY-SA 3.0 – https://opengameart.org/content/rodents-rat-rework
- **LPC Bat (combined/extended)** by bagzie, bluecarrot16 (combined by Evert) – OGA-BY 3.0 – https://opengameart.org/content/lpc-bat-combinedextended
- **LPC Wolfman** by Benjamin K. Smith (BenCreating), Johannes Sjölund (wulax), Matthew Krohn (makrohn), Stephen Challener (Redshrike), William.Thompsonj; commissioned by castelonia – CC-BY-SA 3.0 / GPL 3.0 – https://opengameart.org/content/lpc-wolfman
- Will-o'-wisp flames from **[LPC] Items and game effects** by Tuomo Untinen (Reemax) – CC-BY-SA 3.0 – https://opengameart.org/content/lpc-items-and-game-effects
- The Willow Mother is built on a dead tree from **[LPC] Trees Mega-Pack** by bluecarrot16, Jetrel, Zabin, Hyptosis, Surt, Buch, Johann Charlot, Stephen Challener and the Open Surge team, Gaurav Munjal, Ivan Voirol (Silver IV), Guido Bos, Yar, Paulina Riva (PauR), William.Thompsonj, Casper Nilsson, ansimuz, qubodup, Bart K., Blarumyrran, Lanea Zimmerman (Sharm), Leonard Pabin, Chris Phillips, Barbara Rivera, Talosaurus – CC-BY-SA 3.0 – https://opengameart.org/content/lpc-trees ;
  willow hair, cocoons, face and animation drawn for this project (`tools/lib/willowMother.ts`).

## Scene backdrops
- **Pixel Art Fantasy Game Battlegrounds** by CraftPix.net 2D Game Assets – OGA-BY 3.0 –
  https://opengameart.org/content/pixel-art-fantasy-game-battlegrounds
  Layers reduced to native resolution, recombined and recoloured for the regions by `tools/gen-backdrops.ts` (`tools/backdrops.yaml`).

## Battle effects
- **Extended LPC Magic Pack** by daneeklu – CC-BY-SA 3.0 / GPL 3.0 – https://opengameart.org/content/extended-lpc-magic-pack
- **[LPC] Items and game effects** by Tuomo Untinen (Reemax) – CC-BY-SA 3.0 / GPL 2.0 / GPL 3.0 – https://opengameart.org/content/lpc-items-and-game-effects
  Frames cut and partly recoloured by `tools/gen-vfx.ts` (`tools/vfx.yaml`); shared under the same terms.

## Fonts (bundled, offline)
- **Pixelify Sans** by Stefie Justprince – SIL Open Font License 1.1 – via [@fontsource/pixelify-sans](https://fontsource.org/fonts/pixelify-sans)
- **Alegreya** by Juan Pablo del Peral (Huerta Tipográfica) – SIL Open Font License 1.1 – via [@fontsource/alegreya](https://fontsource.org/fonts/alegreya)

## Libraries
- Build only: Vite, TypeScript, Vitest, yaml, pngjs (MIT / ISC / Apache-2.0)
