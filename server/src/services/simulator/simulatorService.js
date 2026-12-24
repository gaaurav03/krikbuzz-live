import { MatchSimulator } from './matchSimulator.js';
import { createCommentaryQueue } from '../../jobs/commentaryQueue.js';
import { toBallMessage } from '../match/ballSerializer.js';
import { getMatchOrThrow, serializeSummary } from '../match/matchService.js';
import { settleOver, voidPendingForInnings } from '../predictions/predictionService.js';
import { createInningsSummary } from '../ai/inningsSummaryService.js';
import { publish } from '../../websocket/broadcaster.js';
import { conflict, HttpError } from '../../utils/httpError.js';

const simulators = new Map();

/** Wire a simulator to the realtime feed, commentary, prediction scoring and innings summaries. */
export function createSimulator({ matchId, intervalMs, rng, useLease = true, commentaryQueue = createCommentaryQueue() }) {
  const simulator = new MatchSimulator({
    matchId,
    intervalMs,
    rng,
    useLease,
    hooks: {
      onBall: (ballDoc) => {
        publish(matchId, toBallMessage(ballDoc)); // hot path: persisted → broadcast immediately
        commentaryQueue.enqueue(ballDoc); // async, never blocks the feed
      },
      onOverComplete: (over) => settleOver(over),
      onInningsEnd: async ({ game, innings, battingTeam, teamName, score, result }) => {
        publish(matchId, { type: 'innings_end', matchId, game, innings, battingTeam, score, result: result ?? null });
        await voidPendingForInnings({ matchId, game, innings });
        const summary = await createInningsSummary({ matchId, game, innings, battingTeam, teamName });
        if (summary) publish(matchId, { type: 'innings_summary', matchId, summary: serializeSummary(summary) });
      },
    },
  });
  simulators.set(matchId, simulator);
  return simulator;
}

export function getSimulator(matchId) {
  return simulators.get(matchId) ?? null;
}

export async function stopAllSimulators() {
  await Promise.all([...simulators.values()].map((simulator) => simulator.stop()));
  simulators.clear();
}

/** Admin control used by POST /api/matches/:id/simulate. */
export async function controlSimulator(matchId, { action = 'step', count = 1 }) {
  await getMatchOrThrow(matchId);
  const simulator = getSimulator(matchId);
  if (!simulator) throw new HttpError(503, 'SIMULATOR_OFFLINE', 'No simulator is running for this match on this instance.');

  if (action === 'pause') simulator.pause();
  if (action === 'resume') simulator.resume();

  const balls = [];
  if (action === 'step') {
    if (!simulator.isLeader) throw conflict('NOT_LEADER', 'Another instance owns the simulator for this match.');
    for (let i = 0; i < count; i += 1) {
      const ball = await simulator.enqueueBowl();
      if (ball) balls.push(toBallMessage(ball));
    }
  }
  return { status: simulator.status(), balls };
}
