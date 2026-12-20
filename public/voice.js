// The ears and the mouth. Both are built into the browser:
// speech recognition turns your voice into text, and speech synthesis reads replies aloud.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function voicesFor(language) {
  const base = language.split('-')[0];
  const tag = (v) => v.lang.replace('_', '-').toLowerCase();
  const rank = (v) => (tag(v) === language.toLowerCase() ? 0 : 2) + (/natural|online|google/i.test(v.name) ? 0 : 1);
  return (window.speechSynthesis?.getVoices() ?? [])
    .filter((v) => tag(v).split('-')[0] === base)
    .sort((a, b) => rank(a) - rank(b));
}

const MIC_PROBLEMS = {
  'not-allowed': 'The microphone is blocked. Click the icon beside the address bar, allow the microphone and start again. You can also type below.',
  'service-not-allowed': 'This browser does not allow speech recognition. Use Microsoft Edge or Google Chrome, or type below.',
  'audio-capture': 'No microphone was found. Connect one and start again, or type below.',
  network: 'Speech recognition needs the internet and could not connect. You can type below.',
  'language-not-supported': 'This browser cannot recognise the chosen language. Try Google Chrome, or type below.'
};

// Listens until the caller finishes one sentence. Returns a function that stops listening.
export function listen(language, { onPartial, onHeard, onProblem }) {
  if (!Recognition) {
    onProblem('This browser cannot hear you. Use Microsoft Edge or Google Chrome, or type below.');
    return () => {};
  }
  let stopped = false;
  let recogniser;

  const begin = () => {
    let heard = '';
    recogniser = new Recognition();
    recogniser.lang = language;
    recogniser.interimResults = true;
    recogniser.onresult = (event) => {
      if (stopped) return;
      const results = [...event.results];
      heard = results.filter((r) => r.isFinal).map((r) => r[0].transcript).join(' ').trim();
      onPartial(results.map((r) => r[0].transcript).join(' ').trim());
    };
    recogniser.onerror = (event) => {
      if (stopped || !MIC_PROBLEMS[event.error]) return; // silence is not a problem
      stopped = true;
      onProblem(MIC_PROBLEMS[event.error]);
    };
    recogniser.onend = () => {
      if (stopped) return;
      if (heard) { stopped = true; onHeard(heard); }
      else setTimeout(() => { if (!stopped) begin(); }, 250); // nobody spoke, so keep listening
    };
    try {
      recogniser.start();
    } catch {
      stopped = true;
      onProblem('The microphone did not start. End the call and try again, or type below.');
    }
  };
  begin();
  return () => { stopped = true; recogniser?.abort(); };
}

// Reads text aloud. "done" settles when speaking finishes or is stopped.
export function speak(text, language, voiceName) {
  const synth = window.speechSynthesis;
  let stopped = false;
  let finish = () => {};
  const voices = voicesFor(language);
  const voice = voices.find((v) => v.name === voiceName) ?? voices[0];

  const say = (sentence) => new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = voice?.lang ?? language;
    if (voice) utterance.voice = voice;
    // Some browsers forget to say when they finish, so never wait forever.
    const timer = setTimeout(() => { synth.cancel(); resolve(); }, 5000 + sentence.length * 130);
    finish = () => { clearTimeout(timer); resolve(); };
    utterance.onend = finish;
    utterance.onerror = finish;
    speak.current = utterance; // keeps the browser from discarding it early
    synth.speak(utterance);
  });

  const done = (async () => {
    if (!synth) return;
    synth.cancel();
    for (const sentence of text.match(/[^.!?।]+[.!?।]*\s*/g) ?? [text]) {
      if (stopped) return;
      if (sentence.trim()) await say(sentence.trim());
    }
  })();
  return { done, stop() { stopped = true; synth?.cancel(); finish(); } };
}
