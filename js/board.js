// AsterDarts – Dartscheiben-Geometrie, Punkteberechnung und Homographie
// Alle Board-Koordinaten in Millimetern, Mittelpunkt (0,0), y zeigt nach unten (wie im Bild).

const Board = (() => {
  // Segmente im Uhrzeigersinn, beginnend oben
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

  // Radien einer Standard-Steeldartscheibe (mm)
  const R = {
    bull: 6.35,        // Bullseye (50)
    outerBull: 15.9,   // Outer Bull (25)
    trebleIn: 99,
    trebleOut: 107,
    doubleIn: 162,
    doubleOut: 170,
  };

  // Kalibrierpunkte: äußerer Rand des Double-Rings in der Mitte von 20, 6, 3, 11
  const CALIB_POINTS = [
    { label: '20', x: 0, y: -R.doubleOut },
    { label: '6', x: R.doubleOut, y: 0 },
    { label: '3', x: 0, y: R.doubleOut },
    { label: '11', x: -R.doubleOut, y: 0 },
  ];

  function dart(mult, num) {
    if (num === 0) return { mult: 0, num: 0, value: 0, label: 'MISS' };
    if (num === 25) {
      return mult === 2
        ? { mult: 2, num: 25, value: 50, label: 'BULL' }
        : { mult: 1, num: 25, value: 25, label: '25' };
    }
    const prefix = mult === 3 ? 'T' : mult === 2 ? 'D' : '';
    return { mult, num, value: mult * num, label: prefix + num };
  }

  // Punkt (mm) -> Dart
  function scoreAt(x, y) {
    const r = Math.hypot(x, y);
    if (r <= R.bull) return dart(2, 25);
    if (r <= R.outerBull) return dart(1, 25);
    if (r > R.doubleOut) return dart(0, 0);
    let angle = Math.atan2(x, -y) * 180 / Math.PI; // 0° = oben, im Uhrzeigersinn
    if (angle < 0) angle += 360;
    const idx = Math.floor(((angle + 9) % 360) / 18);
    const num = ORDER[idx];
    if (r >= R.doubleIn) return dart(2, num);
    if (r >= R.trebleIn && r <= R.trebleOut) return dart(3, num);
    return dart(1, num);
  }

  // ---------- Homographie (4 Punkte) ----------
  // Liefert 3x3-Matrix (Array mit 9 Werten), die src -> dst abbildet
  function homography(src, dst) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i];
      const { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve(A, b);
    if (!h) return null;
    return [...h, 1];
  }

  // Gauß-Elimination mit Pivotisierung
  function solve(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }

  function apply(H, x, y) {
    const w = H[6] * x + H[7] * y + H[8];
    return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
  }

  function invert(H) {
    const [a, b, c, d, e, f, g, h, i] = H;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    return [
      A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
      B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
      C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
    ];
  }

  // ---------- Checkout-Vorschläge ----------
  const ALL_DARTS = (() => {
    const list = [];
    for (let n = 1; n <= 20; n++) for (let m = 1; m <= 3; m++) list.push(dart(m, n));
    list.push(dart(1, 25), dart(2, 25));
    return list;
  })();
  const FINISH_PREF = [20, 16, 8, 18, 12, 10, 25, 14, 6, 4, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1];
  const SETUP_ORDER = [...ALL_DARTS].sort((a, b) => b.value - a.value || (b.mult === 3) - (a.mult === 3));
  const cache = {};

  function checkout(rest, dartsLeft = 3, doubleOut = true) {
    const key = rest + '|' + dartsLeft + '|' + doubleOut;
    if (key in cache) return cache[key];
    let result = null;
    if (rest > 0 && rest <= 180) {
      const finals = doubleOut ? ALL_DARTS.filter(d => d.mult === 2) : ALL_DARTS;
      const sortedFinals = [...finals].sort((a, b) =>
        doubleOut ? FINISH_PREF.indexOf(a.num) - FINISH_PREF.indexOf(b.num) : b.value - a.value);
      for (let n = 1; n <= dartsLeft && !result; n++) {
        result = search(rest, n, sortedFinals);
      }
    }
    cache[key] = result;
    return result;
  }

  // Zuerst das bevorzugte Finish-Double wählen, dann passende Vorbereitungs-Darts suchen
  function search(rest, n, finals) {
    for (const f of finals) {
      const need = rest - f.value;
      if (n === 1) { if (need === 0) return [f]; continue; }
      if (need <= 0) continue;
      const setup = setupDarts(need, n - 1);
      if (setup) return [...setup, f];
    }
    return null;
  }

  function setupDarts(value, k) {
    if (k === 1) return SETUP_ORDER.find(d => d.value === value) ? [SETUP_ORDER.find(d => d.value === value)] : null;
    for (const d of SETUP_ORDER) {
      if (d.value >= value) continue;
      const tail = setupDarts(value - d.value, k - 1);
      if (tail) return [d, ...tail];
    }
    return null;
  }

  return { ORDER, R, CALIB_POINTS, dart, scoreAt, homography, apply, invert, checkout };
})();

if (typeof module !== 'undefined') module.exports = Board;
