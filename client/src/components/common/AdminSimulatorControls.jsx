import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Pause, Play, ShieldCheck, StepForward } from 'lucide-react';
import { matchApi } from '../../services/matchApi.js';
import { Button } from './Button.jsx';

/** Admin-only simulator controls. The server enforces the admin role; this is just the UI. */
export function AdminSimulatorControls({ matchId }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const control = useMutation({
    mutationFn: (body) => matchApi.simulate(matchId, body),
    onSuccess: (data) => {
      setStatus(data.status);
      setError(null);
    },
    onError: (err) => setError(err.message),
  });

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-pitch-500/40 bg-pitch-900/30 px-3 py-2.5">
      <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider text-pitch-300 uppercase">
        <ShieldCheck className="size-4" aria-hidden="true" /> Simulator
      </span>
      <Button size="sm" variant="secondary" onClick={() => control.mutate({ action: 'step', count: 1 })} disabled={control.isPending}>
        <StepForward className="size-4" aria-hidden="true" /> Bowl 1
      </Button>
      <Button size="sm" variant="secondary" onClick={() => control.mutate({ action: 'step', count: 6 })} disabled={control.isPending}>
        Bowl an over
      </Button>
      <Button size="sm" variant="secondary" onClick={() => control.mutate({ action: status?.paused ? 'resume' : 'pause' })} disabled={control.isPending}>
        {status?.paused ? <Play className="size-4" aria-hidden="true" /> : <Pause className="size-4" aria-hidden="true" />}
        {status?.paused ? 'Resume' : 'Pause'}
      </Button>
      <span className="text-xs text-fg-subtle" role="status">
        {error ?? (status ? `seq ${status.seq} · ${status.paused ? 'paused' : 'running'}` : 'Ball every 2.5s')}
      </span>
    </div>
  );
}
