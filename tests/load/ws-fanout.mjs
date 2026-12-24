/**
 * WebSocket fan-out load check against a running server.
 *
 *   node tests/load/ws-fanout.mjs [baseUrl] [clients] [seconds]
 *   node tests/load/ws-fanout.mjs http://localhost:4000 50 20
 *
 * Verifies that every client receives every ball, in order, without gaps or duplicates, and reports
 * delivery latency (receive time − ball createdAt; meaningful when client and server share a clock).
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

const clients = await Promise.all(
  Array.from({ length: total }, async (_, index) => {
    const client = { index, seqs: [], latencies: [], socket: null };
    client.socket = await connect(startSeq, (message, receivedAt) => {
      client.seqs.push(message.seq);
      client.latencies.push(receivedAt - Date.parse(message.ball.createdAt));
    });
    return client;
  }),
);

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
const pct = (p) => latencies[Math.min(latencies.length - 1, Math.floor((p / 100) * latencies.length))];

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
console.log(`Delivery latency ms — p50 ${pct(50)}, p95 ${pct(95)}, p99 ${pct(99)}, max ${latencies.at(-1)}`);
console.log(`Within 1 s: ${((latencies.filter((l) => l < 1000).length / latencies.length) * 100).toFixed(2)}%`);
process.exit(failures ? 1 : 0);
