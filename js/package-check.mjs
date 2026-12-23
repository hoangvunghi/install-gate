// Lõi soát gói, chạy được cả trong Node lẫn trình duyệt. Dùng chung cho hook Gác Cổng và site Install Gate.
export const DEFAULTS = {
  minVersionAgeDays: 7,    // bản phát hành trẻ hơn mức này: chặn, gợi ý bản cũ hơn
  minPackageAgeDays: 30,   // gói mới đăng ký: chặn
  minWeeklyDownloads: 500, // ít người dùng hơn mức này: hỏi
  allow: [],               // gói luôn cho qua, ví dụ "@congty/*"
};
const DAY = 864e5;

// ---------- 1. Tìm gói sắp được cài trong câu lệnh ----------
export function tokenize(cmd) {
  const segs = [[]]; let cur = '', has = false, q = null;
  const push = () => { if (has) segs.at(-1).push(cur); cur = ''; has = false; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && /["\\$`]/.test(cmd[i + 1] ?? '')) cur += cmd[++i]; else cur += c; continue; }
    if (c === '"' || c === "'") { q = c; has = true; continue; }
    if (c === '\\' && /\r?\n/.test(cmd.slice(i + 1, i + 3))) { i += cmd[i + 1] === '\r' ? 2 : 1; push(); continue; }
    if (c === '\\' && /[\s"'&|;()]/.test(cmd[i + 1] ?? '')) { cur += cmd[++i]; has = true; continue; }
    if (c === '#' && !has) { while (i < cmd.length && cmd[i] !== '\n') i++; i--; continue; }
    if ('\n;|&()`'.includes(c)) { push(); segs.push([]); continue; }
    if (c === '$' && cmd[i + 1] === '(') { push(); segs.push([]); i++; continue; }
    if (c === '>' || c === '<') { if (/^\d+$/.test(cur)) { cur = ''; has = false; } push(); while (/[>&<\s]/.test(cmd[i + 1] ?? '')) i++; while (i + 1 < cmd.length && !/[\s;|&]/.test(cmd[i + 1])) i++; continue; }
    if (/\s/.test(c)) push(); else { cur += c; has = true; }
  }
  push();
  return segs.filter((s) => s.length);
}

const NPM_VAL = new Set('--prefix --registry -w --workspace --filter -F -C --dir --cwd --tag --userconfig --cache --loglevel --omit --include --before'.split(' '));
const PY_VAL = new Set('-i --index-url --extra-index-url --index --default-index -t --target -c --constraint -f --find-links --python -p --group --extra --prefix --root --platform --python-version --cache-dir --project --directory --timeout -G --source --only-binary --no-binary'.split(' '));
const INSTALL = new Set('install i add in ins inst isntall'.split(' '));

const isDirect = (s) => /^(git\+|git:|https?:|github:|gitlab:|bitbucket:|ssh:)/i.test(s) || /^[\w.-]+\/[\w.-]+(#.*)?$/.test(s);
const isLocal = (s) => /^(\.{0,2}[\\/]|\.{1,2}$|~|file:|link:|workspace:|[A-Za-z]:[\\/])/.test(s) || /\.(tgz|tar\.gz|whl|zip)$/i.test(s) && !/^https?:/i.test(s);

export function npmSpec(s) {
  if (isLocal(s)) return null;
  const at = s.indexOf('@', 1);
  let name = at > 0 ? s.slice(0, at) : s, want = at > 0 ? s.slice(at + 1) : '';
  if (want.startsWith('npm:')) return npmSpec(want.slice(4));
  if (isDirect(want) || (!s.startsWith('@') && isDirect(s))) return { eco: 'npm', name: s, direct: true };
  return /^(@[a-z0-9~_.-]+\/)?[a-z0-9~_.-]+$/i.test(name) ? { eco: 'npm', name, want } : null;
}
export function pySpec(s) {
  s = s.split(';')[0].trim();
  if (!s || isLocal(s)) return null;
  const d = s.match(/^([\w.-]+)(\[.*?\])?\s*@\s*(\S+)$/);
  if (/^(git\+|https?:)/i.test(s) || (d && /:\/\//.test(d[3]))) return { eco: 'pypi', name: s, direct: true };
  if (d) return { eco: 'pypi', name: d[1], want: d[3] === 'latest' ? '' : '==' + d[3] };
  const m = s.match(/^([A-Za-z0-9][\w.-]*)(\[.*?\])?\s*(.*)$/);
  return m && /^([=<>!~].*)?$/.test(m[3]) ? { eco: 'pypi', name: m[1], want: m[3].replace(/\s/g, '') } : null;
}

function positional(args, valued, onFlag) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { out.push(...args.slice(i + 1)); break; }
    if (a.startsWith('-')) {
      const [f, v] = a.split(/=(.*)/s);
      const takes = valued.has(f) || onFlag?.has(f);
      const val = v ?? (takes ? args[++i] : undefined);
      onFlag?.get(f)?.(val);
    } else out.push(a);
  }
  return out;
}
const readReq = (file, cwd, io) => { try { return io.read(cwd, file).split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*/, '').trim()).filter((l) => l && !l.startsWith('-')); } catch { return []; } };

// io: cách đọc file của nơi đang chạy. Trên trình duyệt không có file nên để trống.
const NO_FILES = { read: () => { throw new Error('no files'); }, exists: () => false };
export function findInstalls(command, cwd = '', io = NO_FILES, depth = 0) {
  const out = []; let customIndex = false;
  const npm = (s) => { const p = s && npmSpec(s); if (p) out.push(p); };
  const py = (s) => { const p = s && pySpec(s); if (p) out.push(p); };
  for (let seg of tokenize(command)) {
    while (seg.length && (/^[A-Za-z_]\w*=/.test(seg[0]) || ['sudo', 'env', 'time', 'command', 'exec', 'call', 'then', 'do', 'nohup', 'corepack'].includes(seg[0]))) seg = seg.slice(1);
    if (!seg.length) continue;
    const bin = seg[0].split(/[\\/]/).pop().replace(/\.(cmd|exe|ps1)$/i, '').toLowerCase();
    let a = seg.slice(1);
    if (['bash', 'sh', 'zsh', 'cmd', 'powershell', 'pwsh'].includes(bin) && depth < 3) {
      const k = a.findIndex((x) => /^(-\w*c|\/c|-command)$/i.test(x));
      if (k >= 0) { const inner = a.slice(k + 1); out.push(...findInstalls(inner.length === 1 ? inner[0] : inner.join(' '), cwd, io, depth + 1)); }
      continue;
    }
    const run = (args) => { // npx, bunx, pnpm dlx...
      const pk = []; const f = new Map([['-p', (v) => pk.push(v)], ['--package', (v) => pk.push(v)], ['-c', () => {}], ['--call', () => {}]]);
      let first = null;
      for (let i = 0; i < args.length && !first; i++) {
        const [n, v] = args[i].split(/=(.*)/s);
        if (args[i] === '--') continue;
        if (args[i].startsWith('-')) { if (f.has(n)) f.get(n)(v ?? args[++i]); else if (NPM_VAL.has(n)) i++; } else first = args[i];
      }
      if (pk.length) return pk.forEach(npm);
      // Đã cài sẵn trong dự án thì npx chạy bản đó, không tải gì về.
      if (first && !io.exists(cwd, `node_modules/.bin/${first}`)) npm(first);
    };
    if (['npm', 'pnpm', 'yarn', 'bun'].includes(bin)) {
      const flags = new Map([['--registry', () => (customIndex = true)]]);
      const sub = positional(a, NPM_VAL, flags);
      const verb = sub[0]; const rest = sub.slice(1);
      const cut = a.slice(a.indexOf(verb) + 1);
      if (['exec', 'x', 'dlx'].includes(verb)) run(cut);
      else if ((verb === 'create' || verb === 'init') && rest[0]) npm(rest[0].replace(/^(@[^/@]+\/)?([^@]+)/, (_, s = '', n) => `${s}create-${n}`));
      else if (verb === 'global' && rest[0] === 'add') rest.slice(1).forEach(npm);
      else if (INSTALL.has(verb) || (bin === 'yarn' && !verb)) { if (rest.length) rest.forEach(npm); else out.push(...unlocked(cwd, io)); }
    } else if (['npx', 'bunx', 'pnpx'].includes(bin)) run(a);
    else {
      let args = null;
      const flags = new Map([['-r', (v) => v && readReq(v, cwd, io).forEach(py)], ['--requirement', (v) => v && readReq(v, cwd, io).forEach(py)], ['--with', (v) => v?.split(',').forEach(py)], ['--from', (v) => py(v)], ['--spec', (v) => py(v)],
        ...['-i', '--index-url', '--extra-index-url', '--index', '--default-index'].map((x) => [x, () => (customIndex = true)]), ['-e', () => {}], ['--editable', () => {}]]);
      if (/^(python[\d.]*|py)$/.test(bin)) { const k = a.indexOf('-m'); if (k >= 0 && a[k + 1] === 'pip') { a = a.slice(k + 2); if (a[0] === 'install') args = a.slice(1); } }
      else if (/^pip[\d.]*$/.test(bin)) { const k = a.indexOf('install'); if (k >= 0) args = a.slice(k + 1); }
      else if (bin === 'poetry' && a[0] === 'add') args = a.slice(1);
      else if (bin === 'pipx' && (a[0] === 'install' || a[0] === 'run')) args = a[0] === 'run' ? firstOnly(a.slice(1), flags) : a.slice(1);
      else if (bin === 'uvx') args = firstOnly(a, flags);
      else if (bin === 'uv') {
        if (a[0] === 'add') args = a.slice(1);
        else if (a[0] === 'pip' && a[1] === 'install') args = a.slice(2);
        else if (a[0] === 'tool' && a[1] === 'install') args = a.slice(2);
        else if (a[0] === 'tool' && a[1] === 'run') args = firstOnly(a.slice(2), flags);
        else if (a[0] === 'run') { const k = a.findIndex((x, i) => i > 0 && !x.startsWith('-') && a[i - 1] !== '--with'); positional(k < 0 ? a.slice(1) : a.slice(1, k), PY_VAL, flags); }
      }
      if (args) positional(args, PY_VAL, flags).forEach(py);
    }
  }
  if (customIndex) out.forEach((p) => (p.customIndex = true));
  const seen = new Set();
  return out.filter((p) => { const k = `${p.eco}|${p.name}|${p.want}`; return !seen.has(k) && seen.add(k); });
}
// uvx/pipx run: chỉ từ đầu tiên là gói, phần sau là tham số của chương trình. Có --from thì từ đầu là tên lệnh.
function firstOnly(a, flags) {
  const out = []; let from = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('-')) {
      out.push(a[i]); const n = a[i].split('=')[0];
      if (n === '--from' || n === '--spec') from = true;
      if (!a[i].includes('=') && (flags.has(n) || PY_VAL.has(n))) out.push(a[++i] ?? '');
    } else { if (!from) out.push(a[i]); break; }
  }
  return out;
}
export const depsOf = (pkg) => Object.entries({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies });
// `npm install` trống: soát những gói có trong package.json mà lockfile chưa có, tức agent vừa tự thêm tay.
function unlocked(cwd, io) {
  try {
    const pkg = JSON.parse(io.read(cwd, 'package.json'));
    const lock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'].find((f) => io.exists(cwd, f));
    const text = lock ? io.read(cwd, lock) : '';
    return depsOf(pkg).filter(([n]) => !new RegExp(`(^|["'/\\s])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["'@:]`, 'm').test(text)).map(([n, v]) => npmSpec(`${n}@${v}`)).filter(Boolean);
  } catch { return []; }
}
// ---------- 2. Hỏi kho gói ----------
const POPULAR = {
  npm: 'react react-dom react-router react-router-dom next vue svelte angular express koa fastify axios lodash underscore moment dayjs date-fns typescript eslint prettier webpack vite vitest jest mocha chai rollup esbuild babel tailwindcss postcss autoprefixer sass chalk commander yargs inquirer ora debug dotenv cors body-parser jsonwebtoken bcrypt bcryptjs mongoose mongodb mysql mysql2 pg sequelize prisma redis ioredis socket.io ws uuid nanoid zod yup joi ajv formik redux zustand mobx jotai immer rxjs graphql cheerio puppeteer playwright sharp multer nodemailer winston pino morgan helmet nodemon concurrently cross-env rimraf glob semver electron three d3 chart.js recharts swiper framer-motion classnames clsx styled-components request node-fetch got openai marked highlight.js jquery bootstrap'.split(' '),
  pypi: 'requests numpy pandas scipy matplotlib seaborn scikit-learn torch tensorflow keras transformers django flask fastapi uvicorn gunicorn starlette pydantic sqlalchemy alembic psycopg2 psycopg2-binary pymysql redis celery beautifulsoup4 lxml selenium playwright scrapy httpx aiohttp urllib3 certifi pillow opencv-python pytest black ruff mypy flake8 isort pylint click typer rich tqdm pyyaml python-dotenv jinja2 markupsafe cryptography pyjwt bcrypt paramiko boto3 botocore openpyxl xlsxwriter python-docx pypdf reportlab openai anthropic langchain tiktoken streamlit gradio plotly bokeh polars pyarrow duckdb networkx sympy statsmodels xgboost lightgbm nltk spacy gensim python-dateutil pytz six setuptools wheel packaging colorama'.split(' '),
};
// Tên lúc import khác tên lúc cài: chỗ agent đoán sai nhiều nhất bên Python.
const IMPORT_NAME = { cv2: 'opencv-python', pil: 'pillow', sklearn: 'scikit-learn', yaml: 'pyyaml', dotenv: 'python-dotenv', jwt: 'pyjwt', serial: 'pyserial', fitz: 'pymupdf', docx: 'python-docx', dateutil: 'python-dateutil', crypto: 'pycryptodome', skimage: 'scikit-image', magic: 'python-magic', telegram: 'python-telegram-bot' };

