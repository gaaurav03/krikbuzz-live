# Krikbuzz Live — Architecture

## 1. System overview

```
                    ┌──────────────────────────── Node.js process (server/) ───────────────────────────┐
 Browser (React)    │                                                                                   │
 ───────────────    │   Express API ──► controllers ──► services ──► Mongoose models ──► MongoDB       │
  REST  /api/*  ────┼──►  (auth, matches, predictions, chat, ask, simulate)                            │
                    │                                                                                   │
  WS    /ws?... ◄───┼──  WebSocket hub (ws)  ◄── broadcaster ◄── simulator / chat / scoring / AI jobs   │
                    │        ▲  replay from MongoDB (seq > since) + live buffer                         │
                    │        └── optional Redis pub/sub bridge (REDIS_URL) for multi-instance fan-out   │
                    │                                                                                   │
                    │   Ball simulator (leader-locked) ──► Ball collection (unique matchId+seq)         │
                    │        ├─► broadcast `ball`        (synchronous, < 5 ms after insert)             │
                    │        ├─► commentary job queue    (async, Gemini or template fallback)           │
                    │        ├─► prediction scoring      (on every completed over, idempotent)          │
                    │        └─► innings summary job     (async, Gemini or deterministic fallback)      │
                    └───────────────────────────────────────────────────────────────────────────────────┘
```

