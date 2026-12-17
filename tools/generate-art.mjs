// Generates key art for every game via the Signor image API.
// Usage: SIGNOR_API_KEY=sk-... NODE_USE_ENV_PROXY=1 node tools/generate-art.mjs [--kind art|units|foes|gear] [--force] [--only id1,id2] [--model name]
// Then: python3 tools/process-art.py  (compresses + slices sprite sheets)
// The key is read from the environment only; never commit it.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const BASE = process.env.SIGNOR_API_BASE || 'https://api.code.signor.ai/api-2/v1';
const KEY = process.env.SIGNOR_API_KEY;
if (!KEY) { console.error('Set SIGNOR_API_KEY'); process.exit(1); }
const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const kind = args.includes('--kind') ? args[args.indexOf('--kind') + 1] : 'art';
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'gemini-nano-banana-2.1';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, 'assets/art/raw', kind);
fs.mkdirSync(outDir, { recursive: true });

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'js/games.js'), 'utf8'), ctx);
const GEAR = ctx.window.GAME_GEAR;
const games = ctx.window.GAMES.filter((g) => !only || only.includes(g.id));

const SHEET = 'Game sprite sheet on a plain pure white background. Painterly fantasy MMORPG character art, ' +
  'each character shown full body, facing right, standing in a 3/4 battle pose. Characters must be well separated with ' +
  'plenty of white space between them, nothing touching or overlapping, no ground, no shadows, no frames, no text, no labels.';

function prompt(g) {
  const names = g.gens.map((s) => s.slice(s.indexOf(' ') + 1));
  if (kind === 'units') return `${SHEET} Exactly 6 characters in a grid of 3 columns and 2 rows, one centered in each cell. ` +
    `Setting: ${g.genre} world "${g.name}". Top row left to right: ${names.slice(0, 3).join(', ')}. ` +
    `Bottom row left to right: ${names.slice(3).join(', ')}. Later characters look more powerful and epic.`;
  if (kind === 'gear') {
    const G = GEAR[g.id];
    return `Game asset sheet on a plain pure white background, painterly fantasy MMORPG art, no text, no labels, no frames, no shadows. ` +
      `Exactly 4 separate objects in a single row of 4 columns, one centered in each column, well separated with lots of white space. ` +
      `Setting: ${g.genre} world "${g.name}". Column 1: the player hero, a heroic ${G[0]}, full body, facing right, holding a ${G[1]}. ` +
      `Column 2: a single ornate ${G[1]} weapon shown diagonally as an item icon. Column 3: a ${G[3]} shown as an item icon. ` +
      `Column 4: a ${G[5]} shown as an item icon. Glowing magical details, high quality item art.`;
  }
  if (kind === 'foes') return `${SHEET.replace('facing right', 'facing left')} Exactly 3 enemies in a single row of 3 columns, one centered in each column. ` +
    `Setting: ${g.genre} world "${g.name}". Left: a weak common enemy typical of this setting. Middle: a stronger elite enemy. ` +
    `Right: the boss "${g.boss}", menacing and large.`;
  return `Wide 16:9 key art for an online fantasy MMORPG idle game called "${g.name}" (${g.genre}). ` +
    `Scene: ${g.lore} Show ${names.slice(2).join(', ')}. ${g.cur} treasure in the foreground. ` +
    `Painterly digital illustration, vibrant, cinematic lighting, rich detail, game cover art style. ` +
    `Absolutely no text, letters, logos or UI.`;
}

async function extract(content) {
  let m = /data:image\/\w+;base64,([A-Za-z0-9+/=]+)/.exec(content);
  if (m) return Buffer.from(m[1], 'base64');
  m = /(https?:\/\/[^\s)"\]]+)/.exec(content);
  if (m) { const r = await fetch(m[1]); return Buffer.from(await r.arrayBuffer()); }
  if (/^[A-Za-z0-9+/=\s]{200,}$/.test(content)) return Buffer.from(content.replace(/\s/g, ''), 'base64');
  throw new Error('No image in reply: ' + String(content).slice(0, 120));
}

async function gen(g) {
  const file = path.join(outDir, g.id + '.img');
  if (!force && fs.existsSync(file)) return console.log('skip', g.id);
  for (let n = 0; n < 5; n++) {
    try {
      const r = await fetch(BASE + '/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(300000),
        headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt(g) }] })
      });
      if (r.status === 429 || r.status >= 500) throw new Error('busy ' + r.status);
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
      const j = await r.json();
      fs.writeFileSync(file, await extract(j.choices[0].message.content));
      return console.log('ok', g.id, r.headers.get('x-signor-cost-usd') || '');
    } catch (e) {
      if (n === 4) return console.error('FAIL', g.id, e.message);
      await new Promise((res) => setTimeout(res, 3000 * 2 ** n));
    }
  }
}

const queue = [...games];
await Promise.all(Array.from({ length: 5 }, async () => { while (queue.length) await gen(queue.shift()); }));