export function distance1(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const num = (v) => { const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v); return m && [+m[1], +(m[2] || 0), +(m[3] || 0)]; };
const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const stable = (v) => /^v?\d+(\.\d+)*$/.test(v);
export function pickVersion(want, versions, latest) {
  if (!want || want === '*' || want === 'latest') return latest;
  const w = want.replace(/^==?/, '');
  if (versions.includes(w)) return w;
  const m = /^([\^~]|~=|>=)\s*(\d[\w.-]*)$/.exec(want);
  if (!m) return latest;
  const b = num(m[2]);
  const ok = versions.filter((v) => stable(v) && num(v) && cmp(v, m[2]) >= 0 && (m[1] === '>=' || (num(v)[0] === b[0] && (m[1] === '^' ? b[0] > 0 || num(v)[1] === b[1] : m[1] === '~=' && m[2].split('.').length < 3 || num(v)[1] === b[1]))));
  return ok.sort(cmp).at(-1) || latest;
}

const T = {
  vi: {
    allowed: () => 'nằm trong danh sách cho qua', direct: () => 'cài thẳng từ link, không qua kho gói nên không soát được',
    importName: (x) => `"${x.name}" là tên lúc import, gói thật tên là "${x.real}"`, unreachable: (x) => `không hỏi được ${x.site} (${x.error})`,
    maybePrivate: (x) => `không có trên ${x.site} công khai, có thể là gói nội bộ`, missing: (x) => `không tồn tại trên ${x.site}, nhiều khả năng là tên bịa`,
    empty: (x) => `có tên trên ${x.site} nhưng không còn bản nào cài được`, removed: () => 'npm đã gỡ gói này vì lý do bảo mật, chỉ còn tên giữ chỗ',
    malware: (x) => `bản ${x.version} bị kho OSV ghi nhận là mã độc (${x.id})`, newPackage: (x) => `gói mới đăng ký ${x.days} ngày${x.near ? `, tên lại giống "${x.near}"` : ''}`,
    newVersion: (x) => `bản ${x.version} mới ra ${x.days < 1 ? 'chưa đầy một' : x.days} ngày, chưa ai kịp soát${x.use ? `. Dùng bản ${x.old} thay thế: ${x.use}` : ''}`,
    lookalike: (x) => `tên chỉ khác "${x.near}" một ký tự, có đúng gói bạn cần không?`, rare: (x) => `mỗi tuần chỉ ${x.downloads} lượt tải${x.script ? ', lại tự chạy lệnh lúc cài' : ''}`,
    deprecated: (x) => `tác giả đã ngừng hỗ trợ: ${x.note}`, ok: (x) => `bản ${x.version}, phát hành ${x.days} ngày trước`,
  },
  en: {
    allowed: () => 'on the allow list', direct: () => 'installs straight from a link, so no registry can vouch for it',
    importName: (x) => `"${x.name}" is the import name. The package is called "${x.real}"`, unreachable: (x) => `could not reach ${x.site} (${x.error})`,
    maybePrivate: (x) => `not on public ${x.site}. It may be a private package`, missing: (x) => `does not exist on ${x.site}. The name is probably made up`,
    empty: (x) => `the name exists on ${x.site} but no installable version is left`, removed: () => 'npm took this package down for security reasons and holds the name',
    malware: (x) => `version ${x.version} is listed as malware in OSV (${x.id})`, newPackage: (x) => `the package was first published ${x.days} days ago${x.near ? `, and its name is one letter off "${x.near}"` : ''}`,
    newVersion: (x) => `version ${x.version} is ${x.days < 1 ? 'less than one day' : `${x.days} days`} old, too new for anyone to have vetted${x.use ? `. Use ${x.use} instead` : ''}`,
    lookalike: (x) => `the name is one letter off "${x.near}". Is this the one you meant?`, rare: (x) => `only ${x.downloads} downloads a week${x.script ? ', and it runs a script on install' : ''}`,
    deprecated: (x) => `deprecated by its author: ${x.note}`, ok: (x) => `version ${x.version}, published ${x.days} days ago`,
  },
};

