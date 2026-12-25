import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
if (!existsSync('.env')) {
  let env = readFileSync('.env.example', 'utf8');
  for (const key of ['DB_PASSWORD', 'STORAGE_ACCESS_KEY', 'STORAGE_SECRET_KEY', 'JWT_SECRET']) {
    env = env.replace(
      key + '=',
      key + '=' + randomBytes(key === 'STORAGE_ACCESS_KEY' ? 9 : 32).toString('hex'),
    );
  }
  const reserved = [];
  for (const start of [55432, 9100, 8086, 5176]) {
    let port = start;
    while (reserved.includes(port) || !(await available(port))) port++;
    reserved.push(port);
    env = env.replaceAll(String(start), String(port));
  }
  writeFileSync('.env', env, { mode: 0o600, flag: 'wx' });
  console.log('Created private local .env');
}
function available(port) {
  return new Promise((resolve) => {
    const listener = createServer().once('error', () => resolve(false));
    listener.listen(port, '127.0.0.1', () => listener.close(() => resolve(true)));
  });
}
