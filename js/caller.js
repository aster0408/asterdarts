// AsterDarts – englischer Caller (Sprachausgabe über die Web Speech API)

const Caller = (() => {
  let enabled = true;
  let voice = null;

  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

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

  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const voices = speechSynthesis.getVoices();
    voice = voices.find(v => v.lang === 'en-GB' && /male|daniel|arthur|george/i.test(v.name))
      || voices.find(v => v.lang === 'en-GB')
      || voices.find(v => v.lang && v.lang.startsWith('en'))
      || null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }

  function say(text, { rate = 0.95, pitch = 0.9 } = {}) {
    if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB';
    if (voice) u.voice = voice;
    u.rate = rate;
    u.pitch = pitch;
    speechSynthesis.speak(u);
  }

  // iOS erlaubt Sprache erst nach einer Berührung: einmal leer sprechen
  function unlock() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  function score(n) {
    if (n === 0) return say('No score');
    if (n === 180) return say('One hundred and eightyyy!', { rate: 0.8, pitch: 1 });
    say(words(n) + (n >= 100 ? '!' : ''));
  }

  return {
    words,
    say,
    unlock,
    score,
    noScore: () => say('No score'),
    require: (name, rest) => say(`${name}, you require ${words(rest)}`),
    toThrow: (name) => say(`${name}, to throw first. Game on!`),
    gameShot: (what) => say(`Game shot, and the ${what}!`, { rate: 0.9, pitch: 1 }),
    setEnabled: (v) => { enabled = v; },
  };
})();

if (typeof module !== 'undefined') module.exports = Caller;
