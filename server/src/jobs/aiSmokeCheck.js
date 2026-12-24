/**
 * Live check of every AI feature against the configured Gemini model and the stored demo match.
 * Usage: npm run ai:check   (needs GEMINI_API_KEY and a MongoDB with some simulated balls)
 */
import { env } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Ball } from '../models/Ball.js';
import { checkAiHealth } from '../services/ai/geminiClient.js';
import { generateCommentary } from '../services/ai/commentaryService.js';
import { moderateMessage } from '../services/ai/moderationService.js';
import { askMatch } from '../services/ai/askService.js';
import { serializeBall } from '../services/match/ballSerializer.js';
import { createInningsSummary } from '../services/ai/inningsSummaryService.js';
import { InningsSummary } from '../models/InningsSummary.js';

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (label, value) => console.log(`${label.padEnd(14)} ${value}`);

try {
  await connectDatabase(env.mongoUri);
  console.log(`\nModel: ${env.gemini.model}`);
  line('health', JSON.stringify(await checkAiHealth()));

  console.log('\n— Commentary (from ball data only) —');
  const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: -1 }).limit(40).lean();
  const picks = [balls.find((b) => b.isWicket), balls.find((b) => b.runs === 6), balls.find((b) => b.extras?.type), balls.find((b) => b.runs === 1)].filter(Boolean);
  for (const ball of picks) {
    const { text, source } = await generateCommentary(serializeBall(ball));
    line(`seq ${ball.seq} [${source}]`, text);
    await pause(5000);
  }

  console.log('\n— Moderation —');
  for (const text of ['What a shot, pure timing!', 'That captain is clueless, terrible field placements', 'you are a worthless piece of garbage, go away', 'Everyone from that city is subhuman', 'idiot umpire']) {
    const verdict = await moderateMessage(text);
    line(verdict.allowed ? 'ALLOWED' : 'BLOCKED', `${JSON.stringify(text)} → ${verdict.provider}${verdict.reason ? `: ${verdict.reason}` : ''}`);
    await pause(5000);
  }

  console.log('\n— Ask the Match —');
  for (const question of [
    'Who is the top scorer?',
    'Who has taken the most wickets?',
    'What is the current run rate?',
    'How many boundaries have been scored?',
    'What happened in the previous over?',
    'Which batter has the best strike rate?',
    'Who will win this match?',
    "What is Virat Kohli's strike rate?",
  ]) {
    const result = await askMatch({ matchId: 'demo', question });
    line(`[${result.source}/${result.intent}]`, `${question}\n               → ${result.answer}`);
    await pause(5000);
  }

  console.log('\n— Innings summary —');
  const lastInningsEnd = await Ball.findOne({ matchId: 'demo', endOfInnings: true }).sort({ seq: -1 }).lean();
  if (lastInningsEnd) {
    await InningsSummary.deleteOne({ matchId: 'demo', game: lastInningsEnd.game, innings: lastInningsEnd.innings });
    const summary = await createInningsSummary({ matchId: 'demo', game: lastInningsEnd.game, innings: lastInningsEnd.innings, battingTeam: lastInningsEnd.battingTeam, teamName: lastInningsEnd.battingTeam });
    line(`[${summary.source}]`, summary.headline);
    summary.highlights.forEach((h, i) => line(`  ${i + 1}.`, h));
  } else {
    console.log('No finished innings yet.');
  }
} finally {
  await disconnectDatabase();
}
