import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');
const pidFile = path.join(appRoot, 'data', 'server.pid');

if (fs.existsSync(pidFile)) {
  const raw = fs.readFileSync(pidFile, 'utf8').trim();
  const pid = Number(raw.split(':')[0]);
  if (Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already stopped
    }
  }
  fs.unlinkSync(pidFile);
}
