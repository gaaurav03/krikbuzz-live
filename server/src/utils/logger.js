const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[process.env.LOG_LEVEL] ?? (process.env.NODE_ENV === 'test' ? LEVELS.error : LEVELS.info);

function write(level, message, meta) {
  if (LEVELS[level] < threshold) return;
  const line = { time: new Date().toISOString(), level, message, ...(meta || {}) };
  const output = JSON.stringify(line);
  if (level === 'error' || level === 'warn') console.error(output);
  else console.log(output);
}

export const logger = {
  debug: (message, meta) => write('debug', message, meta),
  info: (message, meta) => write('info', message, meta),
  warn: (message, meta) => write('warn', message, meta),
  error: (message, meta) => write('error', message, meta),
};
