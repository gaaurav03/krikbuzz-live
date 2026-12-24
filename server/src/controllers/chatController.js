import * as chatService from '../services/chat/chatService.js';

export async function postMessage(req, res) {
  const message = await chatService.postMessage({ matchId: req.validated.params.id, user: req.user, text: req.validated.body.text });
  res.status(201).json({ message });
}

export async function listMessages(req, res) {
  res.json({ messages: await chatService.listMessages(req.validated.params.id, req.validated.query.limit) });
}
