import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const OFFICIAL_PREFIX = '@deepseek-ai/';

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

/** 依赖 spec -> 真实安装目录：file: 指向目录时用它；指向 tgz/不存在时退回 pnpm 链接的 node_modules 目录 */
export function resolveInstalledDir(profileDir, name, spec) {
  const raw = String(spec || '');
  const nm = path.join(profileDir, 'node_modules', name);
  if (raw.startsWith('file:') || raw.startsWith('link:')) {
    let p = raw.slice(raw.indexOf(':') + 1);
    if (!path.isAbsolute(p)) p = path.resolve(profileDir, p);
    try {
      if (fs.statSync(p).isDirectory()) return p;
    } catch { /* 不存在，退回 node_modules */ }
    return nm;
  }
  return nm;
}

/** 去掉块注释与行注释（行注释保留 "https://" 这类非注释 //） */
function stripComments(src) {
  return String(src)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 宿主版本：优先 resourcePath 里的 app.asar/dsh/package.json，其次 DSH_VERSION，都没有就 null（三态：未知） */
export function detectHostVersion(resourcesPath) {
  if (resourcesPath) {
    const f = path.join(resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json');
    const j = readJson(f);
    if (j && j.version) return j.version;
  }
  return process.env.DSH_VERSION || null;
}

function readClientId(dir, clientFile) {
  try {
    const src = stripComments(fs.readFileSync(path.join(dir, clientFile), 'utf8'));
    const m = src.match(/__ModuleLoader__\.load\(\s*\{[\s\S]{0,600}?id\s*:\s*['"]([^'"]+)['"]/);
    if (!m) return null;
    return m[1].includes('<') || m[1].includes('>') ? null : m[1];
  } catch {
    return null;
  }
}

function countStaticToolNames(dir) {
  for (const rel of ['index.js', 'lib/index.js', 'dist/index.js']) {
    const fp = path.join(dir, rel);
    if (!isFile(fp)) continue;
    try {
      const src = fs.readFileSync(fp, 'utf8');
      const names = new Set();
      for (const m of src.matchAll(/\bname:\s*['"]([a-z][a-z0-9_\-]{1,40})['"]/g)) names.add(m[1]);
      return names.size;
    } catch {
      return 0;
    }
  }
  return 0;
}

/** 单个包的静态形状体检 */
function inspectPackage(profileDir, name, spec) {
  const dir = resolveInstalledDir(profileDir, name, spec);
  const out = { name, spec, dir, version: null, shape: [], clientId: null, clientFile: null, staticTools: 0 };
  if (!dir || !isDir(dir)) { out.shape.push('安装路径不存在'); return out; }
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg) { out.shape.push('package.json 读不到'); return out; }
  out.version = pkg.version || null;

  const main = pkg.main ? path.join(dir, pkg.main) : path.join(dir, 'index.js');
  if (!isFile(main) && !(pkg.exports && pkg.exports['.'])) out.shape.push('main 入口缺失');
  const patch = pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch;
  if (patch && !isFile(path.join(dir, patch))) out.shape.push('bundle patch 缺失');

  const clientExp = pkg.exports && pkg.exports['./client'];
  const clientFile = typeof clientExp === 'string' ? clientExp : (clientExp && typeof clientExp === 'object' ? clientExp.default : null);
  const declaresClient = pkg.dsh && pkg.dsh.client && pkg.dsh.client.platform === 'web';
  if (declaresClient) {
    if (!clientFile) out.shape.push('声明了 dsh.client 但没有 exports["./client"]');
    else if (!isFile(path.join(dir, clientFile))) out.shape.push('client 入口缺失：' + clientFile);
    else {
      out.clientFile = clientFile;
      out.clientId = readClientId(dir, clientFile);
      if (out.clientId && out.clientId !== name) out.shape.push(`client 入口 id=${out.clientId} ≠ 包名（会 loaded without registering）`);
    }
  }
  out.staticTools = countStaticToolNames(dir);
  return out;
}

/** 客户端 boot 日志：只看晚于本次宿主启动的 crash-*-web-boot.log */
function checkWebBoot(hostStartMs) {
  const logDir = path.join(os.homedir(), 'AppData', 'Roaming', '@deepseek-ai', 'dsh-desktop', 'logs');
  let files = [];
  try {
    files = fs.readdirSync(logDir).filter((f) => /^crash-.*web-boot.*\.log$/i.test(f));
  } catch {
    return { ok: null, logFile: null, message: '读不到 web-boot 日志目录', logDir };
  }
  let latest = null;
  for (const f of files) {
    const fp = path.join(logDir, f);
    try {
      const st = fs.statSync(fp);
      if (st.mtimeMs > hostStartMs && (!latest || st.mtimeMs > latest.mtimeMs)) latest = { fp, f, mtimeMs: st.mtimeMs };
    } catch { /* ignore */ }
  }
  if (!latest) return { ok: true, logFile: null, message: '本次启动后没有 web-boot 崩溃日志' , logDir };
  let text = '';
  try { text = fs.readFileSync(latest.fp, 'utf8'); } catch { /* ignore */ }
  const m = text.match(/web boot:\s*(\d+)\s*entries did not activate/);
  if (m) return { ok: false, logFile: latest.fp, message: `客户端启动未激活 ${m[1]} 个条目（${latest.f}）`, logDir };
  return { ok: false, logFile: latest.fp, message: `本次启动后出现 web-boot 崩溃日志（${latest.f}），未见具体条目数，请人工看`, logDir };
}

export function scan({ dshHome, profile, resourcesPath, now = Date.now() }) {
  const notes = [];
  const profileDir = path.join(dshHome, 'profiles', profile);
  const pkgFile = path.join(profileDir, 'package.json');
  const pkg = readJson(pkgFile);
  if (!pkg) return { ok: false, error: `读不到 profile package.json：${pkgFile}`, profileDir };

  const hostVersion = detectHostVersion(resourcesPath);
  if (!hostVersion) notes.push('宿主版本未知：无法判定精确钉版风险（此项记为无法判定）');
  const deps = Object.entries(pkg.dependencies || {});
  const bundles = Array.isArray(pkg.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles.map(String) : [];
  const bundleSet = new Set(bundles);
  const depMap = new Map(deps);

  const notMounted = [];
  const dangling = [];
  const broken = [];
  const pinned = [];
  const ok = [];

  for (const [name, spec] of deps) {
    if (name.startsWith(OFFICIAL_PREFIX)) continue; // 官方内置由 dsh-base bundle 提供，不算独立插件
    if (!bundleSet.has(name)) {
      const i = inspectPackage(profileDir, name, spec);
      notMounted.push({ name, version: i.version, spec, why: '已安装但不在 dsh.profile.bundles' });
    }
  }

  for (const name of bundles) {
    if (name.startsWith(OFFICIAL_PREFIX)) continue;
    if (!depMap.has(name)) dangling.push({ name, why: '在 dsh.profile.bundles 但不在 dependencies（悬空行，pnpm 会清掉）' });
  }

  for (const [name, spec] of deps) {
    if (name.startsWith(OFFICIAL_PREFIX)) continue;
    const i = inspectPackage(profileDir, name, spec);
    if (i.shape.length) { broken.push({ name, version: i.version, why: i.shape.join('；') }); continue; }
    if (bundleSet.has(name)) ok.push({ name, version: i.version, clientId: i.clientId, staticTools: i.staticTools });
    // 精确钉版检查：engines.dsh 或 peer 是完整 x.y.z 且不含区间符号
    const pkg2 = readJson(path.join(i.dir, 'package.json'));
    const ranges = [['engines.dsh', pkg2 && pkg2.engines && pkg2.engines.dsh], ['peer @deepseek-ai/dsh', pkg2 && pkg2.peerDependencies && pkg2.peerDependencies['@deepseek-ai/dsh']]];
    for (const [label, range] of ranges) {
      const r = String(range || '').trim();
      if (!r) continue;
      if (/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(r)) {
        if (hostVersion && r !== hostVersion) pinned.push({ name, label, range: r, why: `精确钉版 ${r} ≠ 宿主 ${hostVersion}` });
        else if (!hostVersion) notes.push(`${name} ${label} 是精确钉版 ${r}，宿主版本未知，无法判定`);
      }
    }
  }

  const hostStart = now - process.uptime() * 1000;
  const webBoot = checkWebBoot(hostStart);

  return {
    ok: true,
    profile,
    profileDir,
    hostVersion,
    depsCount: deps.length,
    bundlesCount: bundles.length,
    notMounted,
    dangling,
    broken,
    pinned,
    okList: ok,
    webBoot,
    notes,
    scannedAt: now,
  };
}

export function summary(r, limit = 12) {
  if (!r || !r.ok) return '扫描失败：' + (r && r.error ? r.error : '未知错误');
  const lines = [];
  lines.push(`插件体检（profile=${r.profile}，宿主=${r.hostVersion || '未知'}）：依赖 ${r.depsCount} 项，bundles ${r.bundlesCount} 行。`);
  const sect = (title, arr, fmt) => {
    lines.push('');
    lines.push(`${title}（${arr.length}）`);
    if (!arr.length) { lines.push('· 无'); return; }
    for (const x of arr.slice(0, limit)) lines.push('· ' + fmt(x));
  };
  sect('装了但没挂载（失效）', r.notMounted, (x) => `${x.name}${x.version ? '@' + x.version : ''} — ${x.why}`);
  sect('挂了但没安装（悬空行）', r.dangling, (x) => `${x.name} — ${x.why}`);
  sect('挂了但形状坏（入口/映射缺失）', r.broken, (x) => `${x.name} — ${x.why}`);
  sect('版本门风险（精确钉版）', r.pinned, (x) => `${x.name} ${x.label}=${x.range} — ${x.why}`);
  lines.push('');
  lines.push('客户端 boot：' + (r.webBoot.ok === true ? '正常' : r.webBoot.ok === false ? '异常 — ' + r.webBoot.message : '无法判定 — ' + r.webBoot.message));
  if (r.webBoot.logFile) lines.push('  日志：' + r.webBoot.logFile);
  if (r.notes && r.notes.length) {
    lines.push('');
    lines.push('备注：');
    for (const n of r.notes.slice(0, 8)) lines.push('· ' + n);
  }
  lines.push('');
  lines.push(`正常挂载 ${r.okList.length} 个。`);
  return lines.join('\n');
}
