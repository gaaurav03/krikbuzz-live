import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useMatchSocket } from '../hooks/useMatchSocket.js';
import { queryKeys, useMatchSnapshot } from '../hooks/useMatchQueries.js';
import { notifyWicket } from '../utils/notifications.js';
import { describeBall } from '../utils/cricket.js';

const HISTORY_BALLS = 150; // balls replayed on first load to fill the commentary feed
const MAX_BALLS = 400;

const LiveMatchContext = createContext(null);

const initialState = {
  balls: [],
  latestBall: null,
  commentary: {},
  chat: [],
  inningsResults: {},
  lastOver: null,
  summary: null,
  highlight: null, // latest boundary / wicket, drives the scoreboard flash
  replayDone: false,
};

function reducer(state, action) {
  switch (action.type) {
    case 'seed': {
      const { snapshot } = action;
      const inningsResults = {};
      for (const row of snapshot.inningsScores ?? []) {
        if (row.complete) inningsResults[`${snapshot.game}-${row.innings}`] = { battingTeam: row.battingTeam, score: row.score };
      }
      return { ...state, latestBall: snapshot.latestBall, inningsResults, summary: snapshot.latestSummary };
    }
    case 'ball': {
      const { ball } = action.message;
      if (state.balls.length && ball.seq <= state.balls.at(-1).seq) return state; // already in the feed
      const balls = [...state.balls, ball].slice(-MAX_BALLS);
      const commentary = ball.commentary ? { ...state.commentary, [ball.seq]: ball.commentary } : state.commentary;
      // History replay starts behind the snapshot's latest ball; only move the scoreboard forward.
      const isNewest = !state.latestBall || ball.seq >= state.latestBall.seq;
      const highlight = isNewest && state.replayDone && (ball.isWicket || ball.isBoundary)
        ? { seq: ball.seq, kind: ball.isWicket ? 'wicket' : ball.runs === 6 ? 'six' : 'four' }
        : state.highlight;
      return { ...state, balls, latestBall: isNewest ? ball : state.latestBall, commentary, highlight };
    }
    case 'commentary':
      return { ...state, commentary: { ...state.commentary, [action.message.seq]: { text: action.message.text, source: action.message.source } } };
    case 'replay_complete':
      return { ...state, replayDone: true };
    case 'chat':
      if (state.chat.some((m) => m.id === action.message.message.id)) return state;
      return { ...state, chat: [...state.chat, action.message.message].slice(-200) };
    case 'over_complete':
      return { ...state, lastOver: action.message };
    case 'innings_end': {
      const { game, innings, battingTeam, score, result } = action.message;
      return { ...state, inningsResults: { ...state.inningsResults, [`${game}-${innings}`]: { battingTeam, score, result } } };
    }
    case 'innings_summary':
      return { ...state, summary: action.message.summary };
    default:
      return state;
  }
}

export function LiveMatchProvider({ matchId, children }) {
  const queryClient = useQueryClient();
  const snapshotQuery = useMatchSnapshot(matchId);
  const snapshot = snapshotQuery.data;
  const [state, dispatch] = useReducer(reducer, initialState);
  const [initialSince, setInitialSince] = useState(null);

  // Seed once from the REST snapshot, then let the socket replay recent history + go live.
  useEffect(() => {
    if (!snapshot || initialSince !== null) return;
    dispatch({ type: 'seed', snapshot });
    setInitialSince(Math.max(0, snapshot.latestSeq - HISTORY_BALLS));
  }, [snapshot, initialSince]);

  const handleMessage = useCallback(
    (message) => {
      if (message.type === 'ball' || message.type === 'commentary' || message.type === 'replay_complete' || message.type === 'chat' || message.type === 'innings_end') {
        dispatch({ type: message.type, message });
      }
      switch (message.type) {
        case 'ball':
          if (message.ball.endOfOver || message.ball.ballInOver === 1) queryClient.invalidateQueries({ queryKey: queryKeys.window(matchId) });
          if (message.ball.isWicket && document.visibilityState === 'hidden') {
            notifyWicket({ title: `WICKET! ${message.ball.scoreAfter.runs}/${message.ball.scoreAfter.wickets}`, body: describeBall(message.ball), tag: `wicket-${message.seq}` });
          }
          break;
        case 'over_complete':
          dispatch({ type: 'over_complete', message });
          queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
          queryClient.invalidateQueries({ queryKey: queryKeys.window(matchId) });
          break;
        case 'leaderboard':
          queryClient.setQueryData(queryKeys.leaderboard(matchId), message.leaderboard);
          break;
        case 'innings_summary':
          dispatch({ type: 'innings_summary', message });
          queryClient.invalidateQueries({ queryKey: queryKeys.summaries(matchId) });
          break;
        default:
      }
    },
    [matchId, queryClient],
  );

  const { status: connection } = useMatchSocket({ matchId, initialSince, enabled: initialSince !== null, onMessage: handleMessage });

  const value = useMemo(
    () => ({ matchId, snapshot, snapshotQuery, connection, ...state }),
    [matchId, snapshot, snapshotQuery, connection, state],
  );
  return <LiveMatchContext.Provider value={value}>{children}</LiveMatchContext.Provider>;
}

export function useLiveMatch() {
  const context = useContext(LiveMatchContext);
  if (!context) throw new Error('useLiveMatch must be used inside <LiveMatchProvider>');
  return context;
}
