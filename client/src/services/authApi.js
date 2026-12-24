import { api, request } from './apiClient.js';

export const authApi = {
  signup: (body) => request(api.post('/auth/signup', body)),
  login: (body) => request(api.post('/auth/login', body)),
  me: () => request(api.get('/auth/me')),
};
