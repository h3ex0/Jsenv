/* Headless Chrome driver for the games site: open a game, play it, shoot frames.
   Uses the DevTools protocol over node's built-in WebSocket, so there is nothing to install. */
import { spawn } from 'child_process';
import fs from 'fs';

const PORT = +(process.env.CDP_PORT || 9333); // CDP_PORT lets two probes run side by side
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch() {
  const proc = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=/tmp/chrome-shots-' + Date.now(),
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let ws = null;
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = page.webSocketDebuggerUrl; break; }
    } catch (e) { /* not up yet */ }
  }
  if (!ws) throw new Error('chrome did not come up');
  const sock = new WebSocket(ws);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  let id = 0; const waiting = new Map(); const events = [];
  sock.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const myId = ++id;
    waiting.set(myId, (msg) => (msg.error ? rej(new Error(method + ': ' + JSON.stringify(msg.error))) : res(msg.result)));
    sock.send(JSON.stringify({ id: myId, method, params }));
  });
  return { proc, send, events, close: () => { try { sock.close(); } catch (e) {} proc.kill('SIGKILL'); } };
}

export async function shot(c, file, w, h) {
  await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 500 });
  await sleep(400);
  const { data } = await c.send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: w, height: h, scale: 1 }
  });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  return file;
}

export async function evalJs(c, expr) {
  const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails));
  return r.result.value;
}
