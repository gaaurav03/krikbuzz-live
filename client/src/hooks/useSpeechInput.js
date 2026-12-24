import { useCallback, useEffect, useRef, useState } from 'react';

/** Voice input via the Web Speech API (Chrome, Edge, Safari). No audio leaves the browser via our server. */
export function useSpeechInput({ onResult, lang = 'en-IN' }) {
  const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => () => recognitionRef.current?.abort(), []);

  const start = useCallback(() => {
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((result) => result[0].transcript).join(' ');
      onResultRef.current?.(transcript);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  }, [Recognition, lang]);

  const stop = useCallback(() => recognitionRef.current?.stop(), []);

  return { supported: Boolean(Recognition), listening, start, stop };
}
