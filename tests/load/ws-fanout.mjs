/**
 * WebSocket fan-out load check against a running server.
 *
 *   node tests/load/ws-fanout.mjs [baseUrl] [clients] [seconds]
 *   node tests/load/ws-fanout.mjs http://localhost:4000 50 20
 *
 * Verifies that every client receives every ball, in order, without gaps or duplicates, and reports:
 *  - delivery latency (receive time − ball createdAt), only when the two clocks agree: against a
 *    remote server the local clock is often seconds off, so a skewed clock is detected and skipped;
 *  - fan-out spread: per ball, last client's arrival − first client's (one clock, so always valid);
 *  - WebSocket round trip, so spread + RTT/2 bounds the network part of delivery.
 * One client is disconnected half-way and reconnects with `since=<lastSeq>` to prove replay.
 */
import WebSocket from 'ws';

const [baseUrl = 'http://localhost:4000', clientCount = '50', seconds = '20'] = process.argv.slice(2);
const wsBase = baseUrl.replace(/^http/, 'ws');
const total = Number(clientCount);
const durationMs = Number(seconds) * 1000;

const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
if (health.status !== 'ok') throw new Error('Server is not healthy');
const { matches } = await fetch(`${baseUrl}/api/matches`).then((r) => r.json());
const startSeq = matches.find((m) => m.id === 'demo').latestSeq;
console.log(`Connecting ${total} clients at seq ${startSeq} for ${seconds}s…`);

function connect(since, onBall) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
    socket.on('message', (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'ball') onBall(message, Date.now());
    });
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

const arrivalsBySeq = new Map(); // seq → local arrival times of live (not replayed) deliveries

const clients = await Promise.all(
  Array.from({ length: total }, async (_, index) => {
    const client = { index, seqs: [], latencies: [], socket: null };
    client.socket = await connect(startSeq, (message, receivedAt) => {
      client.seqs.push(message.seq);
      client.latencies.push(receivedAt - Date.parse(message.ball.createdAt));
      if (!arrivalsBySeq.has(message.seq)) arrivalsBySeq.set(message.seq, []);
      arrivalsBySeq.get(message.seq).push(receivedAt);
    });
    return client;
  }),
);

async function measureRoundTrips(socket, samples = 5) {
  const rtts = [];
  for (let i = 0; i < samples; i += 1) {
    const sentAt = Date.now();
    await new Promise((resolve) => {
      socket.once('pong', resolve);
      socket.ping();
    });
    rtts.push(Date.now() - sentAt);
  }
  return rtts.sort((a, b) => a - b);
}
const roundTrips = await measureRoundTrips(clients[1].socket);

// Drop client 0 half-way through, stay offline for 6 s, then reconnect with its last seq.
const reconnecting = clients[0];
setTimeout(() => reconnecting.socket.terminate(), durationMs / 2 - 3000);
setTimeout(async () => {
  const since = reconnecting.seqs.at(-1) ?? startSeq;
  console.log(`Client 0 reconnecting with since=${since}`);
  reconnecting.socket = await connect(since, (message) => reconnecting.seqs.push(message.seq));
}, durationMs / 2 + 3000);

await new Promise((resolve) => setTimeout(resolve, durationMs));
clients.forEach((client) => client.socket.close());

const endSeq = Math.max(...clients.map((c) => c.seqs.at(-1) ?? startSeq));
const expected = Array.from({ length: endSeq - startSeq }, (_, i) => startSeq + 1 + i);
const latencies = clients.flatMap((c) => c.latencies).sort((a, b) => a - b);
const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const pct = (p) => percentile(latencies, p);
const spreads = [...arrivalsBySeq.values()]
  .filter((times) => times.length > 1)
  .map((times) => Math.max(...times) - Math.min(...times))
  .sort((a, b) => a - b);
// A negative "latency" can only mean the local clock is behind the server's.
const clockSkewed = latencies[0] < 0;

let failures = 0;
for (const client of clients) {
  const ok = client.seqs.length === expected.length && client.seqs.every((seq, i) => seq === expected[i]);
  if (!ok) {
    failures += 1;
    console.log(`client ${client.index}: got ${client.seqs.length}/${expected.length} balls`, client.seqs.slice(0, 5), '…');
  }
}

console.log(`Balls broadcast during test: ${expected.length} (seq ${startSeq + 1}…${endSeq})`);
console.log(`Clients with every ball, in order, no duplicates: ${total - failures}/${total} (client 0 included a reconnect)`);
const medianRtt = percentile(roundTrips, 50);
const maxSpread = spreads.at(-1) ?? 0;
console.log(`Fan-out spread ms (first → last client, per ball) — p50 ${percentile(spreads, 50)}, p95 ${percentile(spreads, 95)}, max ${maxSpread}`);
console.log(`WebSocket round trip ms — min ${roundTrips[0]}, median ${medianRtt}`);
console.log(`Network + fan-out bound (RTT/2 + max spread): ~${Math.round(medianRtt / 2 + maxSpread)} ms (server save time not included)`);
if (clockSkewed) {
  console.log(`Clock-based latency skipped: the local clock is ~${Math.round(-latencies[0] / 1000)} s behind the server's.`);
} else {
  console.log(`Delivery latency ms — p50 ${pct(50)}, p95 ${pct(95)}, p99 ${pct(99)}, max ${latencies.at(-1)}`);
  console.log(`Within 1 s: ${((latencies.filter((l) => l < 1000).length / latencies.length) * 100).toFixed(2)}%`);
}
process.exit(failures ? 1 : 0);
