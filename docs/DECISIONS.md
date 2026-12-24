# Design decisions

Short ADR-style log of the choices that matter for correctness, realtime behaviour and AI safety.

### D1. Sequence numbers come from the simulator leader, guarded by a unique index
The simulator holds the only writer lease for a match (`locks` collection, 15 s TTL, renewed
every 5 s), so it can assign `seq = lastSeq + 1` from memory. The `{matchId, seq}` unique
index makes retries idempotent and makes a second accidental writer fail loudly instead of
creating duplicates. A counter document with `$inc` was rejected: a failed insert after a
successful increment leaves a permanent gap.

### D2. Persist first, broadcast second
A ball is broadcast only after MongoDB acknowledges the insert. This is what makes the
replay-and-buffer algorithm gap-free (see ARCHITECTURE §4) and guarantees a reconnecting
fan can always fetch any ball they have seen live.

### D3. Score snapshot stored on every ball
Each ball carries `scoreAfter`, batter and bowler figures. It costs ~300 bytes per ball, but
the scoreboard is then correct "to the ball" for every replayed message, the client never
recomputes cricket rules, and the snapshot endpoint is one indexed read.
The pure `scoring.js` module is the single implementation of cricket rules and is unit
tested (legal balls, wides, no-balls, byes, wickets, strike rotation, overs notation).

### D4. 0-based `over` in the API
`ball.over` = completed overs when the ball was bowled, matching `"5.3"` notation (over
index 5, third legal ball). Predictions use the same index. The UI shows `over + 1`
("Over 6").

### D5. The demo match loops as numbered games
`demo` is always live. After the second innings ends, `game` increments and a new game
starts. Predictions are scoped by `game` (assigned by the server, not the client), so
over 3 of game 1 and over 3 of game 2 never collide.

### D6. Native `ws`, not Socket.IO
The contract requires a plain WebSocket at `/ws` with plain JSON frames; Socket.IO adds its
own protocol framing that standard WebSocket test clients can't speak. Multi-instance
fan-out is done with a small Redis pub/sub bridge (optional, `REDIS_URL`).

### D7. AI is never on the hot path
Commentary is produced by a background queue after the ball is already broadcast; the
client renders the ball immediately and fills in the line when the `commentary` message
arrives. Stale jobs (> 8 s) and failures use a deterministic template, so every ball still
gets exactly one line.

### D8. Gemini request budget with priorities and 429 back-off
The free tier allows 15 requests/minute per model per project — far below one call per ball every
2.5 s. A token bucket (`GEMINI_RPM`, default 12) is shared by all AI features and keeps half in
reserve for user-facing calls (moderation, Ask the Match). Commentary has a second, smaller
allowance (`GEMINI_COMMENTARY_RPM`, default 4) spent on wickets, boundaries and extras first. On
a 429 the client pauses every AI call for the `retryDelay` Gemini returns instead of retrying into
an exhausted quota. Gemini 3 models reject `thinkingBudget`, so the client sends
`thinkingLevel: "minimal"` for them (and `thinkingBudget: 0` for 2.5 models) to keep latency low.

### D9. Ask the Match: retrieval first, then language, then a faithful-rephrase guard
The LLM never sees the raw ball log and never computes anything. MongoDB aggregations compute
facts and a deterministic draft answer; Gemini only rephrases the draft. The rephrasing is kept
only if its numbers all come from the draft, the draft's headline number and lead player survive,
and no other player is named; otherwise the draft is returned. Unknown intents are refused.
The first version only checked numbers against *all* facts, which let a real Gemini response
pair a player with a number from another field — the stricter rule was added after that test.

### D10. Moderation failure is explicit
Deterministic rules always run first (cheap, catches obvious abuse, works offline). When the
Gemini layer fails, the outcome is decided by `MODERATION_ON_AI_FAILURE` and recorded on the
message (`moderation.provider`, `moderation.aiStatus`). Default `rules` keeps chat usable
during an AI outage; `reject` fails closed with `503`.

### D11. Rate limiting is in-process
A sliding-window limiter keyed by user id is enough for one instance and keeps the stack
small. For multi-instance deployments the same interface would move to Redis `INCR`+`EXPIRE`.

### D12. Admin accounts are never created through the public API
`/signup` strips any `role`. Admins are created/updated at boot from `ADMIN_EMAIL` /
`ADMIN_PASSWORD`, or with `npm run seed:admin`.

### D13. One deployable unit
In production Express serves the built React app (`client/dist`), so the API, WebSocket and
UI share one origin and one live link. In development Vite proxies `/api` and `/ws`.

### D14. Current major versions instead of known-vulnerable ones
The first install pulled packages with published advisories (MongoDB driver SRV redirect, Vite/Vitest
path traversal, Zod memory exhaustion, React Router open redirect). The project was moved to
Mongoose 9, Zod 4, Vite 8, Vitest 5 and React Router 7 before any feature code depended on the old
APIs; `npm audit` reports 0 vulnerabilities.

### D15. Rate limit before moderation, and count every attempt
The 5-per-10-seconds window is checked first and counts every attempt, including ones that
moderation then blocks. That makes spam cheap to reject (no LLM call) and stops a user from probing
the moderator in a tight loop.

### D16. Deterministic fallbacks are first-class
Every AI feature has a deterministic path that produces correct output on its own (templates,
rules, fact-derived answers). The LLM improves the wording but is never needed for correctness,
so quota exhaustion, timeouts or a missing key reduce polish, never function.
