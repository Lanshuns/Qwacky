import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const iconsDir = path.join(root, 'assets', 'images', 'stores');

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const outDir = path.resolve(option('out', path.join(root, 'store-cards')));
const prevPath = option('prev', path.join(outDir, 'stats.json'));

const CWS_ID = 'kieehbhdbincplacegpjdkoglfakboeo';
const AMO_SLUG = 'qwacky';
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};

const readPrevious = () => ({ ...readJson(path.join(iconsDir, 'stats.json')), ...readJson(prevPath) });

const fetchText = async (url, headers = {}) => {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, 'accept-language': 'en-US,en;q=0.9', ...headers } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
};

const fetchFirefox = async () => {
  const data = JSON.parse(await fetchText(`https://addons.mozilla.org/api/v5/addons/addon/${AMO_SLUG}/`));
  const users = Number(data.average_daily_users);
  const rating = Number(data.ratings?.average);
  const version = data.current_version?.version;
  if (!Number.isFinite(users) || !Number.isFinite(rating) || typeof version !== 'string') {
    throw new Error('Unexpected Firefox Add-ons response');
  }
  return { version, users: users.toLocaleString('en-US'), rating: rating.toFixed(1) };
};

const fetchChrome = async () => {
  const html = await fetchText(`https://chromewebstore.google.com/detail/qwacky/${CWS_ID}?hl=en`);
  const users = html.match(/>([\d,]+\+?)(?:<\/span><span[^>]*>| )users?</)?.[1];
  const rating = html.match(/>([\d.]+) out of 5</)?.[1];
  const version = html.match(/>Version<\/div><div[^>]*>([\d.]+)</)?.[1];
  if (!users || !version) throw new Error('Could not read the Chrome Web Store listing');
  return { version, users, rating: rating ? Number(rating).toFixed(1) : null };
};

const refresh = async (name, fetcher, previous) => {
  try {
    const fresh = await fetcher();
    console.log(`${name}: v${fresh.version}, ${fresh.users} users, rating ${fresh.rating ?? 'n/a'}`);
    return { ...fresh, rating: fresh.rating ?? previous?.rating ?? null };
  } catch (error) {
    console.warn(`${name}: kept the last known numbers (${error.message})`);
    return previous ?? null;
  }
};

const escapeXml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const pngSize = (buffer) => ({ width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) });

const THEMES = {
  dark: { bg: '#0d1117', border: '#30363d', title: '#e6edf3', muted: '#9198a1', value: '#f0f6fc', divider: '#21262d' },
  light: { bg: '#ffffff', border: '#d0d7de', title: '#1f2328', muted: '#59636e', value: '#1f2328', divider: '#e5e8eb' }
};

const STORES = {
  chromium: { title: 'Chrome, Edge, Brave and more', subtitle: 'Any Chromium-based browser', button: 'Install' },
  firefox: { title: 'Firefox, LibreWolf, Zen and more', subtitle: 'Desktop and Android', button: 'Install' }
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif";
const WIDTH = 760;
const HEIGHT = 244;

const renderCard = (store, themeName, stats) => {
  const theme = THEMES[themeName];
  const copy = STORES[store];
  const icons = fs.readFileSync(path.join(iconsDir, `icons-${store}-${themeName}.png`));
  const size = pngSize(icons);
  const iconHeight = 72;
  const iconWidth = Math.round(size.width * iconHeight / size.height);
  const textX = 28 + iconWidth + 18;

  const columns = [
    { value: stats ? `v${stats.version}` : '-', label: 'version' },
    { value: stats?.users ?? '-', label: 'users' },
    { value: stats?.rating ? `★ ${stats.rating}` : '-', label: 'rating' }
  ];
  const columnX = [96, 228, 352];

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${escapeXml(`${copy.title}. ${copy.button}`)}">
  <rect x="1" y="1" width="${WIDTH - 2}" height="${HEIGHT - 2}" rx="18" fill="${theme.bg}" stroke="${theme.border}" stroke-width="2"/>
  <image x="28" y="24" width="${iconWidth}" height="${iconHeight}" xlink:href="data:image/png;base64,${icons.toString('base64')}"/>
  <text x="${textX}" y="58" font-family="${FONT}" font-size="29" font-weight="700" fill="${theme.title}">${escapeXml(copy.title)}</text>
  <text x="${textX}" y="90" font-family="${FONT}" font-size="21" fill="${theme.muted}">${escapeXml(copy.subtitle)}</text>
  <line x1="28" y1="122" x2="${WIDTH - 28}" y2="122" stroke="${theme.divider}" stroke-width="2"/>
  ${columns.map((column, index) => `<text x="${columnX[index]}" y="176" text-anchor="middle" font-family="${FONT}" font-size="31" font-weight="700" fill="${theme.value}">${escapeXml(column.value)}</text>
  <text x="${columnX[index]}" y="206" text-anchor="middle" font-family="${FONT}" font-size="19" fill="${theme.muted}">${column.label}</text>`).join('\n  ')}
  <line x1="162" y1="150" x2="162" y2="210" stroke="${theme.divider}" stroke-width="2"/>
  <line x1="292" y1="150" x2="292" y2="210" stroke="${theme.divider}" stroke-width="2"/>
  <rect x="440" y="148" width="292" height="64" rx="32" fill="#ff9f19"/>
  <text x="586" y="189" text-anchor="middle" font-family="${FONT}" font-size="25" font-weight="700" fill="#1a1a1a">${escapeXml(copy.button)} →</text>
</svg>
`;
};

const previous = readPrevious();
const stats = {
  chromium: await refresh('Chrome Web Store', fetchChrome, previous.chromium),
  firefox: await refresh('Firefox Add-ons', fetchFirefox, previous.firefox)
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
for (const store of Object.keys(STORES)) {
  for (const themeName of Object.keys(THEMES)) {
    fs.writeFileSync(path.join(outDir, `${store}-${themeName}.svg`), renderCard(store, themeName, stats[store]));
  }
}
console.log(`Wrote store cards to ${outDir}`);
