import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Lock, Target, Timer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLiveMatch } from '../../context/LiveMatchContext.jsx';
import { queryKeys, useMyPredictions, usePredictionWindow } from '../../hooks/useMatchQueries.js';
import { matchApi } from '../../services/matchApi.js';
import { Panel } from '../common/Panel.jsx';
import { Button } from '../common/Button.jsx';
import { ErrorState, LoadingBlock } from '../common/States.jsx';
import { BUCKETS } from '../../utils/cricket.js';
import { cx } from '../../utils/format.js';

function BucketOption({ bucket, selected, disabled, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={() => onSelect(bucket.id)}
      className={cx(
        'flex flex-col items-center gap-0.5 rounded-lg border px-2 py-3 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        selected ? 'border-pitch-400 bg-pitch-900 text-fg' : 'border-ink-600 bg-ink-800 text-fg-muted hover:border-ink-500 hover:text-fg',
      )}
    >
      <span className="font-display text-2xl font-bold tabular">{bucket.label}</span>
      <span className="text-[11px] font-medium">{bucket.hint}</span>
    </button>
  );
}

export function PredictionPanel() {
  const { matchId, latestBall, lastOver } = useLiveMatch();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const windowQuery = usePredictionWindow(matchId);
  const mine = useMyPredictions(matchId);
  const [choice, setChoice] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const slot = windowQuery.data;
  const existing = slot && mine.data?.find((p) => p.game === slot.game && p.innings === slot.innings && p.over === slot.nextOver);

  const mutation = useMutation({
    mutationFn: (bucket) => matchApi.predict(matchId, { innings: slot.innings, over: slot.nextOver, bucket }),
    onSuccess: () => {
      setFeedback({ tone: 'success', text: 'Prediction locked in. Good luck!' });
      setChoice(null);
      queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
    },
    onError: (error) => {
      setFeedback({ tone: 'error', text: error.message });
      if (error.code === 'PREDICTION_LOCKED') queryClient.invalidateQueries({ queryKey: queryKeys.window(matchId) });
      if (error.code === 'PREDICTION_EXISTS') queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
    },
  });

  // Balls left before the target over starts (and predictions lock).
  const inCurrentInnings = latestBall && slot && latestBall.innings === slot.innings && latestBall.game === slot.game && !latestBall.endOfInnings;
  const ballsUntilLock = inCurrentInnings && latestBall.over === slot.currentOver ? Math.max(0, 6 - latestBall.ballInOver) : null;

  return (
    <Panel title="Next-over prediction" icon={Target}>
      {windowQuery.isLoading ? (
        <LoadingBlock label="Loading prediction slot" />
      ) : windowQuery.isError ? (
        <ErrorState title="Couldn't load predictions" error={windowQuery.error} onRetry={windowQuery.refetch} />
      ) : !slot.open ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Lock className="size-4" aria-hidden="true" /> Final over in progress — predictions reopen for the next innings.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wider text-fg-subtle uppercase">Innings {slot.innings}</p>
              <p className="font-display text-2xl font-bold">How many runs in over {slot.nextOver + 1}?</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-ink-700 px-2 py-1 text-xs font-semibold text-fg-muted" aria-live="polite">
              <Timer className="size-3.5" aria-hidden="true" />
              {ballsUntilLock === null ? 'Open' : ballsUntilLock === 0 ? 'Locks next ball' : `Locks in ${ballsUntilLock} ball${ballsUntilLock === 1 ? '' : 's'}`}
            </span>
          </div>

          {existing ? (
            <p className="flex items-center gap-2 rounded-lg border border-pitch-500/40 bg-pitch-900/60 px-3 py-3 text-sm">
              <CheckCircle2 className="size-5 text-pitch-400" aria-hidden="true" />
              <span>
                Your pick for over {existing.over + 1}: <strong>{existing.bucket}</strong>. Scored when the over ends.
              </span>
            </p>
          ) : !isAuthenticated ? (
            <p className="rounded-lg border border-ink-600 bg-ink-800 px-3 py-3 text-sm text-fg-muted">
              <Link to="/login" className="font-semibold text-pitch-400 hover:text-pitch-300">Log in</Link> or{' '}
              <Link to="/signup" className="font-semibold text-pitch-400 hover:text-pitch-300">join</Link> to predict and climb the leaderboard.
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (choice) mutation.mutate(choice);
              }}
              className="space-y-3"
            >
              <div role="radiogroup" aria-label={`Runs in over ${slot.nextOver + 1}`} className="grid grid-cols-3 gap-2">
                {BUCKETS.map((bucket) => (
                  <BucketOption key={bucket.id} bucket={bucket} selected={choice === bucket.id} disabled={mutation.isPending} onSelect={setChoice} />
                ))}
              </div>
              <Button type="submit" className="w-full" disabled={!choice} loading={mutation.isPending}>
                Lock in prediction
              </Button>
            </form>
          )}

          {feedback && (
            <p role={feedback.tone === 'error' ? 'alert' : 'status'} className={cx('text-sm', feedback.tone === 'error' ? 'text-wicket' : 'text-pitch-300')}>
              {feedback.text}
            </p>
          )}

          <p className="text-xs text-fg-subtle">10 pts for the right bucket · 3 pts for the neighbouring bucket · one pick per over</p>

          {lastOver && (
            <p className="border-t border-ink-700 pt-3 text-sm text-fg-muted" aria-live="polite">
              Over {lastOver.over + 1} went for <strong className="text-fg">{lastOver.runs}</strong> runs → bucket{' '}
              <strong className="text-pitch-300">{lastOver.bucket}</strong>
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}
