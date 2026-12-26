// How a phone finds this PC and proves it may sync: one secret token, and the addresses the phone can use.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeWhole } from './log.mjs';
import { qrSvg } from './qr.mjs';

const LAN = /^(10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/;
const TAILNET = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2}$/;
export const isPrivate = host => LAN.test(host) || TAILNET.test(host) || /^([a-z0-9-]+\.)+ts\.net$/.test(host);

/** data/access.json. The token is never printed; only the PC page can ask for it. */
export async function openAccess(dir) {
  const file = path.join(dir, 'access.json'), hash = t => crypto.createHash('sha256').update(String(t)).digest();
  let token = '';
  const reset = async () => { const fresh = crypto.randomBytes(32).toString('base64url'); await writeWhole(file, JSON.stringify({ token: fresh })); token = fresh; };
  try { token = JSON.parse(fs.readFileSync(file, 'utf8')).token; } catch (e) { if (e.code && e.code !== 'ENOENT') throw e; }
  if (!/^[\w-]{43}$/.test(token)) await reset();
  return { reset, get token() { return token; }, accepts: t => crypto.timingSafeEqual(hash(t), hash(token)) };
}

const run = (cmd, args) => new Promise(done => execFile(cmd, args, { windowsHide: true, timeout: 4000 }, (e, out) => done(e ? '' : out)));

/** The addresses at which `tailscale serve` hands requests to our port. */
export function serveUrls(status, port) {
  const urls = [];
  for (const s of [status, ...Object.values(status.Foreground || {})]) for (const [at, site] of Object.entries(s?.Web || {})) {
    const to = site.Handlers?.['/']?.Proxy || '', p = at.split(':').pop();
    if (!new RegExp(`^(http://)?((127\\.0\\.0\\.1|localhost):)?${port}/?$`).test(to)) continue;
    urls.push(s.TCP?.[p]?.HTTPS ? `https://${at.replace(/:443$/, '')}` : `http://${at.replace(/:80$/, '')}`);
  }
  return urls.sort((a, b) => b.startsWith('https') - a.startsWith('https'));
}
async function tailscaleServe(port) {
  const args = ['serve', 'status', '--json'];
  const out = await run('tailscale', args) || (process.platform === 'win32' ? await run(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'), args) : '');
  try { return serveUrls(JSON.parse(out), port); } catch { return []; }
}

/** Everything the "Your PC" screen needs, best address first. */
export async function pairing({ host, port, publicUrl, token }) {
  const links = publicUrl ? [{ how: 'set', url: publicUrl }] : [];
  for (const url of await tailscaleServe(port)) links.push({ how: 'tailscale-serve', url });
  const open = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list.filter(a => a.family === 'IPv4' && !a.internal && (['0.0.0.0', '::'].includes(host) || host === a.address))
    .map(a => ({ url: `http://${a.address}:${port}`, ip: a.address, virtual: /vethernet|wsl|docker|virtualbox|vmware|^br-/i.test(name) }))).sort((a, b) => a.virtual - b.virtual);
  for (const a of open) if (TAILNET.test(a.ip)) links.push({ how: 'tailscale', url: a.url });
  for (const a of open) if (LAN.test(a.ip)) links.push({ how: 'lan', url: a.url });
  const best = links[0], code = best ? Buffer.from(JSON.stringify({ u: best.url, k: token })).toString('base64url') : null, link = best ? `${best.url}/link#${code}` : null;
  return { links, code, link, qr: link && qrSvg(link), help: {
    command: `tailscale serve --bg --https=6443 http://127.0.0.1:${port}`,
    text: 'Your phone cannot reach this PC yet. Install Tailscale on both, sign in with the same account, then run this command once on the PC.' } };
}