* **client/** — React 18 + Vite + Tailwind. TanStack Query owns REST data, a single
  `useMatchSocket` hook owns the realtime stream and writes into the live match context.
* **server/** — Express + Mongoose + `ws`. Routes → controllers (HTTP only) → services
  (business logic) → models. WebSocket code lives only in `server/src/websocket/`.
* **MongoDB** — users, matches, balls, predictions, chat messages, innings summaries, and a
  lease document used as the simulator leader lock.
* **Gemini** — called only from `server/src/services/ai/`. Every AI feature has a
  deterministic fallback, so the product keeps working when the key is missing,
  rate-limited or slow.

## 2. Data model

| Collection | Key fields | Indexes |
|---|---|---|
| `users` | email, passwordHash (bcrypt), name, role (`fan` \| `admin`) | `email` unique |
| `matches` | matchId (`demo`), teams + rosters, oversPerInnings, current game/innings, status | `matchId` unique |
| `balls` | matchId, **seq**, game, innings, over (0-based), legal-ball index, striker, bowler, runs, extras, wicket, `scoreAfter` snapshot, batters/bowler snapshot, commentary | `{matchId, seq}` **unique**; `{matchId, game, innings, over}` |
| `predictions` | matchId, userId, game, innings, over, bucket, points, status | `{matchId, userId, game, innings, over}` **unique**; `{matchId, game, innings, over, status}` |
| `chatmessages` | matchId, userId, userName, text, moderation {provider, verdict} | `{matchId, createdAt}` |
| `inningssummaries` | matchId, game, innings, highlights[3], facts, source | `{matchId, game, innings}` unique |
| `locks` | key, owner, expiresAt | `key` unique |

A **game** is one full two-innings match. The demo match `demo` loops forever: when a game
ends, `game` increments and the next ball starts innings 1 of the new game. `seq` never
resets — it is a per-match monotonically increasing integer across all games.

Every ball document stores the score **after** that ball (`scoreAfter`), plus the current
batters and bowler figures. Any single ball is therefore enough to render the scoreboard,
and replaying balls always reproduces the exact scoreboard at that moment.

## 3. Ball lifecycle (the hot path)

1. The simulator (only on the instance holding the `simulator:demo` lease) generates the
   next delivery from its in-memory innings state.
2. `scoring.applyDelivery()` (pure function, unit tested) computes the new score, overs,
   run rate, batter and bowler figures.
3. The ball is inserted with `seq = lastSeq + 1`. The unique `{matchId, seq}` index makes
   this idempotent: a retried insert after a DB reconnect cannot create a duplicate; a
   duplicate-key error makes the simulator reload its state from MongoDB.
4. **Only after the insert succeeds**, the ball is published to the broadcaster →
   WebSocket hub → every socket in the `demo` room. The JSON is serialised once and the
   same string is sent to every client.
5. Side effects are queued and never awaited by the hot path: AI commentary
   (`type: "commentary"` message when ready), over-completion scoring
   (`type: "over_complete"` + `type: "leaderboard"`), and innings summaries.

## 4. Reconnect & replay (M3)

`/ws?matchId=demo&since=<seq>`

1. Validate `matchId` (unknown → error message + close code `4404`).
2. Register the socket in the match room in **replaying** mode. From this instant every live
   message for that match is pushed to the socket's private buffer instead of being sent.
3. Page through MongoDB: `balls.find({matchId, seq: {$gt: cursor}}).sort({seq: 1}).limit(500)`
   until a page comes back empty. Each ball is sent in order and `lastSentSeq` advances.
4. Flush the buffer synchronously: ball messages with `seq <= lastSentSeq` are dropped
   (already replayed), everything else is sent in arrival order.
5. Switch the socket to **live** mode.

Why there are no gaps: balls are always persisted *before* they are broadcast, and the socket
joins the room *before* the first replay query. A ball is either already in MongoDB when the
query runs, or its broadcast arrives after the socket joined and lands in the buffer (or
both — then it is de-duplicated by seq). Steps 4 and 5 run in one synchronous block, so no
message can slip between "buffer flushed" and "live". In live mode the hub also drops any
ball with `seq <= lastSentSeq` (protects against duplicate pub/sub delivery).

The React client stores the last seq it has rendered and reconnects with exponential
backoff, passing `since=lastSeq`, and ignores any ball it already has.

## 5. Predictions (M4)

* A fan predicts the runs bucket (`0-5`, `6-10`, `11+`) for a future over of the current game.
* **Lock**: the request is rejected (`409 PREDICTION_LOCKED`) if the latest stored ball is in
  that over or later. The check is a single indexed read of the latest ball.
* **TOCTOU guard**: a prediction accepted in the same millisecond the over starts is caught
  at scoring time: predictions created after the first ball of the over are marked `void`.
* **One per fan per over**: unique compound index → duplicate insert becomes `409 PREDICTION_EXISTS`.
* **Scoring**: when the 6th legal ball of an over is stored, `updateMany` with filter
  `status: "pending"` sets points (10 exact / 3 adjacent / 0 otherwise). Because the
  filter only matches pending predictions, re-running scoring awards nothing twice.
* **Leaderboard**: MongoDB aggregation over scored predictions (sum of points, count of
  exact hits), joined with user names.

## 6. Chat (M5)

`POST /api/matches/:id/chat` → validate → per-user sliding-window rate limit (5 per 10 s,
`429`) → moderation (`422` if blocked) → persist → broadcast `type: "chat"`.

Moderation is a two-layer pipeline in `services/ai/moderationService.js`:
1. Deterministic rules (normalises leetspeak/spacing, matches an abuse lexicon). Always runs.
2. Gemini classifier (JSON verdict) when configured, with a 4 s timeout.

If Gemini fails, the behaviour is explicit, never silent: with
`MODERATION_ON_AI_FAILURE=rules` (default) the message is accepted **only** on the
deterministic verdict and stored with `moderation.provider = "rules"` and
`aiStatus = "unavailable"`; with `reject` the API returns `503 MODERATION_UNAVAILABLE`.

## 7. AI (M6)

* **Commentary** — a background queue processes balls in seq order. The prompt contains only
  that ball's JSON. The response is validated (one line, length cap, every number must
  appear in the ball data); invalid or failed generations fall back to a deterministic
  template. A shared request budget stops commentary from starving chat moderation and
  Ask the Match.
* **Ask the Match** — retrieval first, language second:
  1. Intent router (regex, then a Gemini classifier restricted to a fixed intent list).
  2. A MongoDB aggregation computes the facts for that intent (top scorer, wickets,
     boundaries, last over, run rate, player figures…).
  3. Gemini is asked to phrase an answer using only those facts.
  4. **Faithful-rephrase guard**: every number in the answer must appear in the deterministic
     draft, the draft's headline number and lead player must survive, and no other player may be
     named; otherwise the draft is returned.
  5. Unsupported questions (future events, players not in this match, opinions) get an
     explicit "I can't determine that from the available match data" response.
* **Innings summary (G2)** — when an innings ends, facts are aggregated and turned into
  3 highlights (Gemini or deterministic), stored and broadcast.

## 8. Multi-instance mode (G1)

With `REDIS_URL` set, `broadcaster.publish()` sends every message to one Redis channel and every
instance (including the sender) fans it out to its own sockets. Each instance also runs a
simulator, but only the holder of the `simulator:<matchId>` lease (MongoDB `locks` collection,
15 s TTL, renewed every 5 s) bowls. A new leader always rebuilds its state from MongoDB before
bowling. Verified locally: two instances, 50 clients on the non-leader received every ball in
order; killing the leader moved the simulator to the other instance, which resumed from the
stored seq. Crash failover pauses balls for up to one lease TTL; a graceful shutdown releases the
lease immediately.

## 9. Scaling notes (what breaks first at 100,000 fans)

1. **Single Node process fan-out**: one instance comfortably serves a few thousand sockets;
   at 100k the event loop and NIC saturate first. Fix: N stateless WS instances behind a
   load balancer with sticky upgrades, Redis pub/sub bridge (`REDIS_URL`, implemented),
   pre-serialised messages (implemented).
2. **Reconnect storms**: if 100k fans reconnect after a blip, each replay hits MongoDB.
   Fix: serve replays from an in-memory ring buffer of the last N balls per match
   (most reconnects are a few balls behind) and only fall back to MongoDB for deep gaps.
3. **Chat**: 100k chatters × moderation calls exceeds any LLM quota. Fix: rules-first
   moderation, sampling/slow-mode, sharded chat rooms, and Redis-backed rate limits.
4. **Prediction burst before every over**: write spike into one collection. The unique index
   keeps it correct; batching writes via a queue keeps it fast.
5. **Leaderboard aggregation** per over becomes expensive; move to an incrementally updated
   Redis sorted set.

## 10. Trade-offs

| Choice | Gained | Gave up |
|---|---|---|
| One deployable (Express serves API, `/ws` and the built client) | One URL, no CORS, simple deploy | Can't scale the static client separately (a CDN would fix that) |
| Persist each ball before broadcasting it | A fan never sees a ball that replay can't return | A few ms of MongoDB write latency on the hot path |
| Score snapshot stored on every ball | Any ball renders the scoreboard; replay is exact | Larger ball documents |
| Native `ws` instead of Socket.IO | Exact contract (`/ws?matchId&since`), plain JSON, low overhead | Hand-written heartbeat, reconnect and Redis bridge |
| Simulator leader lease in MongoDB | Exactly one writer with no extra infrastructure | Crash failover waits up to one lease TTL (15 s) |
| AI off the hot path, deterministic fallbacks | Feed never waits on Gemini; works with no key or when rate-limited | Many commentary lines are templates on the free tier |
| Ask: aggregations first, LLM only rephrases | Answers can't contain invented numbers | Only the question types the intent router knows |
| In-process rate limits | No Redis needed for one instance | Limits are per instance when scaled out |
| Free hosting tier (Render) | $0 | Instance sleeps when idle; needs a keep-alive ping |

More detail and the reasoning behind each decision: [DECISIONS.md](DECISIONS.md).

