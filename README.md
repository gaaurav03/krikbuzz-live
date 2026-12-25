# Krikbuzz Live 🏏

A real-time cricket match centre: ball-by-ball scores pushed to every fan in well under a
second, gap-free catch-up after a network drop, AI commentary on every delivery, next-over
predictions with a live leaderboard, AI-moderated fan chat, and **Ask the Match**, which answers
questions from stored data and never invents a number.

**Live demo:** https://krikbuzz-live-2m98.onrender.com (match id `demo`, always live)

Measured against the live deployment with 50 WebSocket clients: every client received every ball
in order with no gaps or duplicates (including a reconnect with `since`); the spread between the
first and last client per ball was at most 24 ms, with a ~140 ms network round trip.

![Match centre on desktop](docs/screenshots/match-centre-desktop.png)

<details><summary>Mobile (390 px)</summary>

![Mobile views](docs/screenshots/mobile.png)
</details>

**Stack:** React 18 + Vite + Tailwind v4 + TanStack Query · Node 22 + Express + `ws` · MongoDB (Mongoose 9) ·
Google Gemini (REST) · Zod · JWT + bcrypt · optional Redis pub/sub · Vitest + Supertest.

**Docs:** [Architecture](docs/ARCHITECTURE.md) (diagram, data model, trade-offs) ·
[API](docs/API.md) · [Design decisions](docs/DECISIONS.md) · [AI usage log](#ai-usage-log)

---

## Quick start

### Option A — local Node (dev mode, hot reload)

Requirements: Node ≥ 20 (22 recommended) and a MongoDB (local, Docker or Atlas).

```bash
cp .env.example .env          # then set JWT_SECRET, ADMIN_PASSWORD, MONGODB_URI, (optional) GEMINI_API_KEY
# no MongoDB? → docker run -d --name krikbuzz-mongo -p 27017:27017 mongo:7
npm install
npm run dev                   # API + WS on :4000, React on http://localhost:5173
```

### Option B — one command, full stack (MongoDB + Redis + 2 app instances)

```bash
cp .env.example .env          # set JWT_SECRET and ADMIN_PASSWORD
docker compose up --build     # instance A → http://localhost:4000, instance B → http://localhost:4001
```

### Production build (single process, single origin)

```bash
npm run build                 # builds client/dist
npm start                     # Express serves the API, /ws and the built client on :4000
```

The simulator starts with the server and keeps the `demo` match live forever (one ball every
2.5 s, T10 innings, games loop). No browser needs to be open.

### Deploy (live link)

The server must support long-lived WebSockets (Render, Railway, Fly.io; **not** Vercel/Netlify functions).
With Render: push the repo to GitHub → Render → **New → Blueprint** → select the repo (`render.yaml`
is included) → fill in `MONGODB_URI` (MongoDB Atlas, allow access from anywhere `0.0.0.0/0`),
`ADMIN_PASSWORD` and `GEMINI_API_KEY`. The blueprint uses Render's free plan, which sleeps when
idle and pauses the simulator: keep it awake with an uptime pinger on `/api/health` every 5 minutes
(the match resumes from the stored sequence after a wake-up). Then check `https://<your-app>/api/health` and run
`npm run loadtest -- https://<your-app> 50 20`.

### Test logins

| Role | Email | Password | Notes |
|---|---|---|---|
| Fan | `demo.fan@krikbuzz.live` | `DemoFan@2026` | Works on the live demo. Or sign up with any email (password ≥ 8 chars). |
| Admin | `admin@krikbuzz.live` | shared with the submission, not in the repo | Locally: `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`, created or updated on boot (also `npm run seed:admin`). |

Signup can never create an admin. Admins see simulator controls (bowl 1, bowl an over,
pause/resume) above the scoreboard; a pause resumes on its own after 2 minutes so the demo match
always stays live.

---

## Feature status

All mandatory (M1–M7) and good-to-have (G1, G2) requirements are implemented, tested and running
on the live demo. Bonus features are working with the caveats in the last row.

| Req | What was built | Where |
|---|---|---|
| **M1** Auth & roles | bcrypt hashes, JWT bearer auth, role loaded from DB on every request (demotion is immediate), `role` stripped from signup, admin seeded from env, login brute-force limiter | `server/src/services/auth`, `middleware/auth.js` |
| **M2** Live feed | Every delivery stored with unique `(matchId, seq)`, pure scoring engine (legal balls, wides, no-balls, byes, wickets, strike rotation, `5.3` overs, CRR/RRR), score snapshot on every ball | `services/match/scoring.js`, `models/Ball.js` |
| **M3** Realtime | Native `ws` hub, pre-serialised fan-out, replay-and-buffer reconnect (`/ws?matchId=demo&since=N`), heartbeat, slow-consumer protection, client auto-reconnect with backoff | `server/src/websocket`, `client/src/hooks/useMatchSocket.js` |
| **M4** Predictions | Buckets `0-5 / 6-10 / 11+`, lock when the over starts, unique index (one per fan per over), idempotent scoring 10/3/0, lock-race voiding, live leaderboard aggregation pushed over WS | `services/predictions` |
| **M5** Fan chat | Persisted, realtime, 5 msgs / 10 s per fan (`429`), two-layer moderation (rules + Gemini) → `422`, explicit AI-failure policy | `services/chat`, `services/ai/moderationService.js` |
| **M6a** Commentary | One line per ball from that ball's JSON only, async queue (never blocks the feed), number guard, deterministic fallback, stored and pushed | `jobs/commentaryQueue.js`, `services/ai/commentaryService.js` |
| **M6b** Ask the Match | Intent router → MongoDB aggregations → Gemini phrasing → number guard → refusal for anything the data can't answer | `services/ai/askService.js`, `services/match/matchStatsService.js` |
| **M7** Product quality | Mobile-first UI, skeleton/empty/error states, ARIA tabs with arrow keys, live regions, skip link, labelled forms, reduced-motion support | `client/src` |
| **G1** Scale-out | Redis pub/sub bridge; MongoDB lease ensures exactly one simulator writer; tested with 2 instances + failover | `websocket/redisBridge.js`, `services/simulator/simulatorLock.js` |
| **G2** Innings summary | 3 highlights + headline from aggregated facts (Gemini or deterministic), stored and pushed | `services/ai/inningsSummaryService.js` |
| Bonus | Wicket notifications (opt-in, via service worker; shown while the browser is running, not server-sent Web Push), PWA with offline last-known scorecard, voice "Ask the Match" (Web Speech API, Chrome/Edge) | `client/public/sw.js`, `utils/notifications.js`, `hooks/useSpeechInput.js` |

---

## Walkthrough questions

### How does a reconnecting fan get the balls they missed?
The client remembers the last `seq` it rendered and reconnects to `/ws?matchId=demo&since=<lastSeq>`.
The server **joins the socket to the match room first, in "replaying" mode**, so every live message
from that moment goes into a per-socket buffer. It then streams `seq > since` from MongoDB in pages
of 500, in order. Finally, in one synchronous step, it flushes the buffer (dropping balls already
replayed) and flips the socket to live. Balls are always **persisted before they are broadcast**, so
any ball is either already in MongoDB when the replay query runs or arrives through the buffer.
Nothing can fall in between, and duplicates are dropped by seq. Tested with a deliberately slowed
replay while balls are produced (`tests/websocket.test.js`).

### How do you stop the AI from inventing stats?
1. **The LLM never computes.** Ask the Match routes the question to a fixed intent, and MongoDB
   aggregations compute the facts (top scorer, wickets, boundaries, strike rate, last over…).
2. **It only rephrases.** Gemini gets the facts JSON plus a deterministic, correct draft answer.
3. **Faithful-rephrase guard.** Every number in the AI answer (digits, number words, ordinals) must
   appear in the draft, the draft's headline number and lead player must survive, and no other
   player may be named. Otherwise the AI text is discarded and the draft is returned. (An earlier,
   looser check that only matched numbers against all facts let "X scored 2 runs" through with a
   number taken from a different field; testing against real Gemini caught it.)
4. **Refusal.** Predictions, opinions, careers or players not in this match get an explicit
   "I can't determine that from the available match data". The AI classifier can only choose from
   the fixed intent list.
5. Commentary gets the same treatment: prompt = that ball's JSON only, and lines with numbers not
   in the ball data are replaced by a template line.

### What breaks first at 100,000 fans?
1. **One Node process's fan-out** (event loop and bandwidth): fix with N WebSocket instances behind
   a load balancer + the Redis bridge (implemented) + pre-serialised frames (implemented).
2. **Reconnect storms** hitting MongoDB with replay queries after a network blip: add an
   in-memory ring buffer of recent balls per match and only query MongoDB for deep gaps.
3. **Chat moderation quota**: rules first (implemented), then sampling/slow-mode and sharded rooms;
   move rate limits to Redis.
4. **Prediction write burst** just before each over: the unique index keeps it correct; queue writes.
5. **Leaderboard aggregation** per over: move to an incrementally updated Redis sorted set.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for details.

---

## Testing

```bash
npm test                                         # 86 tests: unit + API contract + WebSocket integration (in-memory MongoDB)
npm run loadtest -- http://localhost:4000 50 20  # 50 WebSocket clients against a running server
npm run ai:check -w server                       # live check of every AI feature against your Gemini key
```

| Suite | Covers |
|---|---|
| `scoring.test.js` | Overs notation, run rates, wides, no-balls, byes, wickets, strike rotation, innings end, purity, replay |
| `rules.test.js` | Prediction buckets, points, locking; moderation rules; number guard; rate limiter; AI budget; commentary validation |
| `simulator.test.js` | Contiguous seq, snapshot == replay, innings/game loop, hooks, restart resume, duplicate-writer safety |
| `websocket.test.js` | Replay then live, reconnect with `since`, buffer during replay (race), 50 clients < 1 s, live edge, bad match/since, cleanup |
| `api.contract.test.js` | Every contract endpoint and status code, roles, admin-only simulate |
| `predictions.test.js` | Lock, duplicates (incl. concurrent), 10/3/0 scoring, idempotency, lock-race void, leaderboard |
| `chat.test.js` | Auth, persistence, 422 moderation, 429 rate limit, validation |
| `ask.test.js` / `ask.ai-guard.test.js` | Grounded answers from aggregations, refusals, hallucinated numbers rejected (mocked LLM), AI moderation paths |

Measured locally with `ws-fanout.mjs`: 50 clients, every ball delivered in order to every client
(including one that dropped and reconnected), p50 latency 7 ms, max 16 ms. The same holds across
two instances via Redis.

---

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP + WebSocket port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/krikbuzz` | Local or Atlas connection string |
| `JWT_SECRET` | — (required) | Token signing secret; must not start with `change-me` in production |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | — | Admin account created/updated on boot |
| `GEMINI_API_KEY` | empty | Enables Gemini; every AI feature has a deterministic fallback without it |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Any `generateContent` model (thinking is set to minimal automatically) |
| `GEMINI_RPM` | `12` | AI request budget per minute for this process (free tier is 15/min per model, shared across processes) |
| `GEMINI_COMMENTARY_RPM` | `4` | Commentary's own allowance; wickets/boundaries/extras first, other balls use templates |
| `GEMINI_TIMEOUT_MS` | `6000` | Upper bound per AI call |
| `MODERATION_ON_AI_FAILURE` | `rules` | `rules`: accept on deterministic verdict, recorded on the message · `reject`: HTTP 503 |
| `SIMULATOR_ENABLED` | `true` | Run the ball simulator in this process (a lease keeps it single-writer anyway) |
| `SIM_BALL_INTERVAL_MS` | `2500` | Delivery interval (capped at 3000) |
| `SIM_OVERS_PER_INNINGS` | `10` | Innings length for newly created demo match |
| `REDIS_URL` | empty | Enables multi-instance WebSocket fan-out |
| `CLIENT_ORIGIN` | `http://localhost:5173` | CORS allow-list, only needed if the client is on another origin |

---

## Project structure

```
krikbuzz-live/
  client/src/
    components/{common,layout,scoreboard,commentary,predictions,leaderboard,chat,ask-match}
    context/        AuthContext, LiveMatchContext (reducer over the WS stream)
    hooks/          useMatchSocket (reconnect + since), TanStack Query hooks, speech input
    pages/          Home, MatchCentre (tabs), Auth, NotFound
    services/       axios client + API modules
  server/src/
    config/         env, db, demo match
    models/         User, Match, Ball, Prediction, ChatMessage, InningsSummary, Lock
    routes/ → controllers/ → services/{auth,match,simulator,predictions,chat,ai}
    websocket/      wsServer (endpoint), matchHub (rooms + replay), broadcaster, redisBridge
    jobs/           commentary queue, admin seed
  tests/            Vitest suites + load/ws-fanout.mjs
  docs/             ARCHITECTURE.md, API.md, DECISIONS.md
```

## AI usage log

### AI inside the product (Gemini)

| Feature | Model input | Guardrails | Without AI |
|---|---|---|---|
| Ball commentary | One ball's JSON only | Async queue, never on the hot path; output may only contain numbers present in the ball | Template line from the same ball data |
| Ask the Match | Facts from MongoDB aggregations for the detected intent | Intent router refuses unanswerable questions before any model call; every number in the answer must appear in the facts, otherwise the facts are returned verbatim | Deterministic sentence from the same facts |
| Chat moderation | The message text | Word-list rules run first; AI failure follows an explicit policy (`MODERATION_ON_AI_FAILURE`) | Rules only, recorded on the message |
| Innings summary (G2) | Aggregated innings facts | Same number guard as Ask | Deterministic headline + 3 highlights |

Model: `gemini-3.5-flash-lite` (`GEMINI_MODEL`). The free tier allows about 15 requests a minute,
so a shared budget gives chat moderation and Ask priority and lets commentary use what is left,
backing off on HTTP 429. Gemini is called only from `server/src/services/ai/`.

### AI used to build it

The project was built with **Claude Code** (Anthropic) as a pair programmer. The developer wrote
the specification (stack, folder structure, contract, priorities), made the product and hosting
decisions, created the accounts (MongoDB Atlas, Render, Gemini), and reviewed and tested the
result. Claude Code wrote most of the code, tests and docs, phase by phase, and ran the checks.

How the output was verified rather than trusted:

- Every phase ended with automated tests (87 now), plus checks against a running server.
- The realtime requirement was measured, not assumed: 50 WebSocket clients locally and on the
  live deployment, including a reconnect with `since`.
- AI features were re-tested against the real Gemini API once a key was available.

Problems the AI got wrong at first and that testing caught:

- It configured a Gemini model that is retired for new API keys; switched after a live call failed.
- Real-model testing showed targeted insults slipping past moderation; rules for insults aimed at a
  person were added, while plain criticism ("that shot was garbage") stays allowed.
- An intermittent test-startup failure was first blamed on Vitest's cache. The real cause was a
  Windows drive-letter casing mismatch (`d:\` vs `D:\`); `npm test` now normalises it.
- The first live load test reported negative latencies because the local clock was ~62 s off;
  the load test now detects clock skew and reports clock-independent fan-out spread and RTT.

## Known limitations

- **Gemini free tier = 15 requests/minute per model, shared by every process using the key**
  (local dev server, deployed server, scripts). The app keeps a per-process budget
  (`GEMINI_RPM=12`), gives commentary its own small allowance (`GEMINI_COMMENTARY_RPM=4`,
  wickets/boundaries first), and pauses all AI calls for the `retryDelay` Gemini returns on a 429.
  So most commentary lines are templates, and each line's `source` says which. Don't run two
  servers on the same free key during judging.
- Gemini latency varies (0.5–5 s). Moderation waits at most 4 s, then decides on the deterministic
  rules (recorded on the message); Ask the Match falls back to its deterministic answer.
- Chat rate limits are in-process: with several instances each one enforces its own window.
- If the simulator leader **crashes**, the next instance takes over when the 15 s lease expires
  (a graceful shutdown releases the lease immediately).
- Replays on reconnect read from MongoDB; a recent-balls ring buffer would reduce load during
  reconnect storms (see scaling notes).
