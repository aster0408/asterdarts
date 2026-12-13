# AsterDarts 🎯

Darts-Zähler als Web-App (PWA) mit HTML, CSS und JavaScript, ohne Frameworks und ohne Datenbank.
Gezählt wird per Tippen oder automatisch per Handykamera. Ein englischer Caller sagt die Punkte an.

## Starten am Laptop

1. Den Ordner `darts` in VS Code öffnen.
2. Die Erweiterung **Live Server** installieren (von Ritwick Dey).
3. Rechtsklick auf `index.html` und dann **Open with Live Server** wählen.

Die App läuft dann unter `http://127.0.0.1:5500`. Am Laptop funktioniert dort auch die Webcam.

## Testen am Handy (mit Kamera)

Auf dem Handy darf der Browser die Kamera nur über **https** benutzen. So geht es am einfachsten:

1. Auf https://app.netlify.com/drop gehen.
2. Den ganzen Ordner `darts` hineinziehen.
3. Den Link am Handy öffnen. Am iPhone über **Teilen → Zum Home-Bildschirm** wird daraus eine richtige App.

## Kamera einrichten

- Das Handy fest hinstellen (Stativ oder Halterung), leicht seitlich unter oder über der Scheibe. Es muss die ganze Scheibe sehen.
- Beim **Kalibrieren** tippst du nacheinander auf den **äußeren Rand des Double-Rings** in der Mitte von **20, 6, 3 und 11**.
  Danach sollten die grünen Linien genau auf den Ringen deiner Scheibe liegen. Sonst kalibrierst du einfach noch einmal.
- Gutes, gleichmäßiges Licht hilft am meisten. Ein LED-Ring um die Scheibe ist ideal.
- Ablauf: werfen → nach 3 Darts die Darts ziehen. Die App erkennt das Ziehen und schließt die Aufnahme automatisch ab.
- Wenn etwas falsch erkannt wurde, tippst du auf das Feld (z. B. „T20“) und dann auf den richtigen Wert.
- **Board clear** übernimmt das aktuelle Bild als leere Scheibe, falls die Erkennung mal durcheinanderkommt.

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Alle Bildschirme (Setup, Kamera, Wer beginnt, Bull-off, Münzwurf, Spiel, Ergebnis) |
| `css/style.css` | Design |
| `js/board.js` | Dartscheiben-Geometrie, Punkteberechnung, Homographie, Checkout-Vorschläge |
| `js/game.js` | Spiellogik: X01, Legs/Sets, Double Out, Bust, Undo, Statistiken |
| `js/camera.js` | Kamera-Erkennung (Bildvergleich, Dartspitze finden) |
| `js/caller.js` | Englischer Caller (Web Speech API) |
| `js/app.js` | Bedienoberfläche und Ablauf |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installierbare App und Offline-Funktion |

Einstellungen, Spielernamen und die Kalibrierung werden im Browser gespeichert (localStorage).
