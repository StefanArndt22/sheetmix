# SheetMix

Web-App für Lobpreisbands. Läuft komplett im Browser, es wird nichts hochgeladen.

- **Sheets:** Chordsheet-PDF aus SongSelect einlesen, in mehrere Tonarten und in Stufen umsetzen, als PDF oder Word ausgeben.
- **MD Cues:** Eigenes Blatt für den MD, rechts neben jeder Zeile steht Platz für Ansagen wie „Piano only“.
- **Übe-Tracks:** Aus einem Ordner mit Einzelspuren je Instrument eine MP3 mischen, in der das Instrument im Vordergrund steht.

## Als App auf dem Mac

Den Link in Chrome öffnen und „Installieren“ wählen, oder in Safari „Ablage“ > „Zum Dock hinzufügen“.
Lieder werden nur in dem Browser gespeichert, in dem sie eingelesen wurden.

## Entwickeln

```
npm install
npm test
npm run build
```

Der Build schreibt die fertige App nach `docs/index.html`. GitHub Pages liefert den Ordner `docs` aus.

## Verwendete Pakete

pdf.js (Apache 2.0), JSZip (MIT), lamejs (LGPL 3.0), Carlito und Public Sans (SIL Open Font License 1.1)
