import { askMatch } from '../services/ai/askService.js';

export async function ask(req, res) {
  res.json(await askMatch({ matchId: req.validated.params.id, question: req.validated.body.question }));
}
