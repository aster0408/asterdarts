// AsterDarts – Kamera-Erkennung
// Prinzip: Bild der Scheibe vor und nach dem Wurf vergleichen, den neuen Dart als
// zusammenhängende Fläche finden, die Spitze bestimmen und per Homographie in
// Board-Koordinaten (mm) umrechnen.

const DartCam = (() => {
  const PROC_W = 320;            // Verarbeitungsbreite (klein = schnell)
  const TICK_MS = 120;           // Abstand zwischen zwei Analysen
  const STILL_TICKS = 4;         // so viele ruhige Bilder hintereinander = "Bild steht"
  const STORAGE_KEY = 'asterdarts.calibration';

  let video, overlay, octx, proc, pctx, stream = null, timer = null;
  let w = 0, h = 0;
  let H = null, Hinv = null;
  let calib = null;              // 4 Punkte, normiert 0..1 im Videobild
  let calibPts = [];             // während der Kalibrierung
  let mask = null, maskCount = 0;
  let ref = null, prev = null, stillCount = 0;
  let mode = 'off';              // off | calibrate | detect | pull | paused
  let markers = [];              // erkannte Treffer zum Anzeigen (normiert)
  let lastBox = null;

  const handlers = { dart: null, pulled: null, status: null, calibrated: null };

  // ---------- Start / Stopp ----------
  function init(videoEl, overlayEl) {
    video = videoEl;
    overlay = overlayEl;
    octx = overlay.getContext('2d');
    proc = document.createElement('canvas');
    pctx = proc.getContext('2d', { willReadFrequently: true });
    overlay.addEventListener('pointerdown', onTap);
    loadCalibration();
  }

  async function start() {
    if (stream) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status('Camera not available. Open the app via https (e.g. Netlify) or localhost.');
      return false;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      status('No camera access: ' + e.message);
      return false;
    }
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    video.muted = true;
    await video.play().catch(() => {});
    await new Promise(r => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
    setupSizes();
    if (!timer) timer = setInterval(tick, TICK_MS);
    status(calib ? 'Camera ready' : 'Please calibrate the board');
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    ref = prev = null;
  }

  function setupSizes() {
    const vw = video.videoWidth, vh = video.videoHeight;
    w = PROC_W;
    h = Math.round(PROC_W * vh / vw);
    proc.width = w;
    proc.height = h;
    overlay.parentElement.style.aspectRatio = `${vw} / ${vh}`;
    resizeOverlay();
    if (calib) computeH();
  }

  function resizeOverlay() {
    const r = overlay.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    overlay.width = Math.max(1, Math.round(r.width * dpr));
    overlay.height = Math.max(1, Math.round(r.height * dpr));
    draw();
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', () => overlay && resizeOverlay());

  // ---------- Kalibrierung ----------
  function startCalibration() {
    calibPts = [];
    mode = 'calibrate';
    status(`Tap the OUTER edge of the double ring in the middle of ${Board.CALIB_POINTS[0].label}`);
    draw();
  }

  function onTap(e) {
    if (mode !== 'calibrate') return;
    const r = overlay.getBoundingClientRect();
    calibPts.push({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
    if (calibPts.length < 4) {
      status(`Now tap the outer double ring in the middle of ${Board.CALIB_POINTS[calibPts.length].label}`);
      draw();
      return;
    }
    calib = calibPts.slice();
    calibPts = [];
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(calib)); } catch (_) {}
    computeH();
    mode = 'paused';
    status(H ? 'Calibrated – check that the lines match your board' : 'Calibration failed, please try again');
    if (handlers.calibrated) handlers.calibrated(!!H);
    draw();
  }

  function loadCalibration() {
    try {
      const c = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(c) && c.length === 4) calib = c;
    } catch (_) {}
  }

  function computeH() {
    if (!calib || !w) return;
    const src = calib.map(p => ({ x: p.x * w, y: p.y * h }));
    H = Board.homography(src, Board.CALIB_POINTS);
    Hinv = H && Board.invert(H);
    buildMask();
    ref = prev = null;
  }

  // Nur Pixel innerhalb der Scheibe (plus etwas Rand) werden ausgewertet
  function buildMask() {
    mask = new Uint8Array(w * h);
    maskCount = 0;
    if (!H) return;
    const limit = Board.R.doubleOut + 12;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = Board.apply(H, x + 0.5, y + 0.5);
        if (Math.hypot(p.x, p.y) <= limit) { mask[y * w + x] = 1; maskCount++; }
      }
    }
  }

  // ---------- Bildanalyse ----------
  function grab() {
    pctx.drawImage(video, 0, 0, w, h);
    const data = pctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) {
      g[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
    }
    return g;
  }

  function tick() {
    if (!video.videoWidth) return;
    if (!H || mode === 'off' || mode === 'calibrate' || mode === 'paused') { draw(); return; }
    const cur = grab();
    if (prev) {
      let motion = 0;
      for (let i = 0; i < cur.length; i++) {
        if (mask[i] && Math.abs(cur[i] - prev[i]) > 22) motion++;
      }
      stillCount = motion < Math.max(8, maskCount * 0.0008) ? stillCount + 1 : 0;
    }
    prev = cur;
    // Auswerten, sobald das Bild ruhig ist – und danach regelmäßig, falls eine kleine
    // Änderung die Bewegungserkennung nicht ausgelöst hat
    if (stillCount < STILL_TICKS || (stillCount - STILL_TICKS) % 8 !== 0) return;

    if (!ref) { ref = cur; status('Ready – throw!'); return; }

    const diff = new Uint8Array(w * h);
    let count = 0;
    for (let i = 0; i < cur.length; i++) {
      if (mask[i] && Math.abs(cur[i] - ref[i]) > 30) { diff[i] = 1; count++; }
    }
    const minDart = Math.max(10, maskCount * 0.0005);
    if (window.DARTCAM_DEBUG) console.log('stable diff', count, 'mask', maskCount, 'mode', mode);
    if (count < minDart) return;

    // Große Änderung = Hand/Darts gezogen/Licht -> neues Referenzbild
    if (mode === 'pull' || count > maskCount * 0.06) {
      ref = cur;
      markers = [];
      lastBox = null;
      if (mode === 'pull') {
        status('Board clear – ready');
        if (handlers.pulled) handlers.pulled();
      } else {
        status('Ready – throw!');
      }
      draw();
      return;
    }

    const hit = findDart(diff);
    ref = cur;
    if (!hit) return;
    const mm = Board.apply(H, hit.x, hit.y);
    const result = {
      dart: Board.scoreAt(mm.x, mm.y),
      mm,
      distance: Math.hypot(mm.x, mm.y),
      nx: hit.x / w,
      ny: hit.y / h,
    };
    if (window.DARTCAM_DEBUG) console.log('hit', result.dart.label, JSON.stringify(hit), JSON.stringify(mm));
    markers.push({ x: result.nx, y: result.ny, label: result.dart.label });
    lastBox = hit.box;
    draw();
    if (handlers.dart) handlers.dart(result);
  }

  // Größte zusammenhängende Änderung suchen und Dartspitze bestimmen
  function findDart(diff) {
    // 1) einmal ausdehnen, damit ein dünner Dart nicht in Stücke zerfällt
    const dil = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (diff[i] || diff[i - 1] || diff[i + 1] || diff[i - w] || diff[i + w]) dil[i] = 1;
      }
    }
    // 2) zusammenhängende Flächen suchen
    const label = new Int32Array(w * h);
    const comps = [];
    const stack = [];
    let nextLabel = 1;
    for (let s0 = 0; s0 < dil.length; s0++) {
      if (!dil[s0] || label[s0]) continue;
      const pixels = [];
      let x0 = w, y0 = h, x1 = 0, y1 = 0;
      label[s0] = nextLabel;
      stack.push(s0);
      while (stack.length) {
        const i = stack.pop();
        const x = i % w, y = (i / w) | 0;
        if (diff[i]) pixels.push(i);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        const nb = [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1];
        for (const n of nb) {
          if (n >= 0 && n < dil.length && dil[n] && !label[n]) { label[n] = nextLabel; stack.push(n); }
        }
      }
      if (pixels.length >= 3) comps.push({ pixels, x0, y0, x1, y1 });
      nextLabel++;
    }
    if (!comps.length) return null;
    // Größte Fläche nehmen und nahe Stücke dazunehmen (Dart kann in Teile zerfallen:
    // dunkler Barrel auf schwarzem Segment ist kaum sichtbar)
    comps.sort((a, b) => b.pixels.length - a.pixels.length);
    const group = comps.shift();
    const gap = Math.max(6, w * 0.035);
    let grown = true;
    while (grown) {
      grown = false;
      for (let k = comps.length - 1; k >= 0; k--) {
        const c = comps[k];
        const dx = Math.max(0, c.x0 - group.x1, group.x0 - c.x1);
        const dy = Math.max(0, c.y0 - group.y1, group.y0 - c.y1);
        if (Math.hypot(dx, dy) <= gap) {
          group.pixels.push(...c.pixels);
          group.x0 = Math.min(group.x0, c.x0); group.y0 = Math.min(group.y0, c.y0);
          group.x1 = Math.max(group.x1, c.x1); group.y1 = Math.max(group.y1, c.y1);
          comps.splice(k, 1);
          grown = true;
        }
      }
    }
    const best = group.pixels;
    if (best.length < 6) return null;

    // 3) Hauptachse (PCA) – ein Dart ist eine längliche Form
    let mx = 0, my = 0;
    for (const i of best) { mx += i % w; my += (i / w) | 0; }
    mx /= best.length; my /= best.length;
    let sxx = 0, syy = 0, sxy = 0;
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (const i of best) {
      const x = i % w, y = (i / w) | 0;
      const dx = x - mx, dy = y - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const box = { x: minX / w, y: minY / h, w: (maxX - minX + 1) / w, h: (maxY - minY + 1) / h };
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const vx = Math.cos(theta), vy = Math.sin(theta);
    const ts = [], ws = [];
    let tmin = Infinity, tmax = -Infinity;
    for (const i of best) {
      const dx = (i % w) - mx, dy = ((i / w) | 0) - my;
      const t = dx * vx + dy * vy;
      ts.push(t); ws.push(-dx * vy + dy * vx);
      tmin = Math.min(tmin, t); tmax = Math.max(tmax, t);
    }
    const len = tmax - tmin;
    if (len < 6) return { x: mx + 0.5, y: my + 0.5, box };

    // 4) Welches Ende ist die Spitze? Das schmalere (die Flights sind breit).
    const spread = (lo, hi) => {
      let n = 0, s = 0, s2 = 0;
      for (let k = 0; k < ts.length; k++) {
        if (ts[k] >= lo && ts[k] <= hi) { n++; s += ws[k]; s2 += ws[k] * ws[k]; }
      }
      return n ? Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) + n * 0.002 : Infinity;
    };
    const q = len * 0.25;
    const tipAtMin = spread(tmin, tmin + q) <= spread(tmax - q, tmax);

    // 5) Spitze = Mittel der äußersten Pixel an diesem Ende
    const edge = Math.max(1.5, len * 0.06);
    let sx = 0, sy = 0, n = 0;
    for (let k = 0; k < ts.length; k++) {
      const inEdge = tipAtMin ? ts[k] <= tmin + edge : ts[k] >= tmax - edge;
      if (inEdge) { sx += best[k] % w; sy += (best[k] / w) | 0; n++; }
    }
    return { x: sx / n + 0.5, y: sy / n + 0.5, box };
  }

  // ---------- Zeichnen ----------
  function draw() {
    if (!octx) return;
    const W = overlay.width, Hh = overlay.height;
    octx.clearRect(0, 0, W, Hh);
    const dpr = window.devicePixelRatio || 1;

    // Kalibrierpunkte während des Antippens
    if (mode === 'calibrate') {
      calibPts.forEach((p, i) => dot(p.x * W, p.y * Hh, '#2ad07f', Board.CALIB_POINTS[i].label));
      return;
    }
    if (!Hinv || !w) return;

    // Ringe und Segmentlinien der erkannten Scheibe
    const toScreen = (bx, by) => {
      const p = Board.apply(Hinv, bx, by);
      return { x: (p.x / w) * W, y: (p.y / h) * Hh };
    };
    octx.lineWidth = 1.5 * dpr;
    octx.strokeStyle = 'rgba(42, 208, 127, 0.85)';
    const R = Board.R;
    for (const r of [R.bull, R.outerBull, R.trebleIn, R.trebleOut, R.doubleIn, R.doubleOut]) {
      octx.beginPath();
      for (let a = 0; a <= 72; a++) {
        const ang = (a / 72) * Math.PI * 2;
        const p = toScreen(Math.sin(ang) * r, -Math.cos(ang) * r);
        a ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y);
      }
      octx.stroke();
    }
    octx.strokeStyle = 'rgba(42, 208, 127, 0.45)';
    for (let s = 0; s < 20; s++) {
      const ang = ((s * 18 + 9) * Math.PI) / 180;
      const a = toScreen(Math.sin(ang) * R.outerBull, -Math.cos(ang) * R.outerBull);
      const b = toScreen(Math.sin(ang) * R.doubleOut, -Math.cos(ang) * R.doubleOut);
      octx.beginPath(); octx.moveTo(a.x, a.y); octx.lineTo(b.x, b.y); octx.stroke();
    }
    // Zahl 20 markieren, damit man die Ausrichtung prüfen kann
    const t = toScreen(0, -R.doubleOut - 14);
    octx.fillStyle = '#2ad07f';
    octx.font = `bold ${14 * dpr}px sans-serif`;
    octx.textAlign = 'center';
    octx.fillText('20', t.x, t.y);

    if (lastBox) {
      octx.strokeStyle = 'rgba(255, 154, 38, 0.8)';
      octx.strokeRect(lastBox.x * W, lastBox.y * Hh, lastBox.w * W, lastBox.h * Hh);
    }
    markers.forEach(m => dot(m.x * W, m.y * Hh, '#ff5a36', m.label));

    function dot(x, y, color, text) {
      octx.fillStyle = color;
      octx.beginPath(); octx.arc(x, y, 6 * dpr, 0, Math.PI * 2); octx.fill();
      octx.strokeStyle = '#fff'; octx.lineWidth = 2 * dpr; octx.stroke();
      if (text) {
        octx.font = `bold ${13 * dpr}px sans-serif`;
        octx.textAlign = 'left';
        octx.lineWidth = 3 * dpr; octx.strokeStyle = 'rgba(0,0,0,.7)';
        octx.strokeText(text, x + 9 * dpr, y - 8 * dpr);
        octx.fillStyle = '#fff';
        octx.fillText(text, x + 9 * dpr, y - 8 * dpr);
      }
    }
  }

  // ---------- Hilfsfunktionen ----------
  function status(text) { if (handlers.status) handlers.status(text); }

  function setMode(m) {
    mode = m;
    stillCount = 0;
    if (m === 'detect' || m === 'pull') status(m === 'pull' ? 'Pull your darts' : (ref ? 'Ready – throw!' : 'Hold still…'));
    draw();
  }

  // Aktuelles Bild als neue leere Scheibe übernehmen
  function resetReference() {
    ref = null;
    prev = null;
    stillCount = 0;
    markers = [];
    lastBox = null;
    status('Hold still…');
    draw();
  }

  function clearMarkers() { markers = []; lastBox = null; draw(); }

  return {
    init, start, stop, startCalibration, setMode, resetReference, clearMarkers, resizeOverlay,
    on: (event, fn) => { handlers[event] = fn; },
    isCalibrated: () => !!calib,
    isRunning: () => !!stream,
    get mode() { return mode; },
  };
})();
