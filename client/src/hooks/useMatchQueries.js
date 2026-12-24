import { useQuery } from '@tanstack/react-query';
import { matchApi } from '../services/matchApi.js';
import { useAuth } from '../context/AuthContext.jsx';

export const queryKeys = {
  matches: ['matches'],
  snapshot: (matchId) => ['match', matchId],
  leaderboard: (matchId) => ['leaderboard', matchId],
  window: (matchId) => ['prediction-window', matchId],
  myPredictions: (matchId, userId) => ['my-predictions', matchId, userId],
  chat: (matchId) => ['chat', matchId],
  summaries: (matchId) => ['summaries', matchId],
};

export const useMatches = () => useQuery({ queryKey: queryKeys.matches, queryFn: matchApi.list, refetchInterval: 15_000 });

export const useMatchSnapshot = (matchId) =>
  useQuery({ queryKey: queryKeys.snapshot(matchId), queryFn: () => matchApi.snapshot(matchId).then((d) => d.match), staleTime: Infinity, refetchOnWindowFocus: false });

export const useLeaderboard = (matchId) =>
  useQuery({ queryKey: queryKeys.leaderboard(matchId), queryFn: () => matchApi.leaderboard(matchId).then((d) => d.leaderboard), staleTime: 30_000 });

export const usePredictionWindow = (matchId) =>
  useQuery({ queryKey: queryKeys.window(matchId), queryFn: () => matchApi.predictionWindow(matchId), staleTime: 5_000 });

export function useMyPredictions(matchId) {
  const { user } = useAuth();
  return useQuery({
    queryKey: queryKeys.myPredictions(matchId, user?.id),
    queryFn: () => matchApi.myPredictions(matchId).then((d) => d.predictions),
    enabled: Boolean(user),
  });
}

export const useChatHistory = (matchId) =>
  useQuery({ queryKey: queryKeys.chat(matchId), queryFn: () => matchApi.chatHistory(matchId).then((d) => d.messages), staleTime: Infinity, refetchOnWindowFocus: false });

export const useSummaries = (matchId) =>
  useQuery({ queryKey: queryKeys.summaries(matchId), queryFn: () => matchApi.summaries(matchId).then((d) => d.summaries), staleTime: 60_000 });