export async function checkPackage(p, cfg = DEFAULTS, { fetch: f = fetch, now = Date.now(), lang = 'vi' } = {}) {
  const say = (level) => (code, x = {}) => ({ ...p, level, code, ...x, msg: T[lang][code](x) });
  const deny = say('deny'), ask = say('ask'), ok = say('ok');
  if (cfg.allow.some((a) => (a.endsWith('*') ? p.name.startsWith(a.slice(0, -1)) : a === p.name))) return ok('allowed');
  if (p.direct) return ask('direct');
  const site = p.eco === 'npm' ? 'npm' : 'PyPI';
  const get = async (url, init) => { const r = await f(url, { signal: AbortSignal.timeout(9000), ...init }); return r.status === 404 ? null : r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); };
  const pyName = p.name.toLowerCase().replace(/[-_.]+/g, '-');
  if (p.eco === 'pypi' && IMPORT_NAME[pyName]) return deny('importName', { real: IMPORT_NAME[pyName], name: p.name });

  let d;
  try { d = await get(p.eco === 'npm' ? `https://registry.npmjs.org/${p.name.replace('/', '%2F')}` : `https://pypi.org/pypi/${encodeURIComponent(pyName)}/json`); }
  catch (e) { return ask('unreachable', { site, error: e.message }); }
  if (!d) {
    if (p.customIndex || p.name.startsWith('@')) return ask('maybePrivate', { site });
    return deny('missing', { site });
  }
  let times, latest, info;
  if (p.eco === 'npm') {
    times = Object.fromEntries(Object.entries(d.time || {}).filter(([v]) => d.versions?.[v]).map(([v, t]) => [v, Date.parse(t)]));
    latest = d['dist-tags']?.latest;
  } else {
    times = Object.fromEntries(Object.entries(d.releases || {}).filter(([, fs]) => fs.length && !fs.every((x) => x.yanked)).map(([v, fs]) => [v, Math.min(...fs.map((x) => Date.parse(x.upload_time_iso_8601)))]));
    latest = d.info?.version;
  }
  const versions = Object.keys(times);
  if (!versions.length) return deny('empty', { site });
  const v = d['dist-tags']?.[p.want] || pickVersion(p.want, versions, latest);
  info = p.eco === 'npm' ? d.versions?.[v] : null;
  if (p.eco === 'npm' && (/-security/.test(v) || /security holding package/i.test(d.description || ''))) return deny('removed');

  // Kho OSV đánh dấu gói độc bằng mã MAL-*. Không gọi được thì bỏ qua, các luật khác vẫn chạy.
  const osv = await get('https://api.osv.dev/v1/query', { method: 'POST', body: JSON.stringify({ version: v, package: { name: p.eco === 'npm' ? p.name : pyName, ecosystem: p.eco === 'npm' ? 'npm' : 'PyPI' } }) }).catch(() => null);
  const mal = osv?.vulns?.find((x) => x.id?.startsWith('MAL-'));
  if (mal) return deny('malware', { version: v, id: mal.id });

  const born = Math.min(...Object.values(times)), age = (now - born) / DAY;
  const near = POPULAR[p.eco].find((x) => distance1(p.eco === 'npm' ? p.name : pyName, x));
  const known = POPULAR[p.eco].includes(p.eco === 'npm' ? p.name : pyName);
  if (age < cfg.minPackageAgeDays) return deny('newPackage', { days: Math.floor(age), near });
  const vAge = (now - times[v]) / DAY;
  if (vAge < cfg.minVersionAgeDays) {
    const old = versions.filter((x) => stable(x) && num(x) && (now - times[x]) / DAY >= cfg.minVersionAgeDays && cmp(x, v) <= 0).sort(cmp).at(-1);
    return deny('newVersion', { version: v, days: Math.floor(vAge), old, use: old && (p.eco === 'npm' ? `${p.name}@${old}` : `${p.name}==${old}`) });
  }
  let dl = null;
  if (p.eco === 'npm' && !known) dl = (await get(`https://api.npmjs.org/downloads/point/last-week/${p.name}`).catch(() => null))?.downloads ?? null;
  if (near && !known && (dl === null || dl < 50_000)) return ask('lookalike', { near });
  const script = info?.hasInstallScript || ['preinstall', 'install', 'postinstall'].some((s) => info?.scripts?.[s]);
  if (dl !== null && dl < cfg.minWeeklyDownloads) return ask('rare', { downloads: dl, script });
  if (info?.deprecated) return ask('deprecated', { note: String(info.deprecated).slice(0, 140) });
  return ok('ok', { version: v, days: Math.floor(vAge), malwareChecked: osv !== null });
}

