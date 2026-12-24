import * as authService from '../services/auth/authService.js';

export async function signup(req, res) {
  res.status(201).json(await authService.signup(req.validated.body));
}

export async function login(req, res) {
  res.json(await authService.login(req.validated.body));
}

export async function me(req, res) {
  res.json({ user: req.user });
}
