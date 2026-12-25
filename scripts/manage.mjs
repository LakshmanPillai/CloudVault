import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const action = process.argv[2];
const windows = process.platform === 'win32';
function run(command, args = [], cwd = '.') {
  const batch = command.endsWith('.cmd');
  const result = spawnSync(batch ? 'cmd.exe' : command, batch ? ['/d', '/c', command, ...args] : args, {
    cwd,
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) {
    console.error(
      'Failed to run ' + command + '. Check the output above and verify Docker Desktop is running.',
    );
    process.exit(result.status || 1);
  }
}
const compose = (...args) => run('docker', ['compose', ...args]);
if (!['setup', 'start', 'stop'].includes(action)) throw Error('Expected setup, start or stop');
if (action === 'stop') {
  if (existsSync('.env')) compose('stop');
  process.exit(0);
}
const setup = action === 'setup' || !existsSync('.env');
if (setup) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Use Node 22.13+ or Node 24+');
  run('java', ['-version']);
  run('javac', ['-version']);
  run(windows ? 'npm.cmd' : 'npm', ['-v']);
  run('git', ['--version']);
  compose('version');
}
run('docker', ['info', '--format', 'Docker engine {{.ServerVersion}}']);
await import('./env.mjs');
process.loadEnvFile('.env');
if (process.env.LOCAL_SETUP !== 'true') throw Error('These scripts only manage the local Compose stack');
if (setup) {
  run(windows ? 'npm.cmd' : 'npm', ['ci', '--registry=https://registry.npmjs.org/'], 'frontend');
  run(
    windows ? 'mvnw.cmd' : 'sh',
    [...(windows ? [] : ['mvnw']), '-B', '-ntp', '-DskipTests', 'package'],
    'backend',
  );
  compose('build', 'minio');
  compose('up', '-d', '--wait', 'db', 'minio');
  compose('build', 'backend', 'frontend');
}
compose('up', '-d', '--wait', '--wait-timeout', '240');
console.log('CloudVault is running');
console.log('Frontend   ' + process.env.FRONTEND_ORIGIN);
console.log('Backend    ' + process.env.BACKEND_URL + '/api/health');
console.log('Swagger    ' + process.env.BACKEND_URL + '/swagger-ui/index.html');
