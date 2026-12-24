// Runs before every test file, before application modules are imported.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-for-vitest-only';
process.env.GEMINI_API_KEY = '';
process.env.SIMULATOR_ENABLED = 'false';
process.env.CLIENT_ORIGIN = '';
process.env.ADMIN_EMAIL = '';
process.env.ADMIN_PASSWORD = '';
