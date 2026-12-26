// A small QR encoder: bytes only, error correction level M, versions 1 to 15 (up to 412 bytes).

// for each version: codewords in total, error correction codewords per block, blocks
const SIZES = [[26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5],
  [346, 26, 5], [404, 30, 5], [466, 22, 8], [532, 22, 9], [581, 24, 9], [655, 24, 10]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2,
  (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

// arithmetic in GF(256)
const EXP = [], LOG = [];
for (let i = 0, v = 1; i < 255; i++) { EXP[i] = v; LOG[v] = i; v <<= 1; if (v > 255) v ^= 0x11d; }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** The remainder of data divided by the generator polynomial of degree n: Reed-Solomon. */
function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((g, j) => g ^ times(gen[j - 1] || 0, EXP[i]));
  const rest = Array(n).fill(0);
  for (const byte of data) { const f = byte ^ rest.shift(); rest.push(0); for (let j = 0; j < n; j++) rest[j] ^= times(gen[j + 1], f); }
  return rest;
}

function codewords(bytes, version) {
  const [total, ecc, blocks] = SIZES[version - 1], room = total - ecc * blocks;
  const bits = [], put = (v, n) => { while (n--) bits.push(v >> n & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);
  // cut into blocks, the shorter ones first, then take one codeword from each in turn
  const short = Math.floor(room / blocks), cut = []; let at = 0;
  for (let i = 0; i < blocks; i++) cut.push(data.slice(at, at += short + (i >= blocks - room % blocks)));
  const deal = list => list[list.length - 1].flatMap((_, i) => list.map(b => b[i])).filter(v => v !== undefined);
  return [...deal(cut), ...deal(cut.map(b => correction(b, ecc)))];
}

/** Value followed by its check bits (BCH), as used for the format and version numbers. */
function checked(value, n, poly) { const top = 31 - Math.clz32(poly); let r = value << top; for (let i = n - 1; i >= 0; i--) if (r >> i + top & 1) r ^= poly << i; return value << top | r; }

function penalty(m) {
  const n = m.length; let score = 0, dark = 0;
  for (const get of [(a, b) => m[a][b], (a, b) => m[b][a]]) for (let a = 0; a < n; a++) {
    let run = 0, line = '';
    for (let b = 0; b < n; b++) { const v = get(a, b); line += v; run = b && v === get(a, b - 1) ? run + 1 : 1; if (run === 5) score += 3; else if (run > 5) score++; }
    for (const mark of ['10111010000', '00001011101']) for (let i = line.indexOf(mark); i >= 0; i = line.indexOf(mark, i + 1)) score += 40;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { dark += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3; }
  return score + 10 * Math.floor(Math.abs(dark / (n * n) - .5) * 20);
}

/** Rows of 0 and 1, or null when the text is too long. */
export function qr(text) {
  const bytes = Buffer.from(text), version = SIZES.findIndex(([total, ecc, blocks], i) => bytes.length <= total - ecc * blocks - (i < 9 ? 2 : 3)) + 1;
  if (!version) return null;
  const n = version * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(null)), set = (x, y, v) => { if (m[y]?.[x] !== undefined) m[y][x] = +v; };
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  const spots = ALIGN[version - 1], end = spots.length - 1;
  spots.forEach((cy, i) => spots.forEach((cx, j) => {
    if ((!i && !j) || (!i && j === end) || (i === end && !j)) return;   // a corner square is already there
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  }));
  for (let i = 8; i < n - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const format = mask => {
    const f = checked(mask, 5, 0x537) ^ 0x5412, bit = i => f >> i & 1;   // level M is 00
    for (let i = 0; i < 15; i++) {
      set(8, i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, bit(i));
      set(i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, 8, bit(i));
    }
    set(8, n - 8, 1);
  };
  format(0);
  if (version > 6) { const v = checked(version, 6, 0x1f25); for (let i = 0; i < 18; i++) { const a = Math.floor(i / 3), b = n - 11 + i % 3; set(a, b, v >> i & 1); set(b, a, v >> i & 1); } }

  const words = codewords(bytes, version), free = []; let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;   // the timing column is skipped
    for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (m[y][x] === null) { free.push([x, y, (words[k >> 3] || 0) >> 7 - k % 8 & 1]); k++; } }
  }
  const draw = mask => { for (const [x, y, v] of free) m[y][x] = v ^ (MASKS[mask](x, y) === 0); format(mask); return m; };
  const scores = MASKS.map((_, i) => penalty(draw(i)));
  return draw(scores.indexOf(Math.min(...scores)));
}

/** Dark on white whatever the theme, with the quiet border a camera needs. */
export function qrSvg(text) {
  const m = qr(text); if (!m) return null;
  const n = m.length + 8, d = m.flatMap((row, y) => row.map((v, x) => (v ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
