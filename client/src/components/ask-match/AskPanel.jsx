import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Bot, Database, Mic, MicOff, Send, ShieldQuestion } from 'lucide-react';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { matchApi } from '../../services/matchApi.js';
import { Panel } from '../common/Panel.jsx';
import { Button } from '../common/Button.jsx';
import { useSpeechInput } from '../../hooks/useSpeechInput.js';
import { cx } from '../../utils/format.js';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the current run rate?',
  'How many boundaries have been scored?',
  'What happened in the previous over?',
  'How many runs are needed to win?',
];

function Answer({ entry }) {
  if (entry.role === 'user') {
    return (
      <li className="flex justify-end">
        <p className="max-w-[85%] rounded-xl rounded-tr-sm bg-ink-600 px-3 py-2 text-sm">{entry.text}</p>
      </li>
    );
  }
  const refused = entry.grounded === false;
  return (
    <li className="flex gap-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-pitch-900 text-pitch-300" aria-hidden="true">
        <Bot className="size-4" />
      </span>
      <div className="max-w-[85%] space-y-1.5">
        <p className={cx('rounded-xl rounded-tl-sm px-3 py-2 text-sm leading-relaxed', entry.error ? 'bg-wicket/10 text-wicket' : 'bg-ink-700')}>{entry.text}</p>
        {!entry.error && (
          <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
            {refused ? <ShieldQuestion className="size-3" aria-hidden="true" /> : <Database className="size-3" aria-hidden="true" />}
            {refused ? 'Not answerable from match data — no guessing' : `From stored ball-by-ball data${entry.source === 'gemini' ? ' · phrased by AI, numbers verified' : ''}`}
          </p>
        )}
      </div>
    </li>
  );
}

export function AskPanel() {
  const { matchId } = useLiveMatch();
  const [question, setQuestion] = useState('');
  const [conversation, setConversation] = useState([]);
  const listRef = useRef(null);
  const speech = useSpeechInput({ onResult: (transcript) => setQuestion(transcript) });

  const ask = useMutation({
    mutationFn: (text) => matchApi.ask(matchId, text),
    onSuccess: (data) => setConversation((items) => [...items, { role: 'assistant', text: data.answer, grounded: data.grounded, source: data.source, intent: data.intent }]),
    onError: (error) => setConversation((items) => [...items, { role: 'assistant', text: error.message, error: true }]),
  });

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [conversation.length, ask.isPending]);

  const submit = (text) => {
    const trimmed = text.trim();
    if (trimmed.length < 3 || ask.isPending) return;
    setConversation((items) => [...items, { role: 'user', text: trimmed }]);
    setQuestion('');
    ask.mutate(trimmed);
  };

  return (
    <Panel title="Ask the match" icon={Bot} action={<span className="text-xs text-fg-subtle">Answers only from match data</span>} bodyClassName="flex h-[60dvh] min-h-[420px] flex-col p-0 lg:h-[620px]">
      <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {!conversation.length && (
          <div className="space-y-3">
            <p className="text-sm text-fg-muted">
              Ask anything about this match. Every number comes from the stored ball-by-ball record — if the data can't answer, I'll say so.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="rounded-full border border-ink-600 bg-ink-800 px-3 py-1.5 text-sm text-fg-muted transition-colors hover:border-pitch-500 hover:text-fg"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
        <ol className="space-y-4" aria-live="polite" aria-label="Conversation">
          {conversation.map((entry, index) => (
            <Answer key={index} entry={entry} />
          ))}
          {ask.isPending && (
            <li className="flex items-center gap-2 text-sm text-fg-muted" role="status">
              <span className="flex gap-1" aria-hidden="true">
                <span className="size-1.5 animate-bounce rounded-full bg-pitch-400" />
                <span className="size-1.5 animate-bounce rounded-full bg-pitch-400 [animation-delay:120ms]" />
                <span className="size-1.5 animate-bounce rounded-full bg-pitch-400 [animation-delay:240ms]" />
              </span>
              Checking the match data…
            </li>
          )}
        </ol>
      </div>

      <form
        className="flex items-center gap-2 border-t border-ink-700 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">Your question</label>
        <input
          id="ask-input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          placeholder={speech.listening ? 'Listening…' : 'e.g. Who has hit the most sixes?'}
          className="h-10 flex-1 rounded-lg border border-ink-600 bg-ink-800 px-3 text-sm placeholder:text-fg-subtle focus:border-pitch-400 focus:outline-none"
        />
        {speech.supported && (
          <Button
            type="button"
            variant={speech.listening ? 'danger' : 'secondary'}
            onClick={speech.listening ? speech.stop : speech.start}
            aria-label={speech.listening ? 'Stop voice input' : 'Ask with your voice'}
            aria-pressed={speech.listening}
          >
            {speech.listening ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
          </Button>
        )}
        <Button type="submit" aria-label="Ask" disabled={question.trim().length < 3} loading={ask.isPending}>
          {!ask.isPending && <Send className="size-4" aria-hidden="true" />}
        </Button>
      </form>
    </Panel>
  );
}
