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
  // Vorbereitungs-Darts: höchster Wert zuerst; bei gleichem Wert lieber Single als Treble als Double
  const MULT_RANK = { 1: 0, 3: 1, 2: 2 };
  const SETUP_ORDER = [...ALL_DARTS].sort((a, b) => b.value - a.value || MULT_RANK[a.mult] - MULT_RANK[b.mult]);
  const cache = {};

  // Profi-Checkout-Tabelle (Double Out), 170–41 nach mydartpfeil.com, darunter Standardwege
  const PRO_TABLE = '170 T20 T20 BULL|167 T20 T19 BULL|164 T20 T18 BULL|161 T20 T17 BULL|160 T20 T20 D20|158 T20 T20 D19|157 T20 T19 D20|156 T20 T20 D18|155 T20 T19 D19|154 T20 T18 D20|153 T20 T19 D18|152 T20 T20 D16|151 T20 T17 D20|150 T20 T18 D18|149 T20 T19 D16|148 T20 T20 D14|147 T20 T17 D18|146 T20 T18 D16|145 T20 T19 D14|144 T20 T20 D12|143 T20 T17 D16|142 T20 T14 D20|141 T20 T19 D12|140 T20 T20 D10|139 T20 T13 D20|138 T20 T18 D12|137 T20 T19 D10|136 T20 T20 D8|135 T20 T17 D12|134 T20 T16 D13|133 T20 T19 D8|132 T20 T16 D12|131 T19 T14 D16|130 T20 T20 D5|129 T19 T16 D12|128 T18 T14 D16|127 T20 T17 D8|126 T19 T19 D6|125 T18 T19 D7|124 T20 T14 D11|123 T19 T16 D9|122 T18 T18 D7|121 T20 T11 D14|120 T20 20 D20|119 T19 T12 D13|118 T20 18 D20|117 T19 20 D20|116 T19 19 D20|115 T20 15 D20|114 T19 17 D20|113 T19 16 D20|112 T20 T12 D8|111 T19 14 D20|110 T20 T10 D10|109 T20 9 D20|108 T20 16 D16|107 T19 T10 D10|106 T20 T10 D8|105 T20 13 D16|104 T19 15 D16|103 T19 10 D18|102 T20 10 D16|101 T20 9 D16|100 T20 D20|99 T19 10 D16|98 T20 D19|97 T19 D20|96 T20 D18|95 T19 D19|94 T18 D20|93 T19 D18|92 T20 D16|91 T17 D20|90 T20 D15|89 T19 D16|88 T20 D14|87 T17 D18|86 T18 D16|85 T15 D20|84 T20 D12|83 T17 D16|82 BULL D16|81 T19 D12|80 T20 D10|79 T19 D11|78 T18 D12|77 T19 D10|76 T20 D8|75 T17 D12|74 T14 D16|73 T19 D8|72 T16 D12|71 T13 D16|70 T18 D8|69 T19 D6|68 T16 D10|67 T9 D20|66 T10 D18|65 T11 D16|64 T16 D8|63 T13 D12|62 T10 D16|61 T15 D8|60 20 D20|59 19 D20|58 18 D20|57 17 D20|56 T16 D4|55 15 D20|54 14 D20|53 13 D20|52 12 D20|51 11 D20|50 10 D20|49 9 D20|48 16 D16|47 7 D20|46 6 D20|45 13 D16|44 12 D16|43 3 D20|42 10 D16|41 9 D16|39 7 D16|37 5 D16|35 3 D16|33 1 D16|31 15 D8|29 13 D8|27 11 D8|25 9 D8|23 7 D8|21 5 D8|19 3 D8|17 1 D8|15 7 D4|13 5 D4|11 3 D4|9 1 D4|7 3 D2|5 1 D2|3 1 D1';
  const parseLabel = (l) => {
    if (l === 'BULL') return dart(2, 25);
    if (l === '25') return dart(1, 25);
    const m = { T: 3, D: 2 }[l[0]] || 1;
    return dart(m, Number(m === 1 ? l : l.slice(1)));
  };
  const PRO = {};
  PRO_TABLE.split('|').forEach(row => { const [n, ...ds] = row.split(' '); PRO[n] = ds.map(parseLabel); });
  for (let n = 2; n <= 40; n += 2) PRO[n] = [dart(2, n / 2)];

  function checkout(rest, dartsLeft = 3, doubleOut = true) {
    if (doubleOut && PRO[rest] && PRO[rest].length <= dartsLeft) return PRO[rest];
    const key = rest + '|' + dartsLeft + '|' + doubleOut;
    if (key in cache) return cache[key];
    let result = null;
    if (rest > 0 && rest <= 180) {
      const finals = doubleOut ? ALL_DARTS.filter(d => d.mult === 2) : ALL_DARTS;
      const sortedFinals = [...finals].sort((a, b) =>
        doubleOut ? FINISH_PREF.indexOf(a.num) - FINISH_PREF.indexOf(b.num) : b.value - a.value || MULT_RANK[a.mult] - MULT_RANK[b.mult]);
      for (let n = 1; n <= dartsLeft && !result; n++) {
        result = search(rest, n, sortedFinals);
      }
      // Single Out: Reihenfolge egal, also höchste Darts zuerst anzeigen
      if (result && !doubleOut) result = [...result].sort((a, b) => b.value - a.value);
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
