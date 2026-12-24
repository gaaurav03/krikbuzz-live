import { api, request } from './apiClient.js';

const base = (matchId) => `/matches/${encodeURIComponent(matchId)}`;

export const matchApi = {
  list: () => request(api.get('/matches')),
  snapshot: (matchId) => request(api.get(base(matchId))),
  balls: (matchId, since) => request(api.get(`${base(matchId)}/balls`, { params: { since } })),
  summaries: (matchId) => request(api.get(`${base(matchId)}/summaries`)),

  predictionWindow: (matchId) => request(api.get(`${base(matchId)}/predictions/window`)),
  myPredictions: (matchId) => request(api.get(`${base(matchId)}/predictions/me`)),
  predict: (matchId, body) => request(api.post(`${base(matchId)}/predictions`, body)),
  leaderboard: (matchId) => request(api.get(`${base(matchId)}/leaderboard`)),

  chatHistory: (matchId) => request(api.get(`${base(matchId)}/chat`)),
  sendChat: (matchId, text) => request(api.post(`${base(matchId)}/chat`, { text })),

  ask: (matchId, question) => request(api.post(`${base(matchId)}/ask`, { question })),
  simulate: (matchId, body) => request(api.post(`${base(matchId)}/simulate`, body)),
};
