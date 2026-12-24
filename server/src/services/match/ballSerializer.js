/** Single place that defines the public shape of a ball, used by REST and WebSocket alike. */
export function serializeBall(doc) {
  return {
    seq: doc.seq,
    matchId: doc.matchId,
    game: doc.game,
    innings: doc.innings,
    over: doc.over,
    ballInOver: doc.ballInOver,
    legalBallNumber: doc.legalBallNumber,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    striker: doc.striker,
    nonStriker: doc.nonStriker,
    bowler: doc.bowler,
    runs: doc.runs,
    extras: { type: doc.extras?.type ?? null, runs: doc.extras?.runs ?? 0 },
    totalRuns: doc.totalRuns,
    isLegal: doc.isLegal,
    isBoundary: doc.isBoundary,
    isWicket: doc.isWicket,
    wicket: doc.isWicket ? { kind: doc.wicket.kind, playerOut: doc.wicket.playerOut, fielder: doc.wicket.fielder } : null,
    scoreAfter: doc.scoreAfter,
    batters: (doc.batters || []).map(({ name, runs, balls, fours, sixes, onStrike }) => ({ name, runs, balls, fours, sixes, onStrike })),
    bowlerFigures: doc.bowlerFigures,
    endOfOver: doc.endOfOver,
    endOfInnings: doc.endOfInnings,
    commentary: doc.commentary?.text ? { text: doc.commentary.text, source: doc.commentary.source } : null,
    createdAt: doc.createdAt,
  };
}

/** WebSocket / REST envelope for a ball: `type: "ball"` with an integer `seq`. */
export function toBallMessage(doc) {
  const ball = serializeBall(doc);
  return { type: 'ball', seq: ball.seq, matchId: ball.matchId, ball, score: ball.scoreAfter };
}
