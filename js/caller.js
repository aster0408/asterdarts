// AsterDarts – englischer Caller im Stil der Profi-Darts (Web Speech API)

const Caller = (() => {
  const VOICE_KEY = 'asterdarts.voice';
  let enabled = true;
  let voice = null;

  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth',
    'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth'];

  // Britische Schreibweise: 180 -> "one hundred and eighty"
  function words(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    if (n < 1000) {
      const rest = n % 100;
      return ONES[Math.floor(n / 100)] + ' hundred' + (rest ? ' and ' + words(rest) : '');
    }
    return String(n);
  }

  // ---------- Stimme auswählen ----------
  const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

  function englishVoices() {
    if (!supported()) return [];
    return speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
  }

  // Bewertung: britisch, hochwertig (Enhanced/Premium/Natural) und männlich klingt am meisten nach Caller
  function rate(v) {
    let s = 0;
    if (/en[-_]GB/i.test(v.lang)) s += 40;
    else if (/en[-_](IE|AU)/i.test(v.lang)) s += 15;
    if (/premium|enhanced|natural|neural|online/i.test(v.name)) s += 30;
    if (/daniel|arthur|ryan|george|oliver|thomas|alfie|uk english male|male/i.test(v.name)) s += 25;
    if (/female|kate|serena|stephanie|libby|sonia|maisie|hazel|susan|martha/i.test(v.name)) s -= 20;
    if (v.localService) s += 2;
    return s;
  }

  function pickVoice() {
    const voices = englishVoices();
    if (!voices.length) return;
    let saved = null;
    try { saved = localStorage.getItem(VOICE_KEY); } catch (_) {}
    voice = (saved && voices.find(v => v.name === saved))
      || voices.slice().sort((a, b) => rate(b) - rate(a))[0];
  }

  if (supported()) {
    pickVoice();
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  }

  function setVoice(name) {
    try { localStorage.setItem(VOICE_KEY, name); } catch (_) {}
    pickVoice();
  }

  // ---------- Sprechen ----------
  // Ein Ruf besteht aus Teilen, damit Pausen und Betonung wie beim echten Caller entstehen
  function say(parts) {
    if (!enabled || !supported()) return;
    const list = Array.isArray(parts) ? parts : [{ text: parts }];
    list.forEach(p => {
      const u = new SpeechSynthesisUtterance(p.text);
      u.lang = voice ? voice.lang : 'en-GB';
      if (voice) u.voice = voice;
      u.rate = p.rate ?? 0.9;
      u.pitch = p.pitch ?? 0.85;
      speechSynthesis.speak(u);
    });
  }

  // iOS erlaubt Sprache erst nach einer Berührung: einmal leer sprechen
  function unlock() {
    if (!supported()) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  // Punktzahl ansagen: große Scores langsam und lang gezogen
  function score(n) {
    if (n === 0) return say([{ text: 'No score.', rate: 0.85 }]);
    if (n === 180) {
      return say([
        { text: 'One hundred', rate: 0.72, pitch: 0.9 },
        { text: 'and eighty!', rate: 0.55, pitch: 1.05 },
      ]);
    }
    if (n >= 100) {
      const rest = n % 100;
      return say([
        { text: words(Math.floor(n / 100) * 100), rate: 0.8 },
        ...(rest ? [{ text: 'and ' + words(rest) + '!', rate: 0.7, pitch: 0.95 }] : []),
      ]);
    }
    say([{ text: words(n) + '.', rate: n >= 60 ? 0.8 : 0.88 }]);
  }

  return {
    words,
    unlock,
    score,
    englishVoices,
    setVoice,
    currentVoice: () => voice,
    say: (text) => say([{ text }]),
    test: () => say([
      { text: 'Ladies and gentlemen,', rate: 0.85 },
      { text: 'game on!', rate: 0.75, pitch: 0.95 },
      { text: 'One hundred', rate: 0.72, pitch: 0.9 },
      { text: 'and eighty!', rate: 0.55, pitch: 1.05 },
    ]),
    noScore: () => say([{ text: 'No score.', rate: 0.85 }]),
    bust: () => say([{ text: 'Bust!', rate: 0.8 }, { text: 'No score.', rate: 0.85 }]),
    require: (name, rest) => say([
      { text: name + ',', rate: 0.85 },
      { text: 'you require', rate: 0.8 },
      { text: words(rest) + '.', rate: 0.75 },
    ]),
    toThrow: (name) => say([
      { text: name + ',', rate: 0.85 },
      { text: 'to throw first.', rate: 0.85 },
      { text: 'Game on!', rate: 0.75, pitch: 0.95 },
    ]),
    gameShot: (what, legNo, name) => {
      const leg = what === 'match' ? 'the match' : what === 'set' ? 'the set' : `the ${ORDINAL[legNo - 1] || ''} leg`;
      say([
        { text: 'Game shot!', rate: 0.75, pitch: 1 },
        { text: `And ${leg},`, rate: 0.75 },
        { text: name + '!', rate: 0.75, pitch: 0.95 },
      ]);
    },
    setEnabled: (v) => { enabled = v; if (!v && supported()) speechSynthesis.cancel(); },
  };
})();

if (typeof module !== 'undefined') module.exports = Caller;
