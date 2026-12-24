export function matchSocketUrl(matchId, since) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocol}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}
