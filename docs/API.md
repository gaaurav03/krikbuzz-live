# Krikbuzz Live — API

Base URL: `http://localhost:4000` in development (the Vite dev server on `:5173` proxies
`/api` and `/ws`). All bodies are JSON. Authenticated endpoints need
`Authorization: Bearer <token>`.

Errors always look like:

```json
{ "error": { "code": "PREDICTION_LOCKED", "message": "Predictions for over 7 are locked." } }
```

| Status | When |
|---|---|
| 400 | Validation failed (`VALIDATION_ERROR`, with `details`) |
| 401 | Missing / invalid / expired token |
| 403 | Authenticated but wrong role |
| 404 | Unknown match / route |
| 409 | Duplicate email, duplicate prediction, locked prediction |
| 422 | Chat message blocked by moderation (`MESSAGE_BLOCKED`) |
| 429 | Rate limit exceeded (`retryAfterMs` included) |
| 503 | Moderation unavailable (only with `MODERATION_ON_AI_FAILURE=reject`) |

---

## Health

### `GET /api/health`
```json
{ "status": "ok" }
```

## Auth

### `POST /api/auth/signup`
Body: `{ "email": "fan@example.com", "password": "secret123", "name": "Asha" }`
(password ≥ 8 chars). Any `role` field is ignored — signups are always `fan`.

`201`
```json
{ "token": "<jwt>", "user": { "id": "…", "email": "fan@example.com", "name": "Asha", "role": "fan" } }
```

### `POST /api/auth/login`
Body: `{ "email": "fan@example.com", "password": "secret123" }` → `200`, same shape as signup.

### `GET /api/auth/me` (auth)
`{ "user": { … } }`

## Matches

### `GET /api/matches`
```json
{ "matches": [ { "id": "demo", "title": "…", "status": "live", "teams": [...], "score": {...}, "latestSeq": 412 } ] }
```

### `GET /api/matches/:id`
Full live snapshot used by the match centre: teams, current game/innings, `latestBall`
(includes `scoreAfter`, batters, bowler), recent overs, target, `latestSeq`.

### `GET /api/matches/:id/balls?since=<seq>&limit=<n>`
Every ball with `seq > since`, ascending. `since` defaults to `0`. `limit` is optional
(default: no limit for contract compatibility, max 5000 when provided).
```json
{ "balls": [ { "type": "ball", "seq": 13, "matchId": "demo", "ball": { … }, "score": { … } } ] }
```

Ball object (`ball`):
```json
{
  "seq": 13, "game": 1, "innings": 1, "over": 2, "ballInOver": 1, "legalBallNumber": 13,
  "battingTeam": "BLR", "bowlingTeam": "DEL",
  "striker": "Arjun Rao", "nonStriker": "Kabir Sethi", "bowler": "Imran Qadir",
  "runs": 4, "extras": { "type": null, "runs": 0 }, "totalRuns": 4,
  "isLegal": true, "isBoundary": true, "isWicket": false, "wicket": null,
  "scoreAfter": { "runs": 21, "wickets": 0, "legalBalls": 13, "overs": "2.1", "runRate": 9.69, "target": null },
  "batters": [ { "name": "Arjun Rao", "runs": 12, "balls": 7, "fours": 2, "sixes": 0, "onStrike": false } ],
  "bowlerFigures": { "name": "Imran Qadir", "overs": "0.1", "runs": 4, "wickets": 0 },
  "commentary": { "text": "…", "source": "gemini" },
  "createdAt": "2026-12-25T10:00:00.000Z"
}
```

`over` is **0-based**: `over: 2` is the third over, and `scoreAfter.overs = "2.1"` means two
completed overs and one legal ball. Wides and no-balls have `isLegal: false` and do not
advance `legalBallNumber`.

### `GET /api/matches/:id/summaries`
Innings summaries (G2): `{ "summaries": [ { "game": 1, "innings": 1, "highlights": ["…","…","…"] } ] }`

### `POST /api/matches/:id/simulate` (auth, **admin**)
Controls the simulator. Body (all optional):
```json
{ "action": "step", "count": 1 }
```
`action` ∈ `step` (default; bowl `count` balls now, max 36), `pause`, `resume`.
`200 { "status": { "running": true, "paused": false, ... }, "balls": [ … ] }`. Fans get `403`.

## Predictions

### `POST /api/matches/:id/predictions` (auth)
Body: `{ "innings": 1, "over": 7, "bucket": "6-10" }` — bucket ∈ `0-5`, `6-10`, `11+`.
`201 { "prediction": { "id": "…", "game": 1, "innings": 1, "over": 7, "bucket": "6-10", "status": "pending" } }`

* `409 PREDICTION_LOCKED` — that over has started (or the innings is over).
* `409 PREDICTION_EXISTS` — you already predicted that over.

### `GET /api/matches/:id/predictions/me` (auth)
Your predictions for the current game, newest first, with `status`
(`pending` / `exact` / `close` / `miss` / `void`), `points`, `actualRuns`.

### `GET /api/matches/:id/predictions/window`
Which over is open for predictions right now:
`{ "game": 1, "innings": 1, "currentOver": 6, "nextOver": 7, "open": true }`

### `GET /api/matches/:id/leaderboard`
```json
{ "leaderboard": [ { "rank": 1, "userId": "…", "name": "Asha", "points": 23, "correct": 2, "close": 1, "predictions": 4 } ] }
```

## Chat

### `GET /api/matches/:id/chat?limit=50`
`{ "messages": [ { "id": "…", "userName": "Asha", "text": "What a shot!", "createdAt": "…" } ] }` (oldest → newest)

### `POST /api/matches/:id/chat` (auth)
Body: `{ "text": "What a shot!" }` (1–280 chars).
`201 { "message": { … } }`, `422 MESSAGE_BLOCKED`, `429 RATE_LIMITED` (5 per 10 s per user; checked before
moderation, so blocked attempts also count), `503 MODERATION_UNAVAILABLE` only with `MODERATION_ON_AI_FAILURE=reject`.

## Ask the match

### `POST /api/matches/:id/ask`
Body: `{ "question": "Who is the top scorer?" }` (auth optional, rate-limited per user/IP).
```json
{
  "answer": "Arjun Rao is the top scorer with 54 runs off 31 balls.",
  "intent": "top_scorer",
  "grounded": true,
  "source": "gemini",
  "facts": { … }
}
```
If the stored data can't answer the question: `answer` says so, `grounded: false`,
`intent: "unsupported"`.

---

## WebSocket — `/ws?matchId=<id>&since=<seq>`

Server → client messages (JSON, one per frame):

| type | payload |
|---|---|
| `welcome` | `{ matchId, since, latestSeq }` — sent first |
| `ball` | `{ type, seq, matchId, ball, score }` — replayed balls first (ascending), then live |
| `replay_complete` | `{ lastSeq }` — replay finished, stream is now live |
| `commentary` | `{ seq, text, source }` — AI line for an already-sent ball |
| `over_complete` | `{ game, innings, over, runs, bucket }` |
| `leaderboard` | `{ leaderboard }` — after each over is scored |
| `chat` | `{ message }` |
| `innings_end` | `{ game, innings, battingTeam, score, result }` — `result` is set when a game ends |
| `innings_summary` | `{ summary }` — 3 highlights + headline (G2) |
| `error` | `{ code, message }` — e.g. `MATCH_NOT_FOUND`, then close code `4404` |

Client → server: `{ "type": "ping" }` → `{ "type": "pong" }`. The server also sends
protocol-level pings every 30 s and terminates dead sockets.
