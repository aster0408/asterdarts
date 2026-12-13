// AsterDarts – Bedienoberfläche und Ablauf

(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ---------- Einstellungen (werden im Browser gespeichert) ----------
  const STORE = 'asterdarts.settings';
  const defaults = {
    players: ['Player 1', 'Player 2'],
    format: 'bestof',
    count: 5,
    unit: 'legs',
    startScore: 501,
    customScore: 1001,
    doubleOut: true,
    camera: false,
    caller: true,
  };
  let S = load();

  function load() {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
    catch (_) { return { ...defaults }; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(S)); } catch (_) {}
  }

  // ---------- Zustand ----------
  let match = null;
  let firstPlayer = 0;
  let firstMethod = 'bull';
  let inputMode = 'darts';     // 'darts' | 'total'
  let mult = 1;
  let editSlot = null;
  let totalStr = '';
  let camTarget = null;        // 'bull' | 'game'
  let camOn = false;           // Kamera in diesem Spiel aktiv
  let camDarts = 0;            // von der Kamera erkannte Darts, die noch in der Scheibe stecken
  let wakeLock = null;

  // ---------- Navigation ----------
  function show(id) {
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    window.scrollTo(0, 0);
    if (id === 'screen-setup' || id === 'screen-result') stopCamera();
  }
  $$('[data-back]').forEach(b => b.addEventListener('click', () => {
    const target = b.dataset.back;
    if (target === 'screen-first') DartCam.setMode('paused');
    show(target);
  }));

  // =====================================================================
  // SETUP
  // =====================================================================
  function renderPlayers() {
    const list = $('#player-list');
    list.innerHTML = '';
    S.players.forEach((name, i) => {
      const el = document.createElement('div');
      el.className = 'player';
      el.innerHTML = `
        <div class="avatar">${initial(name)}</div>
        <button class="edit" aria-label="rename">✎</button>
        <button class="remove" aria-label="remove">✕</button>
        <span class="pname"></span>`;
      el.querySelector('.pname').textContent = name;
      el.querySelector('.edit').onclick = () => {
        const n = prompt('Player name', name);
        if (n && n.trim()) { S.players[i] = n.trim().slice(0, 16); save(); renderPlayers(); }
      };
      el.querySelector('.remove').onclick = () => {
        if (S.players.length <= 1) return toast('Min. 1 player', 'red');
        S.players.splice(i, 1); save(); renderPlayers();
      };
      list.appendChild(el);
    });
    $('#player-count').textContent = `${S.players.length} / 12`;
  }

  $('#add-player-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (S.players.length >= 12) return toast('Max. 12 players', 'red');
    const input = $('#new-player-name');
    const name = input.value.trim().slice(0, 16) || `Player ${S.players.length + 1}`;
    S.players.push(name);
    input.value = '';
    save();
    renderPlayers();
  });

  function renderSettings() {
    $$('.seg[data-setting]').forEach(seg => {
      const key = seg.dataset.setting;
      seg.querySelectorAll('button').forEach(b => {
        let active;
        if (key === 'startScore') {
          const preset = [301, 501, 701].includes(S.startScore);
          active = b.dataset.value === 'custom' ? !preset : Number(b.dataset.value) === S.startScore;
        } else {
          active = String(S[key]) === b.dataset.value;
        }
        b.classList.toggle('active', active);
      });
    });
    const custom = ![301, 501, 701].includes(S.startScore);
    $('#custom-score').classList.toggle('hidden', !custom);
    if (custom) $('#custom-score').value = S.startScore;
    $('#count-value').textContent = S.count;
    $('#sets-hint').classList.toggle('hidden', S.unit !== 'sets');
  }

  $$('.seg[data-setting]').forEach(seg => {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const key = seg.dataset.setting;
      const v = b.dataset.value;
      if (key === 'startScore') S.startScore = v === 'custom' ? S.customScore : Number(v);
      else if (v === 'true' || v === 'false') S[key] = v === 'true';
      else S[key] = v;
      save();
      renderSettings();
    });
  });

  $('#custom-score').addEventListener('input', (e) => {
    const n = parseInt(e.target.value, 10);
    if (n >= 2 && n <= 9999) { S.startScore = n; S.customScore = n; save(); }
  });
  $('#count-up').onclick = () => { S.count = Math.min(21, S.count + 1); save(); renderSettings(); };
  $('#count-down').onclick = () => { S.count = Math.max(1, S.count - 1); save(); renderSettings(); };

  $('#btn-start').addEventListener('click', async () => {
    if (!S.players.length) return toast('Add a player', 'red');
    if (![301, 501, 701].includes(S.startScore)) {
      const n = parseInt($('#custom-score').value, 10);
      if (!(n >= 2 && n <= 9999)) return toast('Score 2–9999', 'red');
      S.startScore = n;
    }
    save();
    Caller.setEnabled(S.caller);
    Caller.unlock();
    if (S.camera) {
      openCalibration();
    } else {
      goFirst();
    }
  });

  // =====================================================================
  // KAMERA
  // =====================================================================
  DartCam.init($('#cam-video'), $('#cam-overlay'));

  function mountCam(slotId) {
    $('#' + slotId).appendChild($('#cam-view'));
    requestAnimationFrame(() => DartCam.resizeOverlay());
  }

  function stopCamera() {
    DartCam.stop();
    camOn = false;
    camTarget = null;
    $('#cam-park').appendChild($('#cam-view'));
    releaseWakeLock();
  }

  DartCam.on('status', (text) => {
    ['#cal-status', '#bull-status', '#game-cam-status'].forEach(s => { $(s).textContent = text; });
  });
  DartCam.on('calibrated', (ok) => { $('#btn-cal-continue').disabled = !ok; });
  DartCam.on('dart', (hit) => {
    if (camTarget === 'bull') return bullThrow(hit.dart.value === 50 || hit.dart.value === 25 ? hit.dart.value : 0, hit.distance);
    if (camTarget === 'game' && match && match.winner === null && DartCam.mode === 'detect') {
      camDarts++;
      editSlot = null;
      handle(match.addDart(hit.dart));
    }
  });
  DartCam.on('pulled', () => {
    camDarts = 0;
    if (camTarget !== 'game' || !match) return;
    if (match.turn.length === 3) handle(match.submit());
    else DartCam.setMode('detect');
  });

  async function openCalibration() {
    show('screen-calibrate');
    mountCam('slot-cal');
    $('#btn-cal-continue').disabled = !DartCam.isCalibrated();
    const ok = await DartCam.start();
    if (ok) DartCam.setMode('paused');
  }
  $('#btn-calibrate').onclick = () => DartCam.startCalibration();
  $('#btn-cal-continue').onclick = () => goFirst();

  // =====================================================================
  // WER BEGINNT
  // =====================================================================
  function goFirst() {
    if (S.players.length === 1) return startMatch(0);
    show('screen-first');
  }

  // kleine Dartscheibe im Auswahlbild
  (function drawMiniBoard() {
    const g = $('#mini-board');
    let html = '';
    for (let i = 0; i < 20; i++) {
      const a1 = ((i * 18 - 9) * Math.PI) / 180, a2 = ((i * 18 + 9) * Math.PI) / 180;
      const p = (a, r) => `${50 + Math.sin(a) * r},${50 - Math.cos(a) * r}`;
      html += `<path d="M${p(a1, 16)} L${p(a1, 44)} A44 44 0 0 1 ${p(a2, 44)} L${p(a2, 16)} A16 16 0 0 0 ${p(a1, 16)}Z" fill="${i % 2 ? '#1b1b1b' : '#e9e2c6'}"/>`;
    }
    g.innerHTML = html;
  })();

  $$('.choice').forEach(c => c.addEventListener('click', () => {
    $$('.choice').forEach(x => x.classList.toggle('selected', x === c));
    firstMethod = c.dataset.first;
  }));
  $('#btn-skip-first').onclick = () => startMatch(0);
  $('#btn-first-next').onclick = () => (firstMethod === 'bull' ? openBullOff() : openCoin());

  // ---------- Bull-off ----------
  let bull = null;

  function openBullOff() {
    bull = { order: S.players.map((_, i) => i), idx: 0, results: {}, round: 1, winner: null };
    show('screen-bulloff');
    $('#btn-bull-start').classList.add('hidden');
    const useCam = S.camera && DartCam.isCalibrated();
    $('#slot-bull').classList.toggle('hidden', !useCam);
    $('#bull-status').classList.toggle('hidden', !useCam);
    if (useCam) {
      mountCam('slot-bull');
      camTarget = 'bull';
      DartCam.start().then(ok => { if (ok) { DartCam.resetReference(); DartCam.setMode('detect'); } });
    }
    renderBull();
  }

  function renderBull() {
    const who = bull.winner !== null
      ? `${S.players[bull.winner].toUpperCase()} THROWS FIRST!`
      : `${S.players[bull.order[bull.idx]].toUpperCase()}, THROW FOR THE BULL!`;
    $('#bull-who').textContent = (bull.round > 1 && bull.winner === null ? 'REDO – ' : '') + who;
    const ul = $('#bull-results');
    ul.innerHTML = '';
    S.players.forEach((name, i) => {
      const r = bull.results[i];
      if (!r) return;
      const li = document.createElement('li');
      if (bull.winner === i) li.className = 'win';
      const txt = r.value === 50 ? 'Bullseye' : r.value === 25 ? 'Outer bull' : 'Outside';
      li.innerHTML = `<span></span><span>${txt}${r.distance != null ? ` · ${r.distance.toFixed(1)} mm` : ''}</span>`;
      li.firstChild.textContent = name;
      ul.appendChild(li);
    });
    $$('[data-bull]').forEach(b => { b.disabled = bull.winner !== null; });
  }

  $$('[data-bull]').forEach(b => b.addEventListener('click', () => bullThrow(Number(b.dataset.bull), null)));

  function bullThrow(value, distance) {
    if (!bull || bull.winner !== null) return;
    const p = bull.order[bull.idx];
    bull.results[p] = { value, distance };
    bull.idx++;
    if (bull.idx < bull.order.length) return renderBull();

    // Auswertung: höhere Wertung gewinnt, bei Kamera zusätzlich kürzerer Abstand
    const ranked = bull.order.map(i => ({ i, ...bull.results[i] }));
    const better = (a, b) => a.value !== b.value
      ? a.value > b.value
      : (a.distance != null && b.distance != null ? a.distance < b.distance : false);
    let best = ranked[0];
    ranked.forEach(r => { if (better(r, best)) best = r; });
    const tied = ranked.filter(r => !better(best, r) && !better(r, best));
    if (tied.length > 1) {
      bull.order = tied.map(r => r.i);
      bull.idx = 0;
      bull.round++;
      toast('TIE – REDO', 'red');
      Caller.say('Tie. Throw again.');
      return renderBull();
    }
    bull.winner = best.i;
    firstPlayer = best.i;
    renderBull();
    $('#btn-bull-start').classList.remove('hidden');
  }
  $('#btn-bull-start').onclick = () => startMatch(firstPlayer);

  // ---------- Münzwurf ----------
  let coinRot = 0;
  function openCoin() {
    show('screen-coin');
    const two = S.players.length === 2;
    $('#coin-sides').textContent = two
      ? `Heads: ${S.players[0]}  ·  Tails: ${S.players[1]}`
      : `Random draw between ${S.players.length} players`;
    $('#coin-result').textContent = '';
    $('#btn-flip').classList.remove('hidden');
    $('#btn-coin-start').classList.add('hidden');
    $('#coin').parentElement.classList.toggle('hidden', !two);
  }

  $('#btn-flip').onclick = () => {
    $('#btn-flip').classList.add('hidden');
    const n = S.players.length;
    const winner = Math.floor(Math.random() * n);
    const done = () => {
      firstPlayer = winner;
      $('#coin-result').textContent = `${S.players[winner].toUpperCase()} THROWS FIRST!`;
      $('#btn-coin-start').classList.remove('hidden');
    };
    if (n === 2) {
      coinRot = coinRot - (coinRot % 360) + 1800 + (winner ? 180 : 0);
      $('#coin').style.transform = `rotateY(${coinRot}deg)`;
      setTimeout(() => {
        $('#coin-result').textContent = winner ? 'TAILS!' : 'HEADS!';
        setTimeout(done, 700);
      }, 2300);
    } else {
      let k = 0;
      const spin = setInterval(() => {
        $('#coin-result').textContent = S.players[k++ % n].toUpperCase();
      }, 90);
      setTimeout(() => { clearInterval(spin); done(); }, 2000);
    }
  };
  $('#btn-coin-start').onclick = () => startMatch(firstPlayer);

  // =====================================================================
  // SPIEL
  // =====================================================================
  function startMatch(first) {
    firstPlayer = first;
    match = new Match({
      players: S.players.slice(),
      startScore: S.startScore,
      format: S.format,
      count: S.count,
      unit: S.unit,
      doubleOut: S.doubleOut,
    }, first);
    inputMode = 'darts';
    mult = 1;
    editSlot = null;
    totalStr = '';
    camDarts = 0;
    show('screen-game');
    $('#game-title').textContent = match.title().toUpperCase();
    $('#btn-caller-toggle').textContent = S.caller ? '🔊' : '🔇';
    setCamera(S.camera && DartCam.isCalibrated());
    requestWakeLock();
    Caller.toThrow(match.player.name);
    render();
  }

  function setCamera(on) {
    camOn = on;
    $('#game-cam').classList.toggle('hidden', !on);
    $('#btn-cam-toggle').classList.toggle('off', !on);
    if (on) {
      mountCam('slot-game');
      camTarget = 'game';
      DartCam.start().then(ok => {
        if (!ok) return setCamera(false);
        DartCam.resetReference();
        DartCam.setMode('detect');
      });
    } else {
      camTarget = null;
      DartCam.setMode('paused');
      $('#cam-park').appendChild($('#cam-view'));
    }
  }

  // Zahlen 1–20 erzeugen
  (function buildNumGrid() {
    const g = $('#num-grid');
    for (let n = 1; n <= 20; n++) {
      const b = document.createElement('button');
      b.textContent = n;
      b.onclick = () => enterDart(Board.dart(mult, n));
      g.appendChild(b);
    }
  })();

  $$('[data-mult]').forEach(b => b.addEventListener('click', () => { mult = Number(b.dataset.mult); renderKeypad(); }));
  $$('[data-special]').forEach(b => b.addEventListener('click', () => {
    enterDart(b.dataset.special === '50' ? Board.dart(2, 25) : Board.dart(1, 25));
  }));
  $('#btn-miss').onclick = () => enterDart(Board.dart(0, 0));

  function enterDart(d) {
    if (!match || match.winner !== null) return;
    if (editSlot !== null) return replaceSlot(editSlot, d);
    handle(match.addDart(d));
  }

  // Einen Dart der laufenden Aufnahme korrigieren
  function replaceSlot(i, d) {
    const darts = match.turn.slice();
    editSlot = null;
    if (i >= darts.length) return handle(match.addDart(d));
    for (let k = 0; k < darts.length; k++) match.undo();
    darts[i] = d;
    for (const x of darts) {
      const res = match.addDart(x);
      if (!res || res.type !== 'dart') return handle(res);
    }
    mult = 1;
    render();
  }

  $$('.slot').forEach(s => s.addEventListener('click', () => {
    const i = Number(s.dataset.slot);
    if (!match || i > match.turn.length) return;
    editSlot = editSlot === i ? null : i;
    render();
  }));

  $('#btn-submit').onclick = () => {
    if (!match || match.winner !== null) return;
    if (inputMode === 'total') {
      const res = match.submitTotal(parseInt(totalStr || '0', 10));
      totalStr = '';
      return handle(res);
    }
    editSlot = null;
    handle(match.submit());
  };

  $('#btn-undo').onclick = () => {
    if (editSlot !== null) { editSlot = null; return render(); }
    if (match && match.undo()) { mult = 1; render(); }
  };

  // Ergebnis eines Wurfs / einer Aufnahme verarbeiten
  function handle(res) {
    if (!res) return render();
    mult = 1;
    switch (res.type) {
      case 'dart':
        render();
        if (res.full && camOn && camDarts > 0) DartCam.setMode('pull');
        return;
      case 'invalid':
        toast('INVALID', 'red');
        return render();
      case 'bust':
        toast('BUST', 'red');
        Caller.noScore();
        return afterTurn();
      case 'turn':
        toast(String(res.total), res.total >= 100 ? 'green' : '');
        Caller.score(res.total);
        return afterTurn();
      case 'checkout': {
        const p = match.players[res.player];
        Caller.gameShot(res.what);
        toast('GAME SHOT', 'green');
        if (res.what === 'match') {
          render();
          if (camOn) DartCam.setMode('paused');
          return setTimeout(() => showResult(res.player), 1600);
        }
        if (res.what === 'set') setTimeout(() => toast(`SET ${p.name.toUpperCase()}`, 'green'), 1200);
        if (camOn) { DartCam.clearMarkers(); }
        setTimeout(() => Caller.toThrow(match.player.name), 400);
        return afterTurn(true);
      }
    }
  }

  function afterTurn(newLeg = false) {
    editSlot = null;
    render();
    if (camOn) {
      DartCam.setMode(camDarts > 0 ? 'pull' : 'detect');
    }
    if (newLeg) return;
    const rest = match.remaining();
    if (rest <= 170 && Board.checkout(rest, 3, match.settings.doubleOut)) {
      Caller.require(match.player.name, rest);
    }
  }

  $('#btn-board-clear').onclick = () => {
    camDarts = 0;
    DartCam.resetReference();
    DartCam.setMode('detect');
  };

  $('#btn-cam-toggle').onclick = () => {
    if (camOn) return setCamera(false);
    if (!DartCam.isCalibrated()) return toast('CALIBRATE FIRST', 'red');
    setCamera(true);
  };

  // Eingabe der Gesamtpunktzahl
  $('#btn-input-mode').onclick = () => {
    if (match && match.turn.length) return toast('FINISH TURN', 'red');
    inputMode = inputMode === 'darts' ? 'total' : 'darts';
    totalStr = '';
    render();
  };
  $$('[data-digit]').forEach(b => b.addEventListener('click', () => {
    if (totalStr.length >= 3) return;
    totalStr = (totalStr + b.dataset.digit).replace(/^0+(?=\d)/, '');
    render();
  }));
  $('#btn-total-del').onclick = () => { totalStr = totalStr.slice(0, -1); render(); };
  $('#btn-total-undo').onclick = () => { totalStr = ''; if (match.undo()) render(); };

  $('#btn-exit').onclick = () => {
    if (confirm('Quit this game?')) { match = null; show('screen-setup'); }
  };
  $('#btn-caller-toggle').onclick = () => {
    S.caller = !S.caller;
    save();
    Caller.setEnabled(S.caller);
    $('#btn-caller-toggle').textContent = S.caller ? '🔊' : '🔇';
    if (S.caller) Caller.unlock();
  };

  // ---------- Anzeige ----------
  function render() {
    if (!match) return;
    const board = $('#scoreboard');
    board.innerHTML = '';
    const sets = match.settings.unit === 'sets';
    match.players.forEach((p, i) => {
      const active = i === match.current;
      const card = document.createElement('div');
      card.className = 'pcard' + (active ? ' active' : '');
      const score = active ? match.remaining() : p.score;
      card.innerHTML = `
        <div class="phead"><div class="avatar">${initial(p.name)}</div><span class="pn"></span></div>
        <div class="scoreline">
          <span class="big">${score}</span>
          <span class="legs">
            ${i === match.legStarter ? '<span class="throwing" title="started this leg"></span>' : ''}
            ${sets ? `<span class="legbox"><small>SETS</small>${p.sets}</span>` : ''}
            <span class="legbox">${sets ? '<small>LEGS</small>' : ''}${p.legs}</span>
          </span>
        </div>
        <div class="stat"><span>3-dart avg.</span><b>${match.average(p).toFixed(2)}</b></div>
        <div class="stat"><span>Last score</span><b>${p.lastScore ?? '-'}</b></div>
        <div class="stat"><span>Darts thrown</span><b>${p.legDarts + (active ? match.turn.length : 0)}</b></div>`;
      card.querySelector('.pn').textContent = p.name;
      board.appendChild(card);
      if (active && match.players.length > 2) {
        requestAnimationFrame(() => card.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }));
      }
    });

    $('#turn-label').textContent = `${match.player.name.toUpperCase()}'S TURN TO THROW!`;
    const sug = match.suggestion();
    $('#checkout-hint').textContent = sug ? 'Checkout: ' + sug.map(d => d.label).join(' ') : '';

    // Eingabeleiste
    const total = inputMode === 'total';
    $('#slots').classList.toggle('hidden', total);
    $('#total-display').classList.toggle('hidden', !total);
    $('#keypad-darts').classList.toggle('hidden', total);
    $('#keypad-total').classList.toggle('hidden', !total);
    $('#btn-input-mode').textContent = total ? '🎯' : '▦';
    $('#total-display').textContent = totalStr || '0';
    $$('.slot').forEach((s, i) => {
      const d = match.turn[i];
      s.textContent = d ? d.label : '';
      s.classList.toggle('editing', editSlot === i);
    });
    $('#btn-submit').classList.toggle('pulse', match.turn.length === 3);
    renderKeypad();
  }

  function renderKeypad() {
    $$('[data-mult]').forEach(b => b.classList.toggle('active', Number(b.dataset.mult) === mult));
    $('#keypad-darts').classList.toggle('dbl', mult === 2);
    $('#keypad-darts').classList.toggle('tpl', mult === 3);
  }

  // =====================================================================
  // ERGEBNIS
  // =====================================================================
  function showResult(winnerIdx) {
    const m = match;
    const w = m.players[winnerIdx];
    show('screen-result');
    $('#winner-name').textContent = w.name;
    const unit = m.settings.unit === 'sets' ? 'sets' : 'legs';
    const scoreLine = m.players.map(p => (unit === 'sets' ? p.sets : p.legs)).join(' – ');
    $('#winner-line').textContent = `wins ${scoreLine} in ${unit}`;
    Caller.say(`${w.name} wins the match!`);

    const rows = [
      ['3-dart avg.', p => m.average(p).toFixed(2)],
      ['Highest score', p => p.highest],
      ['Best checkout', p => (p.checkouts.length ? Math.max(...p.checkouts) : '-')],
      [unit === 'sets' ? 'Sets' : 'Legs', p => (unit === 'sets' ? p.sets : p.legs)],
      ['Darts thrown', p => p.darts],
    ];
    const t = $('#stats-table');
    t.innerHTML = '';
    const head = document.createElement('tr');
    head.innerHTML = '<th></th>';
    m.players.forEach(p => { const th = document.createElement('th'); th.textContent = p.name; head.appendChild(th); });
    t.appendChild(head);
    rows.forEach(([label, fn]) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${label}</td>` + m.players.map(p => `<td>${fn(p)}</td>`).join('');
      t.appendChild(tr);
    });
  }
  $('#btn-rematch').onclick = () => (S.camera ? openCalibration() : goFirst());
  $('#btn-new').onclick = () => { match = null; show('screen-setup'); };

  // =====================================================================
  // HILFSFUNKTIONEN
  // =====================================================================
  function initial(name) {
    const c = (name || '?').trim().charAt(0).toUpperCase();
    return c.replace(/[<>&"]/g, '?');
  }

  let toastTimer = null;
  function toast(text, color = '') {
    const t = $('#toast');
    t.textContent = text;
    t.className = 'toast show ' + color;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast ' + color; }, 1100);
  }

  async function requestWakeLock() {
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {}
  }
  function releaseWakeLock() {
    try { wakeLock?.release(); } catch (_) {}
    wakeLock = null;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && match && match.winner === null && $('#screen-game').classList.contains('active')) {
      requestWakeLock();
    }
  });

  // Offline-Funktion (nur über http/https)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  renderPlayers();
  renderSettings();
})();
