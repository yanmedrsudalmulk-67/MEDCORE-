import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { exec, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, '..');
const dataDir = path.join(appRoot, 'data');
const pidFile = path.join(dataDir, 'server.pid');
const outLog = path.join(dataDir, 'server.log');
const errLog = path.join(dataDir, 'server.err.log');
const TARGET_PORT = 4004;
const isHeadless =
  process.argv.includes('--headless') || process.argv.includes('--no-open');

function fetchJson(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 1500 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(null);
        return;
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function isMedikaRunning(port) {
  for (const host of ['127.0.0.1', 'localhost']) {
    const data = await fetchJson(`http://${host}:${port}/api/store`);
    if (data && data.ok === true && data.state && Array.isArray(data.state.records)) {
      return true;
    }
  }
  return false;
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port);
  });
}

function openBrowser(port) {
  const url = `http://localhost:${Number(port)}`;
  exec(`start "" "${url}"`, { windowsHide: true });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  fs.mkdirSync(dataDir, { recursive: true });

  // 1. Jika server MEDIKA RM sudah aktif di port 4004, langsung buka di browser (kecuali --headless)
  if (await isMedikaRunning(TARGET_PORT)) {
    if (!isHeadless) {
      openBrowser(TARGET_PORT);
      await sleep(300);
    }
    return;
  }

  // 2. Pastikan port 4004 kosong agar tidak bentrok dengan aplikasi localhost lain
  if (!(await isPortAvailable(TARGET_PORT))) {
    console.error(`Port ${TARGET_PORT} sedang dipakai aplikasi lain.`);
    process.exit(1);
  }
  const targetPort = TARGET_PORT;

  // 3. Pastikan node_modules dan hasil build tersedia
  const nextCli = path.join(appRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(nextCli)) {
    const res = spawnSync('npm.cmd', ['install'], {
      cwd: appRoot,
      stdio: 'inherit',
      shell: true,
    });
    if (res.status !== 0) process.exit(res.status ?? 1);
  }

  const buildId = path.join(appRoot, '.next', 'BUILD_ID');
  if (!fs.existsSync(buildId)) {
    const res = spawnSync('npm.cmd', ['run', 'build'], {
      cwd: appRoot,
      stdio: 'inherit',
      shell: true,
    });
    if (res.status !== 0) process.exit(res.status ?? 1);
  }

  // 4. Jalankan server Next.js secara terpisah di latar belakang
  const outFd = fs.openSync(outLog, 'a');
  const errFd = fs.openSync(errLog, 'a');

  const child = spawn(
    process.execPath,
    [nextCli, 'start', '-p', String(targetPort), '-H', '0.0.0.0'],
    {
      cwd: appRoot,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', outFd, errFd],
    }
  );

  fs.writeFileSync(pidFile, `${child.pid}:${targetPort}\n`, 'utf8');
  child.unref();
  fs.closeSync(outFd);
  fs.closeSync(errFd);

  // 5. Tunggu hingga localhost merespons lalu buka browser (kecuali --headless)
  for (let i = 0; i < 100; i += 1) {
    if (await isMedikaRunning(targetPort)) {
      if (!isHeadless) {
        openBrowser(targetPort);
        await sleep(300);
      }
      return;
    }
    await sleep(300);
  }

  console.error(`Server gagal merespons di http://localhost:${targetPort}. Cek ${errLog}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
