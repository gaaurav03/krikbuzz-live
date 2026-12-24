import { controlSimulator } from '../services/simulator/simulatorService.js';

export async function simulate(req, res) {
  res.json(await controlSimulator(req.validated.params.id, req.validated.body));
}
