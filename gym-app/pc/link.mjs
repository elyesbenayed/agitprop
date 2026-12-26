// "Link this phone": where the QR code leads. The code stays after the # of the address, so it is never sent to any server.
import crypto from 'node:crypto';

const script = `
const code = location.hash.slice(1), $ = id => document.getElementById(id);
if (/^[A-Za-z0-9_-]{20,}$/.test(code)) {
  $('open').href = 'intent://link#Intent;scheme=gymorhome;package=com.gymorhome.app;S.code=' + code + ';end';
  $('code').value = code; $('ready').hidden = false; $('none').hidden = true;
}
$('copy').onclick = async () => {
  $('code').select(); let ok = true;
  try { await navigator.clipboard.writeText(code); } catch (e) { ok = document.execCommand('copy'); }
  $('copy').textContent = ok ? 'Copied' : 'Select it and copy it by hand';
};
onhashchange = () => location.reload();`;
export const linkScriptHash = `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`;

export const linkPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Link this phone</title>
<link rel="stylesheet" href="/style.css">
<style>
main { padding: 36px 16px; } h1 { font-size: 30px; } h2 { margin-top: 36px; }
textarea { width: 100%; height: 124px; margin-top: 12px; border: 1.5px solid var(--line); border-radius: 12px; background: var(--surface); color: inherit; padding: 12px 14px; font: 14px/1.4 monospace; word-break: break-all; resize: none; }
a.main { text-decoration: none; }
</style>
</head>
<body>
<main>
<h1>Link this phone</h1>
<div id="none"><p class="lead">There is no code in this address. On your PC, open Gym or Home, go to Settings, and scan the code shown there with your phone.</p></div>
<div id="ready" hidden>
<p class="lead">Your phone and your PC will then keep the same training log.</p>
<a class="main wide" id="open">Open Gym or Home</a>
<h2>If nothing opens</h2>
<p class="meta">Copy this code. In the app, go to Settings, tap Link to your PC, and paste it. Keep it to yourself: it gives access to your log.</p>
<textarea id="code" readonly aria-label="Code"></textarea>
<button class="soft wide" id="copy">Copy the code</button>
</div>
</main>
<script>${script}</script>
</body>
</html>
`;
