// AsterDarts – Spiellogik (X01 mit Legs/Sets, Double Out, Bust, Undo)

const IMPOSSIBLE_TOTALS = [163, 166, 169, 172, 173, 175, 176, 178, 179];

class Match {
  constructor(settings, firstPlayer = 0) {
    this.settings = {
      startScore: 501,
      format: 'bestof',   // 'bestof' | 'firstto'
      unit: 'legs',       // 'legs' | 'sets'
      count: 5,
      legsPerSet: 3,      // first to 3 Legs gewinnt ein Set
      doubleOut: true,
      ...settings,
    };
    const s = this.settings;
    this.target = s.format === 'bestof' ? Math.floor(s.count / 2) + 1 : s.count;
    this.players = s.players.map(name => ({
      name,
      score: s.startScore,
      legs: 0,
      sets: 0,
      darts: 0,        // geworfene Darts im ganzen Match
      points: 0,       // erzielte Punkte im ganzen Match
      legDarts: 0,     // Darts im aktuellen Leg
      lastScore: null,
      checkouts: [],
      highest: 0,
    }));
    this.setStarter = firstPlayer;
    this.legStarter = firstPlayer;
    this.current = firstPlayer;
    this.turn = [];
    this.legNo = 1;
    this.setNo = 1;
    this.winner = null;
    this.history = [];
  }

  get player() { return this.players[this.current]; }

  remaining() {
    return this.player.score - this.turn.reduce((a, d) => a + d.value, 0);
  }

  average(p) {
    return p.darts ? (p.points / p.darts) * 3 : 0;
  }

  // ---------- Snapshots für Undo ----------
  snapshot() {
    const { history, ...rest } = this;
    this.history.push(JSON.stringify(rest));
    if (this.history.length > 300) this.history.shift();
  }

  undo() {
    const snap = this.history.pop();
    if (!snap) return false;
    Object.assign(this, JSON.parse(snap));
    return true;
  }

  // ---------- Einzelner Dart ----------
  addDart(d) {
    if (this.winner !== null || this.turn.length >= 3) return null;
    this.snapshot();
    const rest = this.remaining() - d.value;
    const isDouble = d.mult === 2;
    const dbl = this.settings.doubleOut;
    if (rest < 0 || (dbl && rest === 1) || (rest === 0 && dbl && !isDouble)) {
      this.turn.push(d);
      return this.finishBust();
    }
    this.turn.push(d);
    if (rest === 0) return this.finishCheckout(this.turn.length);
    return { type: 'dart', dart: d, full: this.turn.length === 3, rest };
  }

  // ---------- Aufnahme abschließen ----------
  submit() {
    if (this.winner !== null) return null;
    this.snapshot();
    return this.finalizeTurn();
  }

  finalizeTurn() {
    const p = this.player;
    const total = this.turn.reduce((a, d) => a + d.value, 0);
    p.score -= total;
    p.points += total;
    p.darts += 3;
    p.legDarts += 3;
    p.lastScore = total;
    p.highest = Math.max(p.highest, total);
    const playerIdx = this.current;
    this.turn = [];
    this.next();
    return { type: 'turn', total, player: playerIdx };
  }

  // Gesamtpunktzahl einer Aufnahme direkt eingeben (Nummernblock-Modus)
  submitTotal(total) {
    if (this.winner !== null) return null;
    if (!Number.isInteger(total) || total < 0 || total > 180 || IMPOSSIBLE_TOTALS.includes(total)) {
      return { type: 'invalid' };
    }
    const rest = this.player.score - total;
    const dbl = this.settings.doubleOut;
    if (rest === 0 && dbl && !Board.checkout(total, 3, true)) return { type: 'invalid' };
    this.snapshot();
    this.turn = [];
    if (rest < 0 || (dbl && rest === 1)) return this.finishBust(3);
    if (rest === 0) return this.finishCheckout(3);
    this.turn = [{ mult: 0, num: 0, value: total, label: String(total) }];
    return this.finalizeTurn();
  }

  finishBust(dartsUsed) {
    const p = this.player;
    const used = dartsUsed || this.turn.length;
    p.darts += used;
    p.legDarts += used;
    p.lastScore = 0;
    const playerIdx = this.current;
    const busted = [...this.turn];
    this.turn = [];
    this.next();
    return { type: 'bust', player: playerIdx, darts: busted };
  }

  finishCheckout(dartsUsed) {
    const p = this.player;
    const playerIdx = this.current;
    const finish = p.score;
    p.points += finish;
    p.darts += dartsUsed;
    p.legDarts += dartsUsed;
    p.lastScore = finish;
    p.highest = Math.max(p.highest, finish);
    p.checkouts.push(finish);
    p.legs += 1;
    this.turn = [];

    let what = 'leg';
    const s = this.settings;
    if (s.unit === 'legs') {
      if (p.legs >= this.target) what = 'match';
    } else if (p.legs >= s.legsPerSet) {
      p.sets += 1;
      what = p.sets >= this.target ? 'match' : 'set';
    }

    if (what === 'match') {
      this.winner = playerIdx;
      return { type: 'checkout', what, player: playerIdx, finish };
    }

    // Neues Leg / neues Set
    if (what === 'set') {
      this.players.forEach(pl => { pl.legs = 0; });
      this.setStarter = (this.setStarter + 1) % this.players.length;
      this.legStarter = this.setStarter;
      this.setNo += 1;
      this.legNo = 1;
    } else {
      this.legStarter = (this.legStarter + 1) % this.players.length;
      this.legNo += 1;
    }
    this.players.forEach(pl => { pl.score = s.startScore; pl.legDarts = 0; pl.lastScore = null; });
    this.current = this.legStarter;
    return { type: 'checkout', what, player: playerIdx, finish };
  }

  next() {
    this.current = (this.current + 1) % this.players.length;
  }

  // Ab welcher Aufnahme ist ein Checkout überhaupt möglich?
  suggestion() {
    const rest = this.remaining();
    const left = 3 - this.turn.length;
    return Board.checkout(rest, left, this.settings.doubleOut);
  }

  // Bezeichnung für das Ziel in der Kopfzeile, z. B. "BEST OF 5 LEGS"
  title() {
    const s = this.settings;
    return `${s.format === 'bestof' ? 'Best of' : 'First to'} ${s.count} ${s.unit === 'sets' ? 'Sets' : 'Legs'}`;
  }
}

if (typeof module !== 'undefined') {
  // In Node für Tests
  global.Board = global.Board || require('./board.js');
  module.exports = { Match, IMPOSSIBLE_TOTALS };
}
