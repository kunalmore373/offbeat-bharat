import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const winVenvPython = path.join(root, '.venv', 'Scripts', 'python.exe');
const unixVenvPython = path.join(root, '.venv', 'bin', 'python');

const pythonBin = fs.existsSync(winVenvPython)
  ? winVenvPython
  : fs.existsSync(unixVenvPython)
    ? unixVenvPython
    : 'python';

const apiPort = process.env.API_PORT || '8000';
const webPort = process.env.PORT || '3000';

console.log(`[Offbeat Bharat] Starting Python FastAPI + FAISS backend (${pythonBin}) on http://127.0.0.1:${apiPort}`);
console.log(`[Offbeat Bharat] Starting React + Vite frontend on http://localhost:${webPort}`);

const apiProc = spawn(
  pythonBin,
  ['-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', apiPort, '--reload'],
  { stdio: 'inherit', cwd: root, env: { ...process.env } },
);

const npmCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const webProc = spawn(npmCmd, ['vite', '--port', webPort, '--host', '0.0.0.0'], {
  stdio: 'inherit',
  cwd: root,
  shell: process.platform === 'win32',
  env: { ...process.env, API_PROXY_TARGET: `http://127.0.0.1:${apiPort}` },
});

function shutdown() {
  apiProc.kill();
  webProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

apiProc.on('exit', (code) => {
  if (code && code !== 0) {
    console.error(`[Offbeat Bharat] FastAPI exited with code ${code}`);
  }
});
