// ===================== YOUR SETTINGS (no .env file needed) =====================
// Fill in only what you need and leave the rest empty. NEVER upload your secrets to a public GitHub repo.
const NX_BUILD = '2027-01-02.1';
const MY_SETTINGS = {
  NOXEN_PASSWORD: '', // panel password for a first install (empty = setup code in the console)
  DOMAIN: '',         // leave empty: links use the address you open the panel with
  GITHUB_TOKEN: '',   // optional backup: classic token with only the "gist" scope
  NX_ENGINES: '',     // empty = automatic. 'off' = light mode (saves memory), 'on' = every protocol
  BACKUP_KEY: '',     // optional: a long secret that encrypts the backup. Keep a copy.
  PANEL_PATH: '',     // optional: a hard-to-guess panel address instead of /noxen, e.g. 'my-door-7421'
  ADMIN_2FA: '',      // optional two-step login: 16 to 32 letters A-Z and digits 2-7, also added to your authenticator app
};
for (const [k, v] of Object.entries(MY_SETTINGS)) if (v && !process.env[k]) process.env[k] = v;
if (!process.env.MALLOC_ARENA_MAX) process.env.MALLOC_ARENA_MAX = '2'; // fewer glibc memory pools for the programs started below
// ==============================================================================

/**
 * ====================================================================
 *                 NOXEN — ALL-IN-ONE (main server or extra location)
 * ====================================================================
 * ROLE: chosen on first start (setup page): main server or extra location. A main server holds every customer, quota and usage counter, serves the panel + subscriptions, and is also location #1.
 * Extra locations run THIS SAME FILE: open its web address, choose "Extra location" on the setup page and paste the JOIN value from the "Locations" tab.
 * ====================================================================
 */

// NOXEN_* environment names are accepted everywhere PANEL_* is read (old PANEL_* names keep working).
for (const k of Object.keys(process.env)) { if (k.startsWith('NOXEN_')) { const a = 'PANEL_' + k.slice(6); if (process.env[a] === undefined) process.env[a] = process.env[k]; } }
if (process.env.NOXEN_RESET_PASSWORD && process.env.RESET_PANEL_PASSWORD === undefined) process.env.RESET_PANEL_PASSWORD = process.env.NOXEN_RESET_PASSWORD;

// NOXEN perf: DNS lookups (dns.lookup) and fs calls share libuv's 4-thread pool. Under many connections it saturates
// and the whole server stalls. Must be set before the pool is first used.
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '16';

// ====================================================================
//  NOXEN SELF-SUPERVISOR  (added: the server restarts itself, nobody has to start it again)
//  At the very first line of a plain "node server.js" this process turns itself (same PID, via process.execve) into a tiny
//  /bin/sh loop (~2 MB) that runs the real server as a child and starts it again whenever it ends for ANY reason:
//  memory guard restart, crash, or even a hard SIGKILL from the host's out-of-memory killer. A stop requested by the host
//  (SIGTERM/SIGINT) is respected. Restarts back off 1s..20s if it keeps dying right after start.
//  Needs Node 22.15+ (or 23.11+) on Linux/macOS; otherwise it is skipped silently. Off with NX_SUPERVISE=0.
// ====================================================================
(function nxSelfSupervisor() {
  const env = process.env;
  try {
    if (env.NX_WORKER || /^(0|false|no|off)$/i.test(String(env.NX_SUPERVISE || ''))) return;
    if (require.main !== module || process.argv.length > 2) return; // only a plain "node server.js" start
    if (process.platform === 'win32' || typeof process.execve !== 'function') return;
    const fs = require('fs'); const path = require('path');
    if (!fs.existsSync('/bin/sh')) return;
    const limit = parseFloat(env.MEM_LIMIT_MB) > 0 ? parseFloat(env.MEM_LIMIT_MB) : (() => { const os = require('os'); const c = typeof process.constrainedMemory === 'function' ? process.constrainedMemory() : 0; const t = (c > 0 && c < os.totalmem()) ? c : os.totalmem(); return Math.max(128, Math.min(4096, Math.round(t / 1048576 * 0.8))); })();
    // real V8 heap ceiling (a flag only works at process start - this is why the worker is started by the supervisor)
    const flags = process.execArgv.concat(['--max-old-space-size=' + Math.max(64, Math.round(limit * 0.4)), '--expose-gc']).join(' ');
    const script = [
      'STOP=0; C=; FAST=0',
      'term() { STOP=1; if [ -n "$C" ]; then kill -TERM "$C" 2>/dev/null; fi; }',
      'trap term TERM INT HUP',
      // kill engines (sing-box/xray/...) left behind by a worker that died hard: they carry NX_SUP=<this supervisor> in their environment
      'reap() { for e in /proc/[0-9]*/environ; do p=${e#/proc/}; p=${p%/environ}; [ "$p" = "$$" ] && continue; if tr "\\0" "\\n" < "$e" 2>/dev/null | grep -qx "NX_SUP=$$"; then kill -9 "$p" 2>/dev/null; fi; done; }',
      'reap',
      'while [ "$STOP" = 0 ]; do',
      '  T0=$(date +%s)',
      '  NX_WORKER=1 NX_SUP=$$ "$NX_NODE" $NX_FLAGS "$NX_FILE" &',
      '  C=$!',
      '  wait "$C"; rc=$?',
      '  while kill -0 "$C" 2>/dev/null; do wait "$C"; rc=$?; done',
      '  C=; reap',
      '  [ "$STOP" = 1 ] && exit "$rc"',
      '  UP=$(( $(date +%s) - T0 ))',
      '  if [ "$UP" -lt 15 ]; then FAST=$((FAST+1)); else FAST=0; fi',
      '  D=$((1+FAST)); [ "$D" -gt 20 ] && D=20',
      '  echo "[NOXEN] server ended (code $rc) after ${UP}s - starting it again in ${D}s" >&2',
      '  sleep "$D" & W=$!; wait "$W"',
      'done'
    ].join('\n');
    const ew = process.emitWarning; process.emitWarning = function () {}; // execve is "experimental": keep the log clean
    try {
      process.execve('/bin/sh', ['sh', '-c', script], Object.assign({}, env, { NX_NODE: process.execPath, NX_FILE: path.resolve(process.argv[1]), NX_FLAGS: flags }));
    } finally { process.emitWarning = ew; }
  } catch (e) { /* could not supervise: just run normally */ }
})();

// ========== NOXEN — EDIT ME ==========
const BK_CONFIG = {
  brand: "NOXEN",
  product: "NOXEN",
  nodePrefix: "NOXEN - ",
  channelUrl: "",
  sponsorName: "",
  sponsorUrl: "",
  publicPort: parseInt(process.env.PORT || process.env.SERVER_PORT || '8080', 10) || 8080,
  panelPath: "noxen",
  dataDirHint: "/data",
  uuid: "",
  panelToken: process.env.PANEL_TOKEN || "",
  domain: process.env.DOMAIN || process.env.RAILWAY_PUBLIC_DOMAIN || "",
  forceHost: process.env.FORCE_HOST || "",
  publicBaseUrl: process.env.PUBLIC_BASE_URL || process.env.SUB_BASE_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? "https://" + process.env.RAILWAY_PUBLIC_DOMAIN : ""),
  subBase: process.env.SUB_BASE || "",
  forceHttps: process.env.FORCE_HTTPS === 'true' || !!process.env.RAILWAY_PUBLIC_DOMAIN || !!process.env.REPLIT_DEPLOYMENT,
  allowLocalHostLinks: false,
  sniHy2: "www.google.com",
  massProxyUrl: "https://www.gstatic.com",
  enable: {
    hysteria2: false,
    vlessWs: true,
    vlessWsTls: true,
    vlessHttpUpgrade: true,
    vmessHttpUpgrade: true,   // BK_PROTOCOLS_APPLIED
    trojanHttpUpgrade: true,
    vlessGrpc: true,          // h2c on the shared port (self-hosted only)
    vlessGrpcTls: true,       // TLS + ALPN h2 on the shared port (self-hosted only)
    trojanWs: true,
    trojanWsTls: true,
    trojanGrpcTls: false,     // shares ALPN h2 with VLESS-gRPC-TLS: only used when vlessGrpcTls is off
    vmessWsTls: true,
    vmessWs: true,
    vlessXhttp: true,         // needs Xray-core (downloaded automatically)
    ssWs: true,               // Shadowsocks over WebSocket (v2ray-plugin compatible, Xray-core)
    reality: false,
    shadowTlsVless: false,
    shadowsocks: false,
    wireguard: false,
    tuic: false,
    socks: false,
    httpProxy: false,
    argo: false
  },
  reality: {
    target: "www.microsoft.com",
    targetPort: 443,
    shortId: ""
  },
  shadowTls: {
    sni: "www.microsoft.com",
    password: ""
  },
  shadowsocks: {
    method: "aes-256-gcm",
    password: ""
  },
  wireguard: {
    port: 51820,
    serverIp: "10.66.66.1/24",
    clientIp: "10.66.66.2/32",
    mtu: 1420
  },
  tuic: {
    port: 8443,
    congestionController: "bbr"
  },
  argo: {
    domain: "",
    auth: "",
    localPort: 8001
  },
  singBoxVersion: "1.11.15",
  xrayVersion: "",
  cpuLimitPercent: null
};
// ===============================================

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

// NOXEN bootstrap: installs missing dependencies by itself. Some hosts (e.g. Wispbyte) ship a root-owned ~/.npm,
// which makes the startup `npm install` fail with EACCES, so we install into ./node_modules with a private cache.
(function noxenBootstrap() {
  const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
  const wanted = { express: 'express@4', axios: 'axios@1' };
  const missing = Object.keys(wanted).filter((m) => { try { require.resolve(m); return false; } catch (_) { return true; } });
  if (!missing.length) return;
  const writable = (d) => { try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); return true; } catch (_) { return false; } };
  const cache = [path.join(os.tmpdir(), 'panel-npm-cache'), path.join(__dirname, '.panel-npm-cache')].find(writable);
  console.log('[NOXEN] installing missing modules: ' + missing.join(', ') + (cache ? ' (npm cache: ' + cache + ')' : ''));
  try {
    cp.execSync('npm install --no-audit --no-fund --no-save --loglevel=error ' + (cache ? '--cache "' + cache + '" ' : '') + missing.map((m) => wanted[m]).join(' '),
      { cwd: __dirname, stdio: 'inherit', env: Object.assign({}, process.env, cache ? { npm_config_cache: cache } : {}) });
  } catch (e) { console.error('[NOXEN] automatic install failed: ' + e.message); }
})();

const express = require('express');
const axios = require('axios');
const zlib = require('zlib'); // BK_XHTTP_APPLIED
const tls = require('tls');
const http2 = require('http2');

// ====================================================================
//  NOXEN MEMORY GUARD  (keeps the whole server under a RAM budget: default = 80% of this machine's RAM, 128 MB to 4 GB)
//  - measures Node + its child engines (sing-box / xray / cloudflared), and the container limit when readable
//  - level 1 (>=70%): forced garbage collection + cache trimming
//  - level 2 (>=82%): stronger trimming, idle sessions closed, NEW connections refused until memory drops
//  - level 3 (>=90%): drops the oldest 20% of connections every second, closes idle sessions, restarts the biggest engine;
//    if that is not enough (still >=90% after ~8s, or >=95% for 2s) the whole server restarts ITSELF cleanly BEFORE the host's
//    out-of-memory killer can hit it (data is saved first; the self-supervisor starts it again in ~2s).
//  Env (all optional): MEM_LIMIT_MB=auto  MEM_SOFT_PCT=70  MEM_HARD_PCT=82  MEM_CRIT_PCT=90
//                      MEM_SHED=0 (never refuse connections)  MEM_RESTART=0 (never restart the process)  MEM_GUARD=0 (off)
// ====================================================================
const NxMem = (function () {
  const MB = 1048576;
  const env = process.env;
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : d; };
  const off = (v) => /^(0|false|no|off)$/i.test(String(v === undefined ? '' : v));
  const cfg = {
    enabled: !off(env.MEM_GUARD),
    limitMb: num(env.MEM_LIMIT_MB, (() => { const os = require('os'); const c = typeof process.constrainedMemory === 'function' ? process.constrainedMemory() : 0; const t = (c > 0 && c < os.totalmem()) ? c : os.totalmem(); return Math.max(128, Math.min(4096, Math.round(t / 1048576 * 0.8))); })()),
    soft: Math.min(num(env.MEM_SOFT_PCT, 70), 95) / 100,
    hard: Math.min(num(env.MEM_HARD_PCT, 82), 97) / 100,
    crit: Math.min(num(env.MEM_CRIT_PCT, 90), 99) / 100,
    shed: !off(env.MEM_SHED),
    restart: !off(env.MEM_RESTART), // ON: when memory stays critical the server restarts itself cleanly (the supervisor brings it back)
    on: true, // the panel switch: false = no protection at all (memory and CPU)
    // real CPU use of this server and its engines: pause NEW connections at cpuHigh, wait until it is back under cpuLow
    cpuHigh: Math.min(num(env.CPU_HIGH_PCT, 97), 99) / 100,
    cpuLow: Math.min(num(env.CPU_LOW_PCT, 85), 95) / 100
  };
  cfg.cpuLow = Math.min(cfg.cpuLow, cfg.cpuHigh - 0.05);
  const envShed = cfg.shed; const envRestart = cfg.restart; let ownGoLimit = false;
  let cpuPrev = null; let cpuHold = false; let cpuSince = 0; let memShed = false;
  let coolSince = 0; let coolStage = 0; let coolDrop = 0; let coolKill = 0; let hotKid = null;
  // small servers (under about 384 MB) cannot hold the two extra engine programs: run the built-in protocols only
  if (env.NX_ENGINES ? off(env.NX_ENGINES) : cfg.limitMb <= 300) env.NX_LEAN = '1';
  // sing-box / xray / cloudflared are Go programs and inherit our environment: give their garbage collector a soft memory ceiling
  // (only if the host did not set one itself). Without it a Go engine happily grows far past its share under traffic.
  if (cfg.enabled) {
    if (!env.GOMEMLIMIT) { env.GOMEMLIMIT = Math.max(48, Math.round(cfg.limitMb * num(env.MEM_ENGINE_PCT, 25) / 100)) + 'MiB'; ownGoLimit = true; }
    if (!env.GOGC) env.GOGC = '75';
  }
  const trimmers = [];
  const S = { level: 0, cpu: 0, shedding: false, used: 0, own: 0, kids: 0, heap: 0, ratio: 0, shed: 0, gcs: 0, kills: 0, started: false };
  let timer = null; let gcFn = null; let pageSize = 4096; let pageCal = false;
  let lastGc = 0; let lastTrim = 0; let lastLog = 0; let lastKill = 0; let critTicks = 0; let hotTicks = 0; let up2 = 0; let killTimes = []; let restarting = false;

  const say = (m) => { try { console.warn('[MEM] ' + m); } catch (_) {} };
  const mb = (x) => Math.round(x / MB) + 'MB';
  const readNum = (p) => { try { const t = fs.readFileSync(p, 'utf8').trim(); if (t === 'max') return 0; const n = Number(t); return Number.isFinite(n) ? n : 0; } catch (_) { return 0; } };

  function limitBytes() {
    let lim = cfg.limitMb * MB;
    const cg = readNum('/sys/fs/cgroup/memory.max') || readNum('/sys/fs/cgroup/memory/memory.limit_in_bytes');
    if (cg > 0 && cg < 1e13 && cg * 0.97 < lim) lim = cg * 0.97; // never trust a budget bigger than what the host really gives
    return lim;
  }
  function cgroupUsed() {
    let cur = readNum('/sys/fs/cgroup/memory.current'); let stat = '/sys/fs/cgroup/memory.stat'; let key = 'inactive_file';
    if (!cur) { cur = readNum('/sys/fs/cgroup/memory/memory.usage_in_bytes'); stat = '/sys/fs/cgroup/memory/memory.stat'; key = 'total_inactive_file'; }
    if (!cur) return 0;
    try { const m = new RegExp('^' + key + ' (\\d+)', 'm').exec(fs.readFileSync(stat, 'utf8')); if (m) cur -= Number(m[1]); } catch (_) {} // page cache is reclaimable: not counted
    return Math.max(0, cur);
  }
  /** Linux only: RSS of this process and of every descendant (sing-box, xray, cloudflared ...). null elsewhere. */
  function scanTree(ownRss) {
    let names; try { names = fs.readdirSync('/proc'); } catch (_) { return null; }
    const procs = new Map();
    for (const n of names) {
      const c = n.charCodeAt(0); if (c < 48 || c > 57) continue;
      try {
        const stat = fs.readFileSync('/proc/' + n + '/stat', 'latin1');
        const rp = stat.lastIndexOf(')');
        const comm = stat.slice(stat.indexOf('(') + 1, rp);
        const f = stat.slice(rp + 2).split(' ');
        const ppid = +f[1];
        const ticks = (+f[11]) + (+f[12]); // CPU time used so far (1/100 s)
        const pages = +fs.readFileSync('/proc/' + n + '/statm', 'latin1').split(' ')[1];
        procs.set(+n, { pid: +n, ppid, pages, comm, ticks });
      } catch (_) { /* process vanished */ }
    }
    const me = procs.get(process.pid); if (!me) return null;
    if (!pageCal && me.pages > 0) { // statm counts pages: learn the page size once (4K on x86, 16K/64K on some ARM)
      const r = ownRss / me.pages; pageSize = [4096, 16384, 65536].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)); pageCal = true;
    }
    const tree = new Set([process.pid]); const kids = []; let grew = true;
    while (grew) { grew = false; for (const p of procs.values()) if (!tree.has(p.pid) && tree.has(p.ppid)) { tree.add(p.pid); kids.push(p); grew = true; } }
    let kidsRss = 0; for (const k of kids) { k.rss = k.pages * pageSize; kidsRss += k.rss; }
    return { kids, kidsRss };
  }
  /** CPU cores this server may really use (container quota when there is one). */
  function cpuCores() {
    const os = require('os');
    let n = typeof os.availableParallelism === 'function' ? os.availableParallelism() : (os.cpus().length || 1);
    let quota = 0; let period = 0;
    try { const a = fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/); if (a[0] !== 'max') { quota = +a[0]; period = +a[1]; } }
    catch (_) { quota = readNum('/sys/fs/cgroup/cpu/cpu.cfs_quota_us'); period = readNum('/sys/fs/cgroup/cpu/cpu.cfs_period_us'); }
    if (quota > 0 && period > 0) n = Math.min(n, quota / period);
    return Math.max(0.05, n);
  }
  /** 0..1: the higher of (this server + engines vs. all allowed cores) and (the Node process vs. one core, since its main work runs on one). */
  function cpuNow(tr) {
    const t = Date.now(); const own = process.cpuUsage(); const kids = new Map();
    if (tr) for (const k of tr.kids) kids.set(k.pid, k.ticks);
    const prev = cpuPrev; cpuPrev = { t, own, kids };
    if (!prev || t - prev.t < 200) return S.cpu;
    const sec = (t - prev.t) / 1000;
    const mine = (own.user - prev.own.user + own.system - prev.own.system) / 1e6;
    let theirs = 0; let top = 0; hotKid = null;
    for (const [pid, v] of kids) if (prev.kids.has(pid)) { const d = Math.max(0, v - prev.kids.get(pid)) / 100; theirs += d; if (d > top) { top = d; hotKid = { pid, share: d }; } }
    if (hotKid) hotKid.share = theirs > mine ? hotKid.share / (mine + theirs) : 0; // only matters when the engines are the main consumer
    const cores = cpuCores();
    return Math.min(1, Math.max((mine + theirs) / sec / cores, mine / sec / Math.min(1, cores)));
  }
  /** Start cooling after about 1 s above cpuHigh; stop after 2 s below cpuLow. */
  function cpuGate() {
    const now = Date.now();
    const want = cpuHold ? S.cpu < cfg.cpuLow : (S.cpu >= cfg.cpuHigh && process.uptime() > 10);
    if (!want) { cpuSince = 0; return; }
    if (!cpuSince) { cpuSince = now; return; }
    if (now - cpuSince < (cpuHold ? 2000 : 5000)) return; // short bursts are normal on a small VPS
    cpuHold = !cpuHold; cpuSince = 0;
    say(cpuHold ? `CPU at ${Math.round(S.cpu * 100)}%: pausing NEW connections until it is below ${Math.round(cfg.cpuLow * 100)}%` : `CPU down to ${Math.round(S.cpu * 100)}%: accepting new connections again`);
  }
  const slow = (stage) => { try { NxGov.relief(stage); } catch (_) {} };
  function stopCooling() { if (coolSince) slow(0); coolSince = 0; coolStage = 0; coolDrop = 0; coolKill = 0; }
  /**
   * Active cooling while CPU or memory is too high. Each step is stronger than the one before:
   * 0 s slow traffic to 50% + close idle sessions, 3 s 30%, 10 s 15%, 20 s drop the oldest 20% of tunnels (again every 15 s),
   * 45 s restart the engine that is the cause, 180 s clean restart of the whole server.
   */
  function cool(tr) {
    if (!(cpuHold || memShed) || !cfg.shed) { if (coolSince) { say(`cooled down after ${Math.round((Date.now() - coolSince) / 1000)}s`); stopCooling(); } return; }
    const now = Date.now(); if (!coolSince) coolSince = now;
    const sec = (now - coolSince) / 1000;
    const stage = sec >= 10 ? 3 : sec >= 3 ? 2 : 1;
    if (stage !== coolStage) { coolStage = stage; slow(stage); doTrim(2, 0); if (memShed) doGc(0); say(`cooling step ${stage}: traffic slowed, idle sessions closed`); }
    if (sec >= 20 && now - coolDrop >= 15000) { coolDrop = now; say('still hot: dropping the oldest 20% of tunnels (clients reconnect)'); doTrim(3, 0); if (memShed) doGc(0); }
    if (sec >= 45 && tr && now - coolKill >= 60000) {
      let target = null;
      for (const k of tr.kids) if (/sing|xray|cloudflared/i.test(k.comm)) {
        if (cpuHold && hotKid && k.pid === hotKid.pid && hotKid.share >= 0.5) { target = k; break; }
        if (memShed && S.kids >= S.own * 0.6 && (!target || k.rss > target.rss)) target = k;
      }
      if (target) { coolKill = now; S.kills++; say(`still hot: restarting ${target.comm} (pid ${target.pid})`); try { process.kill(target.pid, 'SIGKILL'); } catch (_) {} }
    }
    if (sec >= 180 && cfg.restart && process.uptime() > 120) restartProcess('did not cool down in 3 minutes');
  }
  function getGc() {
    if (gcFn) return gcFn;
    try { if (typeof global.gc === 'function') return (gcFn = global.gc); } catch (_) {}
    try { require('v8').setFlagsFromString('--expose-gc'); gcFn = require('vm').runInNewContext('gc'); } catch (_) { gcFn = function () {}; }
    return gcFn;
  }
  function doGc(minGap) {
    const now = Date.now(); if (now - lastGc < minGap) return false;
    lastGc = now; try { getGc()(); S.gcs++; } catch (_) {} return true;
  }
  function doTrim(level, minGap) {
    const now = Date.now(); if (now - lastTrim < minGap) return;
    lastTrim = now;
    for (const fn of trimmers) { try { fn(level); } catch (_) {} }
  }
  function restartProcess(why) {
    if (restarting) return; restarting = true;
    const supervised = !!env.NX_WORKER;
    const canExec = !supervised && typeof process.execve === 'function' && process.platform !== 'win32';
    say('RESTARTING cleanly: ' + why + '. Data is saved first; ' + (supervised ? 'the supervisor starts the server again in ~2s.' : canExec ? 'the process re-launches itself in place.' : 'the host must start it again (exit code 75).'));
    // BUG FIX: sing-box/xray are separate OS processes. They must be killed on EVERY restart path, not only
    // the in-place re-launch path - otherwise each memory-triggered restart leaves the old engines running as
    // orphans, and real system memory climbs a little more with every restart and never comes back down.
    const killEngines = () => { try { const t = scanTree(process.memoryUsage().rss); if (t) { say('stopping ' + t.kids.length + ' engine process(es) before restarting'); for (const k of t.kids) { try { process.kill(k.pid, 'SIGKILL'); } catch (_) {} } } } catch (_) {} };
    const realExit = process.exit;
    process.exit = function () { // the app's own shutdown handler (flush + stop engines) ends with process.exit(0): turn that into "come back"
      killEngines();
      if (canExec) {
        try {
          try { process.emit('exit', 0); } catch (_) {}
          const ew = process.emitWarning; process.emitWarning = function () {};
          process.execve(process.execPath, [process.execPath].concat(process.execArgv, process.argv.slice(1)), Object.assign({}, env, { NX_RESTARTED: String(Date.now()) }));
          process.emitWarning = ew;
        } catch (_) {}
      }
      realExit.call(process, 75); // 75 = "temporary failure": a supervisor/host treats it as a crash and starts it again
    };
    const t = setTimeout(() => { killEngines(); process.exit(); }, 12000); // never hang, and never skip the cleanup even if something upstream hangs
    void t;
    try { process.kill(process.pid, 'SIGTERM'); } catch (_) { try { process.emit('SIGTERM'); } catch (_2) {} }
  }
  function critical(tr) {
    const now = Date.now();
    const imminent = S.ratio >= 0.95; // about to be killed by the host
    if (cfg.restart && process.uptime() > 45 && ((imminent && critTicks >= 2) || critTicks >= 8)) {
      restartProcess(`memory stayed critical (${mb(S.used)} / ${mb(limitBytes())}, node ${mb(S.own)}, engines ${mb(S.kids)})`); return;
    }
    let target = null;
    if (tr) for (const k of tr.kids) if (/sing|xray|cloudflared/i.test(k.comm) && k.rss >= 30 * MB && (!target || k.rss > target.rss)) target = k;
    if (target && !imminent && now - lastKill > 45000 && S.kids >= S.own * 0.6) {
      lastKill = now; S.kills++;
      say(`CRITICAL ${mb(S.used)} / ${mb(limitBytes())}: restarting ${target.comm} (pid ${target.pid}, ${mb(target.rss)}); its supervisor starts it again in a few seconds.`);
      try { process.kill(target.pid, 'SIGKILL'); } catch (_) {}
      return;
    }
    if (now - lastLog > 30000) { lastLog = now; say(`CRITICAL ${mb(S.used)}: dropping connections to get below the limit.`); }
  }

  function tick() {
    let mu; try { mu = process.memoryUsage(); } catch (_) { return; }
    const tr = scanTree(mu.rss);
    const lim = limitBytes();
    const tree = mu.rss + (tr ? tr.kidsRss : 0);
    // the container counter also holds kernel/socket buffers (real) but maybe unrelated processes (not ours): credit at most 5% of the budget for it
    let used = tree; const cg = cgroupUsed(); if (cg > tree) used = tree + Math.min(cg - tree, lim * 0.05);
    const ratio = used / lim;
    S.used = used; S.own = mu.rss; S.kids = tr ? tr.kidsRss : 0; S.heap = mu.heapUsed; S.ratio = ratio;
    S.cpu = cpuNow(tr);
    // protection switched OFF: only measure. Nothing is trimmed, paused, dropped or restarted.
    if (!cfg.on) { stopCooling(); S.level = 0; S.shedding = false; S.stuckSince = 0; memShed = false; cpuHold = false; cpuSince = 0; hotTicks = 0; critTicks = 0; schedule(); return; }
    cpuGate();
    // hysteresis: step down one level only when clearly below the threshold, so it doesn't flicker on and off
    const up = ratio >= cfg.crit ? 3 : ratio >= cfg.hard ? 2 : ratio >= cfg.soft ? 1 : 0;
    const keep = S.level === 3 ? cfg.crit - 0.04 : S.level === 2 ? cfg.hard - 0.05 : S.level === 1 ? cfg.soft - 0.05 : 9;
    const prev = S.level;
    // going up to the "refuse new connections" level is a real decision, not a reflex to one busy instant:
    // a single tick over the line doesn't trigger it, two in a row (well under 2s) do. Coming back DOWN is never delayed.
    if (up >= 2 && prev < 2) { hotTicks++; if (hotTicks < 2) up2 = Math.min(up, 1); else up2 = up; } else { hotTicks = 0; up2 = up; }
    S.level = up2 > S.level ? up2 : (ratio < keep ? up2 : S.level);
    if (S.level >= 2 && prev < 2) { doGc(0); doTrim(S.level, 0); } // shed memory the instant we freeze, so it has the best chance of clearing fast
    // V8 sizes its heap from the machine's RAM, not from this budget: without a nudge the JS heap can grow far past 256 MB
    if (S.level >= 1) doTrim(1, 15000);
    if (S.level >= 2) doGc(S.level >= 3 ? 5000 : 30000);
    if (S.level === 2) doTrim(2, 3000);
    if (S.level >= 3) doTrim(3, 1000);
    const wasShed = memShed;
    memShed = cfg.shed && S.level >= 2;
    S.shedding = memShed || (cfg.shed && cpuHold);
    // refusing for 3 minutes means memory will not come down by itself (RSS rarely shrinks): restart cleanly
    if (!memShed) S.stuckSince = 0; else if (!S.stuckSince) S.stuckSince = Date.now();
    else if (cfg.restart && Date.now() - S.stuckSince > 180000 && process.uptime() > 120) { restartProcess('memory did not recover in 3 minutes'); return; }
    critTicks = S.level === 3 ? critTicks + 1 : 0;
    if (S.level === 3) critical(tr);
    cool(tr);
    const now = Date.now();
    if (S.level !== prev || memShed !== wasShed) {
      say(`level ${prev} -> ${S.level}: ${mb(used)} of ${mb(lim)} (node ${mb(S.own)}, heap ${mb(S.heap)}, engines ${mb(S.kids)})${memShed ? ' | refusing NEW connections until it drops' : ''}`);
      lastLog = now;
    } else if (S.level >= 1 && now - lastLog > 60000) {
      lastLog = now; say(`level ${S.level}: ${mb(used)} of ${mb(lim)} (node ${mb(S.own)}, engines ${mb(S.kids)}), refused ${S.shed} connections`);
    }
    schedule();
  }
  function schedule() {
    if (!timer) return;
    clearTimeout(timer); timer = setTimeout(tick, memShed ? 500 : (S.shedding || S.level >= 1 || S.cpu >= cfg.cpuLow) ? 1000 : 2000); if (timer.unref) timer.unref();
  }
  function start() {
    if (S.started || !cfg.enabled) return; S.started = true;
    getGc();
    say(`memory guard on: budget ${cfg.limitMb} MB (soft ${Math.round(cfg.soft * 100)}% / hard ${Math.round(cfg.hard * 100)}% / critical ${Math.round(cfg.crit * 100)}%)`);
    try { console.warn('[BUILD] server.js build ' + NX_BUILD); } catch (_) {}
    timer = setTimeout(tick, 2000); if (timer.unref) timer.unref();
  }
  /** call at every NEW incoming connection: true = refused (already destroyed). Loopback is never refused. */
  function shedSocket(sock) {
    if (!S.shedding) return false;
    try {
      const a = String(sock.remoteAddress || '');
      if (a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1') return false;
      S.shed++; sock.destroy(); return true;
    } catch (_) { return false; }
  }
  return { setRam: (ram) => {
      ram = Math.round(Number(ram) || 0); if (!(ram >= 128 && ram <= 1048576) || ram === cfg.ram) return;
      cfg.ram = ram; cfg.limitMb = Math.round(ram * 0.85); // leave room for the system itself
      if (cfg.on) env.GOMEMLIMIT = Math.max(48, Math.round(cfg.limitMb * 0.25)) + 'MiB';
      if (!env.NX_ENGINES) { if (ram <= 384) env.NX_LEAN = '1'; else delete env.NX_LEAN; }
      say(`server RAM set to ${ram} MB: budget ${cfg.limitMb} MB`);
    }, restart: (why) => restartProcess(why), setProtection: (on) => {
      const changed = cfg.on !== !!on; cfg.on = !!on; cfg.shed = cfg.on && envShed; cfg.restart = cfg.on && envRestart;
      if (!cfg.on) {
        stopCooling(); S.level = 0; S.shedding = false; S.stuckSince = 0; memShed = false; cpuHold = false; cpuSince = 0;
        if (ownGoLimit) delete env.GOMEMLIMIT;
      } else if (ownGoLimit && !env.GOMEMLIMIT) env.GOMEMLIMIT = Math.max(48, Math.round(cfg.limitMb * num(env.MEM_ENGINE_PCT, 25) / 100)) + 'MiB';
      if (changed) say(cfg.on ? 'protection ON: new connections pause while memory or CPU is too high' : 'protection OFF (panel switch): no pausing, dropping or self-restart. This server can run at very high usage and crash.');
    }, protection: () => cfg.on, ram: () => cfg.ram || 0, budget: () => cfg.limitMb, start, onTrim: (fn) => { if (typeof fn === 'function') trimmers.push(fn); }, shedSocket, shedding: () => S.shedding, stats: () => Object.assign({ limitMb: cfg.limitMb }, S) };
})();

// --- Embedded NOXEN Panel Assets ---
// --- Module: lib/tls-sni.js ---
/**
 * Extracts Server Name Indication (SNI) and ALPN from TLS ClientHello record buffer
 * RFC 5246 / RFC 8446 / RFC 7301 compliant binary parser
 */
function parseClientHello(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 42) {
    return { sni: null, alpn: [] };
  }

  try {
    if (buf[0] !== 0x16 || buf[1] !== 0x03) {
      return { sni: null, alpn: [] };
    }

    let offset = 5;
    if (buf[offset] !== 0x01) {
      return { sni: null, alpn: [] };
    }

    offset += 1 + 3 + 2 + 32;
    if (offset >= buf.length) return { sni: null, alpn: [] };

    const sessionIdLen = buf[offset];
    offset += 1 + sessionIdLen;
    if (offset + 2 > buf.length) return { sni: null, alpn: [] };

    const cipherSuitesLen = buf.readUInt16BE(offset);
    offset += 2 + cipherSuitesLen;
    if (offset + 1 > buf.length) return { sni: null, alpn: [] };

    const compMethodsLen = buf[offset];
    offset += 1 + compMethodsLen;
    if (offset + 2 > buf.length) return { sni: null, alpn: [] };

    const extTotalLen = buf.readUInt16BE(offset);
    offset += 2;
    const extLimit = Math.min(offset + extTotalLen, buf.length);

    let sni = null;
    const alpn = [];

    while (offset + 4 <= extLimit) {
      const extType = buf.readUInt16BE(offset);
      const extLen = buf.readUInt16BE(offset + 2);
      offset += 4;

      if (extType === 0x0000 && !sni) {
        // server_name
        if (offset + 2 <= extLimit) {
          const sniListLen = buf.readUInt16BE(offset);
          let sniOffset = offset + 2;
          const sniLimit = Math.min(sniOffset + sniListLen, extLimit);

          while (sniOffset + 3 <= sniLimit) {
            const nameType = buf[sniOffset];
            const nameLen = buf.readUInt16BE(sniOffset + 1);
            sniOffset += 3;

            if (nameType === 0x00 && sniOffset + nameLen <= buf.length) {
              sni = buf.toString('utf8', sniOffset, sniOffset + nameLen);
              break;
            }
            sniOffset += nameLen;
          }
        }
      } else if (extType === 0x0010) {
        // ALPN (Application-Layer Protocol Negotiation)
        if (offset + 2 <= extLimit) {
          const alpnListLen = buf.readUInt16BE(offset);
          let aOffset = offset + 2;
          const aLimit = Math.min(aOffset + alpnListLen, extLimit);
          while (aOffset + 1 <= aLimit) {
            const pLen = buf[aOffset];
            aOffset++;
            if (aOffset + pLen <= aLimit) {
              alpn.push(buf.toString('utf8', aOffset, aOffset + pLen));
            }
            aOffset += pLen;
          }
        }
      }

      offset += extLen;
    }

    return { sni, alpn };
  } catch {
    return { sni: null, alpn: [] };
  }
}

function parseClientHelloSni(buf) {
  return parseClientHello(buf).sni;
}

function parseClientHelloAlpn(buf) {
  return parseClientHello(buf).alpn;
}

// --- Module: lib/logger.js ---
const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  electric: '\x1b[38;5;39m',
  navy: '\x1b[38;5;25m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  white: '\x1b[37m'
};

class Logger {
  static quiet = false;

  static banner() {
    if (this.quiet) return;
    console.log(`${ANSI.cyan}================================================================${ANSI.reset}`);
    console.log(`${ANSI.bold}${ANSI.electric}  PANEL ${ANSI.white}• Running on ${bkPlatformName()}${ANSI.reset}`);
    console.log(`${ANSI.cyan}================================================================${ANSI.reset}\n`);
  }

  static renewNotice() {}

  static info(msg) {
    if (!this.quiet) console.log(`${ANSI.cyan}[i] ${msg}${ANSI.reset}`);
  }

  static success(msg) {
    if (!this.quiet) console.log(`${ANSI.green}[OK] ${msg}${ANSI.reset}`);
  }

  static warn(msg) {
    if (!this.quiet || this.showWarn !== false) console.log(`${ANSI.yellow}[!] ${msg}${ANSI.reset}`);
  }

  static error(msg) {
    console.error(`${ANSI.red}[X] ${msg}${ANSI.reset}`);
  }

  static step(msg) {
    if (!this.quiet) console.log(`${ANSI.electric}==> ${msg}${ANSI.reset}`);
  }

  static item(label, val) {
    if (!this.quiet) {
      console.log(`  ${ANSI.cyan}${label.padEnd(18)}:${ANSI.reset} ${ANSI.white}${val}${ANSI.reset}`);
    }
  }

  static section(title) {
    if (!this.quiet) {
      console.log(`\n${ANSI.bold}${ANSI.electric}--- ${title} ---${ANSI.reset}`);
    }
  }
}

// Logging: quiet by default (only errors, warnings and the panel address). LOG_LEVEL=info|debug turns the normal output on; LOG_LEVEL=silent also hides warnings.
(function () {
  const lv = String(process.env.LOG_LEVEL || '').trim().toLowerCase();
  Logger.quiet = !['info', 'debug', 'verbose'].includes(lv);
  Logger.showWarn = !['silent', 'none', 'off'].includes(lv);
})();
// --- Module: lib/config.js ---
// BK_FIX3_APPLIED
// BK_REPLIT_APPLIED
function bkOnReplit() {
  return !!(process.env.REPLIT_DEPLOYMENT || process.env.REPL_ID || process.env.REPLIT_DOMAINS || process.env.REPLIT_DEV_DOMAIN);
}
function bkOnRailway() {
  return !!(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_SERVICE_ID || process.env.RAILWAY_PUBLIC_DOMAIN);
}
/** Replit / Railway: public edge terminates TLS on 443 and forwards plain HTTP to PORT. */
// NOXEN hosts: more platforms (added). Edge hosts terminate TLS on 443 and forward plain HTTP to PORT.
// NOXEN hosts (Pterodactyl: Wispbyte, Bot-Hosting.net, ...) give a direct TCP port, so they stay "self-hosted" (no edge).
function bkOnRender() { return !!(process.env.RENDER || process.env.RENDER_EXTERNAL_HOSTNAME || process.env.RENDER_SERVICE_ID); }
function bkOnKoyeb() { return !!(process.env.KOYEB_PUBLIC_DOMAIN || process.env.KOYEB_APP_NAME || process.env.KOYEB_SERVICE_NAME); }
function bkOnFly() { return !!(process.env.FLY_APP_NAME || process.env.FLY_MACHINE_ID); }
function bkOnHfSpace() { return !!(process.env.SPACE_ID || process.env.SPACE_HOST); }
function bkOnPterodactyl() {
  const e = process.env;
  return !!(e.P_SERVER_UUID || e.P_SERVER_LOCATION || e.PTERODACTYL_ENV || (e.SERVER_PORT && e.SERVER_IP && /^\/home\/container\/?$/.test(String(e.HOME || process.cwd()))));
}
/** EDGE_HOST=1 forces "HTTPS edge on 443" mode for any other platform; EDGE_HOST=0 forces direct-port mode. */
function bkEdgeOverride() {
  const v = process.env.EDGE_HOST; if (v === undefined || v === '') return null;
  return /^(1|true|yes|on)$/i.test(String(v));
}
function bkOnEdgeHost() {
  const o = bkEdgeOverride(); if (o !== null) return o;
  return bkOnReplit() || bkOnRailway() || bkOnRender() || bkOnKoyeb() || bkOnFly() || bkOnHfSpace();
}
function bkPlatformName() {
  if (bkOnReplit()) return 'Replit';
  if (bkOnRailway()) return 'Railway';
  if (bkOnRender()) return 'Render';
  if (bkOnKoyeb()) return 'Koyeb';
  if (bkOnFly()) return 'Fly.io';
  if (bkOnHfSpace()) return 'Hugging Face Space';
  if (bkOnPterodactyl()) {
    const h = String(process.env.SERVER_HOST || process.env.P_SERVER_LOCATION || process.env.HOSTNAME || '').toLowerCase();
    return /wisp/.test(h) ? 'Wispbyte' : (/bot-?hosting/.test(h) ? 'Bot-Hosting' : 'Pterodactyl host');
  }
  return 'Self-hosted';
}
/** Public hostname the platform itself gives this app (edge hosts only). */
function bkEdgeDomain() {
  const e = process.env;
  const list = [e.RENDER_EXTERNAL_HOSTNAME, e.KOYEB_PUBLIC_DOMAIN, e.FLY_APP_NAME ? e.FLY_APP_NAME + '.fly.dev' : '', e.SPACE_HOST];
  for (const v of list) { const h = normalizeHost(v); if (h) return h; }
  return '';
}
/** Public (non-private, non-wildcard) IPv4: Pterodactyl's SERVER_IP is the allocation IP, usually the address clients must use. */
function bkPublicIpv4(v) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(v || '').trim()); if (!m) return '';
  const a = m.slice(1).map(Number); if (a.some((n) => n > 255)) return '';
  if (a[0] === 0 || a[0] === 10 || a[0] === 127 || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168) || (a[0] === 169 && a[1] === 254) || (a[0] === 100 && a[1] >= 64 && a[1] <= 127) || a[0] >= 224) return '';
  return a.join('.');
}
/** Published Replit app domain from REPLIT_DOMAINS (custom domain first, then *.replit.app; never the private *.replit.dev). */
function bkReplitDomain() {
  if (!process.env.REPLIT_DEPLOYMENT) return '';
  const list = String(process.env.REPLIT_DOMAINS || '').split(',').map((d) => normalizeHost(d)).filter(Boolean);
  return list.find((d) => !d.endsWith('.replit.app') && !d.endsWith('.replit.dev')) || list.find((d) => d.endsWith('.replit.app')) || '';
}
/** Platform default hostnames: a relay / custom domain the visitor used beats these. */
function bkIsPlatformHost(h) { return /(^|\.)(up\.railway\.app|replit\.app|replit\.dev|onrender\.com|koyeb\.app|fly\.dev|hf\.space)$/.test(String(h || '')); }
/** Normalize "https://Name.example.com:443/path" -> "name.example.com" (IPv6 literals kept). */
function normalizeHost(v) {
  let h = String(v || '').trim();
  if (!h) return '';
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0].split('?')[0].split('#')[0];
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  if ((h.match(/:/g) || []).length === 1) h = h.split(':')[0];
  return h.toLowerCase();
}
function isIpLiteral(h) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':') || h.startsWith('[');
}
// BK_PROTOCOLS_APPLIED: every path / gRPC service routed on the single public port
const BK_P = '/v1-';
const BK_PATHS = {
  vlessWs: BK_P + 'ws',
  vmessWs: BK_P + 'vmess',
  trojanWs: BK_P + 'trojan',
  vlessHu: BK_P + 'httpupgrade',
  vmessHu: BK_P + 'vmess-hu',
  trojanHu: BK_P + 'trojan-hu',
  xhttp: BK_P + 'xhttp',
  ssWs: BK_P + 'ss',
  grpcService: BK_P.slice(1) + 'grpc'
};
const BK_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Short, non-secret form of a credential for logs. */
function bkMask(v) { v = String(v || ''); return v ? v.slice(0, 4) + '…' + '(' + v.length + ' chars)' : '(empty)'; }
/** Shadowsocks 2022 methods need a base64 key of an exact length. */
function bkSs2022KeyLen(method) { return /^2022-blake3-aes-128-gcm$/i.test(method) ? 16 : (/^2022-blake3-/i.test(method) ? 32 : 0); }

/**
 * Default configuration template for NOXEN
 */
const DEFAULT_CONFIG = {
  brand: 'NOXEN',
  product: 'NOXEN',
  tagline: 'One port. Many paths. NOXEN.',
  sponsorUrl: '',
  sponsorName: '',
  publicPort: parseInt(process.env.PORT || process.env.SERVER_PORT || '8080', 10) || 8080,
  panelPath: 'noxen',
  dataDirHint: '/data',
  uuid: '',
  domain: '',
  forceHost: '',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || process.env.SUB_BASE_URL || '',
  subBase: process.env.SUB_BASE || '',
  forceHttps: process.env.FORCE_HTTPS === 'true' || false,
  allowLocalHostLinks: false,
  nodePrefix: 'NOXEN - ',
  sniHy2: 'www.google.com',
  massProxyUrl: 'https://www.gstatic.com',
  enable: {
    hysteria2: false,
    vlessWs: true,
    vlessWsTls: true,
    vlessHttpUpgrade: true,
    vmessHttpUpgrade: true,
    trojanHttpUpgrade: true,
    vlessXhttp: false,
    vlessGrpc: true,
    vlessGrpcTls: true,
    trojanWs: true,
    trojanWsTls: true,
    ssWs: false,
    trojanGrpcTls: true,
    vmessWsTls: true,
    vmessWs: true,
    reality: true,
    shadowTlsVless: false,
    shadowsocks: true,
    wireguard: true,
    tuic: false,
    socks: false,
    httpProxy: false,
    argo: false
  },
  argo: {
    domain: '',
    auth: '',
    localPort: 8001
  },
  reality: {
    target: 'www.microsoft.com',
    targetPort: 443,
    shortId: ''
  },
  shadowTls: {
    sni: 'www.microsoft.com',
    password: ''
  },
  shadowsocks: {
    method: 'aes-256-gcm',
    password: ''
  },
  wireguard: {
    port: 51820,
    serverIp: '10.66.66.1/24',
    clientIp: '10.66.66.2/32',
    mtu: 1420
  },
  tuic: {
    port: 8443,
    congestionController: 'bbr'
  },
  socks: {
    user: '',
    pass: ''
  },
  httpProxy: {
    user: '',
    pass: ''
  },
  singBoxVersion: '1.11.15',
  xrayVersion: '',
  panelToken: '',
  cpuLimitPercent: null,
  quietConsoleAfterMs: 180000,
  channelUrl: ''
};

/**
 * Determine suitable writable data directory for Railway (volume) or local
 */
function resolveDataDir(hint = '/data') { // BK_ZEROCONF_APPLIED
  const tryDir = (dir) => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      const probe = path.join(dir, '.bk-write-test');
      fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe);
      return true;
    } catch { return false; }
  };
  const candidates = [
    [process.env.BK_DATA_DIR || process.env.FILE_PATH, 'BK_DATA_DIR'],
    [process.env.RAILWAY_VOLUME_MOUNT_PATH, 'Railway volume (RAILWAY_VOLUME_MOUNT_PATH)'],
    [hint, 'default ' + hint],
    [path.join(process.cwd(), 'bk-data'), './bk-data fallback'],
    [path.join(__dirname, 'bk-data'), 'app-dir bk-data fallback'],
    [path.join(os.tmpdir(), 'bk-data'), 'temp-dir fallback']
  ];
  for (const [dir, source] of candidates) {
    if (dir && tryDir(dir)) { resolveDataDir.info = { dir, source }; return dir; }
  }
  const dir = path.join(os.tmpdir(), 'bk-data');
  resolveDataDir.info = { dir, source: 'temp-dir fallback (not writable?)' };
  return dir;
}

/**
 * Merge user runtime config with environment variables and defaults
 */
// settings saved from the panel (Settings card) live in the data folder and win over everything else
const NX_PORT_KEYS = { reality: 'NX_REALITY_PORT', hy2: 'NX_HY2_PORT', tuic: 'NX_TUIC_PORT', wg: 'NX_WG_PORT' };
const NX_UI_KEYS = ['PANEL_PATH', 'ADMIN_2FA', 'DOMAIN', 'GITHUB_TOKEN', 'BACKUP_KEY', 'NX_ENGINES', 'PANEL_PORT', 'RAM_MB', 'NX_MEM_OFF', ...Object.values(NX_PORT_KEYS)];
/** can this program listen on that port right now? (asks a tiny helper process, because startup is synchronous) */
function nxPortFree(port) {
  return require('child_process').spawnSync(process.execPath, ['-e', `require('net').createServer().on('error',()=>process.exit(1)).listen(${Number(port) | 0},'0.0.0.0',()=>process.exit(0))`], { timeout: 8000 }).status === 0;
}
function nxLoadSettings(dir) {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    for (const k of NX_UI_KEYS) if (typeof saved[k] === 'string') { if (saved[k]) process.env[k] = saved[k]; else delete process.env[k]; }
  } catch (_) {}
  if (process.env.RAM_MB) NxMem.setRam(process.env.RAM_MB);
  { const memOff = /^(1|on|true|yes)$/i.test(String(process.env.NX_MEM_OFF || '')); NxMem.setProtection(!memOff); try { NxGov.setForceOff(memOff); } catch (_) {} }
  if (process.env.NX_ENGINES === 'off') process.env.NX_LEAN = '1'; else if (process.env.NX_ENGINES === 'on') delete process.env.NX_LEAN;
  const want = parseInt(process.env.PANEL_PORT, 10);
  if (want > 0 && !(bkOnPterodactyl() && process.env.SERVER_PORT)) { // those hosts only route the port they assigned
    if (nxPortFree(want)) process.env.PORT = String(want); else console.warn('[!] Port ' + want + ' cannot be used here: keeping the normal port.');
  }
}
const NX_WEB_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/plain, */*', 'accept-language': 'en-US,en;q=0.9', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' };
async function nxWebFetch(base, opts) {
  const res = await fetch(base + '/api/v1/events', opts);
  return res.status === 404 ? fetch(base + '/_cluster/v1/sync', opts) : res; // main server not updated yet
}
function nxTotpStep(secret, code, after = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const now = Math.floor(Date.now() / 30000);
  for (const step of [now - 1, now, now + 1]) {
    const msg = Buffer.alloc(8); msg.writeUInt32BE(step, 4);
    const h = crypto.createHmac('sha1', key).update(msg).digest();
    const n = String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
    if (step > after && String(code || '').replace(/\s/g, '') === n) return step;
  }
  return 0;
}

function buildConfig(userOverrides = {}) {
  const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));

  // Merge direct overrides
  if (userOverrides && typeof userOverrides === 'object') {
    for (const [key, val] of Object.entries(userOverrides)) {
      if (val !== undefined && val !== null) {
        if (typeof val === 'object' && !Array.isArray(val) && cfg[key] && typeof cfg[key] === 'object') {
          cfg[key] = { ...cfg[key], ...val };
        } else {
          cfg[key] = val;
        }
      }
    }
  }

  // Environment variables overrides
  nxLoadSettings(resolveDataDir(cfg.dataDirHint));
  const env = process.env;
  const parseBool = (v, defaultVal) => (v !== undefined ? v === '1' || v === 'true' : defaultVal);

  if (env.PORT || env.SERVER_PORT || env.SB_PORT) {
    const parsedPort = parseInt(env.PORT || env.SERVER_PORT || env.SB_PORT, 10);
    if (!isNaN(parsedPort) && parsedPort > 0) {
      cfg.publicPort = parsedPort;
    }
  } else if (bkOnHfSpace()) cfg.publicPort = 7860; // Hugging Face Spaces only route to 7860
  if (env.UUID || env.SB_UUID) cfg.uuid = env.UUID || env.SB_UUID;
  if (env.DOMAIN || env.SB_DOMAIN) cfg.domain = env.DOMAIN || env.SB_DOMAIN;
  if (env.FORCE_HOST || env.CFIP) cfg.forceHost = env.FORCE_HOST || env.CFIP;
  if (env.ALLOW_LOCALHOST_LINKS !== undefined) cfg.allowLocalHostLinks = parseBool(env.ALLOW_LOCALHOST_LINKS, false);
  if (env.PANEL_PATH || env.SUB_PATH) cfg.panelPath = (env.PANEL_PATH || env.SUB_PATH).replace(/^\//, '');
  if (env.NODE_PREFIX) cfg.nodePrefix = env.NODE_PREFIX;
  if (env.PANEL_TOKEN) cfg.panelToken = env.PANEL_TOKEN;
  if (env.SNI_HY2 || env.SB_SNI) cfg.sniHy2 = env.SNI_HY2 || env.SB_SNI;
  if (env.MASS_PROXY_URL || env.SB_MASS_PROXY) cfg.massProxyUrl = env.MASS_PROXY_URL || env.SB_MASS_PROXY;

  // Protocol enable switches via env
  if (env.ENABLE_HYSTERIA2 !== undefined) cfg.enable.hysteria2 = parseBool(env.ENABLE_HYSTERIA2, cfg.enable.hysteria2);
  if (env.ENABLE_VLESS_WS !== undefined) cfg.enable.vlessWs = parseBool(env.ENABLE_VLESS_WS, cfg.enable.vlessWs);
  if (env.ENABLE_HTTPUPGRADE !== undefined) cfg.enable.vlessHttpUpgrade = parseBool(env.ENABLE_HTTPUPGRADE, cfg.enable.vlessHttpUpgrade);
  if (env.ENABLE_XHTTP !== undefined) cfg.enable.vlessXhttp = parseBool(env.ENABLE_XHTTP, cfg.enable.vlessXhttp);
  else if (bkOnEdgeHost()) cfg.enable.vlessXhttp = true;
  if (env.XRAY_VERSION) cfg.xrayVersion = String(env.XRAY_VERSION).trim().replace(/^v/i, '');
  if (env.ENABLE_REALITY !== undefined) cfg.enable.reality = parseBool(env.ENABLE_REALITY, cfg.enable.reality);
  if (env.ENABLE_VLESS_GRPC !== undefined) cfg.enable.vlessGrpc = parseBool(env.ENABLE_VLESS_GRPC, cfg.enable.vlessGrpc);
  // BK_PROTOCOLS_APPLIED: per-type switches (all share the one public PORT)
  const bkSw = { ENABLE_VLESS_WS_TLS: 'vlessWsTls', ENABLE_VMESS_WS: 'vmessWs', ENABLE_VMESS_WS_TLS: 'vmessWsTls',
    ENABLE_VLESS_GRPC_TLS: 'vlessGrpcTls', ENABLE_TROJAN_GRPC_TLS: 'trojanGrpcTls', ENABLE_TROJAN_WS_TLS: 'trojanWsTls',
    ENABLE_VMESS_HTTPUPGRADE: 'vmessHttpUpgrade', ENABLE_TROJAN_HTTPUPGRADE: 'trojanHttpUpgrade', ENABLE_SS_WS: 'ssWs' };
  for (const [k, f] of Object.entries(bkSw)) if (env[k] !== undefined) cfg.enable[f] = parseBool(env[k], cfg.enable[f]);
  if (env.ENABLE_TROJAN_WS !== undefined || env.ENABLE_TROJAN !== undefined) {
    cfg.enable.trojanWs = parseBool(env.ENABLE_TROJAN_WS !== undefined ? env.ENABLE_TROJAN_WS : env.ENABLE_TROJAN, cfg.enable.trojanWs);
  }
  if (env.ENABLE_SHADOWTLS_VLESS !== undefined) cfg.enable.shadowTlsVless = parseBool(env.ENABLE_SHADOWTLS_VLESS, cfg.enable.shadowTlsVless);
  if (env.ENABLE_SS !== undefined) cfg.enable.shadowsocks = parseBool(env.ENABLE_SS, cfg.enable.shadowsocks);
  if (env.ENABLE_WIREGUARD !== undefined || env.ENABLE_WG !== undefined) {
    cfg.enable.wireguard = parseBool(env.ENABLE_WIREGUARD !== undefined ? env.ENABLE_WIREGUARD : env.ENABLE_WG, cfg.enable.wireguard);
  }
  if (env.ENABLE_TUIC !== undefined) cfg.enable.tuic = parseBool(env.ENABLE_TUIC, cfg.enable.tuic);
  if (env.ENABLE_SOCKS !== undefined) cfg.enable.socks = parseBool(env.ENABLE_SOCKS, cfg.enable.socks);
  if (env.ENABLE_HTTP_PROXY !== undefined) cfg.enable.httpProxy = parseBool(env.ENABLE_HTTP_PROXY, cfg.enable.httpProxy);
  if (env.ENABLE_ARGO !== undefined) cfg.enable.argo = parseBool(env.ENABLE_ARGO, cfg.enable.argo);

  if (env.WG_PORT) cfg.wireguard.port = parseInt(env.WG_PORT, 10);
  if (env.WG_SERVER_IP) cfg.wireguard.serverIp = env.WG_SERVER_IP;
  if (env.WG_CLIENT_IP) cfg.wireguard.clientIp = env.WG_CLIENT_IP;

  if (env.TUIC_PORT) cfg.tuic.port = parseInt(env.TUIC_PORT, 10);
  if (env.TUIC_CC) cfg.tuic.congestionController = env.TUIC_CC;

  if (env.ARGO_DOMAIN) cfg.argo.domain = env.ARGO_DOMAIN;
  if (env.ARGO_AUTH) cfg.argo.auth = env.ARGO_AUTH;
  if (env.ARGO_PORT) cfg.argo.localPort = parseInt(env.ARGO_PORT, 10);

  if (env.REALITY_TARGET) cfg.reality.target = env.REALITY_TARGET;
  if (env.REALITY_TARGET_PORT) cfg.reality.targetPort = parseInt(env.REALITY_TARGET_PORT, 10);
  if (env.REALITY_SHORT_ID) cfg.reality.shortId = env.REALITY_SHORT_ID;

  if (env.SHADOWTLS_SNI) cfg.shadowTls.sni = env.SHADOWTLS_SNI;
  if (env.SHADOWTLS_PASSWORD) cfg.shadowTls.password = env.SHADOWTLS_PASSWORD;

  if (env.SS_METHOD) cfg.shadowsocks.method = env.SS_METHOD;
  if (env.SS_PASSWORD) cfg.shadowsocks.password = env.SS_PASSWORD;

  if (env.CPU_LIMIT_PERCENT) cfg.cpuLimitPercent = parseInt(env.CPU_LIMIT_PERCENT, 10);

  // Public hostname: DOMAIN / FORCE_HOST win, then Railway's generated domain. Never fall back to an
  // egress IP on Railway (the edge routes by hostname only; an IP link can never connect).
  // Replit: REPLIT_DOMAINS (published app only). Railway: RAILWAY_PUBLIC_DOMAIN.
  cfg.domain = normalizeHost(cfg.domain) || bkReplitDomain() || normalizeHost(env.RAILWAY_PUBLIC_DOMAIN) || normalizeHost(env.RAILWAY_STATIC_URL) || bkEdgeDomain() || '';
  cfg.forceHost = normalizeHost(cfg.forceHost) || '';

  // Data paths
  const dataDir = resolveDataDir(cfg.dataDirHint);
  const paths = {
    dataDir,
    stateFile: path.join(dataDir, 'state.json'),
    binDir: path.join(dataDir, 'bin'),
    certDir: path.join(dataDir, 'cert'),
    certPath: path.join(dataDir, 'cert', 'cert.pem'),
    keyPath: path.join(dataDir, 'cert', 'key.pem'),
    singboxBin: path.join(dataDir, 'bin', os.platform() === 'win32' ? 'sing-box.exe' : 'sing-box'),
    singboxConfig: path.join(dataDir, 'sing-box.json'),
    singboxLog: (/^(1|true|yes|on)$/i.test(String(process.env.KEEP_ENGINE_LOGS || ''))) ? path.join(dataDir, 'sing-box.log') : os.devNull, // engine logs are discarded unless KEEP_ENGINE_LOGS=true
    xrayBin: path.join(dataDir, 'bin', os.platform() === 'win32' ? 'xray.exe' : 'xray'),
    xrayConfig: path.join(dataDir, 'xray.json'),
    xrayLog: (/^(1|true|yes|on)$/i.test(String(process.env.KEEP_ENGINE_LOGS || ''))) ? path.join(dataDir, 'xray.log') : os.devNull,
    cloudflaredBin: path.join(dataDir, 'bin', os.platform() === 'win32' ? 'cloudflared.exe' : 'cloudflared'),
    cloudflaredLog: path.join(dataDir, 'cloudflared.log')
  };

  return {
    ...cfg,
    paths
  };
}

// --- Module: lib/ports.js ---
/**
 * Finds an available TCP port on localhost (127.0.0.1)
 */
function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : null;
      srv.close((err) => {
        if (err) return reject(err);
        if (!port) return reject(new Error('Failed to resolve ephemeral port'));
        resolve(port);
      });
    });
  });
}

/**
 * Allocates multiple distinct free local ports
 */
async function allocatePorts(count = 1) {
  const ports = [];
  for (let i = 0; i < count; i++) {
    // Small delay ensures OS port reclamation doesn't return same port
    const p = await findFreePort();
    ports.push(p);
  }
  return count === 1 ? ports[0] : ports;
}

// --- Module: lib/state.js ---
function deriveX25519PublicKey(privBase64) {
  try {
    if (!privBase64 || typeof privBase64 !== 'string') return null;
    const privBuf = Buffer.from(privBase64.trim(), 'base64');
    if (privBuf.length !== 32) return null;
    const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), privBuf]);
    const keyObj = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
    return crypto.createPublicKey(keyObj).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
  } catch {
    return null;
  }
}

class StateManager {
  constructor(paths, initialConfig) {
    this.paths = paths;
    this.config = initialConfig;
    this.state = {
      uuid: '',
      hy2Password: '',
      hy2ObfsPassword: '',
      realityPrivateKey: '',
      realityPublicKey: '',
      realityShortId: '',
      shadowTlsPassword: '',
      shadowsocksPassword: '',
      wireguardPrivateKey: '',
      wireguardPublicKey: '',
      wireguardClientPrivateKey: '',
      wireguardClientPublicKey: '',
      publicIp: '',
      links: [],
      clashYaml: '',
      singboxJson: '',
      xrayJson: '',
      base64Sub: '',
      updatedAt: null
    };
  }

  loadOrCreate() {
    try {
      fs.mkdirSync(this.paths.dataDir, { recursive: true });
      if (fs.existsSync(this.paths.stateFile)) {
        const raw = fs.readFileSync(this.paths.stateFile, 'utf8');
        const parsed = JSON.parse(raw);
        this.state = { ...this.state, ...parsed };
      }
    } catch (err) {
      Logger.warn(`Failed to read existing state.json: ${err.message}. Generating fresh state.`);
    }

    // UUID: Config (env UUID) -> Persisted state -> Generate
    if (this.config.uuid) {
      const raw = String(this.config.uuid).trim();
      if (BK_UUID_RE.test(raw)) {
        this.state.uuid = raw.toLowerCase();
      } else {
        // sing-box rejects non-UUID ids (the whole config would fail): derive a stable UUID from the value instead.
        const h = crypto.createHash('sha256').update(raw).digest();
        h[6] = (h[6] & 0x0f) | 0x40; h[8] = (h[8] & 0x3f) | 0x80;
        const x = h.subarray(0, 16).toString('hex');
        this.state.uuid = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
        Logger.warn('UUID env value is not a valid UUID (xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx); using a stable UUID derived from it.');
      }
    } else if (!this.state.uuid || !BK_UUID_RE.test(this.state.uuid)) {
      this.state.uuid = crypto.randomUUID();
    }

    // Hysteria2 credentials
    this.state.hy2Password = this.state.uuid;
    if (!this.state.hy2ObfsPassword) {
      this.state.hy2ObfsPassword = crypto.randomBytes(8).toString('hex');
    }

    // ShadowTLS credentials
    if (this.config.shadowTls.password) {
      this.state.shadowTlsPassword = this.config.shadowTls.password;
    } else if (!this.state.shadowTlsPassword) {
      this.state.shadowTlsPassword = crypto.randomBytes(12).toString('hex');
    }

    // Shadowsocks credentials
    if (this.config.shadowsocks.password) {
      this.state.shadowsocksPassword = this.config.shadowsocks.password;
    } else if (!this.state.shadowsocksPassword) {
      this.state.shadowsocksPassword = crypto.randomBytes(16).toString('base64url');
    }
    // Shadowsocks 2022 needs a base64 key of exactly 16/32 bytes
    const ssKeyLen = bkSs2022KeyLen(this.config.shadowsocks.method || '');
    if (ssKeyLen) {
      let ok = false;
      try { ok = /^[A-Za-z0-9+/]+={0,2}$/.test(this.state.shadowsocksPassword) && Buffer.from(this.state.shadowsocksPassword, 'base64').length === ssKeyLen; } catch (_) {}
      if (!ok) {
        if (this.config.shadowsocks.password) Logger.warn(`SS_PASSWORD is not a base64 ${ssKeyLen}-byte key (required by ${this.config.shadowsocks.method}); using a generated key.`);
        this.state.ssKey2022 = (this.state.ssKey2022 && Buffer.from(this.state.ssKey2022, 'base64').length === ssKeyLen) ? this.state.ssKey2022 : crypto.randomBytes(ssKeyLen).toString('base64');
        this.state.shadowsocksPassword = this.state.ssKey2022;
      }
    }

    // Reality shortId (only if enabled)
    if (!(this.config.enable && this.config.enable.reality)) {
      this.state.realityShortId = '';
    } else if (this.config.reality.shortId) {
      this.state.realityShortId = this.config.reality.shortId;
    } else if (!this.state.realityShortId) {
      this.state.realityShortId = crypto.randomBytes(4).toString('hex');
    }

    if (this.config.enable && this.config.enable.wireguard) {
    // WireGuard keypairs (Server & Client)
    const isValidKey = (k) => typeof k === 'string' && k.trim().length >= 40;
    let srvPriv = this.state.wireguardPrivateKey;
    let srvPub = this.state.wireguardPublicKey;
    let cliPriv = this.state.wireguardClientPrivateKey;
    let cliPub = this.state.wireguardClientPublicKey;

    if (!isValidKey(srvPriv) || !isValidKey(srvPub)) {
      try {
        const srv = crypto.generateKeyPairSync('x25519');
        srvPriv = srv.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64');
        srvPub = srv.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
      } catch (err) {
        Logger.warn(`Failed to generate WireGuard server keypair: ${err.message}`);
      }
    } else {
      const derived = deriveX25519PublicKey(srvPriv);
      if (derived) srvPub = derived;
    }

    if (!isValidKey(cliPriv) || !isValidKey(cliPub)) {
      try {
        const cli = crypto.generateKeyPairSync('x25519');
        cliPriv = cli.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64');
        cliPub = cli.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
      } catch (err) {
        Logger.warn(`Failed to generate WireGuard client keypair: ${err.message}`);
      }
    } else {
      const derived = deriveX25519PublicKey(cliPriv);
      if (derived) cliPub = derived;
    }

    this.state.wireguardPrivateKey = srvPriv;
    this.state.wireguardPublicKey = srvPub;
    this.state.wireguardClientPrivateKey = cliPriv;
    this.state.wireguardClientPublicKey = cliPub;
    } else {
      this.state.wireguardPrivateKey = '';
      this.state.wireguardPublicKey = '';
      this.state.wireguardClientPrivateKey = '';
      this.state.wireguardClientPublicKey = '';
    }

    this.save();
    return this.state;
  }

  setRealityKeys(privateKey, publicKey) {
    this.state.realityPrivateKey = privateKey;
    this.state.realityPublicKey = publicKey;
    this.save();
  }

  setWireGuardKeys(serverPriv, serverPub, clientPriv, clientPub) {
    this.state.wireguardPrivateKey = serverPriv;
    this.state.wireguardPublicKey = serverPub;
    this.state.wireguardClientPrivateKey = clientPriv;
    this.state.wireguardClientPublicKey = clientPub;
    this.save();
  }

  setLinks(links, clashYaml = '', singboxJson = '', xrayJson = '') {
    this.state.links = links;
    this.state.clashYaml = clashYaml;
    this.state.singboxJson = singboxJson;
    this.state.xrayJson = xrayJson;
    this.state.base64Sub = Buffer.from(links.join('\n')).toString('base64');
    this.save();
  }

  setPublicIp(ip) {
    this.state.publicIp = ip;
    this.save();
  }

  save() {
    try {
      this.state.updatedAt = new Date().toISOString();
      fs.mkdirSync(this.paths.dataDir, { recursive: true });
      fs.writeFileSync(this.paths.stateFile, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (err) {
      Logger.warn(`Could not save state.json: ${err.message}`);
    }
  }
}

StateManager.deriveX25519PublicKey = deriveX25519PublicKey;

// --- Module: lib/binaries.js ---
/**
 * Normalizes system architecture to sing-box and xray standard
 */
function getNormalizedArch() {
  const arch = os.arch();
  if (arch === 'arm64' || arch === 'aarch64') {
    return { sb: 'arm64', xray: 'arm64-v8a', cf: 'arm64' };
  }
  return { sb: 'amd64', xray: '64', cf: 'amd64' };
}

/**
 * Checks free disk space in megabytes using df -m if on Linux
 */
function checkDiskSpaceMb(dir) {
  if (os.platform() !== 'linux') return 1024; // assume OK on dev machines
  try {
    const res = spawnSync('df', ['-m', dir], { encoding: 'utf8', timeout: 3000 });
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.trim().split('\n');
      if (lines.length >= 2) {
        const parts = lines[1].trim().split(/\s+/);
        const avail = parseInt(parts[3], 10);
        if (!isNaN(avail)) return avail;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Download a file with timeout and streaming
 */
async function downloadToFile(url, destPath) {
  const tempPath = `${destPath}.tmp_${Date.now()}`;
  const writer = fs.createWriteStream(tempPath);

  try {
    const resp = await axios({
      method: 'get',
      url,
      responseType: 'stream',
      timeout: 60000,
      headers: {
        'User-Agent': 'NOXEN/1.0'
      }
    });

    await new Promise((resolve, reject) => {
      resp.data.pipe(writer);
      writer.on('finish', resolve);
      writer.on('error', reject);
    });

    fs.renameSync(tempPath, destPath);
    if (os.platform() !== 'win32') {
      fs.chmodSync(destPath, 0o755);
    }
    return true;
  } catch (err) {
    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch {}
    throw err;
  }
}

/** Extract a single file (by base name) from a .zip without external tools (Railway images may lack unzip). */
function extractFromZip(zipPath, wantNames) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip: end of central directory not found');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('zip: bad central directory');
    const method = buf.readUInt16LE(off + 10);
    const crc = buf.readUInt32LE(off + 16) >>> 0;
    const csize = buf.readUInt32LE(off + 20);
    const usize = buf.readUInt32LE(off + 24);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nlen);
    off += 46 + nlen + elen + clen;
    const base = name.split('/').pop();
    if (!wantNames.includes(base)) continue;
    if (buf.readUInt32LE(lho) !== 0x04034b50) throw new Error('zip: bad local header');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('zip: unsupported compression method ' + method);
    if (data.length !== usize) throw new Error('zip: size mismatch for ' + base);
    if (typeof zlib.crc32 === 'function' && (zlib.crc32(data) >>> 0) !== crc) throw new Error('zip: CRC mismatch for ' + base);
    return { name: base, data };
  }
  return null;
}

/** Fetch "<url>.dgst" (Xray release format) and return the SHA-256 hex, or null if unavailable. */
async function fetchSha256Digest(url) {
  try {
    const r = await axios.get(url + '.dgst', { timeout: 20000, responseType: 'text', headers: { 'User-Agent': 'NOXEN/1.0' } });
    const m = /SHA2?-?256[^=]*=\s*([0-9a-f]{64})/i.exec(String(r.data || ''));
    return m ? m[1].toLowerCase() : null;
  } catch (_) {
    return null;
  }
}

class BinaryManager {
  constructor(config) {
    this.config = config;
    this.paths = config.paths;
    this.arch = getNormalizedArch();
  }

  ensureDirectories() {
    fs.mkdirSync(this.paths.dataDir, { recursive: true });
    fs.mkdirSync(this.paths.binDir, { recursive: true });
    fs.mkdirSync(this.paths.certDir, { recursive: true });
  }

  async ensureSingBox() {
    this.ensureDirectories();
    const bin = this.paths.singboxBin;

    // Check if valid executable already exists
    if (fs.existsSync(bin)) {
      try {
        const stat = fs.statSync(bin);
        if (stat.size > 1024 * 1024) {
          if (os.platform() !== 'win32') fs.chmodSync(bin, 0o755);
          return true;
        }
      } catch {}
    }

    const freeMb = checkDiskSpaceMb(this.paths.binDir);
    if (freeMb !== null && freeMb < 40) {
      Logger.warn(`Low disk space (~${freeMb}MB free). sing-box download might fail with ENOSPC.`);
    }

    const ver = this.config.singBoxVersion || '1.11.15';
    const osType = os.platform() === 'win32' ? 'windows' : 'linux';
    const ext = osType === 'windows' ? 'zip' : 'tar.gz';
    const tarName = `sing-box-${ver}-${osType}-${this.arch.sb}.${ext}`;
    const url = process.env.SB_URL || `https://github.com/SagerNet/sing-box/releases/download/v${ver}/${tarName}`;
    const archivePath = path.join(this.paths.binDir, tarName);

    Logger.step(`Downloading sing-box v${ver} (${osType}-${this.arch.sb})...`);

    try {
      await downloadToFile(url, archivePath);

      if (osType === 'linux') {
        const extDir = path.join(this.paths.binDir, `sb_extract_${Date.now()}`);
        fs.mkdirSync(extDir, { recursive: true });
        const tarRes = spawnSync('tar', ['-xzf', archivePath, '-C', extDir]);
        if (tarRes.status !== 0) throw new Error(`tar extraction failed: ${tarRes.stderr}`);

        // Locate sing-box inside extracted directory
        const files = fs.readdirSync(extDir);
        let foundBin = null;
        for (const f of files) {
          const sub = path.join(extDir, f);
          if (fs.statSync(sub).isDirectory()) {
            const candidate = path.join(sub, 'sing-box');
            if (fs.existsSync(candidate)) {
              foundBin = candidate;
              break;
            }
          }
        }

        if (!foundBin && fs.existsSync(path.join(extDir, 'sing-box'))) {
          foundBin = path.join(extDir, 'sing-box');
        }

        if (!foundBin) throw new Error('sing-box binary not found in archive');

        fs.copyFileSync(foundBin, bin);
        fs.chmodSync(bin, 0o755);

        // Cleanup
        try {
          fs.unlinkSync(archivePath);
          fs.rmSync(extDir, { recursive: true, force: true });
        } catch {}
      }

      Logger.success('sing-box engine installed successfully.');
      return true;
    } catch (err) {
      Logger.error(`sing-box installation error: ${err.message}`);
      return false;
    }
  }

  async ensureXray() {
    this.ensureDirectories();
    const bin = this.paths.xrayBin;
    const want = String(process.env.XRAY_VERSION || this.config.xrayVersion || '').trim().replace(/^v/i, '');
    const probe = () => {
      try {
        const r = spawnSync(bin, ['version'], { encoding: 'utf8', timeout: 15000 });
        const m = /Xray\s+v?(\d+\.\d+\.\d+)/.exec(r.stdout || '');
        return r.status === 0 && m ? m[1] : null;
      } catch (_) { return null; }
    };

    if (fs.existsSync(bin)) {
      if (os.platform() !== 'win32') { try { fs.chmodSync(bin, 0o755); } catch (_) {} }
      const have = probe();
      if (have && (!want || want === have)) {
        Logger.success(`Xray-core ${have} ready (cached in ${this.paths.binDir}).`);
        return true;
      }
      if (have) Logger.info(`Xray-core ${have} cached but XRAY_VERSION=${want} requested - downloading.`);
      else Logger.warn('Cached Xray-core binary is not runnable - re-downloading.');
    }

    const freeMb = checkDiskSpaceMb(this.paths.binDir);
    if (freeMb !== null && freeMb < 60) {
      Logger.warn(`Low disk space (~${freeMb}MB free). Xray-core download might fail.`);
    }

    const osType = os.platform() === 'win32' ? 'windows' : 'linux';
    const zipName = `Xray-${osType}-${this.arch.xray}.zip`;
    const url = process.env.XRAY_URL || (want
      ? `https://github.com/XTLS/Xray-core/releases/download/v${want}/${zipName}`
      : `https://github.com/XTLS/Xray-core/releases/latest/download/${zipName}`);
    const exeName = osType === 'windows' ? 'xray.exe' : 'xray';
    Logger.step(`Downloading Xray-core ${want ? 'v' + want : '(latest stable)'} (${osType}-${this.arch.xray})...`);

    for (let attempt = 1; attempt <= 3; attempt++) {
      const archivePath = path.join(this.paths.binDir, `${zipName}.${Date.now()}`);
      const tmpBin = bin + '.new';
      try {
        await downloadToFile(url, archivePath);
        if (!process.env.XRAY_URL) {
          const expected = await fetchSha256Digest(url);
          const actual = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
          if (expected && expected !== actual) throw new Error('SHA-256 mismatch (download corrupted)');
          if (expected) Logger.info('Xray-core archive SHA-256 verified.');
          else Logger.warn('Xray-core .dgst not available; skipped SHA-256 check.');
        }
        const entry = extractFromZip(archivePath, [exeName]);
        if (!entry) throw new Error(exeName + ' not found in archive');
        fs.writeFileSync(tmpBin, entry.data);
        if (os.platform() !== 'win32') fs.chmodSync(tmpBin, 0o755);
        fs.renameSync(tmpBin, bin);
        const ver = probe();
        if (!ver) throw new Error('downloaded binary does not run');
        Logger.success(`Xray-core ${ver} installed (${osType}-${this.arch.xray}).`);
        return true;
      } catch (err) {
        Logger.warn(`Xray-core download attempt ${attempt}/3 failed: ${err.message}`);
        await new Promise(r => setTimeout(r, 2000 * attempt));
      } finally {
        try { fs.unlinkSync(archivePath); } catch (_) {}
        try { if (fs.existsSync(tmpBin)) fs.unlinkSync(tmpBin); } catch (_) {}
      }
    }
    Logger.error('Xray-core unavailable - VLESS-XHTTP disabled for this run.');
    return false;
  }

  async ensureCloudflared() {
    this.ensureDirectories();
    const bin = this.paths.cloudflaredBin;

    if (fs.existsSync(bin)) {
      try {
        if (fs.statSync(bin).size > 1024 * 1024) {
          if (os.platform() !== 'win32') fs.chmodSync(bin, 0o755);
          return true;
        }
      } catch {}
    }

    const url = os.platform() === 'win32'
      ? `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-${this.arch.cf === 'arm64' ? 'arm64' : 'amd64'}.exe`
      : `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${this.arch.cf}`;

    Logger.step('Downloading optional Cloudflare Argo tunnel agent (cloudflared)...');

    try {
      await downloadToFile(url, bin);
      if (os.platform() !== 'win32') fs.chmodSync(bin, 0o755);
      Logger.success('cloudflared installed successfully.');
      return true;
    } catch (err) {
      Logger.warn(`Optional cloudflared download skipped: ${err.message}. Argo tunnel will be inactive.`);
      return false;
    }
  }
}

// --- Module: lib/cert.js ---
function asn1(tag, ...children) {
  const content = Buffer.concat(children);
  let len;
  if (content.length < 128) {
    len = Buffer.from([content.length]);
  } else if (content.length < 256) {
    len = Buffer.from([0x81, content.length]);
  } else if (content.length < 65536) {
    len = Buffer.from([0x82, (content.length >> 8) & 0xff, content.length & 0xff]);
  } else {
    len = Buffer.from([0x83, (content.length >> 16) & 0xff, (content.length >> 8) & 0xff, content.length & 0xff]);
  }
  return Buffer.concat([Buffer.from([tag]), len, content]);
}

function seq(...ch) { return asn1(0x30, ...ch); }
function int(val) { return asn1(0x02, Buffer.isBuffer(val) ? val : Buffer.from([val])); }
function oid(bytes) { return asn1(0x06, Buffer.from(bytes)); }
function utf8(str) { return asn1(0x0c, Buffer.from(str, 'utf8')); }
function utcTime(d) {
  const pad = n => String(n).padStart(2, '0');
  const s = String(d.getUTCFullYear()).slice(2) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
  return asn1(0x17, Buffer.from(s, 'ascii'));
}

function derLen(n) { return n < 128 ? Buffer.from([n]) : (n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, (n >> 8) & 0xff, n & 0xff])); }
function generateSelfSignedCert(commonName = 'localhost', names = []) {
  // ECDSA P-256: much faster TLS handshakes than RSA-2048, and a proper Subject Alternative Name (modern clients ignore the CN alone).
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const sigAlg = seq(oid([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])); // ecdsa-with-SHA256 (no parameters)
  const name = seq(asn1(0x31, seq(oid([0x55, 0x04, 0x03]), utf8(commonName))));
  const now = new Date(Date.now() - 3600 * 1000);
  const notAfter = new Date(now.getTime() + 365 * 24 * 3600 * 1000);
  const validity = seq(utcTime(now), utcTime(notAfter));
  const serial = crypto.randomBytes(8); serial[0] &= 0x7f; if (serial[0] === 0) serial[0] = 1;
  const all = []; for (const n of [commonName].concat(names, ['localhost'])) { const s = String(n || '').trim(); if (s && !all.includes(s)) all.push(s); }
  const gn = all.map((n) => {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(n)) return asn1(0x87, Buffer.from(n.split('.').map(Number)));
    return asn1(0x82, Buffer.from(n, 'ascii'));
  });
  const ext = (o, critical, value) => seq(oid(o), ...(critical ? [asn1(0x01, Buffer.from([0xff]))] : []), asn1(0x04, value));
  const exts = seq(
    ext([0x55, 0x1d, 0x13], true, seq()),                                              // basicConstraints: not a CA
    ext([0x55, 0x1d, 0x0f], true, asn1(0x03, Buffer.from([0x07, 0x80]))),              // keyUsage: digitalSignature
    ext([0x55, 0x1d, 0x25], false, seq(oid([0x2b, 0x06, 0x01, 0x05, 0x05, 0x07, 0x03, 0x01]))), // extKeyUsage: serverAuth
    ext([0x55, 0x1d, 0x11], false, seq(...gn))                                          // subjectAltName
  );
  const tbs = seq(asn1(0xa0, int(2)), int(serial), sigAlg, name, validity, name, spkiDer, asn1(0xa3, exts));
  const sig = crypto.sign('sha256', tbs, privateKey); // DER ECDSA-Sig-Value
  const certDer = seq(tbs, sigAlg, asn1(0x03, Buffer.concat([Buffer.from([0x00]), sig])));
  const certPem = '-----BEGIN CERTIFICATE-----\n' + certDer.toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END CERTIFICATE-----\n';
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  return { certPem, keyPem };
}

/** Does this certificate cover the name we are going to be reached by? (a self-signed cert made for "localhost" must be replaced once a domain is set) */
function nxCertCovers(certPem, sni) {
  if (!sni || sni === 'localhost') return true;
  try {
    const x = new crypto.X509Certificate(certPem);
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(sni) ? !!x.checkIP(sni) : !!x.checkHost(sni);
  } catch (_) { return false; }
}
function ensureTlsCertificates(certPath, keyPath, sni = 'localhost') {
  try {
    if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
      const c = fs.readFileSync(certPath, 'utf8');
      const k = fs.readFileSync(keyPath, 'utf8');
      if (c.includes('BEGIN CERTIFICATE') && k.includes('PRIVATE KEY')) {
        let expiring = false;
        try { expiring = new Date(new crypto.X509Certificate(c).validTo).getTime() - Date.now() < 3 * 86400000; } catch (_) {}
        // only the real domain may force a new certificate: decoy SNIs used to flip it on every start, changing every pinned link
        if (!expiring && (sni !== process.env.DOMAIN || nxCertCovers(c, sni))) return { cert: c, key: k };
        Logger.warn(expiring ? 'Self-signed TLS certificate is expiring: generating a new one (TLS links get a new pcs fingerprint).' : 'The TLS certificate was made for another name than "' + sni + '": generating a new one (TLS links get a new pcs fingerprint; clients update it when they refresh the subscription).');
      }
    }
  } catch (_) {}
  try { fs.mkdirSync(path.dirname(certPath), { recursive: true }); } catch (_) {}
  try {
    const { certPem, keyPem } = generateSelfSignedCert(sni, [sni].concat(nxLocalPublicIps(), /^\d{1,3}(\.\d{1,3}){3}$/.test(String(process.env.PUBLIC_IP || '')) ? [process.env.PUBLIC_IP] : []));
    fs.writeFileSync(keyPath, keyPem, { encoding: 'utf8', mode: 0o600 });
    fs.writeFileSync(certPath, certPem, 'utf8');
    return { cert: certPem, key: keyPem };
  } catch (err) {
    Logger.error('Failed to generate TLS cert: ' + err.message);
    return null;
  }
}

/** This server's public IPv4 (for the "IP" link and for the certificate): PUBLIC_IP env, a public address of a network card, or an IP lookup. */
const NX_PUB = { ip: '', t: 0 };
function nxLocalPublicIps() {
  const out = []; try { for (const list of Object.values(require('os').networkInterfaces())) for (const i of list || []) { if ((i.family === 'IPv4' || i.family === 4) && !i.internal && !/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(i.address)) out.push(i.address); } } catch (_) {}
  return out;
}
const nxDomain = () => { const d = String(process.env.DOMAIN || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, ''); return d && !/^\d{1,3}(\.\d{1,3}){3}$/.test(d) && d !== 'localhost' ? d : ''; };
async function nxDetectPublicIp() {
  const env = String(process.env.PUBLIC_IP || '').trim(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(env)) { NX_PUB.ip = env; return; }
  const loc = nxLocalPublicIps(); if (loc.length) { NX_PUB.ip = loc[0]; NX_PUB.t = Date.now(); return; }
  if (Date.now() - NX_PUB.t < 3600000 && NX_PUB.ip) return;
  for (const u of ['https://api.ipify.org', 'https://ipv4.icanhazip.com']) { try { const r = await axios.get(u, { timeout: 4000, responseType: 'text' }); const v = String(r.data || '').trim(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) { NX_PUB.ip = v; NX_PUB.t = Date.now(); return; } } catch (_) {} }
}
const NX_NGINX_404 = '<html>\r\n<head><title>404 Not Found</title></head>\r\n<body>\r\n<center><h1>404 Not Found</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n';
const NX_NGINX_WELCOME = '<!DOCTYPE html>\n<html>\n<head>\n<title>Welcome to nginx!</title>\n<style>\nhtml { color-scheme: light dark; }\nbody { width: 35em; margin: 0 auto;\nfont-family: Tahoma, Verdana, Arial, sans-serif; }\n</style>\n</head>\n<body>\n<h1>Welcome to nginx!</h1>\n<p>If you see this page, the nginx web server is successfully installed and\nworking. Further configuration is required.</p>\n\n<p>For online documentation and support please refer to\n<a href="http://nginx.org/">nginx.org</a>.<br/>\nCommercial support is available at\n<a href="http://nginx.com/">nginx.com</a>.</p>\n\n<p><em>Thank you for using nginx.</em></p>\n</body>\n</html>\n';
/** Gives an HTTP/2 stream the (req, res) shape the HTTP/1 handlers expect: XHTTP over HTTP/2 is then served directly, without a loopback hop. */
function nxH2Compat(stream, headers) {
  const req = stream;
  req.method = String(headers[':method'] || 'GET'); req.url = String(headers[':path'] || '/');
  req.headers = Object.assign({}, headers, { host: String(headers[':authority'] || headers.host || '') });
  req.complete = false; stream.once('end', () => { req.complete = true; });
  let ss = null; try { ss = stream.session.socket; } catch (_) {}
  let real = ''; let addr = ''; try { real = ss && ss._bkRealIp; addr = ss && ss.remoteAddress; } catch (_) {}
  req.socket = { _bkRealIp: real, remoteAddress: addr, encrypted: true, setTimeout() {}, setNoDelay() {}, setKeepAlive() {} };
  const lower = (h) => { const o = {}; for (const k of Object.keys(h || {})) o[k.toLowerCase()] = h[k]; return o; };
  const res = {
    get headersSent() { return stream.headersSent; }, get destroyed() { return stream.destroyed; }, get writableEnded() { return stream.writableEnded; },
    writeHead(code, hdrs) { if (!stream.headersSent && !stream.destroyed) { try { stream.respond(Object.assign({ ':status': code }, lower(hdrs))); } catch (_) {} } return res; },
    setHeader() {}, flushHeaders() {},
    write(b, enc, cb) { return stream.destroyed ? true : stream.write(b, enc, cb); },
    end(b) { try { stream.end(b); } catch (_) {} },
    on(e, f) { stream.on(e, f); return res; }, once(e, f) { stream.once(e, f); return res; }, removeListener(e, f) { stream.removeListener(e, f); return res; }
  };
  return { req, res };
}
const NX_H2_SETTINGS = { initialWindowSize: 4 * 1024 * 1024, maxFrameSize: 64 * 1024 };

/** A real (CA-signed) certificate, e.g. from Let's Encrypt: TLS_CERT_FILE + TLS_KEY_FILE. Re-read automatically when the files change (renewals). */
const NX_REAL = { on: false, cert: '', key: '', mt: 0 };
function nxRealCertFiles() { return { c: String(process.env.TLS_CERT_FILE || '').trim(), k: String(process.env.TLS_KEY_FILE || '').trim() }; }
function nxLoadRealCert(force) {
  const { c, k } = nxRealCertFiles(); if (!c || !k) return null;
  try {
    const mt = Math.max(fs.statSync(c).mtimeMs, fs.statSync(k).mtimeMs);
    if (!force && NX_REAL.on && NX_REAL.mt === mt) return null; // unchanged
    const cert = fs.readFileSync(c, 'utf8'); const key = fs.readFileSync(k, 'utf8');
    if (!cert.includes('BEGIN CERTIFICATE') || !key.includes('PRIVATE KEY')) throw new Error('files are not PEM');
    new crypto.X509Certificate(cert); // must parse
    NX_REAL.on = true; NX_REAL.cert = cert; NX_REAL.key = key; NX_REAL.mt = mt;
    return { cert, key };
  } catch (e) { Logger.warn('TLS_CERT_FILE / TLS_KEY_FILE could not be used (' + e.message + '): using the self-signed certificate.'); return null; }
}
const NX_TLS_CIPHERS = ['TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384', 'TLS_CHACHA20_POLY1305_SHA256',
  'ECDHE-ECDSA-AES128-GCM-SHA256', 'ECDHE-RSA-AES128-GCM-SHA256', 'ECDHE-ECDSA-AES256-GCM-SHA384', 'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-CHACHA20-POLY1305', 'ECDHE-RSA-CHACHA20-POLY1305'].join(':');
/** Modern TLS only: TLS 1.2 minimum (TLS_MIN_VERSION=1.3 for 1.3 only), AEAD + forward-secret suites only, server picks the suite. */
function nxTlsOptions(certs) {
  const min13 = /^(tlsv?)?1\.?3$/i.test(String(process.env.TLS_MIN_VERSION || '').trim());
  return { cert: certs.cert, key: certs.key, minVersion: min13 ? 'TLSv1.3' : 'TLSv1.2', maxVersion: 'TLSv1.3', ciphers: NX_TLS_CIPHERS, honorCipherOrder: true, sessionTimeout: 600 };
}

/** SHA-256 of the served certificate (DER, hex) for Xray's pinnedPeerCertSha256 / share-link "pcs" and Clash "fingerprint". */
function bkCertSha256(certPath) {
  try {
    const st = fs.statSync(certPath);
    if (bkCertSha256._c && bkCertSha256._c.m === st.mtimeMs && bkCertSha256._c.p === certPath) return bkCertSha256._c.v;
    const v = new crypto.X509Certificate(fs.readFileSync(certPath)).fingerprint256.replace(/:/g, '').toLowerCase();
    bkCertSha256._c = { p: certPath, m: st.mtimeMs, v };
    return v;
  } catch (_) { return ''; }
}

// --- Module: lib/engines/singbox.js ---
/** Append to an engine log file, truncating it when it passes 5 MB (the logs used to grow without limit). */
function bkWriteLog(fd, buf, size) {
  try {
    if (size > 5 * 1024 * 1024) { fs.ftruncateSync(fd, 0); size = 0; }
    fs.writeSync(fd, buf);
    return size + buf.length;
  } catch (_) { return size; }
}

class SingBoxEngine {
  constructor(config, stateManager, allocatedPorts) {
    this.config = config;
    this.paths = config.paths;
    this.stateManager = stateManager;
    this.ports = allocatedPorts;
    this.process = null;
  }

  generateRealityKeys() {
    if (!(this.config.enable && this.config.enable.reality)) return;
    const state = this.stateManager.state;
    if (state.realityPrivateKey && state.realityPublicKey) {
      return;
    }

    if (fs.existsSync(this.paths.singboxBin)) {
      try {
        const res = spawnSync(this.paths.singboxBin, ['generate', 'reality-keypair'], {
          encoding: 'utf8',
          timeout: 10000
        });
        const privMatch = /PrivateKey:\s*(\S+)/i.exec(res.stdout || '');
        const pubMatch = /PublicKey:\s*(\S+)/i.exec(res.stdout || '');

        if (privMatch && pubMatch) {
          this.stateManager.setRealityKeys(privMatch[1], pubMatch[1]);
          Logger.success('Generated fresh REALITY keypair.');
          return;
        }
      } catch (_) {}
    }

    // Fallback: Node crypto x25519 keypair
    try {
      const kp = crypto.generateKeyPairSync('x25519');
      const priv = kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64url');
      const pub = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
      this.stateManager.setRealityKeys(priv, pub);
      Logger.success('Generated fresh REALITY keypair via crypto.');
    } catch (err) {
      Logger.warn(`Reality keygen error: ${err.message}.`);
    }
  }

  buildJsonConfig() {
    const state = this.stateManager.state;
    const enable = this.config.enable;
    const wsPath = '/v1-ws';
    const vmessPath = '/v1-vmess';
    const huPath = '/v1-httpupgrade';

    const inbounds = [];

    // 1. VMess + WebSocket (TCP) local inbound
    if ((enable.vmessWs || enable.vmessWsTls) && this.ports.vmessWs) {
      inbounds.push({
        type: 'vmess',
        tag: 'vmess-ws-in',
        listen: '127.0.0.1',
        listen_port: this.ports.vmessWs,
        users: [
          { uuid: state.uuid, alterId: 0 }
        ],
        transport: {
          type: 'ws',
          path: vmessPath,
          max_early_data: 2560,
          early_data_header_name: 'Sec-WebSocket-Protocol'
        }
      });
    }

    // 2. VLESS + WebSocket (TCP) local inbound
    if (enable.vlessWs && this.ports.vlessWs) {
      inbounds.push({
        type: 'vless',
        tag: 'vless-ws-in',
        listen: '127.0.0.1',
        listen_port: this.ports.vlessWs,
        users: [
          { uuid: state.uuid, flow: '' }
        ],
        tls: { enabled: false },
        transport: {
          type: 'ws',
          path: wsPath,
          max_early_data: 2560,
          early_data_header_name: 'Sec-WebSocket-Protocol'
        }
      });
    }

    // 2b. VLESS + WebSocket + TLS local inbound
    if (enable.vlessWsTls && this.ports.vlessWsTls) {
      ensureTlsCertificates(this.paths.certPath, this.paths.keyPath, this.config.domain || 'www.google.com');
      inbounds.push({
        type: 'vless',
        tag: 'vless-ws-tls-in',
        listen: '127.0.0.1',
        listen_port: this.ports.vlessWsTls,
        users: [
          { uuid: state.uuid, flow: '' }
        ],
        tls: {
          enabled: true,
          server_name: this.config.domain || 'www.google.com',
          alpn: ['http/1.1'],
          certificate_path: this.paths.certPath,
          key_path: this.paths.keyPath
        },
        transport: {
          type: 'ws',
          path: wsPath,
          max_early_data: 2560,
          early_data_header_name: 'Sec-WebSocket-Protocol'
        }
      });
    }

    // 3. VLESS + HTTPUpgrade (TCP) local inbound
    if (enable.vlessHttpUpgrade && this.ports.vlessHu) {
      inbounds.push({
        type: 'vless',
        tag: 'vless-hu-in',
        listen: '127.0.0.1',
        listen_port: this.ports.vlessHu,
        users: [
          { uuid: state.uuid, flow: '' }
        ],
        tls: { enabled: false },
        transport: {
          type: 'httpupgrade',
          path: huPath
        }
      });
    }

    // 3b. VMess + HTTPUpgrade local inbound (BK_PROTOCOLS_APPLIED)
    if (enable.vmessHttpUpgrade && this.ports.vmessHu) {
      inbounds.push({
        type: 'vmess', tag: 'vmess-hu-in', listen: '127.0.0.1', listen_port: this.ports.vmessHu,
        users: [{ uuid: state.uuid, alterId: 0 }],
        transport: { type: 'httpupgrade', path: BK_PATHS.vmessHu }
      });
    }

    // 3c. Trojan + HTTPUpgrade local inbound
    if (enable.trojanHttpUpgrade && this.ports.trojanHu) {
      inbounds.push({
        type: 'trojan', tag: 'trojan-hu-in', listen: '127.0.0.1', listen_port: this.ports.trojanHu,
        users: [{ password: state.uuid }],
        transport: { type: 'httpupgrade', path: BK_PATHS.trojanHu }
      });
    }

    // 4. VLESS + REALITY (TCP) local inbound
    if (enable.reality && this.ports.reality && state.realityPrivateKey) {
      inbounds.push({
        type: 'vless',
        tag: 'vless-reality-in',
        listen: '127.0.0.1',
        listen_port: this.ports.reality,
        users: [
          { uuid: state.uuid, flow: 'xtls-rprx-vision' }
        ],
        tls: {
          enabled: true,
          server_name: this.config.reality.target || 'www.microsoft.com',
          alpn: ['http/1.1'],
          reality: {
            enabled: true,
            handshake: {
              server: this.config.reality.target || 'www.microsoft.com',
              server_port: this.config.reality.targetPort || 443
            },
            private_key: state.realityPrivateKey,
            short_id: [state.realityShortId]
          }
        }
      });
    }

    // 5. ShadowTLS v3 + VLESS detour
    if (enable.shadowTlsVless && this.ports.shadowTls) {
      inbounds.push(
        {
          type: 'shadowtls',
          tag: 'shadowtls-in',
          listen: '127.0.0.1',
          listen_port: this.ports.shadowTls,
          version: 3,
          users: [
            { name: 'bk-user', password: state.shadowTlsPassword }
          ],
          handshake: {
            server: this.config.shadowTls.sni || 'www.microsoft.com',
            server_port: 443
          },
          strict_mode: true,
          detour: 'vless-shadowtls-detour'
        },
        {
          type: 'vless',
          tag: 'vless-shadowtls-detour',
          listen: '127.0.0.1',
          listen_port: 0,
          users: [
            { uuid: state.uuid, flow: '' }
          ]
        }
      );
    }

    // 6. Shadowsocks (TCP) local inbound
    if (enable.shadowsocks && this.ports.shadowsocks) {
      inbounds.push({
        type: 'shadowsocks',
        tag: 'ss-in',
        listen: '127.0.0.1',
        listen_port: this.ports.shadowsocks,
        method: this.config.shadowsocks.method || 'aes-256-gcm',
        password: state.shadowsocksPassword
      });
    }

    // 7. SOCKS5 (TCP) local inbound
    if (enable.socks && this.ports.socks) {
      inbounds.push({
        type: 'socks',
        tag: 'socks-in',
        listen: '127.0.0.1',
        listen_port: this.ports.socks,
        users: this.config.socks.user
          ? [{ username: this.config.socks.user, password: this.config.socks.pass }]
          : []
      });
    }

    // 8. Plain HTTP Proxy local inbound
    if (enable.httpProxy && this.ports.httpProxy) {
      inbounds.push({
        type: 'http',
        tag: 'http-in',
        listen: '127.0.0.1',
        listen_port: this.ports.httpProxy,
        users: this.config.httpProxy.user
          ? [{ username: this.config.httpProxy.user, password: this.config.httpProxy.pass }]
          : []
      });
    }

    // 9. Trojan + WebSocket (TCP) local inbound
    if (enable.trojanWs && this.ports.trojanWs) {
      inbounds.push({
        type: 'trojan',
        tag: 'trojan-ws-in',
        listen: '127.0.0.1',
        listen_port: this.ports.trojanWs,
        users: [
          { password: state.uuid }
        ],
        transport: {
          type: 'ws',
          path: '/v1-trojan'
        }
      });
    }

    // 9b. Trojan + gRPC + TLS local inbound
    if (enable.trojanGrpcTls && this.ports.trojanGrpcTls) {
      ensureTlsCertificates(this.paths.certPath, this.paths.keyPath, this.config.domain || 'www.google.com');
      inbounds.push({
        type: 'trojan',
        tag: 'trojan-grpc-tls-in',
        listen: '127.0.0.1',
        listen_port: this.ports.trojanGrpcTls,
        users: [
          { password: state.uuid }
        ],
        tls: {
          enabled: true,
          server_name: this.config.domain || 'www.google.com',
          alpn: ['h2'],
          certificate_path: this.paths.certPath,
          key_path: this.paths.keyPath
        },
        transport: {
          type: 'grpc',
          service_name: 'v1-grpc'
        }
      });
    }

    // 10. VLESS + gRPC (TCP) local inbound (also the backend for gRPC-TLS decrypted by the gate's h2 router)
    if ((enable.vlessGrpc || enable.vlessGrpcTls) && this.ports.vlessGrpc) {
      inbounds.push({
        type: 'vless',
        tag: 'vless-grpc-in',
        listen: '127.0.0.1',
        listen_port: this.ports.vlessGrpc,
        users: [
          { uuid: state.uuid, flow: '' }
        ],
        tls: { enabled: false },
        transport: {
          type: 'grpc',
          service_name: 'v1-grpc'
        }
      });
    }

    // 10b. VLESS + gRPC + TLS local inbound (the mux sends TLS ClientHellos offering only ALPN h2 here)
    if (enable.vlessGrpcTls && this.ports.vlessGrpcTls) {
      ensureTlsCertificates(this.paths.certPath, this.paths.keyPath, this.config.domain || 'www.google.com');
      inbounds.push({
        type: 'vless', tag: 'vless-grpc-tls-in', listen: '127.0.0.1', listen_port: this.ports.vlessGrpcTls,
        users: [{ uuid: state.uuid, flow: '' }],
        tls: {
          enabled: true,
          server_name: this.config.domain || 'www.google.com',
          alpn: ['h2'],
          certificate_path: this.paths.certPath,
          key_path: this.paths.keyPath
        },
        transport: { type: 'grpc', service_name: BK_PATHS.grpcService }
      });
    }

    // 11. TUIC v5 inbound (UDP)
    if (enable.tuic && this.config.tuic) {
      inbounds.push({
        type: 'tuic',
        tag: 'tuic-in',
        listen: '::',
        listen_port: this.config.tuic.port || 8443,
        users: [
          { uuid: state.uuid, password: state.uuid }
        ],
        congestion_controller: this.config.tuic.congestionController || 'bbr',
        tls: {
          enabled: true,
          server_name: this.config.sniHy2 || 'www.google.com',
          alpn: ['h3'],
          certificate_path: this.paths.certPath,
          key_path: this.paths.keyPath
        }
      });
    }

    const cfg = {
      log: {
        level: process.env.SB_LOG_LEVEL || 'error',
        timestamp: true
      },
      inbounds,
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'block', tag: 'block' }
      ],
      route: {
        final: 'direct'
      }
    };

    // WireGuard under endpoints (NOT inbounds)
    if (enable.wireguard && this.config.wireguard && state.wireguardPrivateKey && state.wireguardClientPublicKey) {
      const wgPort = (this.config.wireguard && this.config.wireguard.port) || 51820;
      cfg.endpoints = [
        {
          type: 'wireguard',
          tag: 'wg-in',
          system: false,
          name: 'bk-wg0',
          mtu: this.config.wireguard.mtu || 1420,
          address: [this.config.wireguard.serverIp || '10.66.66.1/24'],
          private_key: state.wireguardPrivateKey,
          listen_port: wgPort,
          peers: [
            {
              public_key: state.wireguardClientPublicKey,
              allowed_ips: [this.config.wireguard.clientIp || '10.66.66.2/32']
            }
          ]
        }
      ];
    }

    return cfg;
  }

  testConfigSync(cfgObj) {
    const tmpFile = path.join(this.paths.dataDir, `test-check-${Date.now()}.json`);
    try {
      fs.writeFileSync(tmpFile, JSON.stringify(cfgObj, null, 2), 'utf8');
      const res = spawnSync(this.paths.singboxBin, ['check', '-c', tmpFile], {
        encoding: 'utf8',
        timeout: 8000
      });
      try { fs.unlinkSync(tmpFile); } catch {}
      return {
        ok: res.status === 0,
        error: (res.stderr || res.stdout || '').trim()
      };
    } catch (err) {
      try { fs.unlinkSync(tmpFile); } catch {}
      return { ok: false, error: err.message };
    }
  }

  validateAndSanitize(configData) {
    // 1. Initial test
    let check = this.testConfigSync(configData);
    if (check.ok) return configData;

    Logger.warn(`sing-box initial check reported: ${check.error}. Running resilience auto-fix...`);

    // 2. Remove endpoints if failing
    if (configData.endpoints && configData.endpoints.length > 0) {
      delete configData.endpoints;
      check = this.testConfigSync(configData);
      if (check.ok) {
        Logger.warn('sing-box validated after omitting endpoints. Core engines running.');
        return configData;
      }
    }

    // 3. Try removing optional inbounds sequentially
    const optionalTags = ['tuic-in', 'vless-grpc-tls-in', 'trojan-grpc-tls-in', 'vless-grpc-in', 'trojan-hu-in', 'vmess-hu-in', 'trojan-ws-in', 'socks-in', 'http-in', 'shadowtls-in', 'vless-shadowtls-detour'];
    for (const tag of optionalTags) {
      const idx = configData.inbounds.findIndex(ib => ib.tag === tag);
      if (idx !== -1) {
        configData.inbounds.splice(idx, 1);
        check = this.testConfigSync(configData);
        if (check.ok) {
          Logger.warn(`sing-box validated after stripping ${tag}. Continuing with stable inbounds.`);
          return configData;
        }
      }
    }

    // 4. Ultimate fallback to basic core inbounds
    const coreTags = ['hy2-in', 'vless-ws-in', 'vmess-ws-in', 'vless-hu-in', 'vless-reality-in', 'ss-in'];
    configData.inbounds = configData.inbounds.filter(ib => coreTags.includes(ib.tag));
    check = this.testConfigSync(configData);
    if (check.ok) {
      Logger.warn('sing-box validated with minimum core inbounds (VLESS-WS, VMess-WS, VLESS-HTTPUpgrade).');
      return configData;
    }

    return null;
  }

  start() {
    if (!fs.existsSync(this.paths.singboxBin)) {
      Logger.warn('sing-box executable missing. Core engine skipped.');
      return false;
    }

    // Setup certs
    ensureTlsCertificates(this.paths.certPath, this.paths.keyPath, this.config.sniHy2);
    this.generateRealityKeys();

    let configData = this.buildJsonConfig();
    configData = this.validateAndSanitize(configData);

    if (!configData) {
      Logger.error('sing-box validation failed completely even after auto-fix attempts.');
      return false;
    }

    fs.writeFileSync(this.paths.singboxConfig, JSON.stringify(configData, null, 2), 'utf8');
    Logger.success('sing-box configuration validated.');

    this._spawn();
    this._probeInbounds(configData);
    return true;
  }

  _spawn() {
    try {
      if (fs.existsSync(this.paths.singboxLog) && fs.statSync(this.paths.singboxLog).size > 5 * 1024 * 1024) {
        fs.truncateSync(this.paths.singboxLog, 0);
      }
    } catch (_) {}
    const logFd = fs.openSync(this.paths.singboxLog, 'a');
    this._startedAt = Date.now();
    this.process = spawn(this.paths.singboxBin, ['run', '-c', this.paths.singboxConfig], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false
    });
    Logger.info(`sing-box started (pid ${this.process.pid})`);
    // Mirror sing-box output to its log file and surface warnings/errors (rate-limited) in the container log.
    let windowStart = Date.now();
    let printed = 0;
    let logBytes = 0;
    try { logBytes = fs.fstatSync(logFd).size; } catch (_) {}
    const onData = (buf) => {
      logBytes = bkWriteLog(logFd, buf, logBytes);
      const text = buf.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
      for (const line of text.split('\n')) {
        if (!/FATAL|ERROR|WARN|panic/i.test(line)) continue;
        if (Date.now() - windowStart > 60000) { windowStart = Date.now(); printed = 0; }
        if (++printed <= 15) console.log('[sing-box] ' + line.trim().slice(0, 300));
      }
    };
    this.process.stdout.on('data', onData);
    this.process.stderr.on('data', onData);

    this.process.on('error', (err) => {
      Logger.error(`sing-box process error: ${err.message}`);
    });

    this.process.on('exit', (code, sig) => {
      try { fs.closeSync(logFd); } catch {}
      if (this._stopping) return;
      Logger.warn(`sing-box exited with code ${code} (${sig || 'none'})`);
      if (Date.now() - (this._startedAt || 0) > 60000) this._restarts = 0; // it ran fine for a while: not a crash loop
      this._restarts = (this._restarts || 0) + 1;
      if (this._restarts <= 1000) {
        const delay = Math.min(30000, 1000 * this._restarts);
        Logger.warn(`Restarting sing-box in ${delay / 1000}s (attempt ${this._restarts})...`);
        setTimeout(() => { if (!this._stopping) this._spawn(); }, delay);
      } else {
        Logger.error('sing-box keeps crashing; giving up. Check sing-box.log in the data directory.');
      }
    });
  }

  _probeInbounds(configData) {
    const list = (configData.inbounds || []).filter(ib => ib.listen_port && ib.listen === '127.0.0.1');
    setTimeout(() => {
      for (const ib of list) {
        const sock = net.connect(ib.listen_port, '127.0.0.1');
        sock.setTimeout(3000);
        sock.once('connect', () => { Logger.success(`sing-box inbound ${ib.tag} listening on 127.0.0.1:${ib.listen_port}`); sock.destroy(); });
        sock.once('error', (e) => { Logger.error(`sing-box inbound ${ib.tag} NOT listening on :${ib.listen_port} (${e.message})`); });
        sock.once('timeout', () => { Logger.error(`sing-box inbound ${ib.tag} probe timeout on :${ib.listen_port}`); sock.destroy(); });
      }
    }, 2500);
  }

  stop() {
    this._stopping = true;
    if (this.process && !this.process.killed) {
      try {
        this.process.kill('SIGTERM');
      } catch {}
    }
  }
}

// --- Module: lib/engines/xray.js ---
// BK_PROTOCOLS_APPLIED: Xray-core hosts VLESS-XHTTP and Shadowsocks-over-WebSocket (sing-box has no server-side
// transport for Shadowsocks). Both listen on 127.0.0.1 only; the Node mux on PORT routes to them by path.
class XrayEngine {
  constructor(config, stateManager, ports) {
    this.config = config;
    this.paths = config.paths;
    this.stateManager = stateManager;
    this.ports = (ports && typeof ports === 'object') ? ports : { xhttp: ports };
    this.port = this.ports.xhttp || null;
    this.process = null;
  }

  static xhttpPath() {
    return BK_PATHS.xhttp;
  }

  buildConfig() {
    const state = this.stateManager.state;
    const inbounds = [];
    if (this.ports.xhttp) {
      inbounds.push({
        tag: 'vless-xhttp-in',
        listen: '127.0.0.1',
        port: this.ports.xhttp,
        protocol: 'vless',
        settings: { clients: [{ id: state.uuid, level: 0 }], decryption: 'none' },
        streamSettings: {
          network: 'xhttp',
          security: 'none', // TLS (if any) is terminated in front of Xray
          xhttpSettings: { path: XrayEngine.xhttpPath(), mode: 'auto' }
        }
      });
    }
    if (this.ports.ssWs) {
      inbounds.push({
        tag: 'ss-ws-in',
        listen: '127.0.0.1',
        port: this.ports.ssWs,
        protocol: 'shadowsocks',
        settings: { method: this.config.shadowsocks.method || 'aes-256-gcm', password: state.shadowsocksPassword, network: 'tcp' },
        streamSettings: { network: 'ws', security: 'none', wsSettings: { path: BK_PATHS.ssWs } }
      });
    }
    return {
      log: { loglevel: 'error' },
      inbounds,
      outbounds: [
        { protocol: 'freedom', tag: 'direct' },
        { protocol: 'blackhole', tag: 'block' }
      ]
    };
  }

  start() {
    if (!fs.existsSync(this.paths.xrayBin)) return false;
    if (!this.ports.xhttp && !this.ports.ssWs) return false;
    fs.writeFileSync(this.paths.xrayConfig, JSON.stringify(this.buildConfig(), null, 2), 'utf8');
    try {
      const t = spawnSync(this.paths.xrayBin, ['run', '-test', '-c', this.paths.xrayConfig], { encoding: 'utf8', timeout: 20000 });
      if (t.status !== 0) {
        Logger.error('Xray config test failed: ' + String(t.stdout || t.stderr || '').replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').slice(-3).join(' | '));
        return false;
      }
    } catch (err) {
      Logger.warn('Xray config test could not run: ' + err.message);
    }
    this._spawn();
    this._probe();
    return true;
  }

  _spawn() {
    try {
      if (fs.existsSync(this.paths.xrayLog) && fs.statSync(this.paths.xrayLog).size > 5 * 1024 * 1024) fs.truncateSync(this.paths.xrayLog, 0);
    } catch (_) {}
    const logFd = fs.openSync(this.paths.xrayLog, 'a');
    this._startedAt = Date.now();
    this.process = spawn(this.paths.xrayBin, ['run', '-c', this.paths.xrayConfig], { stdio: ['ignore', 'pipe', 'pipe'], detached: false });
    Logger.info(`Xray-core started (pid ${this.process.pid})${this.ports.xhttp ? ', VLESS-XHTTP on 127.0.0.1:' + this.ports.xhttp : ''}${this.ports.ssWs ? ', Shadowsocks-WS on 127.0.0.1:' + this.ports.ssWs : ''}`);
    let windowStart = Date.now();
    let printed = 0;
    let logBytes = 0;
    try { logBytes = fs.fstatSync(logFd).size; } catch (_) {}
    const onData = (buf) => {
      logBytes = bkWriteLog(logFd, buf, logBytes);
      const text = buf.toString('utf8').replace(/\x1b\[[0-9;]*m/g, '');
      for (const line of text.split('\n')) {
        if (!/\[(Warning|Error)\]|panic|failed to/i.test(line)) continue;
        if (/is deprecated|Please migrate/i.test(line)) continue;
        if (Date.now() - windowStart > 60000) { windowStart = Date.now(); printed = 0; }
        if (++printed <= 15) console.log('[xray] ' + line.trim().slice(0, 300));
      }
    };
    this.process.stdout.on('data', onData);
    this.process.stderr.on('data', onData);
    this.process.on('error', (err) => Logger.error(`Xray process error: ${err.message}`));
    this.process.on('exit', (code, sig) => {
      try { fs.closeSync(logFd); } catch (_) {}
      if (this._stopping) return;
      Logger.warn(`Xray-core exited with code ${code} (${sig || 'none'})`);
      if (Date.now() - (this._startedAt || 0) > 60000) this._restarts = 0; // it ran fine for a while: not a crash loop
      this._restarts = (this._restarts || 0) + 1;
      if (this._restarts <= 1000) {
        const delay = Math.min(30000, 1000 * this._restarts);
        Logger.warn(`Restarting Xray-core in ${delay / 1000}s (attempt ${this._restarts})...`);
        setTimeout(() => { if (!this._stopping) this._spawn(); }, delay);
      } else {
        Logger.error('Xray-core keeps crashing; giving up. See xray.log in the data directory.');
      }
    });
  }

  _probe() {
    setTimeout(() => {
      for (const [tag, port] of [['vless-xhttp-in', this.ports.xhttp], ['ss-ws-in', this.ports.ssWs]]) {
        if (!port) continue;
        const sock = net.connect(port, '127.0.0.1');
        sock.setTimeout(3000);
        sock.once('connect', () => { Logger.success(`xray inbound ${tag} listening on 127.0.0.1:${port}`); sock.destroy(); });
        sock.once('error', (e) => Logger.error(`xray inbound ${tag} NOT listening on :${port} (${e.message})`));
        sock.once('timeout', () => { Logger.error(`xray inbound ${tag} probe timeout on :${port}`); sock.destroy(); });
      }
    }, 2500);
  }

  stop() {
    this._stopping = true;
    if (this.process && !this.process.killed) {
      try { this.process.kill('SIGTERM'); } catch (_) {}
    }
  }
}

// --- Module: lib/engines/argo.js ---
class ArgoTunnel {
  constructor(config, targetPort) {
    this.config = config;
    this.paths = config.paths;
    this.targetPort = targetPort;
    this.process = null;
    this.tunnelDomain = '';
  }

  async discoverDomain(timeoutMs = 45000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      // 1. Try quick tunnel metrics endpoints
      for (const p of [2000, 2001, 2002]) {
        try {
          const resp = await axios.get(`http://127.0.0.1:${p}/quicktunnel`, { timeout: 1500 });
          if (resp.data && resp.data.hostname) {
            return resp.data.hostname.replace(/^https?:\/\//, '').trim().toLowerCase();
          }
        } catch {}
      }

      // 2. Read log file
      if (fs.existsSync(this.paths.cloudflaredLog)) {
        try {
          const logContent = fs.readFileSync(this.paths.cloudflaredLog, 'utf8');
          const match = logContent.match(/https?:\/\/([a-z0-9-]+\.trycloudflare\.com)/i);
          if (match) {
            return match[1].toLowerCase();
          }
        } catch {}
      }

      await new Promise(r => setTimeout(r, 2000));
    }
    return null;
  }

  async start() {
    if (!this.config.enable.argo || !fs.existsSync(this.paths.cloudflaredBin)) {
      return null;
    }

    // Named tunnel
    if (this.config.argo.auth && this.config.argo.domain) {
      this.tunnelDomain = this.config.argo.domain;
      Logger.success(`Cloudflare named tunnel active: ${this.tunnelDomain}`);
      return this.tunnelDomain;
    }

    // Quick tunnel
    Logger.step('Launching Cloudflare Argo Quick Tunnel...');
    const logFd = fs.openSync(this.paths.cloudflaredLog, 'a');

    this.process = spawn(this.paths.cloudflaredBin, [
      'tunnel', '--no-autoupdate', '--metrics', '127.0.0.1:2000',
      '--url', `http://127.0.0.1:${this.targetPort}`
    ], {
      stdio: ['ignore', logFd, logFd],
      detached: false
    });

    this.process.on('exit', () => {
      try { fs.closeSync(logFd); } catch {}
    });

    this.tunnelDomain = await this.discoverDomain();
    if (this.tunnelDomain) {
      Logger.success(`Argo Quick Tunnel ready: ${this.tunnelDomain}`);
    } else {
      Logger.warn('Argo tunnel domain could not be resolved within timeout.');
    }

    return this.tunnelDomain;
  }

  stop() {
    if (this.process && !this.process.killed) {
      try { this.process.kill('SIGTERM'); } catch {}
    }
  }
}

// --- Module: lib/panel/validator.js ---
/**
 * URI and Node validation for client compatibility (v2rayN, v2rayNG, Hiddify, sing-box)
 */

function isLocalAddress(host) {
  if (!host) return true;
  const clean = host.toLowerCase().trim();
  return (
    clean === '127.0.0.1' ||
    clean === 'localhost' ||
    clean === '::1' ||
    clean === '0.0.0.0' ||
    clean.startsWith('127.')
  );
}

/**
 * Validates a node share URI
 * @param {object} node Node object containing uri, type, name
 * @param {object} options { allowLocalHostLinks, compatMode }
 * @returns {boolean}
 */
function isValidNode(node, options = {}) {
  if (!node || !node.uri || typeof node.uri !== 'string') return false;

  const { allowLocalHostLinks = false, compatMode = 'v2ray' } = options;
  const uri = node.uri.trim();

  try {
    // Check scheme
    const scheme = uri.split('://')[0].toLowerCase();

    // Special handling for vmess:// (base64 JSON)
    if (scheme === 'vmess') {
      try {
        const rawJson = Buffer.from(uri.replace(/^vmess:\/\//i, ''), 'base64').toString('utf8');
        const vConf = JSON.parse(rawJson);
        if (!vConf.add || !vConf.port || !vConf.id) return false;
        if (!allowLocalHostLinks && isLocalAddress(vConf.add)) return false;
        return true;
      } catch {
        return false;
      }
    }

    const parsed = new URL(uri);

    // Check host
    if (!allowLocalHostLinks && isLocalAddress(parsed.hostname)) {
      return false;
    }

    // Compat mode filter
    if (compatMode === 'v2ray') {
      const allowedSchemes = ['vless', 'vmess', 'trojan', 'ss'];
      if (!allowedSchemes.includes(scheme)) {
        return false;
      }
    }

    // Protocol-specific checks
    if (scheme === 'vless') {
      const uuid = parsed.username;
      if (!uuid || uuid.length < 8) return false;

      const security = parsed.searchParams.get('security');
      if (security === 'reality') {
        const pbk = parsed.searchParams.get('pbk');
        const sid = parsed.searchParams.get('sid');
        const sni = parsed.searchParams.get('sni');
        // Valid REALITY requires pbk, sid, and sni
        if (!pbk || !sid || !sni) return false;
      }

      const type = parsed.searchParams.get('type');
      if (type === 'ws') {
        const pathVal = parsed.searchParams.get('path');
        if (!pathVal) return false;
      }

      if (type === 'grpc') {
        const serviceName = parsed.searchParams.get('serviceName');
        if (!serviceName) return false;
      }

      // In v2ray-compat mode, avoid experimental/incompatible transports
      // BK_PROTOCOLS_APPLIED: httpupgrade / xhttp are supported by current v2rayN / v2rayNG (Xray-core), keep them.
    }

    if (scheme === 'trojan') {
      if (!parsed.username) return false;
    }

    if (scheme === 'ss') {
      if (!parsed.username && !parsed.hostname) return false;
    }

    return true;
  } catch {
    return false;
  }
}

// --- Module: lib/panel/links.js ---
/**
 * Link and subscription configuration generator for NOXEN
 */



function urlSafeEncode(str) {
  return encodeURIComponent(str);
}

function yamlSafeQuote(str) {
  return `"${String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

class LinkGenerator {
  constructor(config, state, resolvedHost) {
    this.config = config;
    this.state = state;
    this.host = config.forceHost || resolvedHost || config.domain || '127.0.0.1';
    // BK_FIX2_APPLIED
    const bkOnRailway = bkOnEdgeHost(); // Replit or Railway: only HTTPS on 443 is public
    this.port = parseInt(process.env.LINK_PORT || '', 10) || (bkOnRailway ? 443 : config.publicPort);
    // Railway's edge only accepts HTTPS on 443 and forwards plain HTTP to $PORT, so on Railway every
    // WS/HTTPUpgrade link is TLS (edge-side) and plain "security=none" links are not generated.
    // LINK_TLS=true|false overrides the detection.
    this.edgeTls = process.env.LINK_TLS !== undefined
      ? (process.env.LINK_TLS === 'true' || process.env.LINK_TLS === '1')
      : (bkOnRailway && this.port === 443);
    // Railway's edge serves a valid public certificate: never ask clients to skip verification there
    // (Xray-core >= 26.x removed allowInsecure; links carrying it can fail to load in new clients).
    this.insecure = !this.edgeTls && !NX_REAL.on;
    this.tlsOpt = LinkGenerator.tlsOptions((config.forceHost && config.domain) ? config.domain : this.host);
    this.prefix = config.nodePrefix || 'BK-';
    this.wsPath = BK_PATHS.vlessWs;
    this.vmessPath = BK_PATHS.vmessWs;
    this.huPath = BK_PATHS.vlessHu;
    this.vmHuPath = BK_PATHS.vmessHu;
    this.trHuPath = BK_PATHS.trojanHu;
    this.xhPath = BK_PATHS.xhttp;
    this.trPath = BK_PATHS.trojanWs;
    this.ssWsPath = BK_PATHS.ssWs;
    this.grpcService = BK_PATHS.grpcService;
    // BK_PROTOCOLS_APPLIED: self-signed certificate -> pin it. Xray-core >= 26.2 refuses "allowInsecure" and needs
    // pinnedPeerCertSha256 (share-link "pcs"); LINK_ALLOW_INSECURE=false drops allowInsecure for new clients only.
    this.pcs = (this.insecure && config.paths && config.paths.certPath) ? bkCertSha256(config.paths.certPath) : '';
    this.keepAllowInsecure = this.insecure && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || ''));
    this.name = (t) => (config.nodePrefix || 'NOXEN - ') + t;
  }

  /** Readable host for Host headers: the TLS/WS host override if set, else the link host. */
  get plainHost() { return normalizeHost(process.env.LINK_HOST) || this.host; }

  /**
   * TLS client options for share links / subscriptions (env driven):
   *   LINK_FP      uTLS fingerprint, default chrome (chrome|firefox|safari|edge|ios|android|random|randomized|360|qq; "none" = omit)
   *   LINK_ALPN    comma list, default http/1.1 ("none" = omit). WebSocket needs http/1.1.
   *   TLS_CIPHERS  comma list of cipher suite names -> only sing-box subscription tls.cipher_suites
   *   LINK_SNI     override SNI (default: DOMAIN / Railway domain)
   *   LINK_HOST    override WS/HTTPUpgrade Host header (default: SNI)
   */
  static tlsOptions(defaultSni) {
    const env = process.env;
    const warnOnce = (k, m) => { LinkGenerator._warned = LinkGenerator._warned || {}; if (!LinkGenerator._warned[k]) { LinkGenerator._warned[k] = 1; Logger.warn(m); } };
    const FP = ['chrome', 'firefox', 'safari', 'edge', 'ios', 'android', 'random', 'randomized', '360', 'qq'];
    let fp = env.LINK_FP === undefined ? 'chrome' : String(env.LINK_FP).trim().toLowerCase();
    if (fp === 'none' || fp === 'off' || fp === 'false') fp = '';
    if (fp && !FP.includes(fp)) { warnOnce('fp', 'LINK_FP="' + fp + '" is not supported; using chrome. Allowed: ' + FP.join(', ') + ', none'); fp = 'chrome'; }
    const alpnRaw = env.LINK_ALPN === undefined ? 'http/1.1' : String(env.LINK_ALPN).trim();
    const alpn = /^(none|off|false)?$/i.test(alpnRaw) ? [] : alpnRaw.split(',').map(x => x.trim()).filter(Boolean);
    if (alpn.includes('h2') || alpn.includes('h3')) warnOnce('alpn', 'LINK_ALPN contains h2/h3: WebSocket links only work over http/1.1.');
    const CIPHERS = [
      'TLS_AES_128_GCM_SHA256', 'TLS_AES_256_GCM_SHA384', 'TLS_CHACHA20_POLY1305_SHA256',
      'TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256', 'TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384', 'TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256',
      'TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256', 'TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384', 'TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256',
      'TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA', 'TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA', 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA', 'TLS_ECDHE_RSA_WITH_AES_256_CBC_SHA',
      'TLS_ECDHE_ECDSA_WITH_AES_128_CBC_SHA256', 'TLS_ECDHE_RSA_WITH_AES_128_CBC_SHA256',
      'TLS_RSA_WITH_AES_128_GCM_SHA256', 'TLS_RSA_WITH_AES_256_GCM_SHA384', 'TLS_RSA_WITH_AES_128_CBC_SHA', 'TLS_RSA_WITH_AES_256_CBC_SHA'
    ];
    const ciphers = [];
    for (const c of String(env.TLS_CIPHERS || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean)) {
      if (CIPHERS.includes(c)) { if (!ciphers.includes(c)) ciphers.push(c); } else warnOnce('c_' + c, 'TLS_CIPHERS: unknown cipher suite "' + c + '" ignored.');
    }
    const sni = normalizeHost(env.LINK_SNI) || defaultSni;
    const wsHost = normalizeHost(env.LINK_HOST) || sni;
    return { fp, alpn, ciphers, sni, wsHost };
  }

  /** "&sni=..&fp=..&alpn=.." for vless:// and trojan:// links (no non-standard cipher field). */
  _uriTls() {
    const o = this.tlsOpt;
    let q = '&sni=' + encodeURIComponent(o.sni);
    if (o.fp) q += '&fp=' + encodeURIComponent(o.fp);
    if (o.alpn.length) q += '&alpn=' + encodeURIComponent(o.alpn.join(','));
    q += this._uriInsecure();
    return q;
  }

  /** "&allowInsecure=1&pcs=<sha256>" for the self-signed certificate (nothing when the edge has a real cert). */
  _uriInsecure() {
    let q = '';
    if (this.keepAllowInsecure) q += '&allowInsecure=1';
    if (this.pcs) q += '&pcs=' + this.pcs;
    return q;
  }

  _sbTls() {
    const o = this.tlsOpt;
    const t = { enabled: true, server_name: o.sni, insecure: this.insecure };
    if (o.alpn.length) t.alpn = o.alpn.slice();
    if (o.fp) t.utls = { enabled: true, fingerprint: o.fp };
    if (o.ciphers.length) t.cipher_suites = o.ciphers.slice();
    return t;
  }

  _clashTls(obj, sniKey = 'servername') {
    const o = this.tlsOpt;
    obj.tls = true;
    obj[sniKey] = o.sni;
    obj['skip-cert-verify'] = this.insecure;
    if (this.pcs) obj.fingerprint = this.pcs; // mihomo: pin the self-signed certificate
    if (o.fp) obj['client-fingerprint'] = o.fp === 'randomized' ? 'random' : o.fp;
    if (o.alpn.length) obj.alpn = o.alpn.slice();
    return obj;
  }

  generateHysteria2() {
    return null; // Hysteria removed as requested
  }

  generateVlessWs() {
    if (!this.config.enable.vlessWs) return null;
    if (this.edgeTls) return null; // covered by VLESS-WS-TLS (same inbound)
    const name = 'NOXEN - WS';
    const clashProxy = {
      name,
      type: 'vless',
      server: this.host,
      port: this.port,
      uuid: this.state.uuid,
      network: 'ws',
      tls: false,
      'ws-opts': {
        path: this.wsPath,
        headers: { Host: this.host }
      }
    };
    const sbOutbound = {
      type: 'vless',
      tag: name,
      server: this.host,
      server_port: this.port,
      uuid: this.state.uuid,
      transport: {
        type: 'ws',
        path: this.wsPath,
        headers: { Host: this.host }
      }
    };
    return {
      name,
      type: 'VLESS-WS',
      label: 'WebSocket Direct / CDN',
      compat: true,
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=none&type=ws&host=${this.host}&path=${urlSafeEncode(this.wsPath)}#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateVlessWsTls() {
    if (!this.config.enable.vlessWsTls) return null;
    const name = 'NOXEN - WS-TLS';
    const o = this.tlsOpt;
    const clashProxy = this._clashTls({
      name, type: 'vless', server: this.host, port: this.port, uuid: this.state.uuid, network: 'ws',
      'ws-opts': { path: this.wsPath, headers: { Host: o.wsHost } }
    });
    const sbOutbound = {
      type: 'vless', tag: name, server: this.host, server_port: this.port, uuid: this.state.uuid,
      tls: this._sbTls(),
      transport: { type: 'ws', path: this.wsPath, headers: { Host: o.wsHost } }
    };
    return {
      name,
      type: 'VLESS-WS-TLS',
      label: 'CDN Cloudflare Compatible',
      compat: true,
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=tls${this._uriTls()}&type=ws&host=${encodeURIComponent(o.wsHost)}&path=${urlSafeEncode(this.wsPath)}#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateVmessWsTls() {
    if (!this.config.enable.vmessWsTls) return null;
    const name = 'NOXEN - VMess-WS-TLS';
    const o = this.tlsOpt;
    const vmessConfig = {
      v: '2', ps: name, add: this.host, port: String(this.port), id: this.state.uuid, aid: '0', scy: 'auto',
      net: 'ws', type: 'none', host: o.wsHost, path: this.vmessPath, tls: 'tls', sni: o.sni
    };
    if (o.alpn.length) vmessConfig.alpn = o.alpn.join(',');
    if (o.fp) vmessConfig.fp = o.fp;
    if (this.keepAllowInsecure) vmessConfig.allowInsecure = true;
    if (this.pcs) vmessConfig.pcs = this.pcs;
    const uri = 'vmess://' + Buffer.from(JSON.stringify(vmessConfig)).toString('base64');
    const clashProxy = this._clashTls({
      name, type: 'vmess', server: this.host, port: this.port, uuid: this.state.uuid, alterId: 0, cipher: 'auto', network: 'ws',
      'ws-opts': { path: this.vmessPath, headers: { Host: o.wsHost } }
    });
    const sbOutbound = {
      type: 'vmess', tag: name, server: this.host, server_port: this.port, uuid: this.state.uuid, alter_id: 0, security: 'auto',
      tls: this._sbTls(),
      transport: { type: 'ws', path: this.vmessPath, headers: { Host: o.wsHost } }
    };
    return {
      name,
      type: 'VMess-WS-TLS',
      label: 'Classic Universal Client',
      compat: true,
      uri,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateVmessWs() {
    if (!this.config.enable.vmessWs) return null;
    if (this.edgeTls) return null; // covered by VMess-WS-TLS (same inbound)
    const name = 'NOXEN - VMess-WS';
    const vmessConfig = {
      v: '2',
      ps: name,
      add: this.host,
      port: String(this.port),
      id: this.state.uuid,
      aid: '0',
      scy: 'auto',
      net: 'ws',
      type: 'none',
      host: this.host,
      path: this.vmessPath,
      tls: 'none'
    };
    const uri = 'vmess://' + Buffer.from(JSON.stringify(vmessConfig)).toString('base64');
    const clashProxy = {
      name,
      type: 'vmess',
      server: this.host,
      port: this.port,
      uuid: this.state.uuid,
      alterId: 0,
      cipher: 'auto',
      network: 'ws',
      tls: false,
      'ws-opts': {
        path: this.vmessPath,
        headers: { Host: this.host }
      }
    };
    const sbOutbound = {
      type: 'vmess',
      tag: name,
      server: this.host,
      server_port: this.port,
      uuid: this.state.uuid,
      alter_id: 0,
      security: 'auto',
      transport: {
        type: 'ws',
        path: this.vmessPath,
        headers: { Host: this.host }
      }
    };
    return {
      name,
      type: 'VMess-WS',
      label: 'VMess WebSocket Direct',
      compat: true,
      uri,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  // ===== BK_PROTOCOLS_APPLIED: HTTPUpgrade for VLESS / VMess / Trojan (one generic builder) =====
  _httpUpgradeNode(proto, enabled, pathVal, type) {
    if (!enabled) return null;
    const tls = this.edgeTls; // Replit/Railway edge: TLS on 443; self-hosted: plain on PORT
    const o = this.tlsOpt;
    const hostHdr = tls ? o.wsHost : this.plainHost;
    const name = this.name(type + (tls ? '-TLS' : ''));
    const u = this.state.uuid;
    const base = { server: this.host, port: this.port };
    let uri; let clash; let sb;
    const clashWs = { network: 'ws', 'ws-opts': { path: pathVal, headers: { Host: hostHdr }, 'v2ray-http-upgrade': true } };
    const sbTransport = { type: 'httpupgrade', path: pathVal, host: hostHdr };
    if (proto === 'vless') {
      uri = `vless://${u}@${this.host}:${this.port}?encryption=none&security=${tls ? 'tls' + this._uriTls() : 'none'}&type=httpupgrade&host=${encodeURIComponent(hostHdr)}&path=${urlSafeEncode(pathVal)}#${urlSafeEncode(name)}`;
      clash = { name, type: 'vless', ...base, uuid: u, ...clashWs };
      sb = { type: 'vless', tag: name, server: this.host, server_port: this.port, uuid: u, transport: sbTransport };
    } else if (proto === 'vmess') {
      const v = { v: '2', ps: name, add: this.host, port: String(this.port), id: u, aid: '0', scy: 'auto', net: 'httpupgrade', type: 'none', host: hostHdr, path: pathVal, tls: tls ? 'tls' : '' };
      if (tls) { v.sni = o.sni; if (o.alpn.length) v.alpn = o.alpn.join(','); if (o.fp) v.fp = o.fp; }
      uri = 'vmess://' + Buffer.from(JSON.stringify(v)).toString('base64');
      clash = { name, type: 'vmess', ...base, uuid: u, alterId: 0, cipher: 'auto', ...clashWs };
      sb = { type: 'vmess', tag: name, server: this.host, server_port: this.port, uuid: u, alter_id: 0, security: 'auto', transport: sbTransport };
    } else {
      uri = `trojan://${u}@${this.host}:${this.port}?security=${tls ? 'tls' + this._uriTls() : 'none'}&type=httpupgrade&host=${encodeURIComponent(hostHdr)}&path=${urlSafeEncode(pathVal)}#${urlSafeEncode(name)}`;
      clash = { name, type: 'trojan', ...base, password: u, ...clashWs };
      sb = { type: 'trojan', tag: name, server: this.host, server_port: this.port, password: u, transport: sbTransport };
    }
    if (tls) { this._clashTls(clash, proto === 'trojan' ? 'sni' : 'servername'); sb.tls = this._sbTls(); } else { clash.tls = false; }
    if (proto === 'trojan' && !tls) clash = null; // Clash Meta (mihomo) always wraps Trojan in TLS: no plain-Trojan entry
    return {
      name, type: type + (tls ? '-TLS' : ''), label: type.replace('-', ' '), compat: true, uri, clash,
      singboxOutbound: [sb], singboxJson: JSON.stringify([sb], null, 2)
    };
  }

  generateVlessHttpUpgrade() { return this._httpUpgradeNode('vless', this.config.enable.vlessHttpUpgrade, this.huPath, 'VLESS-HTTPUpgrade'); }
  generateVmessHttpUpgrade() { return this._httpUpgradeNode('vmess', this.config.enable.vmessHttpUpgrade, this.vmHuPath, 'VMess-HTTPUpgrade'); }
  generateTrojanHttpUpgrade() { return this._httpUpgradeNode('trojan', this.config.enable.trojanHttpUpgrade, this.trHuPath, 'Trojan-HTTPUpgrade'); }

  /** Trojan-WS-TLS on a self-hosted port: TLS is terminated by the gate's internal HTTPS server (self-signed cert). */
  generateTrojanWsTls() {
    if (!this.config.enable.trojanWsTls || !this.config.enable.trojanWs) return null; // served by the Trojan-WS inbound
    if (this.edgeTls) return null; // generateTrojanWs() already emits Trojan-WS-TLS behind an edge
    const name = this.name('Trojan-WS-TLS');
    const o = this.tlsOpt;
    const sbOutbound = {
      type: 'trojan', tag: name, server: this.host, server_port: this.port, password: this.state.uuid,
      tls: this._sbTls(),
      transport: { type: 'ws', path: this.trPath, headers: { Host: o.wsHost } }
    };
    return {
      name, type: 'Trojan-WS-TLS', label: 'Trojan WebSocket TLS', compat: true,
      uri: `trojan://${this.state.uuid}@${this.host}:${this.port}?security=tls${this._uriTls()}&type=ws&host=${encodeURIComponent(o.wsHost)}&path=${urlSafeEncode(this.trPath)}#${urlSafeEncode(name)}`,
      clash: this._clashTls({
        name, type: 'trojan', server: this.host, port: this.port, password: this.state.uuid, network: 'ws',
        'ws-opts': { path: this.trPath, headers: { Host: o.wsHost } }
      }, 'sni'),
      singboxOutbound: [sbOutbound], singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  /** VLESS + gRPC + TLS (ALPN h2 only) on the shared port. Not possible behind Replit/Railway (edge speaks HTTP/1.1 to the app). */
  generateVlessGrpcTls() {
    if (!this.config.enable.vlessGrpcTls || this.edgeTls) return null;
    const name = this.name('VLESS-gRPC-TLS');
    const o = this.tlsOpt;
    const svc = this.grpcService;
    let q = '&sni=' + encodeURIComponent(o.sni) + (o.fp ? '&fp=' + encodeURIComponent(o.fp) : '') + '&alpn=h2' + this._uriInsecure();
    const sbTls = { enabled: true, server_name: o.sni, insecure: this.insecure, alpn: ['h2'] };
    if (o.fp) sbTls.utls = { enabled: true, fingerprint: o.fp };
    const sbOutbound = { type: 'vless', tag: name, server: this.host, server_port: this.port, uuid: this.state.uuid, tls: sbTls, transport: { type: 'grpc', service_name: svc } };
    const clash = { name, type: 'vless', server: this.host, port: this.port, uuid: this.state.uuid, network: 'grpc', tls: true, servername: o.sni, 'skip-cert-verify': this.insecure, alpn: ['h2'], 'grpc-opts': { 'grpc-service-name': svc } };
    if (this.pcs) clash.fingerprint = this.pcs;
    if (o.fp) clash['client-fingerprint'] = o.fp === 'randomized' ? 'random' : o.fp;
    return {
      name, type: 'VLESS-gRPC-TLS', label: 'gRPC TLS', compat: true,
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=tls${q}&type=grpc&serviceName=${urlSafeEncode(svc)}&mode=gun#${urlSafeEncode(name)}`,
      clash, singboxOutbound: [sbOutbound], singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  /** Shadowsocks over WebSocket (SIP002 + v2ray-plugin "websocket" mode, mux off) served by Xray-core. */
  generateShadowsocksWs() {
    if (!this.config.enable.ssWs || !this.config.ssWsPort || !this.state.shadowsocksPassword) return null;
    if (this.edgeTls) return null; // kept to self-hosted ports (plain WS); behind an edge use the VLESS/VMess/Trojan TLS links
    const name = this.name('Shadowsocks-WS');
    const method = this.config.shadowsocks.method || 'aes-256-gcm';
    const pass = this.state.shadowsocksPassword;
    const hostHdr = this.plainHost;
    const userinfo = /^2022-/i.test(method)
      ? encodeURIComponent(method) + ':' + encodeURIComponent(pass)
      : Buffer.from(`${method}:${pass}`).toString('base64url');
    const pluginOpts = `mode=websocket;host=${hostHdr};path=${this.ssWsPath};mux=0`;
    const sbOutbound = { type: 'shadowsocks', tag: name, server: this.host, server_port: this.port, method, password: pass, plugin: 'v2ray-plugin', plugin_opts: pluginOpts };
    return {
      name, type: 'Shadowsocks-WS', label: 'Shadowsocks + v2ray-plugin (WebSocket)', compat: true,
      uri: `ss://${userinfo}@${this.host}:${this.port}/?plugin=${encodeURIComponent('v2ray-plugin;' + pluginOpts)}#${urlSafeEncode(name)}`,
      clash: { name, type: 'ss', server: this.host, port: this.port, cipher: method, password: pass, plugin: 'v2ray-plugin', 'plugin-opts': { mode: 'websocket', host: hostHdr, path: this.ssWsPath, tls: false, mux: false } },
      singboxOutbound: [sbOutbound], singboxJson: JSON.stringify([sbOutbound], null, 2),
      note: 'Shadowsocks + v2ray-plugin (websocket, mux=0): v2rayN / v2rayNG / Hiddify / sing-box / Clash Meta'
    };
  }

  generateReality() {
    if (!this.config.enable.reality) return null;
    if (!this.state.realityPublicKey || !this.state.realityPrivateKey || this.state.realityPublicKey.length < 10) {
      try {
        const kp = crypto.generateKeyPairSync('x25519');
        this.state.realityPrivateKey = kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64url');
        this.state.realityPublicKey = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64url');
        this.state.realityShortId = this.state.realityShortId || crypto.randomBytes(4).toString('hex');
      } catch (_) {
        return null;
      }
    }
    const name = 'NOXEN - Reality';
    const target = String(this.config.reality.target || 'www.microsoft.com').replace(/[\[\]]/g, '').trim();
    const shortId = this.state.realityShortId || '12345678';
    const clashProxy = {
      name,
      type: 'vless',
      server: this.host,
      port: this.port,
      uuid: this.state.uuid,
      flow: 'xtls-rprx-vision',
      tls: true,
      'reality-opts': {
        'public-key': this.state.realityPublicKey,
        'short-id': shortId
      },
      'client-fingerprint': 'chrome',
      servername: target
    };
    const sbOutbound = {
      type: 'vless',
      tag: name,
      server: this.host,
      server_port: this.port,
      uuid: this.state.uuid,
      flow: 'xtls-rprx-vision',
      tls: {
        enabled: true,
        server_name: target,
        reality: {
          enabled: true,
          public_key: this.state.realityPublicKey,
          short_id: shortId
        },
        utls: { enabled: true, fingerprint: 'chrome' }
      }
    };
    return {
      name,
      type: 'VLESS-REALITY',
      label: 'Anti-blocking / Web traffic',
      compat: true,
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=reality&sni=${target}&fp=chrome&pbk=${this.state.realityPublicKey}&sid=${shortId}&type=tcp&flow=xtls-rprx-vision#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateShadowTls() {
    if (!this.config.enable.shadowTlsVless || !this.state.shadowTlsPassword) return null;
    const name = 'NOXEN - ShadowTLS';
    const sni = String(this.config.shadowTls.sni || 'www.microsoft.com').replace(/[\[\]]/g, '').trim();
    const clashProxy = {
      name,
      type: 'shadow-tls',
      server: this.host,
      port: this.port,
      password: this.state.shadowTlsPassword,
      version: 3,
      sni
    };
    const sbOutbounds = [
      {
        type: 'shadowtls',
        tag: name,
        server: this.host,
        server_port: this.port,
        version: 3,
        password: this.state.shadowTlsPassword,
        tls: {
          enabled: true,
          server_name: sni
        },
        detour: `${name}-detour`
      },
      {
        type: 'vless',
        tag: `${name}-detour`,
        server: this.host,
        server_port: this.port,
        uuid: this.state.uuid
      }
    ];
    return {
      name,
      type: 'ShadowTLS-VLESS',
      compat: false, // shadowtls:// is not recognized by v2rayN/v2rayNG
      uri: `shadowtls://${this.state.shadowTlsPassword}@${this.host}:${this.port}?sni=${sni}&version=3#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: sbOutbounds,
      singboxJson: JSON.stringify(sbOutbounds, null, 2),
      note: 'Use Hiddify, sing-box, or Clash Meta'
    };
  }

  generateShadowsocks() {
    if (!this.config.enable.shadowsocks || !this.state.shadowsocksPassword) return null;
    const name = 'NOXEN - Shadowsocks';
    const method = this.config.shadowsocks.method || 'aes-256-gcm';
    const auth = Buffer.from(`${method}:${this.state.shadowsocksPassword}`).toString('base64');
    const clashProxy = {
      name,
      type: 'ss',
      server: this.host,
      port: this.port,
      cipher: method,
      password: this.state.shadowsocksPassword
    };
    const sbOutbound = {
      type: 'shadowsocks',
      tag: name,
      server: this.host,
      server_port: this.port,
      method,
      password: this.state.shadowsocksPassword
    };
    return {
      name,
      type: 'Shadowsocks',
      compat: true,
      uri: `ss://${auth}@${this.host}:${this.port}#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  _getOrGenerateWgKeys() {
    let clientPriv = this.state && this.state.wireguardClientPrivateKey;
    let clientPub = this.state && this.state.wireguardClientPublicKey;
    let serverPriv = this.state && this.state.wireguardPrivateKey;
    let serverPub = this.state && this.state.wireguardPublicKey;

    const isValidBase64Key = (k) => typeof k === 'string' && k.trim().length >= 40;

    if (!isValidBase64Key(clientPriv)) {
      try {
        const kp = crypto.generateKeyPairSync('x25519');
        clientPriv = kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64');
        clientPub = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
      } catch (_) {
        const raw = crypto.randomBytes(32);
        raw[0] &= 248; raw[31] &= 127; raw[31] |= 64;
        clientPriv = raw.toString('base64');
        clientPub = deriveX25519PublicKey(clientPriv) || crypto.randomBytes(32).toString('base64');
      }
    } else {
      const derived = deriveX25519PublicKey(clientPriv);
      if (derived) clientPub = derived;
    }

    if (!isValidBase64Key(serverPriv)) {
      try {
        const kp = crypto.generateKeyPairSync('x25519');
        serverPriv = kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32).toString('base64');
        serverPub = kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
      } catch (_) {
        const raw = crypto.randomBytes(32);
        raw[0] &= 248; raw[31] &= 127; raw[31] |= 64;
        serverPriv = raw.toString('base64');
        serverPub = deriveX25519PublicKey(serverPriv) || crypto.randomBytes(32).toString('base64');
      }
    } else {
      const derived = deriveX25519PublicKey(serverPriv);
      if (derived) serverPub = derived;
    }

    if (this.state) {
      this.state.wireguardClientPrivateKey = clientPriv;
      this.state.wireguardClientPublicKey = clientPub;
      this.state.wireguardPrivateKey = serverPriv;
      this.state.wireguardPublicKey = serverPub;
    }

    return { clientPriv, clientPub, serverPub };
  }

  generateWireGuard() {
    try {
      if (!this.config || !this.config.enable || !this.config.enable.wireguard) return null;

      const keys = this._getOrGenerateWgKeys();
      const clientPrivateKey = keys.clientPriv;
      const serverPublicKey = keys.serverPub;

      if (!clientPrivateKey || !serverPublicKey) return null;

      const name = 'NOXEN - WireGuard';
      const port = (this.config.wireguard && this.config.wireguard.port) || this.port || 51820;
      const clientIp = (this.config.wireguard && this.config.wireguard.clientIp) || '10.66.66.2/32';
      const ifaceAddress = clientIp.endsWith('/32') ? clientIp.replace('/32', '/24') : clientIp;
      const mtu = (this.config.wireguard && this.config.wireguard.mtu) || 1420;

      const wgConf = [
        '[Interface]',
        `PrivateKey = ${clientPrivateKey}`,
        `Address = ${ifaceAddress}`,
        'DNS = 1.1.1.1, 8.8.8.8',
        `MTU = ${mtu}`,
        '',
        '[Peer]',
        `PublicKey = ${serverPublicKey}`,
        `Endpoint = ${this.host}:${port}`,
        'AllowedIPs = 0.0.0.0/0, ::/0',
        'PersistentKeepalive = 25'
      ].join('\n') + '\n';

      const clashProxy = {
        name,
        type: 'wireguard',
        server: this.host,
        port,
        ip: clientIp.replace(/\/.*$/, ''),
        'public-key': serverPublicKey,
        'private-key': clientPrivateKey,
        udp: true,
        'remote-dns-resolve': true,
        dns: ['1.1.1.1', '8.8.8.8'],
        mtu
      };

      const sbOutbound = {
        type: 'wireguard',
        tag: name,
        server: this.host,
        server_port: port,
        local_address: [clientIp],
        private_key: clientPrivateKey,
        peer_public_key: serverPublicKey,
        mtu
      };

      const rawUri = `wireguard://${encodeURIComponent(clientPrivateKey)}@${this.host}:${port}?publickey=${encodeURIComponent(serverPublicKey)}&address=${encodeURIComponent(clientIp)}&mtu=${mtu}#${urlSafeEncode(name)}`;

      return {
        name,
        type: 'WireGuard',
        compat: false,
        uri: rawUri,
        wgConf,
        clash: clashProxy,
        singboxOutbound: [sbOutbound],
        singboxJson: JSON.stringify([sbOutbound], null, 2),
        note: 'WireGuard .conf / Clash Meta / Sing-box'
      };
    } catch (err) {
      console.warn(`[WARN] WireGuard generation failed: ${err.message}. Skipping.`);
      return null;
    }
  }

  generateTuic() {
    if (!this.config.enable.tuic) return null;
    const name = 'NOXEN - TUIC';
    const port = this.config.tuic.port || 8443;
    const sni = this.config.sniHy2 || 'www.google.com';
    const cc = this.config.tuic.congestionController || 'bbr';

    const clashProxy = {
      name,
      type: 'tuic',
      server: this.host,
      port,
      uuid: this.state.uuid,
      password: this.state.uuid,
      alpn: ['h3'],
      sni,
      'skip-cert-verify': true,
      'congestion-controller': cc,
      udp: true
    };

    const sbOutbound = {
      type: 'tuic',
      tag: name,
      server: this.host,
      server_port: port,
      uuid: this.state.uuid,
      password: this.state.uuid,
      congestion_controller: cc,
      tls: {
        enabled: true,
        server_name: sni,
        alpn: ['h3'],
        insecure: true
      }
    };

    return {
      name,
      type: 'TUIC',
      compat: false,
      uri: `tuic://${this.state.uuid}:${this.state.uuid}@${this.host}:${port}?congestion_control=${cc}&alpn=h3&sni=${sni}&allow_insecure=1#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  /** XHTTP link options: XHTTP_MODE (default packet-up), XHTTP_ALPN (default h2 - Railway edge negotiates h2; Xray's xhttp client must match the edge ALPN). */
  static xhttpOptions() {
    const MODES = ['auto', 'packet-up', 'stream-up', 'stream-one'];
    let mode = String(process.env.XHTTP_MODE || 'packet-up').trim().toLowerCase();
    if (!MODES.includes(mode)) mode = 'packet-up';
    const raw = process.env.XHTTP_ALPN === undefined ? 'h2' : String(process.env.XHTTP_ALPN).trim();
    const alpn = /^(none|off|false)?$/i.test(raw) ? [] : raw.split(',').map(x => x.trim()).filter(Boolean);
    return { mode, alpn };
  }

  generateXhttp() {
    if (!this.config.enable.vlessXhttp) return null;
    if (this.config.xhttpPort === null) return null; // Xray-core failed to start
    if (this.edgeTls) {
      const name = 'NOXEN - XHTTP-TLS';
      const o = this.tlsOpt;
      const x = LinkGenerator.xhttpOptions();
      let q = '&sni=' + encodeURIComponent(o.sni);
      if (o.fp) q += '&fp=' + encodeURIComponent(o.fp);
      if (x.alpn.length) q += '&alpn=' + encodeURIComponent(x.alpn.join(','));
      return {
        name,
        type: 'VLESS-XHTTP-TLS',
        label: 'VLESS-XHTTP-TLS',
        note: 'VLESS-XHTTP-TLS (Xray clients: v2rayNG, v2rayN, Hiddify w/ xray core)',
        compat: true, // v2ray subscription only; no Clash / sing-box outbound (unsupported there)
        uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=tls${q}&type=xhttp&host=${encodeURIComponent(o.wsHost)}&path=${urlSafeEncode(this.xhPath)}&mode=${x.mode}#${urlSafeEncode(name)}`,
        clash: null
      };
    }
    const name = this.name('VLESS-XHTTP');
    return {
      name,
      type: 'VLESS-XHTTP',
      label: 'VLESS XHTTP',
      note: 'VLESS-XHTTP (Xray-core clients: v2rayN, v2rayNG, Hiddify w/ xray core)',
      compat: true, // BK_PROTOCOLS_APPLIED: listed in the normal subscription too (Xray clients support xhttp)
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=none&type=xhttp&host=${encodeURIComponent(this.plainHost)}&path=${urlSafeEncode(this.xhPath)}&mode=packet-up#${urlSafeEncode(name)}`,
      clash: null
    };
  }

  generateArgo(argoDomain) {
    if (!this.config.enable.argo || !argoDomain) return null;
    const name = 'NOXEN - Argo';
    const clashProxy = {
      name,
      type: 'vless',
      server: argoDomain,
      port: 443,
      uuid: this.state.uuid,
      network: 'ws',
      tls: true,
      servername: argoDomain,
      'ws-opts': {
        path: this.wsPath,
        headers: { Host: argoDomain }
      }
    };
    const sbOutbound = {
      type: 'vless',
      tag: name,
      server: argoDomain,
      server_port: 443,
      uuid: this.state.uuid,
      tls: {
        enabled: true,
        server_name: argoDomain
      },
      transport: {
        type: 'ws',
        path: this.wsPath,
        headers: { Host: argoDomain }
      }
    };
    return {
      name,
      type: 'VLESS-Argo',
      compat: true,
      uri: `vless://${this.state.uuid}@${argoDomain}:443?encryption=none&security=tls&sni=${argoDomain}&type=ws&host=${argoDomain}&path=${urlSafeEncode(this.wsPath)}#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateTrojanWs() {
    if (!this.config.enable.trojanWs) return null;
    if (this.edgeTls) {
      const name = 'NOXEN - Trojan-WS-TLS';
      const o = this.tlsOpt;
      const sbOutbound = {
        type: 'trojan', tag: name, server: this.host, server_port: this.port, password: this.state.uuid,
        tls: this._sbTls(),
        transport: { type: 'ws', path: this.trPath, headers: { Host: o.wsHost } }
      };
      return {
        name,
        type: 'Trojan-WS-TLS',
        label: 'Trojan WebSocket TLS',
        compat: true,
        uri: `trojan://${this.state.uuid}@${this.host}:${this.port}?security=tls${this._uriTls()}&type=ws&host=${encodeURIComponent(o.wsHost)}&path=${urlSafeEncode(this.trPath)}#${urlSafeEncode(name)}`,
        clash: this._clashTls({
          name, type: 'trojan', server: this.host, port: this.port, password: this.state.uuid, network: 'ws',
          'ws-opts': { path: this.trPath, headers: { Host: o.wsHost } }
        }, 'sni'),
        singboxOutbound: [sbOutbound],
        singboxJson: JSON.stringify([sbOutbound], null, 2)
      };
    }
    const name = 'NOXEN - Trojan-WS';
    const trPath = this.trPath;
    const clashProxy = {
      name,
      type: 'trojan',
      server: this.host,
      port: this.port,
      password: this.state.uuid,
      network: 'ws',
      tls: false,
      'ws-opts': {
        path: trPath,
        headers: { Host: this.host }
      }
    };
    const sbOutbound = {
      type: 'trojan',
      tag: name,
      server: this.host,
      server_port: this.port,
      password: this.state.uuid,
      transport: {
        type: 'ws',
        path: trPath,
        headers: { Host: this.host }
      }
    };
    return {
      name,
      type: 'Trojan-WS',
      label: 'Trojan WebSocket Direct',
      compat: true,
      uri: `trojan://${this.state.uuid}@${this.host}:${this.port}?security=none&type=ws&host=${this.host}&path=${urlSafeEncode(trPath)}#${urlSafeEncode(name)}`,
      clash: null, // BK_PROTOCOLS_APPLIED: mihomo always uses TLS for Trojan (the entry could never connect); use Trojan-WS-TLS there
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateTrojanGrpcTls() {
    if (!this.config.enable.trojanGrpcTls) return null;
    const name = 'NOXEN - gRPC';
    const sni = this.config.domain || this.host;
    const serviceName = this.grpcService;
    const clashProxy = {
      name,
      type: 'trojan',
      server: this.host,
      port: this.port,
      password: this.state.uuid,
      network: 'grpc',
      tls: true,
      sni: sni,
      'skip-cert-verify': true,
      alpn: ['h2'],
      'grpc-opts': {
        'grpc-service-name': serviceName
      }
    };
    const sbOutbound = {
      type: 'trojan',
      tag: name,
      server: this.host,
      server_port: this.port,
      password: this.state.uuid,
      tls: {
        enabled: true,
        server_name: sni,
        alpn: ['h2'],
        insecure: true
      },
      transport: {
        type: 'grpc',
        service_name: serviceName
      }
    };
    return {
      name,
      type: 'Trojan-gRPC-TLS',
      label: 'CDN gRPC Alternative',
      compat: true,
      uri: `trojan://${this.state.uuid}@${this.host}:${this.port}?security=tls&sni=${sni}&alpn=h2&type=grpc&serviceName=${urlSafeEncode(serviceName)}&fp=chrome${this._uriInsecure()}#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  generateVlessGrpc() {
    if (!this.config.enable.vlessGrpc) return null;
    if (this.edgeTls) return null; // BK_PROTOCOLS_APPLIED: an HTTP/1.1 edge (Replit/Railway) cannot carry h2c gRPC
    const name = this.name('VLESS-gRPC');
    const serviceName = this.grpcService;
    const clashProxy = {
      name,
      type: 'vless',
      server: this.host,
      port: this.port,
      uuid: this.state.uuid,
      network: 'grpc',
      tls: false,
      'grpc-opts': {
        'grpc-service-name': serviceName
      }
    };
    const sbOutbound = {
      type: 'vless',
      tag: name,
      server: this.host,
      server_port: this.port,
      uuid: this.state.uuid,
      transport: {
        type: 'grpc',
        service_name: serviceName
      }
    };
    return {
      name,
      type: 'VLESS-gRPC',
      label: 'gRPC Direct',
      compat: true,
      uri: `vless://${this.state.uuid}@${this.host}:${this.port}?encryption=none&security=none&type=grpc&serviceName=${urlSafeEncode(serviceName)}&mode=gun#${urlSafeEncode(name)}`,
      clash: clashProxy,
      singboxOutbound: [sbOutbound],
      singboxJson: JSON.stringify([sbOutbound], null, 2)
    };
  }

  getAllNodes(options = {}) {
    let argoDomain = null;
    let compat = 'v2ray';
    let allowLocalHost = this.config.allowLocalHostLinks || false;

    if (typeof options === 'string') {
      argoDomain = options;
    } else if (options && typeof options === 'object') {
      argoDomain = options.argoDomain || null;
      if (options.compat) compat = options.compat;
      if (options.allowLocalHostLinks !== undefined) allowLocalHost = options.allowLocalHostLinks;
    }

    let wgNode = null;
    try {
      wgNode = this.generateWireGuard();
    } catch (err) {
      console.warn(`[WARN] WireGuard skipped in getAllNodes: ${err.message}`);
    }

    const all = [
      this.generateReality(),
      this.generateVlessWsTls(),
      this.generateTrojanGrpcTls(),
      this.generateVmessWsTls(),
      this.generateVlessWs(),
      this.generateVmessWs(),
      this.generateTrojanWs(),
      this.generateTrojanWsTls(),
      this.generateVlessHttpUpgrade(),
      this.generateVmessHttpUpgrade(),
      this.generateTrojanHttpUpgrade(),
      this.generateVlessGrpc(),
      this.generateVlessGrpcTls(),
      this.generateXhttp(),
      this.generateShadowsocksWs(),
      this.generateShadowsocks(),
      wgNode,
      this.generateShadowTls(),
      this.generateTuic(),
      this.generateArgo(argoDomain)
    ].filter(Boolean);

    return all.filter(node => isValidNode(node, { allowLocalHostLinks: allowLocalHost, compatMode: compat }));
  }

  buildClashMetaYaml(nodes) {
    const proxyLines = [];
    const proxyNames = [];

    for (const node of nodes) {
      if (!node.clash) continue;
      proxyNames.push(node.clash.name);
      proxyLines.push(`  - name: ${yamlSafeQuote(node.clash.name)}`);
      proxyLines.push(`    type: ${node.clash.type}`);
      proxyLines.push(`    server: ${yamlSafeQuote(node.clash.server)}`);
      proxyLines.push(`    port: ${node.clash.port}`);
      if (node.clash.fingerprint) proxyLines.push(`    fingerprint: ${yamlSafeQuote(node.clash.fingerprint)}`);
      if (node.clash.plugin) {
        proxyLines.push(`    plugin: ${node.clash.plugin}`);
        const po = node.clash['plugin-opts'] || {};
        proxyLines.push(`    plugin-opts:`);
        for (const [k, v] of Object.entries(po)) proxyLines.push(`      ${k}: ${typeof v === 'string' ? yamlSafeQuote(v) : v}`);
      }

      if (node.clash.password) proxyLines.push(`    password: ${yamlSafeQuote(node.clash.password)}`);
      if (node.clash.uuid) proxyLines.push(`    uuid: ${yamlSafeQuote(node.clash.uuid)}`);
      if (node.clash.alterId !== undefined) proxyLines.push(`    alterId: ${node.clash.alterId}`);
      if (node.clash.sni) proxyLines.push(`    sni: ${yamlSafeQuote(node.clash.sni)}`);
      if (node.clash.servername) proxyLines.push(`    servername: ${yamlSafeQuote(node.clash.servername)}`);
      if (node.clash['skip-cert-verify'] !== undefined) proxyLines.push(`    skip-cert-verify: ${node.clash['skip-cert-verify']}`);
      if (node.clash.obfs) proxyLines.push(`    obfs: ${node.clash.obfs}`);
      if (node.clash['obfs-password']) proxyLines.push(`    obfs-password: ${yamlSafeQuote(node.clash['obfs-password'])}`);
      if (node.clash.alpn) proxyLines.push(`    alpn: [${node.clash.alpn.map(yamlSafeQuote).join(', ')}]`);
      if (node.clash.network) proxyLines.push(`    network: ${node.clash.network}`);
      if (node.clash.tls !== undefined) proxyLines.push(`    tls: ${node.clash.tls}`);
      if (node.clash.flow) proxyLines.push(`    flow: ${node.clash.flow}`);
      if (node.clash['client-fingerprint']) proxyLines.push(`    client-fingerprint: ${node.clash['client-fingerprint']}`);

      if (node.clash.ip) proxyLines.push(`    ip: ${yamlSafeQuote(node.clash.ip)}`);
      if (node.clash['public-key']) proxyLines.push(`    public-key: ${yamlSafeQuote(node.clash['public-key'])}`);
      if (node.clash['private-key']) proxyLines.push(`    private-key: ${yamlSafeQuote(node.clash['private-key'])}`);
      if (node.clash.udp !== undefined) proxyLines.push(`    udp: ${node.clash.udp}`);
      if (node.clash['remote-dns-resolve'] !== undefined) proxyLines.push(`    remote-dns-resolve: ${node.clash['remote-dns-resolve']}`);
      if (node.clash.dns) proxyLines.push(`    dns: [${node.clash.dns.map(yamlSafeQuote).join(', ')}]`);
      if (node.clash.mtu) proxyLines.push(`    mtu: ${node.clash.mtu}`);
      if (node.clash['congestion-controller']) proxyLines.push(`    congestion-controller: ${yamlSafeQuote(node.clash['congestion-controller'])}`);

      if (node.clash['reality-opts']) {
        proxyLines.push(`    reality-opts:`);
        proxyLines.push(`      public-key: ${yamlSafeQuote(node.clash['reality-opts']['public-key'])}`);
        proxyLines.push(`      short-id: ${yamlSafeQuote(node.clash['reality-opts']['short-id'])}`);
      }

      if (node.clash['ws-opts']) {
        proxyLines.push(`    ws-opts:`);
        proxyLines.push(`      path: ${yamlSafeQuote(node.clash['ws-opts'].path)}`);
        if (node.clash['ws-opts'].headers) {
          proxyLines.push(`      headers:`);
          for (const [k, v] of Object.entries(node.clash['ws-opts'].headers)) {
            proxyLines.push(`        ${k}: ${yamlSafeQuote(v)}`);
          }
        }
        if (node.clash['ws-opts']['v2ray-http-upgrade']) proxyLines.push(`      v2ray-http-upgrade: true`);
      }

      if (node.clash['httpupgrade-opts']) {
        proxyLines.push(`    httpupgrade-opts:`);
        proxyLines.push(`      path: ${yamlSafeQuote(node.clash['httpupgrade-opts'].path)}`);
        proxyLines.push(`      host: ${yamlSafeQuote(node.clash['httpupgrade-opts'].host)}`);
      }

      if (node.clash['grpc-opts']) {
        proxyLines.push(`    grpc-opts:`);
        proxyLines.push(`      grpc-service-name: ${yamlSafeQuote(node.clash['grpc-opts']['grpc-service-name'])}`);
      }

      if (node.clash.cipher) proxyLines.push(`    cipher: ${node.clash.cipher}`);
      if (node.clash.version) proxyLines.push(`    version: ${node.clash.version}`);
    }

    const proxiesBlock = proxyLines.join('\n');
    const proxyListStr = proxyNames.map(name => `      - ${yamlSafeQuote(name)}`).join('\n');

    return `# NOXEN - Clash Meta (Mihomo) Subscription
port: 7890
socks-port: 7891
allow-lan: true
mode: rule
log-level: info

proxies:
${proxiesBlock}

proxy-groups:
  - name: "🛡️ NOXEN"
    type: select
    proxies:
      - "⚡ Auto Select"
${proxyListStr}

  - name: "⚡ Auto Select"
    type: url-test
    url: http://www.gstatic.com/generate_204
    interval: 300
    tolerance: 50
    proxies:
${proxyListStr}

rules:
  - MATCH,"🛡️ NOXEN"
`;
  }

  buildSingBoxClientJson(nodes) {
    const outbounds = [];
    const proxyTags = [];

    for (const node of nodes) {
      if (node.singboxOutbound && Array.isArray(node.singboxOutbound)) {
        for (const ob of node.singboxOutbound) {
          outbounds.push(ob);
        }
        proxyTags.push(node.name);
      }
    }

    const allOutbounds = [];

    if (proxyTags.length > 0) {
      allOutbounds.push(
        {
          type: 'selector',
          tag: '🛡️ NOXEN',
          outbounds: ['⚡ Auto Select', ...proxyTags]
        },
        {
          type: 'urltest',
          tag: '⚡ Auto Select',
          outbounds: [...proxyTags],
          url: 'http://www.gstatic.com/generate_204',
          interval: '5m'
        }
      );
    }

    allOutbounds.push(...outbounds);
    allOutbounds.push({ type: 'direct', tag: 'direct' }); // BK_PROTOCOLS_APPLIED: no legacy "block" outbound (removed in sing-box 1.13)

    return JSON.stringify({
      log: { level: 'info' },
      outbounds: allOutbounds
    }, null, 2);
  }
}

// --- Module: lib/panel/http-panel.js ---
function createHttpPanel(config, stateManager, engineStatusGetter, resolvedHostGetter) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => { res.setHeader('Server', 'nginx'); next(); });
  const panelPath = config.panelPath.replace(/^\//, '') || 'noxen';

  // ===== XHTTP -> Xray-core streaming reverse proxy (registered before any auth / static route) =====
  const BK_XHTTP_PATH = XrayEngine.xhttpPath();
  const BK_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'upgrade', 'te', 'trailer', 'proxy-authorization']);
  let bkXhttpLogged = 0;
  app.use((req, res, next) => {
    let p = String(req.url || '').split('?')[0];
    try { p = decodeURIComponent(p); } catch (_) {}
    if (!(p === BK_XHTTP_PATH || p.startsWith(BK_XHTTP_PATH + '/'))) return next();
    const port = config.xhttpPort;
    if (!port) { res.statusCode = 404; return res.end(); }
    if (bkXhttpLogged < 10) { bkXhttpLogged++; Logger.info(`XHTTP ${req.method} ${p.slice(BK_XHTTP_PATH.length) || '/'} -> xray :${port}`); }
    for (const sock of [req.socket]) { try { sock.setTimeout(0); sock.setNoDelay(true); sock.setKeepAlive(true, 10000); } catch (_) {} }
    const headers = {};
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      if (BK_HOP.has(k.toLowerCase())) continue;
      headers[k] = headers[k] === undefined ? req.rawHeaders[i + 1] : [].concat(headers[k], req.rawHeaders[i + 1]);
    }
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers, agent: false });
    up.on('socket', (sk) => { try { sk.setTimeout(0); sk.setNoDelay(true); } catch (_) {} });
    up.on('response', (pr) => {
      const out = {};
      for (let i = 0; i < pr.rawHeaders.length; i += 2) {
        const k = pr.rawHeaders[i];
        if (BK_HOP.has(k.toLowerCase())) continue;
        out[k] = out[k] === undefined ? pr.rawHeaders[i + 1] : [].concat(out[k], pr.rawHeaders[i + 1]);
      }
      res.removeHeader('X-Powered-By');
      res.writeHead(pr.statusCode, pr.statusMessage, out);
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
      pr.on('data', (b) => BkTraffic.add('VLESS-XHTTP', 0, b.length));
      pr.pipe(res);
      pr.on('error', () => { try { res.destroy(); } catch (_) {} });
    });
    up.on('error', () => {
      if (!res.headersSent) { res.statusCode = 502; res.end(); } else { try { res.destroy(); } catch (_) {} }
    });
    const bkXhDone = BkTraffic.open('VLESS-XHTTP');
    res.once('close', bkXhDone);
    req.on('data', (b) => BkTraffic.add('VLESS-XHTTP', b.length, 0));
    req.pipe(up);
    req.on('error', () => { try { up.destroy(); } catch (_) {} });
    res.on('close', () => { if (!res.writableFinished) { try { up.destroy(); } catch (_) {} } });
  });

  // ===== NOXEN: password login (create on first visit) =====
  const bkAuthFile = path.join(stateManager.paths.dataDir, 'auth.json');
  let bkAuthCache = null;
  const bkLoadAuth = () => { if (bkAuthCache) return bkAuthCache; try { bkAuthCache = JSON.parse(fs.readFileSync(bkAuthFile, 'utf8')) || {}; } catch (_) { bkAuthCache = {}; } return bkAuthCache; };
  const bkSaveAuth = (a) => {
    bkAuthCache = a;
    try {
      fs.mkdirSync(path.dirname(bkAuthFile), { recursive: true });
      fs.writeFileSync(bkAuthFile, JSON.stringify(a, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (err) { Logger.warn('Could not save auth.json: ' + err.message); }
  };
  (function bkInitAuth() {
    const a = bkLoadAuth();
    if (process.env.RESET_PANEL_PASSWORD === 'true') {
      delete a.hash; delete a.salt; delete a.envFp; a.secret = '';
      Logger.warn('NOXEN password was reset. Open the panel to create a new one, then delete NOXEN_RESET_PASSWORD.');
    }
    if (!a.secret) a.secret = crypto.randomBytes(32).toString('hex');
    const envTok = String(process.env.SUB_TOKEN || '').trim();
    if (envTok) a.subToken = envTok;
    if (!a.subToken) a.subToken = crypto.randomBytes(18).toString('base64url');
    const envPw = String(process.env.PANEL_PASSWORD || '');
    if (envPw && process.env.RESET_PANEL_PASSWORD !== 'true') {
      const same = a.hash && a.salt && crypto.scryptSync(envPw, String(a.salt), 64).toString('hex') === a.hash;
      const envFp = crypto.createHash('sha256').update(envPw).digest('hex');
      if (same) a.envFp = envFp;
      else if (a.envFp !== envFp) { // only apply the variable when it is new or changed, so a password changed in the panel survives restarts
        if (envPw.length < 8) Logger.warn('NOXEN_PASSWORD is shorter than 8 characters - ignored.');
        else { a.salt = crypto.randomBytes(16).toString('hex'); a.hash = crypto.scryptSync(envPw, a.salt, 64).toString('hex'); a.envFp = envFp; Logger.info('NOXEN password set from NOXEN_PASSWORD secret.'); }
      }
    }
    bkSaveAuth(a);
  })();
  const bkHash = (pw, salt) => crypto.scryptSync(String(pw), String(salt), 64).toString('hex');
  const bkSafeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const bkSign = (secret, v) => crypto.createHmac('sha256', secret).update(String(v)).digest('hex');
  const bkCookies = (req) => {
    const out = {};
    String(req.headers.cookie || '').split(';').forEach((p) => {
      const i = p.indexOf('=');
      if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (_) {} }
    });
    return out;
  };
  const bkIsHttps = (req) => req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  const BK_SESSION_DAYS = 30;
  const bkSetSession = (req, res, a) => {
    const exp = String(Date.now() + BK_SESSION_DAYS * 86400000);
    const val = exp + '.' + bkSign(a.secret, exp);
    res.setHeader('Set-Cookie', 'bk_session=' + val + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (BK_SESSION_DAYS * 86400) + (bkIsHttps(req) ? '; Secure' : ''));
  };
  const bkHasSession = (req) => {
    const a = bkLoadAuth();
    if (!a.hash || !a.secret) return false;
    const parts = String(bkCookies(req).bk_session || '').split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1] || Number(parts[0]) < Date.now()) return false;
    return bkSafeEq(parts[1], bkSign(a.secret, parts[0]));
  };
  const bkFails = new Map();
  // X-Forwarded-For is only believed from a proxy on this machine; a visitor could forge it to dodge the login block
  const bkIp = (req) => {
    const peer = String((req.socket && req.socket.remoteAddress) || '');
    const local = /^(::1$|127\.|::ffff:127\.)/.test(peer);
    return (local && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || peer;
  };
  const bkGlobal = { count: 0, first: Date.now() };
  const bkBlocked = (ip) => {
    const r = bkFails.get(ip);
    if (r && r.count >= 8 && Date.now() - r.first < 15 * 60000) return true;
    return bkGlobal.count >= 60 && Date.now() - bkGlobal.first < 60000;
  };
  const bkFail = (ip) => {
    const t = Date.now();
    if (t - bkGlobal.first > 60000) { bkGlobal.count = 0; bkGlobal.first = t; }
    bkGlobal.count++;
    const r = bkFails.get(ip);
    if (!r || t - r.first > 15 * 60000) bkFails.set(ip, { count: 1, first: t }); else r.count++;
    if (bkFails.size > 5000) bkFails.clear();
  };
  const bkPrune = setInterval(() => { const t = Date.now(); for (const [k, v] of bkFails) if (t - v.first > 15 * 60000) bkFails.delete(k); }, 10 * 60000);
  if (bkPrune.unref) bkPrune.unref();
  const bkEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // two-step login (standard 6-digit authenticator codes, RFC 6238)
  const bk2fa = String(process.env.ADMIN_2FA || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (process.env.ADMIN_2FA && bk2fa.length < 16) Logger.warn('ADMIN_2FA is too short (16+ letters/digits 2-7): two-step login is OFF');
  let bk2faUsed = 0;
  const bk2faOk = (code) => {
    if (bk2fa.length < 16) return true;
    const step = nxTotpStep(bk2fa, code, bk2faUsed);
    if (step) bk2faUsed = step; // each code works once
    return !!step;
  };
  const bkPage = (mode, msg) => {
    const html = BkNoxen.loginPage({ setup: mode === 'setup', needKey: mode === 'setup' && !!process.env.SETUP_KEY, msg, panelPath });
    if (mode !== 'login' || bk2fa.length < 16) return html;
    return html.replace(/<button/, '<input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="6-digit code" required style="width:100%;box-sizing:border-box;margin:8px 0;padding:12px;border-radius:10px;font-size:16px"><button');
  };
  const bkSendPage = (res, mode, msg, code) => {
    res.status(code || 200);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(bkPage(mode, msg));
  };
  // basic hardening for everything under the panel path (no sniffing, no framing, no referrer leaks, API never cached)
  app.use('/' + panelPath, (req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (bkIsHttps(req) && !/^(0|false|no|off)$/i.test(String(process.env.HSTS || ''))) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.path.indexOf('/api/') === 0) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  // change the panel password from inside the panel (needs the current one; every other login is signed out)
  app.post('/' + panelPath + '/api/nx/password', express.json({ limit: '4kb' }), (req, res) => {
    const out = (code, o) => { res.status(code); res.setHeader('Content-Type', 'application/json'); res.send(JSON.stringify(o)); };
    if (!bkHasSession(req)) return out(401, { ok: false, error: 'login required' });
    if (req.get('x-bk-req') !== '1') return out(403, { ok: false, error: 'forbidden' });
    const ip = bkIp(req); const a = bkLoadAuth(); const b = req.body || {};
    if (bkBlocked(ip)) return out(429, { ok: false, error: 'Too many attempts, try again in 15 minutes.' });
    if (!a.hash || !bkSafeEq(bkHash(String(b.current || ''), a.salt), a.hash)) { bkFail(ip); return out(400, { ok: false, error: 'Current password is wrong.' }); }
    const next = String(b.next || '');
    if (next.length < 8) return out(400, { ok: false, error: 'New password must be at least 8 characters.' });
    if (next.length > 200) return out(400, { ok: false, error: 'New password is too long.' });
    if (next === String(b.current || '')) return out(400, { ok: false, error: 'New password must be different.' });
    a.salt = crypto.randomBytes(16).toString('hex'); a.hash = bkHash(next, a.salt);
    a.secret = crypto.randomBytes(32).toString('hex'); // old session cookies stop working everywhere
    bkSaveAuth(a); bkFails.delete(ip);
    bkSetSession(req, res, a); // this browser stays logged in
    Logger.success('NOXEN password changed from the panel.');
    out(200, { ok: true });
  });
  app.get('/' + panelPath + '/login', (req, res) => {
    const a = bkLoadAuth();
    if (a.hash && bkHasSession(req)) return res.redirect(302, '/' + panelPath);
    bkSendPage(res, a.hash ? 'login' : 'setup', '');
  });
  app.post('/' + panelPath + '/login', express.urlencoded({ extended: false, limit: '10kb' }), (req, res) => {
    const a = bkLoadAuth();
    const ip = bkIp(req);
    const b = req.body || {};
    const mode = a.hash ? 'login' : 'setup';
    if (bkBlocked(ip)) return bkSendPage(res, mode, 'تلاش زیاد. ۱۵ دقیقه دیگه امتحان کن. / Too many attempts, try again in 15 minutes.', 429);
    if (!a.hash) {
      if (process.env.SETUP_KEY && !bkSafeEq(String(b.setup_key || ''), process.env.SETUP_KEY)) { bkFail(ip); return bkSendPage(res, 'setup', 'Setup Key اشتباهه. / Wrong setup key.', 401); }
      const pw = String(b.password || '');
      if (pw.length < 8) return bkSendPage(res, 'setup', 'رمز باید حداقل ۸ کاراکتر باشه. / Password must be at least 8 characters.', 400);
      if (pw !== String(b.confirm || '')) return bkSendPage(res, 'setup', 'تکرار رمز یکی نیست. / Passwords do not match.', 400);
      a.salt = crypto.randomBytes(16).toString('hex');
      a.hash = bkHash(pw, a.salt);
      a.secret = crypto.randomBytes(32).toString('hex');
      bkSaveAuth(a);
      Logger.success('NOXEN password created.');
      bkSetSession(req, res, a);
      return res.redirect(302, '/' + panelPath);
    }
    if (!bkSafeEq(bkHash(String(b.password || ''), a.salt), a.hash) || !bk2faOk(b.code)) { bkFail(ip); return bkSendPage(res, 'login', bk2fa.length < 16 ? 'رمز اشتباهه. / Wrong password.' : 'Wrong password or code.', 401); }
    bkFails.delete(ip);
    bkSetSession(req, res, a);
    return res.redirect(302, '/' + panelPath);
  });
  // ----- Settings card: everything that used to need a file edit -----
  const nxSettingsUrl = '/' + panelPath + '/api/nx-settings';
  app.get(nxSettingsUrl, (req, res) => {
    if (!bkHasSession(req)) return res.status(401).json({ ok: false, error: 'login required' });
    // secrets are never sent back to the browser, only whether they are set
    res.json({ ok: true, path: panelPath, domain: process.env.DOMAIN || '', has2fa: bk2fa.length >= 16, mode: process.env.NX_ENGINES || 'auto', light: !!process.env.NX_LEAN, ram: process.env.RAM_MB || '', budget: NxMem.budget(), mem_off: !NxMem.protection(), port: config.publicPort, ports: Object.fromEntries(Object.entries(NX_PORT_KEYS).map(([n, k]) => [n, process.env[k] || ''])), hasToken: !!process.env.GITHUB_TOKEN, hasKey: !!process.env.BACKUP_KEY });
  });
  app.post(nxSettingsUrl, express.urlencoded({ extended: false, limit: '10kb' }), (req, res) => {
    const no = (error, code = 400) => res.status(code).json({ ok: false, error });
    if (!bkHasSession(req) || req.get('x-bk-req') !== '1') return no('login required', 401);
    const b = req.body || {}; const a = bkLoadAuth(); const ip = bkIp(req);
    if (bkBlocked(ip)) return no('Too many attempts, wait 15 minutes', 429);
    if (!a.hash || !bkSafeEq(bkHash(String(b.password || ''), a.salt), a.hash)) { bkFail(ip); return no('Wrong password', 403); }
    const set = {};
    const path_ = String(b.path || '').trim();
    if (path_ && path_ !== panelPath) {
      if (!/^[A-Za-z0-9_-]{6,40}$/.test(path_) || /^(sub|sub-group|knight|health|_cluster|_nx)$/i.test(path_)) return no('Panel address: 6 to 40 letters, digits, - or _');
      set.PANEL_PATH = path_;
    }
    const dom = String(b.domain || '').trim();
    if (b.domain !== undefined && dom !== (process.env.DOMAIN || '')) { if (dom && !/^[A-Za-z0-9.-]{1,200}$/.test(dom)) return no('Domain: name only, no http:// or port'); set.DOMAIN = dom; }
    if (b.off2fa === '1') set.ADMIN_2FA = '';
    else if (b.secret) {
      const sec = String(b.secret).toUpperCase().replace(/[^A-Z2-7]/g, '');
      if (sec.length < 16 || !nxTotpStep(sec, b.code)) return no('The 6-digit code does not match the new key. Two-step login was NOT turned on.');
      set.ADMIN_2FA = sec;
    }
    if (b.mem_off !== undefined) set.NX_MEM_OFF = /^(1|true|on|yes)$/i.test(String(b.mem_off)) ? '1' : '';
    if (b.ram !== undefined) { const r = String(b.ram).trim(); if (r && !(/^\d+$/.test(r) && +r >= 128 && +r <= 1048576)) return no('RAM: a number in MB, at least 128'); set.RAM_MB = r; }
    if (['auto', 'on', 'off'].includes(b.mode)) set.NX_ENGINES = b.mode === 'auto' ? '' : b.mode;
    const open = [];
    for (const [field, key, kind] of [['port', 'PANEL_PORT', 'tcp'], ['reality', NX_PORT_KEYS.reality, 'tcp'], ['hy2', NX_PORT_KEYS.hy2, 'udp'], ['tuic', NX_PORT_KEYS.tuic, 'udp'], ['wg', NX_PORT_KEYS.wg, 'udp']]) {
      if (b[field] === undefined) continue;
      const v = String(b[field]).trim();
      if (field === 'port' && (!v || Number(v) === config.publicPort)) continue;
      if (v && !(/^\d{1,5}$/.test(v) && +v >= 1 && +v <= 65535)) return no('Ports must be numbers from 1 to 65535');
      if (v && field === 'port' && !nxPortFree(+v)) return no('Port ' + v + ' is busy or not allowed on this server');
      set[key] = v; if (v) open.push(v + '/' + kind);
    }
    const chosen = open.filter((x) => x.endsWith('udp')).map((x) => x.split('/')[0]);
    if (new Set(chosen).size !== chosen.length) return no('Two UDP protocols cannot share a port');
    // as root, open the chosen ports in this server's own firewall (a provider's cloud firewall must be opened by hand)
    if (process.getuid && process.getuid() === 0) for (const x of open) {
      const run = require('child_process').execFile;
      run('ufw', ['allow', x], () => {});
      run('firewall-cmd', ['--permanent', '--add-port=' + x], () => run('firewall-cmd', ['--reload'], () => {}));
    }
    if (b.token) set.GITHUB_TOKEN = String(b.token).trim();
    if (b.key) set.BACKUP_KEY = String(b.key).trim();
    const file = path.join(config.paths.dataDir, 'settings.json');
    let old = {}; try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
    try { fs.writeFileSync(file, JSON.stringify(Object.assign(old, set)), { mode: 0o600 }); } catch (e) { return no('Could not save: ' + e.message, 500); }
    // the protection switch alone applies at once (locations follow at their next sync); anything else restarts
    const live = b.live === '1' && Object.keys(set).every((k) => k === 'NX_MEM_OFF');
    if (live && set.NX_MEM_OFF !== undefined) { process.env.NX_MEM_OFF = set.NX_MEM_OFF; NxMem.setProtection(!set.NX_MEM_OFF); NxGov.setForceOff(!!set.NX_MEM_OFF); }
    res.json({ ok: true, path: set.PANEL_PATH || panelPath, restart: !live });
    if (!live) setTimeout(() => process.exit(1), 800); // restart so the new settings apply
  });

  app.get('/' + panelPath + '/logout', (req, res) => {
    res.setHeader('Set-Cookie', 'bk_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    res.redirect(302, '/' + panelPath + '/login');
  });

  // Auth: logged-in session cookie, or ?token=<subscription token> for VPN client subscriptions
  const authMiddleware = (req, res, next) => {
    if (bkHasSession(req)) return next();
    const a = bkLoadAuth();
    const q = typeof req.query.token === 'string' ? req.query.token : '';
    if (q && a.hash && a.subToken && bkSafeEq(q, a.subToken)) return next();
    if (req.method === 'GET' && req.path === '/') return res.status(200).type('html').send(NX_NGINX_WELCOME); // the root never reveals where the panel is
    if (req.method === 'GET' && (req.path === '/' + panelPath || req.path === '/' + panelPath + '/')) {
      return res.redirect(302, '/' + panelPath + '/login');
    }
    res.status(401).send('Unauthorized');
  };

  // Find assets directory on disk and mount express.static
  
  
  // Helper to get active host for request
  const getRequestHost = (req) => {
    if (config.forceHost) return config.forceHost;
    // An explicit DOMAIN variable always wins; otherwise the host the visitor used (e.g. an attached custom
    // domain) beats the auto-injected RAILWAY_PUBLIC_DOMAIN, so custom domains work with zero variables.
    if (config.domain && normalizeHost(process.env.DOMAIN || process.env.SB_DOMAIN || '')) return config.domain;
    const reqHost = normalizeHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]);
    // A Cloudflare Worker relay sets X-Forwarded-Host: <worker host>; the private *.replit.dev dev URL is never used.
    const reqOk = !!(reqHost && !isIpLiteral(reqHost) && reqHost !== 'localhost' && !reqHost.endsWith('.railway.internal') && !reqHost.endsWith('.replit.dev'));
    const savedRelay = (stateManager.state.publicHost && !bkIsPlatformHost(stateManager.state.publicHost)) ? stateManager.state.publicHost : '';
    if (savedRelay && (!reqOk || bkIsPlatformHost(reqHost))) return savedRelay; // relay / custom domain learned earlier beats the platform domain
    if (config.domain && (!reqOk || reqHost === config.domain || bkIsPlatformHost(reqHost))) return config.domain;
    if (reqOk) {
      // All callers sit behind authMiddleware, so only real panel/subscription visits get here.
      if (stateManager.state.publicHost !== reqHost) {
        stateManager.state.publicHost = reqHost;
        stateManager.save();
        Logger.info(`Public domain learned from request Host: ${reqHost} (saved; used for links, no redeploy needed)`);
      }
      return reqHost;
    }
    if (stateManager.state.publicHost) return stateManager.state.publicHost;
    if (resolvedHostGetter) {
      const h = resolvedHostGetter();
      if (h && h !== '127.0.0.1') return h;
    }
    if (req.headers.host) {
      return req.headers.host.split(':')[0];
    }
    return '127.0.0.1';
  };

  // Location cache
  let cachedLocation = null;
  const resolveLocation = async (ip) => {
    if (cachedLocation) return cachedLocation;
    try {
      
      const targetIp = ip && !ip.startsWith('127.') && !ip.startsWith('10.') && !ip.startsWith('192.') ? ip : '';
      const r = await axios.get(`https://freeipapi.com/api/json/${targetIp}`, { timeout: 2500 });
      if (r.data && r.data.countryName) {
        cachedLocation = (r.data.cityName ? `${r.data.cityName}, ` : '') + r.data.countryName;
        return cachedLocation;
      }
    } catch {}
    try {
      
      const r = await axios.get('https://1.1.1.1/cdn-cgi/trace', { timeout: 2000 });
      const m = r.data.match(/loc=([^\r\n]+)/);
      if (m && m[1]) {
        cachedLocation = m[1].trim();
        return cachedLocation;
      }
    } catch {}
    cachedLocation = ip || 'Global';
    return cachedLocation;
  };

  // Health endpoint
  app.get('/health', authMiddleware, async (req, res) => {
    const engines = engineStatusGetter ? engineStatusGetter() : {};
    const host = getRequestHost(req);
    const linkGen = new LinkGenerator(config, stateManager.state, host);
    const allNodes = linkGen.getAllNodes({ compat: 'full', allowLocalHostLinks: true });
    const location = await resolveLocation(host);

    res.json({
      ok: true,
      subToken: bkLoadAuth().subToken || '',
      brand: config.brand,
      product: config.product,
      uptime: process.uptime(),
      publicPort: config.publicPort,
      host,
      domain: (host && !isIpLiteral(host)) ? host : (config.domain || ''),
      forceHost: config.forceHost || '',
      publicBaseUrl: (process.env.PUBLIC_BASE_URL || process.env.SUB_BASE_URL) ? (config.publicBaseUrl || '')
        : ((host && !isIpLiteral(host) && linkGen.edgeTls) ? 'https://' + host : (config.publicBaseUrl || '')),
      subBase: config.subBase || '',
      forceHttps: Boolean(config.forceHttps),
      location: location || 'Global Server',
      engines,
      nodes: allNodes.map(node => ({
        name: node.name,
        type: node.type,
        compat: node.compat,
        uri: node.uri,
        wgConf: node.wgConf || null,
        singboxJson: node.singboxJson || null,
        note: node.note || null
      }))
    });
  });

  // NOXEN HTML endpoints
  const renderPanel = (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    BkNoxen.sendAdmin(req, res); // BK_NOXEN_APPLIED
  };

  app.get('/', authMiddleware, renderPanel);
  // ===== BK traffic meter API (panel session only; POSTs need the X-BK-Req header -> no cross-site forms) =====
  const bkSessionOnly = (req, res, next) => (bkHasSession(req) ? next() : res.status(401).json({ ok: false, error: 'login required' }));
  const bkSameOrigin = (req, res, next) => (req.get('x-bk-req') === '1' ? next() : res.status(403).json({ ok: false, error: 'forbidden' }));
  // ===== BK_NOXEN_APPLIED: config manager routes (/sub/<uuid>, /sub-group/<key>, /p/<key>, /xhttp-siz10/*, panel API + UI) =====
  const bkNxPassiveHost = (req) => { // never learns/saves a host (these routes are public)
    if (config.forceHost) return config.forceHost;
    if (config.domain && normalizeHost(process.env.DOMAIN || process.env.SB_DOMAIN || '')) return config.domain;
    const nxRk = (process.env.PANEL_RELAY_KEY || process.env.NOXEN_RELAY_KEY) || ''; const nxRv = String(req.headers['x-noxen-relay'] || '');
    if (nxRv && (!nxRk || nxRv === nxRk) && req.headers['x-forwarded-host']) return normalizeHost(String(req.headers['x-forwarded-host']).split(',')[0]); // came through the relay: its public domain is the host
    const rawHost = normalizeHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]);
    if (rawHost && isIpLiteral(rawHost) && !/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|169\.254\.)/.test(rawHost)) return rawHost; // reached by public IP: clients must use that exact address
    const saved = stateManager.state.publicHost || '';
    if (saved && !bkIsPlatformHost(saved)) return saved;
    if (config.domain) return config.domain;
    if (saved) return saved;
    const rh = normalizeHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]);
    if (rh && !isIpLiteral(rh) && rh !== 'localhost') return rh;
    const r = resolvedHostGetter ? resolvedHostGetter() : '';
    return r || rh || '127.0.0.1';
  };
  if (panelPath === 'noxen') { // legacy panel URLs keep working, but never give away a custom address
    app.get(['/knight', '/knight/', '/knight/login', '/knight/configs'], (req, res) => res.redirect(302, '/' + panelPath + (req.path.includes('login') ? '/login' : '')));
  }
  BkNoxen.install(app, { panelPath, hasSession: bkHasSession, getHost: (req) => { const rh = normalizeHost(String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]); const learned = getRequestHost(req); return (rh && isIpLiteral(rh) && bkNxPassiveHost(req) === rh) ? rh : learned; }, getHostPassive: bkNxPassiveHost, authMiddleware });
  app.get(`/${panelPath}/api/traffic`, bkSessionOnly, (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(BkTraffic.snapshot()); });
  app.post(`/${panelPath}/api/traffic/reset`, bkSessionOnly, bkSameOrigin, (req, res) => {
    BkTraffic.reset(); Logger.warn('Traffic counter reset from the panel.');
    res.setHeader('Cache-Control', 'no-store'); res.json(BkTraffic.snapshot());
  });
  app.post(`/${panelPath}/api/traffic/baseline`, bkSessionOnly, bkSameOrigin, express.json({ limit: '2kb' }), (req, res) => {
    const gb = Number(req.body && req.body.gb);
    if (!isFinite(gb) || gb < 0 || gb > 1000000) return res.status(400).json({ ok: false, error: 'invalid value' });
    BkTraffic.setMonthUsedGB(gb); Logger.info(`Traffic: this month's used amount set to ${gb} GiB from the panel.`);
    res.setHeader('Cache-Control', 'no-store'); res.json(BkTraffic.snapshot());
  });

  app.get(`/${panelPath}`, authMiddleware, renderPanel);

  // Subscriptions: Base64 & Raw (HTTP & HTTPS compatible for v2rayN, v2rayNG, Hiddify)
  app.get([`/${panelPath}/base64`, `/${panelPath}/raw`, `/${panelPath}/sub`, '/sub', '/base64'], authMiddleware, (req, res) => {
    const isBase64 = req.path.endsWith('/base64') || req.path.endsWith('/sub') || req.path === '/sub';
    const compatMode = req.query.compat || 'v2ray'; // Default to strict v2ray compatibility
    const host = getRequestHost(req);

    const linkGen = new LinkGenerator(config, stateManager.state, host);
    const allowLocal = Boolean(config.allowLocalHostLinks || host === '127.0.0.1' || host === 'localhost');
    const nodes = linkGen.getAllNodes({
      compat: compatMode,
      allowLocalHostLinks: allowLocal
    });

    const links = nodes.map(n => n.uri);
    const text = links.join('\n');

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="NOXEN.txt"');
    res.setHeader('Profile-Update-Interval', '24');
    res.setHeader('Subscription-Userinfo', 'upload=0; download=0; total=0; expire=0');

    if (isBase64) {
      res.send(Buffer.from(text).toString('base64'));
    } else {
      res.send(text);
    }
  });

  // Subscriptions: Clash Meta (Mihomo)
  app.get([`/${panelPath}/clash`, `/${panelPath}/clash.yaml`, '/clash'], authMiddleware, (req, res) => {
    const host = getRequestHost(req);
    const linkGen = new LinkGenerator(config, stateManager.state, host);
    const nodes = linkGen.getAllNodes({ compat: 'full', allowLocalHostLinks: true });
    const yaml = linkGen.buildClashMetaYaml(nodes);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="NOXEN.yaml"');
    res.setHeader('Profile-Update-Interval', '24');
    res.send(yaml);
  });

  // Subscriptions: Sing-box client JSON
  app.get([`/${panelPath}/sb/raw`, `/${panelPath}/sb/base64`, `/${panelPath}/sb`, '/sb'], authMiddleware, (req, res) => {
    const isBase64 = req.path.endsWith('/base64');
    const host = getRequestHost(req);
    const linkGen = new LinkGenerator(config, stateManager.state, host);
    const nodes = linkGen.getAllNodes({ compat: 'full', allowLocalHostLinks: true });
    const jsonStr = linkGen.buildSingBoxClientJson(nodes);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', isBase64 ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
    if (isBase64) {
      res.send(Buffer.from(jsonStr).toString('base64'));
    } else {
      res.send(jsonStr);
    }
  });

  // Subscriptions: Xray client JSON
  app.get([`/${panelPath}/xray/raw`, `/${panelPath}/xray/base64`], authMiddleware, (req, res) => {
    const isBase64 = req.path.endsWith('/base64');
    const jsonStr = stateManager.state.xrayJson || '{}';

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', isBase64 ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
    if (isBase64) {
      res.send(Buffer.from(jsonStr).toString('base64'));
    } else {
      res.send(jsonStr);
    }
  });

  // WireGuard Configuration (.conf) - Graceful failure handling
  app.get([`/${panelPath}/wg.conf`, `/${panelPath}/wireguard.conf`, '/wg.conf'], authMiddleware, (req, res) => {
    try {
      const host = getRequestHost(req);
      const linkGen = new LinkGenerator(config, stateManager.state, host);
      let wgNode = null;
      try {
        wgNode = linkGen.generateWireGuard();
      } catch (wgErr) {
        console.warn(`[WireGuard] Warning: Failed to generate WireGuard node: ${wgErr.message}`);
      }

      let conf = wgNode && wgNode.wgConf;
      if (!conf) {
        const keys = linkGen._getOrGenerateWgKeys();
        conf = [
          '[Interface]',
          `PrivateKey = ${keys.clientPriv}`,
          'Address = 10.66.66.2/32',
          'DNS = 1.1.1.1, 8.8.8.8',
          'MTU = 1420',
          '',
          '[Peer]',
          `PublicKey = ${keys.serverPub}`,
          `Endpoint = ${host}:51820`,
          'AllowedIPs = 0.0.0.0/0, ::/0',
          'PersistentKeepalive = 25'
        ].join('\n') + '\n';
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="wg0.conf"');
      res.send(conf);
    } catch (err) {
      console.warn(`[WireGuard] WireGuard endpoint error: ${err.message}`);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.status(200).send('# WireGuard configuration failed gracefully.\n');
    }
  });

  app.use((req, res) => { res.status(404).type('html').send(NX_NGINX_404); });
  app.use((err, req, res, next) => { if (res.headersSent) return next(err); res.status(err && err.status && err.status < 500 ? err.status : 404).type('html').send(NX_NGINX_404); }); // never a stack trace
  const server = http.createServer(app);
  server.keepAliveTimeout = 120000;
  server.headersTimeout = 125000;
  server.requestTimeout = 0; // XHTTP stream-up / stream-one requests are long-lived
  server.timeout = 0;
  return { app, server };
}

// --- Module: lib/mux/tcp-router.js ---
// ===== BK_NOXEN_APPLIED: Noxen-style per-config manager =====
// Per-config UUIDs with data limit / expiry / IP limit / fingerprint / ALPN / port / protocol, /sub/<uuid> links,
// subscription groups, live connections, activity log. Runs natively in the Node layer (no sing-box restart needed).
const NX_ASSETS = {"qr":"/* Minimal QR code generator (byte mode, ECC L/M, versions 1-40). Exposes window.NxQR.svg(text, opts) */\n(function (global) {\n  'use strict';\n  var ECW = {\n    L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],\n    M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]\n  };\n  var NB = {\n    L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],\n    M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]\n  };\n  var FMT = { L: 1, M: 0 };\n\n  function rawModules(v) {\n    var r = (16 * v + 128) * v + 64;\n    if (v >= 2) { var n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }\n    return r;\n  }\n  function dataCap(v, e) { return Math.floor(rawModules(v) / 8) - ECW[e][v] * NB[e][v]; }\n  function alignPos(v) {\n    if (v === 1) return [];\n    var n = Math.floor(v / 7) + 2;\n    var step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;\n    var r = [6];\n    for (var p = v * 4 + 10; r.length < n; p -= step) r.splice(1, 0, p);\n    return r;\n  }\n  function gmul(x, y) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }\n  function rsGen(deg) {\n    var r = []; for (var i = 0; i < deg - 1; i++) r.push(0); r.push(1);\n    var root = 1;\n    for (i = 0; i < deg; i++) {\n      for (var j = 0; j < r.length; j++) { r[j] = gmul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }\n      root = gmul(root, 2);\n    }\n    return r;\n  }\n  function rsRem(data, gen) {\n    var r = gen.map(function () { return 0; });\n    data.forEach(function (b) {\n      var f = b ^ r.shift(); r.push(0);\n      gen.forEach(function (c, i) { r[i] ^= gmul(c, f); });\n    });\n    return r;\n  }\n  function utf8(s) {\n    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(s));\n    var e = unescape(encodeURIComponent(s)), o = []; for (var i = 0; i < e.length; i++) o.push(e.charCodeAt(i)); return o;\n  }\n\n  function make(text, ecl) {\n    ecl = ecl || 'M';\n    var data = utf8(String(text));\n    var ver, cc;\n    for (ver = 1; ver <= 40; ver++) {\n      cc = ver <= 9 ? 8 : 16;\n      if (4 + cc + data.length * 8 <= dataCap(ver, ecl) * 8) break;\n    }\n    if (ver > 40) throw new Error('QR: text too long');\n    var bb = [];\n    function put(v, n) { for (var i = n - 1; i >= 0; i--) bb.push((v >>> i) & 1); }\n    put(4, 4); put(data.length, cc);\n    data.forEach(function (b) { put(b, 8); });\n    var capBits = dataCap(ver, ecl) * 8;\n    put(0, Math.min(4, capBits - bb.length));\n    put(0, (8 - bb.length % 8) % 8);\n    for (var pad = 0xEC; bb.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);\n    var cw = [], i, j;\n    for (i = 0; i < bb.length; i += 8) { var b = 0; for (j = 0; j < 8; j++) b = (b << 1) | bb[i + j]; cw.push(b); }\n\n    var nb = NB[ecl][ver], ew = ECW[ecl][ver], raw = Math.floor(rawModules(ver) / 8);\n    var ns = nb - raw % nb, sl = Math.floor(raw / nb), gen = rsGen(ew), blocks = [], k = 0;\n    for (i = 0; i < nb; i++) {\n      var dl = sl - ew + (i < ns ? 0 : 1);\n      var d = cw.slice(k, k + dl); k += dl;\n      var e = rsRem(d, gen);\n      if (i < ns) d.push(0);\n      blocks.push(d.concat(e));\n    }\n    var all = [];\n    for (i = 0; i < blocks[0].length; i++) {\n      for (j = 0; j < blocks.length; j++) { if (i !== sl - ew || j >= ns) all.push(blocks[j][i]); }\n    }\n\n    var size = ver * 4 + 17, m = [], f = [];\n    for (i = 0; i < size; i++) { m.push(new Array(size).fill(false)); f.push(new Array(size).fill(false)); }\n    function setF(x, y, dark) { if (x >= 0 && x < size && y >= 0 && y < size) { m[y][x] = dark; f[y][x] = true; } }\n    for (i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }\n    function finder(x, y) {\n      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {\n        var dist = Math.max(Math.abs(dx), Math.abs(dy)); setF(x + dx, y + dy, dist !== 2 && dist !== 4);\n      }\n    }\n    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);\n    var ap = alignPos(ver), na = ap.length;\n    for (i = 0; i < na; i++) for (j = 0; j < na; j++) {\n      if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;\n      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) setF(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);\n    }\n    function bit(x, n) { return ((x >>> n) & 1) !== 0; }\n    function drawFormat(mask) {\n      var dat = (FMT[ecl] << 3) | mask, rem = dat;\n      for (var q = 0; q < 10; q++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);\n      var bits = ((dat << 10) | rem) ^ 0x5412, t;\n      for (t = 0; t <= 5; t++) setF(8, t, bit(bits, t));\n      setF(8, 7, bit(bits, 6)); setF(8, 8, bit(bits, 7)); setF(7, 8, bit(bits, 8));\n      for (t = 9; t < 15; t++) setF(14 - t, 8, bit(bits, t));\n      for (t = 0; t < 8; t++) setF(size - 1 - t, 8, bit(bits, t));\n      for (t = 8; t < 15; t++) setF(8, size - 15 + t, bit(bits, t));\n      setF(8, size - 8, true);\n    }\n    drawFormat(0);\n    if (ver >= 7) {\n      var rem = ver;\n      for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);\n      var vb = (ver << 12) | rem;\n      for (i = 0; i < 18; i++) {\n        var col = bit(vb, i), a = size - 11 + i % 3, bq = Math.floor(i / 3);\n        setF(a, bq, col); setF(bq, a, col);\n      }\n    }\n    var idx = 0;\n    for (var right = size - 1; right >= 1; right -= 2) {\n      if (right === 6) right = 5;\n      for (var vert = 0; vert < size; vert++) {\n        for (j = 0; j < 2; j++) {\n          var x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;\n          if (!f[y][x] && idx < all.length * 8) { m[y][x] = bit(all[idx >>> 3], 7 - (idx & 7)); idx++; }\n        }\n      }\n    }\n    function applyMask(mk) {\n      for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {\n        var inv;\n        switch (mk) {\n          case 0: inv = (x + y) % 2 === 0; break;\n          case 1: inv = y % 2 === 0; break;\n          case 2: inv = x % 3 === 0; break;\n          case 3: inv = (x + y) % 3 === 0; break;\n          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;\n          case 5: inv = x * y % 2 + x * y % 3 === 0; break;\n          case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;\n          default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;\n        }\n        if (!f[y][x] && inv) m[y][x] = !m[y][x];\n      }\n    }\n    function penalty() {\n      var p = 0, y, x, run, c, line, t;\n      for (var pass = 0; pass < 2; pass++) {\n        for (y = 0; y < size; y++) {\n          run = 1; line = [];\n          for (x = 0; x < size; x++) line.push(pass ? m[x][y] : m[y][x]);\n          for (x = 1; x < size; x++) {\n            if (line[x] === line[x - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;\n          }\n          var s = line.map(function (v) { return v ? '1' : '0'; }).join('');\n          t = 0; var at = -1;\n          while ((at = s.indexOf('10111010000', at + 1)) >= 0) t++;\n          at = -1; while ((at = s.indexOf('00001011101', at + 1)) >= 0) t++;\n          p += t * 40;\n        }\n      }\n      for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) {\n        c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;\n      }\n      var dark = 0; for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (m[y][x]) dark++;\n      var total = size * size;\n      p += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;\n      return p;\n    }\n    var best = 0, bestP = Infinity;\n    for (var mk = 0; mk < 8; mk++) {\n      applyMask(mk); drawFormat(mk);\n      var pp = penalty();\n      if (pp < bestP) { bestP = pp; best = mk; }\n      applyMask(mk);\n    }\n    applyMask(best); drawFormat(best);\n    return { size: size, version: ver, modules: m };\n  }\n\n  function svg(text, opts) {\n    opts = opts || {};\n    var ecl = opts.ecl || (String(text).length > 170 ? 'L' : 'M');\n    var q = make(text, ecl), b = opts.border == null ? 4 : opts.border, n = q.size + b * 2, d = '';\n    for (var y = 0; y < q.size; y++) {\n      var x = 0;\n      while (x < q.size) {\n        if (q.modules[y][x]) { var s = x; while (x < q.size && q.modules[y][x]) x++; d += 'M' + (s + b) + ',' + (y + b) + 'h' + (x - s) + 'v1h-' + (x - s) + 'z'; } else x++;\n      }\n    }\n    return '<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 ' + n + ' ' + n + '\" shape-rendering=\"crispEdges\" width=\"' + (opts.size || 240) + '\" height=\"' + (opts.size || 240) + '\"><rect width=\"100%\" height=\"100%\" fill=\"#fff\"/><path d=\"' + d + '\" fill=\"#000\"/></svg>';\n  }\n  global.NxQR = { make: make, svg: svg };\n  if (typeof module !== 'undefined' && module.exports) module.exports = global.NxQR;\n})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));\n","css":"/* NOXEN — galaxy theme v2 (themeable) */\n@property --ang{syntax:'<angle>';inherits:false;initial-value:0deg}\n:root{--c1:124,92,255;--c2:91,140,255;--c3:192,132,252;--t1:#7c5cff;--t2:#5b8cff;--t3:#c084fc;\n--bg:#03020a;--line:rgba(170,150,255,.2);--tx:#eef0ff;--mut:#9aa0cf;--ok:#34d399;--warn:#fbbf24;--err:#fb7185;--gold:#fbbf24;--r:18px;--ease:cubic-bezier(.22,1,.36,1);--spring:cubic-bezier(.34,1.56,.64,1);\n--vio:rgb(var(--c1));--cy:rgb(var(--c2));--pk:rgb(var(--c3))}\nhtml[data-theme=aurora]{--c1:34,211,238;--c2:52,211,153;--c3:125,211,252;--t1:#22d3ee;--t2:#34d399;--t3:#7dd3fc}\nhtml[data-theme=ember]{--c1:251,113,133;--c2:251,146,60;--c3:253,186,116;--t1:#fb7185;--t2:#fb923c;--t3:#fdba74}\nhtml[data-theme=nebula]{--c1:244,114,182;--c2:168,85,247;--c3:129,140,248;--t1:#f472b6;--t2:#a855f7;--t3:#818cf8}\n*{box-sizing:border-box}html,body{margin:0;min-height:100%}\nhtml{scroll-behavior:smooth}\nbody{background:var(--bg);color:var(--tx);font:14px/1.6 Vazirmatn,\"IRANSans\",Tahoma,system-ui,-apple-system,\"Segoe UI\",sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden;transition:background .6s}\n#galaxy{position:fixed;inset:0;width:100%;height:100%;z-index:-2;display:block}\nbody::before{content:\"\";position:fixed;inset:-6%;z-index:-1;pointer-events:none;background:radial-gradient(900px 560px at 14% 8%,rgba(var(--c2),.11),transparent 62%),radial-gradient(800px 600px at 92% 88%,rgba(var(--c3),.11),transparent 60%),radial-gradient(700px 500px at 50% 50%,rgba(var(--c1),.09),transparent 65%);animation:nebula 26s ease-in-out infinite alternate;transition:background 1s}\n@keyframes nebula{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(-2%,1.5%,0) scale(1.07)}}\na{color:var(--cy);text-decoration:none}a:hover{text-decoration:underline}\n::selection{background:rgba(var(--c1),.45)}\n::-webkit-scrollbar{width:9px;height:9px}::-webkit-scrollbar-thumb{background:rgba(var(--c1),.35);border-radius:9px}::-webkit-scrollbar-track{background:transparent}\nbutton{font-family:inherit}\n\n/* brand */\n.brandrow{display:flex;align-items:center;gap:12px}\n.nxlogo{display:block;object-fit:contain;user-select:none;filter:drop-shadow(0 0 12px rgba(var(--c1),.75))}\n.logo{display:inline-block;animation:float 7s ease-in-out infinite}\n@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}\n.wordmark{margin:0;font-size:22px;font-weight:800;letter-spacing:.34em;background:linear-gradient(90deg,var(--t2),var(--t1) 50%,var(--t3),var(--t2));background-size:240% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:wm 8s linear infinite;text-shadow:0 0 30px rgba(var(--c1),.35)}\n@keyframes wm{to{background-position:-240% 0}}\n.tagline{font:500 10.5px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.28em;color:var(--mut);text-transform:lowercase;margin-top:5px;direction:ltr}\n\n/* layout */\n.wrap{max-width:1120px;margin:0 auto;padding:18px 14px 80px}\n.nav{position:sticky;top:0;z-index:20;backdrop-filter:blur(20px) saturate(1.4);-webkit-backdrop-filter:blur(20px) saturate(1.4);background:linear-gradient(180deg,rgba(6,4,20,.86),rgba(6,4,20,.5));border-bottom:1px solid var(--line);animation:navIn .8s var(--ease) both}\n@keyframes navIn{from{transform:translateY(-100%);opacity:0}}\n.nav .in{max-width:1120px;margin:0 auto;padding:10px 14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}\n.top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}.top h1{font-size:20px;margin:0;flex:1}\n.grid{display:grid;gap:12px}.stats{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:18px}\n.cols{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(310px,1fr))}\n.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.sp{flex:1}\n\n/* glass cards: spotlight + travelling border */\n.card,.stat,.mbox,.pal-box{position:relative;isolation:isolate;background:linear-gradient(160deg,rgba(40,28,92,.52),rgba(12,9,32,.64));border:1px solid var(--line);border-radius:var(--r);backdrop-filter:blur(16px) saturate(1.25);-webkit-backdrop-filter:blur(16px) saturate(1.25);box-shadow:0 20px 54px -28px rgba(0,0,0,.95),inset 0 1px 0 rgba(255,255,255,.06),0 0 40px -24px rgba(var(--c1),.7)}\n.card{padding:15px;margin-bottom:12px;transition:border-color .35s var(--ease),box-shadow .35s var(--ease),transform .35s var(--ease)}\n.card::before,.stat::before{content:\"\";position:absolute;inset:0;border-radius:inherit;z-index:-1;pointer-events:none;background:radial-gradient(380px circle at var(--mx,50%) var(--my,0%),rgba(var(--c1),.2),transparent 62%);opacity:0;transition:opacity .4s}\n.card:hover::before,.stat:hover::before{opacity:1}\n.card::after{content:\"\";position:absolute;inset:-1px;border-radius:inherit;padding:1px;pointer-events:none;background:conic-gradient(from var(--ang),transparent 0 62%,rgba(var(--c2),.95) 80%,rgba(var(--c3),.9) 90%,transparent 100%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask-composite:exclude;opacity:0;transition:opacity .5s;animation:ang 5s linear infinite}\n.card:hover::after{opacity:1}\n@keyframes ang{to{--ang:360deg}}\n.card:hover{box-shadow:0 26px 60px -26px rgba(0,0,0,.95),inset 0 1px 0 rgba(255,255,255,.08),0 0 54px -16px rgba(var(--c1),.85)}\n.stat{padding:14px 16px;overflow:hidden;transition:transform .35s var(--ease)}.stat:hover{transform:translateY(-3px)}\n.stat i.gl{position:absolute;inset-inline-end:-26px;top:-26px;width:90px;height:90px;border-radius:50%;background:radial-gradient(circle,rgba(var(--c2),.32),transparent 68%);pointer-events:none}\n.stat b{display:block;font-size:23px;font-weight:780;background:linear-gradient(90deg,#fff,rgba(var(--c3),1));-webkit-background-clip:text;background-clip:text;color:transparent;font-variant-numeric:tabular-nums}[dir=rtl] .stat b{direction:ltr;text-align:right}.stat span{color:var(--mut);font-size:12px}\n\n/* controls */\n.btn{position:relative;overflow:hidden;background:rgba(var(--c1),.2);color:var(--tx);border:1px solid var(--line);padding:7px 13px;border-radius:12px;cursor:pointer;font:inherit;font-size:13px;text-decoration:none;display:inline-flex;align-items:center;gap:6px;transition:transform .3s var(--spring),border-color .25s,box-shadow .3s,background .25s}\n.btn:hover{border-color:rgba(var(--c2),.9);box-shadow:0 0 22px -4px rgba(var(--c2),.65);text-decoration:none;transform:translateY(-1px)}.btn:active{transform:scale(.96)}\n.btn.pri{background:linear-gradient(135deg,rgb(var(--c1)),rgb(var(--c2)));border-color:transparent;box-shadow:0 12px 30px -10px rgba(var(--c1),.95);color:#fff}\n.btn.pri:hover{box-shadow:0 16px 38px -8px rgba(var(--c2),.85)}\n.btn.dan{border-color:rgba(251,113,133,.4);color:#ffb3bf}.btn.dan:hover{border-color:var(--err);box-shadow:0 0 20px -4px rgba(251,113,133,.65)}\n.btn.sm{padding:4px 10px;font-size:12px;border-radius:9px}.btn[disabled]{opacity:.5;cursor:default}\n.rip{position:absolute;border-radius:50%;background:rgba(255,255,255,.34);transform:scale(0);animation:rip .65s ease-out forwards;pointer-events:none}\n@keyframes rip{to{transform:scale(1);opacity:0}}\n.tabs{position:relative;display:flex;gap:2px;padding:4px;border-radius:999px;background:rgba(10,7,30,.55);border:1px solid var(--line);overflow-x:auto;scrollbar-width:none;width:max-content;max-width:100%;margin:0 0 14px;backdrop-filter:blur(12px)}\n.tabs::-webkit-scrollbar{display:none}\n.tab{position:relative;z-index:1;flex:none;padding:7px 15px;border-radius:999px;border:0;background:transparent;color:var(--mut);cursor:pointer;font:inherit;font-size:13px;transition:color .3s;white-space:nowrap;overflow:hidden}\n.tab:hover{color:var(--tx)}.tab.on{color:#fff}.tab i{font-style:normal;margin-inline-end:6px;opacity:.9}\n.tabs .ind{position:absolute;top:4px;bottom:4px;border-radius:999px;background:linear-gradient(135deg,rgba(var(--c1),.95),rgba(var(--c2),.85));box-shadow:0 8px 26px -8px rgba(var(--c1),.95);transition:left .5s var(--ease),width .5s var(--ease);z-index:0}\ninput,select,textarea{background:rgba(6,4,22,.62);color:var(--tx);border:1px solid var(--line);border-radius:11px;padding:8px 11px;font:inherit;font-size:13px;width:100%;transition:border-color .2s,box-shadow .25s}\ninput:focus,select:focus,textarea:focus{outline:none;border-color:rgba(var(--c1),.95);box-shadow:0 0 0 3px rgba(var(--c1),.26),0 0 24px -6px rgba(var(--c1),.6)}\nselect option,select optgroup{background:#0d0924;color:var(--tx)}\n.form{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:11px}\nlabel.f{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--mut)}\n.inl{display:flex;gap:6px}.inl select{width:86px}\n.autobtn{grid-column:1/-1;display:flex;align-items:center;gap:13px;padding:12px 15px;border-radius:16px;border:1px solid var(--line);background:rgba(var(--c1),.08);color:var(--tx);cursor:pointer;text-align:start;font:inherit;transition:all .35s var(--ease)}\n.autobtn:hover{border-color:rgba(var(--c2),.8);box-shadow:0 0 26px -8px rgba(var(--c2),.75)}\n.autobtn .sw{flex:none;width:46px;height:26px;border-radius:99px;background:rgba(255,255,255,.14);position:relative;transition:background .3s}\n.autobtn .sw i{position:absolute;top:3px;inset-inline-start:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:inset-inline-start .4s var(--spring);box-shadow:0 2px 8px rgba(0,0,0,.45)}\n.autobtn.on{border-color:rgba(var(--c2),.75);background:linear-gradient(135deg,rgba(var(--c1),.3),rgba(var(--c2),.18));box-shadow:0 0 30px -12px rgba(var(--c1),.9)}\n.autobtn.on .sw{background:linear-gradient(135deg,rgb(var(--c1)),rgb(var(--c2)))}.autobtn.on .sw i{inset-inline-start:23px}\n.autobtn .at b{display:block}.autobtn small{color:var(--mut);font-size:12px}\n.dot-theme{--a:#7c5cff;--b:#5b8cff;position:relative;overflow:hidden;width:18px;height:18px;padding:0;border-radius:50%;border:2px solid rgba(255,255,255,.22);cursor:pointer;background:linear-gradient(135deg,var(--a),var(--b));transition:transform .3s var(--spring),box-shadow .3s}\n.dot-theme:hover{transform:scale(1.25)}.dot-theme.on{box-shadow:0 0 0 2px rgba(255,255,255,.9),0 0 14px rgba(var(--c1),.9)}\n.themes{display:flex;gap:7px;align-items:center;padding:0 4px}\nkbd{direction:ltr;unicode-bidi:isolate;font:11px ui-monospace,Menlo,monospace;color:var(--mut);border:1px solid var(--line);border-radius:6px;padding:1px 6px;background:rgba(6,4,22,.5)}\n\n/* status + data */\n.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:650;border:1px solid}\n.b-active{color:var(--ok);border-color:rgba(52,211,153,.4);background:rgba(52,211,153,.1);box-shadow:0 0 14px -4px rgba(52,211,153,.6)}\n.b-disabled{color:var(--mut);border-color:var(--line)}.b-expired,.b-depleted{color:var(--err);border-color:rgba(251,113,133,.4);background:rgba(251,113,133,.1)}.b-notfound{color:var(--warn);border-color:rgba(251,191,36,.4)}\n.bar{height:8px;background:rgba(6,4,22,.8);border-radius:99px;overflow:hidden;margin:9px 0 5px;border:1px solid rgba(160,140,255,.12)}\n.bar i{display:block;height:100%;background:linear-gradient(90deg,rgb(var(--c2)),rgb(var(--c1)),rgb(var(--c3)));background-size:200% 100%;animation:flow 4s linear infinite;border-radius:99px;box-shadow:0 0 12px rgba(var(--c2),.65);transform-origin:left}[dir=rtl] .bar i{transform-origin:right}\n.bar i.hi{background:linear-gradient(90deg,var(--gold),var(--err));box-shadow:0 0 12px rgba(251,113,133,.6)}\n@keyframes flow{to{background-position:-200% 0}}\n.anim .bar i{animation:grow 1.1s var(--ease) both,flow 4s linear infinite}@keyframes grow{from{transform:scaleX(0)}}\n.mut{color:var(--mut);font-size:12px}.mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;word-break:break-all;direction:ltr;text-align:left}\n.tag{font-size:11px;color:#cbbfff;border:1px solid var(--line);border-radius:7px;padding:1px 8px;background:rgba(var(--c1),.12);direction:ltr}\ntable{width:100%;border-collapse:collapse}th,td{text-align:start;padding:9px 7px;border-bottom:1px solid rgba(160,140,255,.12);font-size:13px}th{color:var(--mut);font-weight:500}\ntr.rowin{animation:rise .5s var(--ease) both;animation-delay:calc(var(--i,0)*45ms)}\n.log{padding:7px 0;border-bottom:1px solid rgba(160,140,255,.12);font-size:13px;display:flex;gap:8px;align-items:baseline}.log small{color:var(--mut);margin-inline-end:4px;font:11px ui-monospace,Menlo,monospace;flex:none;direction:ltr}\n.log.warn{color:var(--warn)}.log.err{color:var(--err)}.log.ok{color:var(--ok)}.anim .log{animation:rise .5s var(--ease) both;animation-delay:calc(var(--i,0)*35ms)}\n.hero-card{padding:24px;text-align:center;margin-bottom:14px;overflow:hidden}.hero-card h2{margin:8px 0 2px;font-size:21px}.hero-card p{margin:0;color:var(--mut)}\n.hero-card .nxlogo{margin:0 auto}\n\n/* chart */\n.chart{position:relative;margin-top:8px}.chart svg{width:100%;height:auto;display:block;overflow:visible}\n.chart .line{fill:none;stroke:url(#nxl);stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 7px rgba(var(--c2),.9))}\n.chart .area{fill:url(#nxa)}.chart .grid line{stroke:rgba(160,140,255,.12);stroke-dasharray:3 5}.chart text{fill:var(--mut);font:10px ui-monospace,Menlo,monospace}\n.chart .cur{stroke:rgba(255,255,255,.35);stroke-width:1;opacity:0;transition:opacity .2s}.chart .pt{fill:#fff;stroke:rgb(var(--c2));stroke-width:2.5;opacity:0;transition:opacity .2s;filter:drop-shadow(0 0 8px rgb(var(--c2)))}\n.chart:hover .cur,.chart:hover .pt{opacity:1}\n.chart .tip{position:absolute;pointer-events:none;transform:translate(-50%,-125%);background:rgba(8,5,26,.92);border:1px solid var(--line);border-radius:10px;padding:4px 9px;font:11px ui-monospace,Menlo,monospace;color:#fff;white-space:nowrap;opacity:0;transition:opacity .2s;box-shadow:0 8px 24px -8px rgba(0,0,0,.9)}.chart:hover .tip{opacity:1}\n.anim .chart .line{stroke-dasharray:var(--len);animation:draw 1.6s var(--ease) both}@keyframes draw{from{stroke-dashoffset:var(--len)}}.anim .chart .area{animation:fadeIn 1.4s .35s both}@keyframes fadeIn{from{opacity:0}}\n\n/* pane transitions */\n.anim .stag>*{animation:rise .65s var(--ease) both;animation-delay:calc(var(--i,0)*60ms)}\n.anim .pane>:not(.stag){animation:rise .65s var(--ease) both;animation-delay:.08s}\n@keyframes rise{from{opacity:0;transform:translateY(22px) scale(.985)}}\n.sk{background:linear-gradient(90deg,rgba(255,255,255,.04),rgba(255,255,255,.13),rgba(255,255,255,.04));background-size:220% 100%;animation:skl 1.3s linear infinite;border-radius:var(--r)}@keyframes skl{to{background-position:-220% 0}}\n\n/* modal / toast / qr */\n.modal{position:fixed;inset:0;background:rgba(2,1,10,.7);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:14px;z-index:60;animation:fade .3s both}@keyframes fade{from{opacity:0}}\n.mbox{padding:20px;max-width:600px;width:100%;max-height:92vh;overflow:auto;border-radius:24px;animation:pop .55s var(--spring) both}.mbox h3{margin:0 0 14px;font-size:17px}\n@keyframes pop{from{opacity:0;transform:translateY(24px) scale(.92)}}\n.qr{background:#fff;border-radius:14px;padding:9px;display:inline-block;box-shadow:0 0 44px -6px rgba(var(--c1),.85)}.qr svg{display:block;max-width:100%;height:auto}\n.toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:rgba(8,40,36,.92);border:1px solid rgba(52,211,153,.5);color:#bff3dd;padding:10px 20px;border-radius:14px;z-index:300;font-size:13px;box-shadow:0 0 34px -6px rgba(52,211,153,.55);animation:toastIn .55s var(--spring) both;backdrop-filter:blur(10px)}\n.toast.err{background:rgba(48,10,22,.94);border-color:rgba(251,113,133,.55);color:#ffc0c8;box-shadow:0 0 34px -6px rgba(251,113,133,.55)}.toast.out{animation:toastOut .4s var(--ease) both}\n@keyframes toastIn{from{opacity:0;transform:translate(-50%,30px) scale(.9)}}@keyframes toastOut{to{opacity:0;transform:translate(-50%,16px) scale(.95)}}\n\n/* command palette */\n.pal{position:fixed;inset:0;z-index:250;background:rgba(2,1,10,.62);backdrop-filter:blur(10px);display:flex;justify-content:center;align-items:flex-start;padding:12vh 14px 0;animation:fade .25s both}.pal.out{opacity:0;transition:opacity .22s}\n.pal-box{width:100%;max-width:620px;padding:0;overflow:hidden;animation:pop .5s var(--spring) both}\n.pal-in{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}.pal-in span{display:inline-flex;color:var(--cy)}.pal-in svg{width:18px;height:18px}.pal-in input{border:0;background:transparent;box-shadow:none!important;font-size:16px;padding:6px 0}\n.pal-list{max-height:52vh;overflow:auto;padding:6px}.pal-it{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;cursor:pointer;animation:rise .4s var(--ease) both;animation-delay:calc(var(--i,0)*28ms)}\n.pal-it .pi{width:26px;text-align:center;font-size:16px}.pal-it .pt{flex:1;font-weight:600}.pal-it .ph{color:var(--mut);font-size:12px}\n.pal-it.on{background:linear-gradient(90deg,rgba(var(--c1),.35),rgba(var(--c2),.18));box-shadow:inset 0 0 0 1px rgba(var(--c2),.45)}.pal-empty{padding:22px;text-align:center;color:var(--mut)}\n\n/* splash */\n.splash{position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 45%,rgba(var(--c1),.16),rgba(3,2,10,.62) 72%);cursor:pointer;transition:opacity .7s var(--ease),transform .7s var(--ease),filter .7s}\n.splash.out{opacity:0;transform:scale(1.18);filter:blur(10px);pointer-events:none}\n.sp-core{position:relative;width:150px;height:150px;display:flex;align-items:center;justify-content:center}\n.sp-logo{animation:spLogo 1.1s var(--spring) both}#app{transition:opacity .9s var(--ease),transform .9s var(--ease)}body.splashing>#app{opacity:0;transform:scale(.97)}\n@keyframes spLogo{from{opacity:0;transform:scale(.2) rotate(-40deg);filter:blur(12px)}}\n.sp-ring{position:absolute;inset:0;border-radius:50%;border:1.5px solid rgba(var(--c2),.55);box-shadow:0 0 30px rgba(var(--c1),.45),inset 0 0 30px rgba(var(--c1),.25);animation:spRing 1.5s var(--ease) both}.sp-ring.r2{inset:-22px;border-color:rgba(var(--c3),.35);animation-delay:.18s}\n@keyframes spRing{from{opacity:0;transform:scale(.3)}60%{opacity:1}to{opacity:.5;transform:scale(1.15)}}\n.sp-word{display:flex;gap:.34em;font-size:30px;font-weight:800;direction:ltr}.sp-word span{background:linear-gradient(180deg,#fff,rgb(var(--c3)));-webkit-background-clip:text;background-clip:text;color:transparent;animation:spLet .8s var(--ease) both;animation-delay:calc(.5s + var(--i)*.07s)}\n@keyframes spLet{from{opacity:0;transform:translateY(24px);filter:blur(8px);letter-spacing:.5em}}\n.sp-tag{font:500 11px ui-monospace,Menlo,monospace;letter-spacing:.3em;color:var(--mut);animation:fadeIn 1s 1s both}\n.sp-bar{width:150px;height:2px;background:rgba(255,255,255,.1);border-radius:9px;overflow:hidden;margin-top:6px}.sp-bar i{display:block;height:100%;background:linear-gradient(90deg,rgb(var(--c2)),rgb(var(--c3)));animation:spBar 1.4s var(--ease) both}@keyframes spBar{from{width:0}to{width:100%}}\n\n/* group + public pages */\n.hero{max-width:520px;margin:24px auto;text-align:center;padding:20px}\n.ring{position:relative;width:176px;height:176px;margin:12px auto}.ring>svg{transform:rotate(-90deg);filter:drop-shadow(0 0 16px rgba(var(--c1),.7))}\n.ring .c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}.ring .c b{font-size:24px}\n.kv{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:14px 0}.kv div{background:rgba(6,4,22,.55);border:1px solid var(--line);border-radius:12px;padding:9px}.kv span{display:block;color:var(--mut);font-size:11px}\n.apps{display:flex;gap:7px;flex-wrap:wrap;justify-content:center;margin-top:10px}\n.pubhead{display:flex;flex-direction:column;align-items:center;gap:6px;padding:18px 0 4px}\n\n/* login */\n.lg-wrap{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;padding:34px 16px}\n.lg-brand{display:flex;flex-direction:column;align-items:center;text-align:center;animation:rise 1s var(--ease) both}.lg-brand .wordmark{font-size:36px;margin-top:10px}\n.lg-brand .logo{position:relative}.lg-brand .logo::before{content:\"\";position:absolute;inset:-30px;border-radius:50%;background:radial-gradient(circle,rgba(var(--c1),.5),transparent 65%);animation:halo 3.6s ease-in-out infinite}\n@keyframes halo{50%{transform:scale(1.25);opacity:.55}}\n.lg-card{width:100%;max-width:430px;padding:30px 26px;animation:rise 1s .15s var(--ease) both}\n.lg-card h2{margin:0 0 4px;font-size:20px}.lg-card h2 small{display:block;color:var(--mut);font-size:12px;font-weight:400;margin-top:2px}\n.lg-card .alert{background:rgba(251,113,133,.1);border:1px solid rgba(251,113,133,.35);color:#ffc7d0;border-radius:13px;padding:10px 13px;margin:12px 0;font-size:13px;animation:shake .5s both}.lg-card .alert span{display:block}\n@keyframes shake{20%,60%{transform:translateX(-6px)}40%,80%{transform:translateX(6px)}}\n.bl{display:block}.bl.en{direction:ltr;text-align:start;opacity:.85}[dir=rtl] .bl.en{text-align:right}\n.pw{position:relative}.pw input{padding-inline-end:46px;height:46px;border-radius:14px;font-size:15px;direction:ltr;text-align:left}\n.pw button{position:absolute;inset-inline-end:6px;top:6px;width:34px;height:34px;border:0;border-radius:10px;background:transparent;color:var(--mut);cursor:pointer;font-size:16px}.pw button:hover{background:rgba(var(--c1),.25);color:#fff}\n.lg-card .btn.pri{width:100%;height:48px;justify-content:center;font-size:15px;margin-top:14px;border-radius:14px}\n.lg-foot{color:var(--mut);font-size:12px;display:flex;gap:14px;flex-wrap:wrap;justify-content:center;animation:fadeIn 1.4s .6s both}\nbody.leaving .lg-card,body.leaving .lg-brand,body.leaving .lg-foot,body.leaving .themes{animation:leave .75s var(--ease) both}@keyframes leave{to{opacity:0;transform:scale(1.12);filter:blur(8px)}}\n@media(max-width:560px){.wrap{padding:12px 10px 60px}.wordmark{font-size:19px;letter-spacing:.24em}.lg-brand .wordmark{font-size:29px}}\n@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}\n\n.pp{display:flex;flex-direction:column;gap:10px;grid-column:1/-1}.pgt{font-size:11px;color:var(--mut);margin-bottom:5px;letter-spacing:.06em}.chips{display:flex;flex-wrap:wrap;gap:6px}\n.chip{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border:1px solid var(--line);border-radius:999px;background:rgba(6,4,22,.5);cursor:pointer;font-size:12px;color:var(--tx);transition:all .2s var(--ease);user-select:none}.chip input{display:none}.chip:hover{border-color:rgba(var(--c1),.6)}.chip.on{background:rgba(var(--c1),.3);border-color:rgba(var(--c1),.75);box-shadow:0 0 14px rgba(var(--c1),.25)}\n.b-limited{color:var(--warn);border-color:rgba(251,191,36,.4);background:rgba(251,191,36,.08)}\n\n@media(max-width:560px){.top kbd{display:none}.top button{padding-inline:10px}}\n","galaxy":"/* NOXEN galaxy v2 — spiral galaxy, parallax stars, nebula clouds, hyperspace warp. Pure canvas. */\n(function (g) {\n  'use strict';\n  var NxUI = g.NxUI || {}; var warpV = 0, warpT = null;\n  NxUI.logo = function (size, cls) { size = size || 40; return '<img class=\"nxlogo ' + (cls || '') + '\" src=\"/_nx/logo.png\" width=\"' + size + '\" height=\"' + size + '\" alt=\"NOXEN\" draggable=\"false\">'; };\n  NxUI.warp = function (ms) { warpT = { t0: performance.now(), ms: ms || 1100 }; };\n\n  NxUI.galaxy = function (canvas) {\n    var ctx = canvas.getContext('2d', { alpha: false });\n    var reduce = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;\n    var small = Math.min(g.innerWidth, g.innerHeight) < 700;\n    var dpr = Math.min(g.devicePixelRatio || 1, small ? 1.25 : 1.75);\n    var W = 0, H = 0, cx = 0, cy = 0, R = 0, mx = .5, my = .5, smx = .5, smy = .5, scrollY = 0;\n    var arms = [[], [], [], [], []], stars = [], clouds = [], shooters = [], wstars = [], rot = 0, last = 0, raf = 0, nextShoot = 2500;\n    var PAL = ['#d9ecff', '#7c5cff', '#5b8cff', '#c084fc', '#fbbf24'], CL = ['124,92,255', '91,140,255', '192,132,252'];\n    function rnd(a, b) { return a + Math.random() * (b - a); }\n    function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }\n    function hexRgb(h) { h = String(h).trim().replace('#', ''); if (h.length === 3) h = h.replace(/(.)/g, '$1$1'); var n = parseInt(h, 16); return isNaN(n) ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }\n    function readTheme() {\n      var cs = getComputedStyle(document.documentElement), t1 = cs.getPropertyValue('--t1'), t2 = cs.getPropertyValue('--t2'), t3 = cs.getPropertyValue('--t3');\n      if (hexRgb(t1) && hexRgb(t2) && hexRgb(t3)) { PAL = ['#d9ecff', t1.trim(), t2.trim(), t3.trim(), '#fbbf24']; CL = [hexRgb(t1).join(','), hexRgb(t2).join(','), hexRgb(t3).join(',')]; }\n    }\n    function build() {\n      var n = small ? 1000 : 2200, i;\n      arms = [[], [], [], [], []];\n      for (i = 0; i < n; i++) {\n        var arm = i % 3, t = Math.pow(Math.random(), 0.6), a = arm * (Math.PI * 2 / 3) + t * 4.7 + gauss() * (0.5 - 0.34 * t);\n        var bucket = t < 0.12 ? 4 : t < 0.28 ? (Math.random() < .5 ? 0 : 1) : arm === 0 ? 1 : arm === 1 ? 2 : 3;\n        arms[bucket].push({ t: t, a: a, s: rnd(.5, t < .2 ? 2.2 : 1.6), o: rnd(.3, 1) });\n      }\n      stars = []; var counts = [small ? 55 : 110, small ? 38 : 74, small ? 24 : 44];\n      for (var L = 0; L < 3; L++) for (i = 0; i < counts[L]; i++) stars.push({ x: Math.random(), y: Math.random(), s: [.7, 1.1, 1.8][L] * rnd(.7, 1.25), p: rnd(0, 6.28), sp: rnd(.6, 2.4), L: L, c: Math.random() < .14 ? '#a5e8ff' : Math.random() < .1 ? '#ffd9f0' : '#fff' });\n      clouds = []; for (i = 0; i < 5; i++) clouds.push({ x: Math.random(), y: Math.random(), r: rnd(.28, .55), c: i % 3, ph: rnd(0, 6.28), sp: rnd(.00004, .00009), o: rnd(.05, .11) });\n      wstars = []; for (i = 0; i < (small ? 90 : 170); i++) wstars.push({ a: rnd(0, 6.283), r: rnd(.02, 1), v: rnd(.4, 1.4) });\n    }\n    function resize() {\n      W = g.innerWidth; H = g.innerHeight; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);\n      canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);\n      var wide = W > H * 1.1; cx = wide ? W * .76 : W * .56; cy = wide ? H * .27 : H * .21; R = Math.max(W, H) * (wide ? .66 : .92);\n      if (reduce) frame(0);\n    }\n    function frame(ts) {\n      var dt = last ? Math.min(64, ts - last) : 16; last = ts;\n      if (warpT) { var p = (performance.now() - warpT.t0) / warpT.ms; if (p >= 1) { warpT = null; warpV = 0; } else warpV = p < .4 ? Math.pow(p / .4, 2) : Math.pow(1 - (p - .4) / .6, 1.6); }\n      var w = warpV;\n      if (!reduce) { rot += dt * .000045 * (1 + w * 14); smx += (mx - smx) * .04; smy += (my - smy) * .04; }\n      var gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0a0620'); gr.addColorStop(.55, '#05030f'); gr.addColorStop(1, '#020108');\n      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);\n      ctx.globalCompositeOperation = 'lighter';\n      var i, k, p2, par;\n      for (i = 0; i < clouds.length; i++) { // drifting nebula clouds\n        p2 = clouds[i]; var ox = Math.sin(ts * p2.sp + p2.ph) * .06, oy = Math.cos(ts * p2.sp * .8 + p2.ph) * .05 - scrollY * .00004;\n        var x = (p2.x + ox) * W + (.5 - smx) * 30, y = (p2.y + oy) * H + (.5 - smy) * 20, rr = p2.r * Math.max(W, H);\n        var cg = ctx.createRadialGradient(x, y, 0, x, y, rr); cg.addColorStop(0, 'rgba(' + CL[p2.c] + ',' + (p2.o * (1 + w)) + ')'); cg.addColorStop(1, 'rgba(' + CL[p2.c] + ',0)');\n        ctx.fillStyle = cg; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);\n      }\n      for (i = 0; i < stars.length; i++) {\n        p2 = stars[i]; par = (p2.L + 1) * 8; var sx = p2.x * W + (.5 - smx) * par, sy = p2.y * H + (.5 - smy) * par - scrollY * .02 * (p2.L + 1);\n        sy = ((sy % H) + H) % H; var tw = reduce ? .8 : .55 + .45 * Math.sin(ts * .001 * p2.sp + p2.p);\n        ctx.globalAlpha = tw * (.35 + p2.L * .22) * (1 - w * .6); ctx.fillStyle = p2.c; ctx.fillRect(sx, sy, p2.s, p2.s);\n      }\n      var gx = cx + (.5 - smx) * 20, gy = cy + (.5 - smy) * 14 - scrollY * .03, tilt = -.42, ct = Math.cos(tilt), st = Math.sin(tilt);\n      var cr = R * .22, cgd = ctx.createRadialGradient(gx, gy, 0, gx, gy, cr); cgd.addColorStop(0, 'rgba(255,244,214,' + (.8 + w * .2) + ')'); cgd.addColorStop(.16, 'rgba(255,205,150,.32)'); cgd.addColorStop(.5, 'rgba(' + CL[0] + ',.2)'); cgd.addColorStop(1, 'rgba(' + CL[0] + ',0)');\n      ctx.globalAlpha = 1; ctx.fillStyle = cgd; ctx.fillRect(gx - cr, gy - cr, cr * 2, cr * 2);\n      for (k = 0; k < arms.length; k++) {\n        ctx.fillStyle = PAL[k]; var list = arms[k];\n        for (i = 0; i < list.length; i++) {\n          p2 = list[i]; var ang = p2.a + rot * (1.4 - p2.t), rr2 = p2.t * R, ex = Math.cos(ang) * rr2, ey = Math.sin(ang) * rr2 * .4;\n          ctx.globalAlpha = Math.min(1, p2.o * (.5 + .85 * (1 - p2.t * .55)) * (1 - w * .5)); ctx.fillRect(gx + ex * ct - ey * st, gy + ex * st + ey * ct, p2.s * 1.25, p2.s * 1.25);\n        }\n      }\n      if (w > .01) { // hyperspace: radial star streaks\n        var mxr = Math.hypot(W, H) * .6, wx = W / 2, wy = H / 2; ctx.lineCap = 'round';\n        for (i = 0; i < wstars.length; i++) {\n          p2 = wstars[i]; p2.r += p2.v * (.004 + w * .06) * dt / 16; if (p2.r > 1) { p2.r = rnd(.02, .12); p2.a = rnd(0, 6.283); }\n          var r1 = p2.r * mxr, len = (6 + w * 150) * p2.r * p2.v, dx = Math.cos(p2.a), dy = Math.sin(p2.a);\n          ctx.globalAlpha = Math.min(1, w * 1.2) * Math.min(1, p2.r * 2.2); ctx.strokeStyle = i % 5 === 0 ? PAL[3] : i % 3 === 0 ? PAL[2] : '#ffffff'; ctx.lineWidth = .6 + p2.r * 1.8;\n          ctx.beginPath(); ctx.moveTo(wx + dx * r1, wy + dy * r1); ctx.lineTo(wx + dx * (r1 + len), wy + dy * (r1 + len)); ctx.stroke();\n        }\n        var fg = ctx.createRadialGradient(wx, wy, 0, wx, wy, mxr * .7); fg.addColorStop(0, 'rgba(' + CL[1] + ',' + (.28 * w) + ')'); fg.addColorStop(1, 'rgba(' + CL[1] + ',0)'); ctx.globalAlpha = 1; ctx.fillStyle = fg; ctx.fillRect(0, 0, W, H);\n      }\n      ctx.globalAlpha = 1;\n      if (!reduce) {\n        nextShoot -= dt; if (nextShoot <= 0) { nextShoot = rnd(4500, 11000); shooters.push({ x: rnd(.1, .9) * W, y: rnd(0, .45) * H, vx: rnd(520, 800), vy: rnd(200, 380), life: 0 }); }\n        for (i = shooters.length - 1; i >= 0; i--) {\n          var s = shooters[i]; s.life += dt; s.x += s.vx * dt / 1000; s.y += s.vy * dt / 1000; var f = 1 - s.life / 900; if (f <= 0) { shooters.splice(i, 1); continue; }\n          var sg = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * .15, s.y - s.vy * .15); sg.addColorStop(0, 'rgba(255,255,255,' + (.9 * f) + ')'); sg.addColorStop(1, 'rgba(120,200,255,0)');\n          ctx.strokeStyle = sg; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * .15, s.y - s.vy * .15); ctx.stroke();\n        }\n        raf = g.requestAnimationFrame(frame);\n      }\n    }\n    readTheme(); build(); resize();\n    g.addEventListener('resize', function () { small = Math.min(g.innerWidth, g.innerHeight) < 700; resize(); });\n    g.addEventListener('nx-theme', function () { readTheme(); if (reduce) frame(0); });\n    if (!reduce) {\n      g.addEventListener('pointermove', function (e) { mx = e.clientX / W; my = e.clientY / H; }, { passive: true });\n      g.addEventListener('scroll', function () { scrollY = g.scrollY; }, { passive: true });\n      document.addEventListener('visibilitychange', function () { if (document.hidden) { g.cancelAnimationFrame(raf); raf = 0; } else if (!raf) { last = 0; raf = g.requestAnimationFrame(frame); } });\n      raf = g.requestAnimationFrame(frame);\n    }\n  };\n  g.NxUI = NxUI;\n  function init() {\n    var c = document.getElementById('galaxy');\n    if (!c) { c = document.createElement('canvas'); c.id = 'galaxy'; document.body.insertBefore(c, document.body.firstChild); }\n    try { NxUI.galaxy(c); } catch (e) { /* decoration only */ }\n  }\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();\n})(window);\n","fx":"/* NOXEN fx — spotlight, magnetic buttons, ripples, themes, splash intro, command palette, toasts. No dependencies. */\n(function (g) {\n  'use strict';\n  var NxFX = {}, d = document, root = d.documentElement;\n  var RM = g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;\n  var HOVER = g.matchMedia && g.matchMedia('(hover:hover)').matches;\n  function el(tag, cls, html) { var e = d.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }\n  function esc(s) { return String(s).replace(/[&<>\"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]; }); }\n\n  /* ---------- themes ---------- */\n  var THEMES = { noxen: ['#7c5cff', '#5b8cff'], aurora: ['#22d3ee', '#34d399'], ember: ['#fb7185', '#fb923c'], nebula: ['#f472b6', '#a855f7'] };\n  NxFX.themes = THEMES;\n  NxFX.theme = function (k) {\n    if (!k) return root.getAttribute('data-theme') || 'noxen';\n    if (!THEMES[k]) k = 'noxen'; root.setAttribute('data-theme', k);\n    try { localStorage.setItem('nx_theme', k); } catch (e) { /* private mode */ }\n    g.dispatchEvent(new Event('nx-theme')); var m = d.querySelector('meta[name=theme-color]'); if (m) m.content = '#03020a';\n  };\n  try { root.setAttribute('data-theme', localStorage.getItem('nx_theme') || 'noxen'); } catch (e) { root.setAttribute('data-theme', 'noxen'); }\n\n  /* ---------- toast ---------- */\n  NxFX.toast = function (msg, kind) {\n    var t = el('div', 'toast' + (kind === 'err' || kind === 1 ? ' err' : '')); t.textContent = msg; d.body.appendChild(t);\n    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 400); }, 2000);\n  };\n\n  /* ---------- pointer effects (delegated) ---------- */\n  var raf = 0, lastE = null, lastPtr = null;\n  function onMove(e) {\n    lastE = e; lastPtr = { x: e.clientX, y: e.clientY }; if (raf) return;\n    raf = requestAnimationFrame(function () {\n      raf = 0; var t = lastE && lastE.target; if (!t || !t.closest) return;\n      var card = t.closest('.card,.stat,.tile,.app,.step,.cfg');\n      if (card) { var r = card.getBoundingClientRect(); card.style.setProperty('--mx', (lastE.clientX - r.left) + 'px'); card.style.setProperty('--my', (lastE.clientY - r.top) + 'px'); }\n      var mag = t.closest('.btn.pri,.mag');\n      if (mag && !RM) { var b = mag.getBoundingClientRect(), dx = (lastE.clientX - (b.left + b.width / 2)) / b.width, dy = (lastE.clientY - (b.top + b.height / 2)) / b.height; mag.style.transform = 'translate(' + (dx * 7).toFixed(1) + 'px,' + (dy * 5).toFixed(1) + 'px)'; mag._m = 1; }\n      d.querySelectorAll('.btn.pri,.mag').forEach(function (m) { if (m !== mag && m._m) { m.style.transform = ''; m._m = 0; } });\n    });\n  }\n  function onDown(e) {\n    var b = e.target.closest && e.target.closest('.btn,.tab,.dot-theme'); if (!b || RM) return;\n    var r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 1.6, rp = el('span', 'rip');\n    rp.style.cssText = 'width:' + s + 'px;height:' + s + 'px;left:' + (e.clientX - r.left - s / 2) + 'px;top:' + (e.clientY - r.top - s / 2) + 'px';\n    b.appendChild(rp); setTimeout(function () { rp.remove(); }, 650);\n  }\n  /* re-fire the last pointer position after the UI re-renders so hover effects (chart tooltip, spotlight) survive refreshes */\n  NxFX.replay = function () { if (!lastPtr || !HOVER) return; var t = d.elementFromPoint(lastPtr.x, lastPtr.y); if (t) t.dispatchEvent(new PointerEvent('pointermove', { clientX: lastPtr.x, clientY: lastPtr.y, bubbles: true })); };\n  if (HOVER) d.addEventListener('pointermove', onMove, { passive: true });\n  d.addEventListener('pointerdown', onDown, { passive: true });\n\n  /* ---------- splash intro (once per session) ---------- */\n  NxFX.splash = function (force) {\n    try { if (!force && sessionStorage.getItem('nx_splash')) return; sessionStorage.setItem('nx_splash', '1'); } catch (e) { /* ignore */ }\n    if (RM) return;\n    var word = 'NOXEN'.split('').map(function (c, i) { return '<span style=\"--i:' + i + '\">' + c + '</span>'; }).join('');\n    var s = el('div', 'splash', '<div class=\"sp-core\"><div class=\"sp-ring\"></div><div class=\"sp-ring r2\"></div><div class=\"sp-logo\">' + (g.NxUI ? g.NxUI.logo(84) : '') + '</div></div><div class=\"sp-word\">' + word + '</div><div class=\"sp-tag\">signal · through · everything</div><div class=\"sp-bar\"><i></i></div>');\n    d.body.classList.add('splashing'); d.body.appendChild(s); if (g.NxUI) g.NxUI.warp(1500);\n    function done() { if (s._d) return; s._d = 1; d.body.classList.remove('splashing'); s.classList.add('out'); setTimeout(function () { s.remove(); }, 700); }\n    s.addEventListener('click', done); setTimeout(done, 1550);\n  };\n\n  /* ---------- command palette (Ctrl/Cmd+K or \"/\") ---------- */\n  var palItems = function () { return []; };\n  NxFX.palette = function (fn) { palItems = fn; };\n  function openPalette() {\n    if (d.querySelector('.pal')) return;\n    var items = palItems(); if (!items.length) return;\n    var wrap = el('div', 'pal', '<div class=\"pal-box\"><div class=\"pal-in\"><span><svg width=\\\"14\\\" height=\\\"14\\\" viewBox=\\\"0 0 24 24\\\" fill=\\\"none\\\" stroke=\\\"currentColor\\\" stroke-width=\\\"2.4\\\" stroke-linecap=\\\"round\\\" aria-hidden=\\\"true\\\"><circle cx=\\\"11\\\" cy=\\\"11\\\" r=\\\"7\\\"/><path d=\\\"m20 20-3.5-3.5\\\"/></svg></span><input type=\"text\" placeholder=\"Type a command or search…  ·  تایپ کنید\" spellcheck=\"false\" autocomplete=\"off\"><kbd>esc</kbd></div><div class=\"pal-list\"></div></div>');\n    var inp = wrap.querySelector('input'), list = wrap.querySelector('.pal-list'), sel = 0, cur = items;\n    function score(it, q) { var s = (it.t + ' ' + (it.h || '') + ' ' + (it.k || '')).toLowerCase(); if (!q) return 1; if (s.indexOf(q) >= 0) return 2 + (it.t.toLowerCase().indexOf(q) === 0 ? 1 : 0); var i = 0; for (var k = 0; k < s.length && i < q.length; k++) if (s[k] === q[i]) i++; return i === q.length ? .5 : 0; }\n    function draw() {\n      var q = inp.value.trim().toLowerCase(); cur = items.map(function (it) { return [it, score(it, q)]; }).filter(function (x) { return x[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; }).map(function (x) { return x[0]; }).slice(0, 30);\n      if (sel >= cur.length) sel = Math.max(0, cur.length - 1);\n      list.innerHTML = cur.length ? cur.map(function (it, i) { return '<div class=\"pal-it' + (i === sel ? ' on' : '') + '\" data-i=\"' + i + '\" style=\"--i:' + Math.min(i, 9) + '\"><span class=\"pi\">' + esc(it.i || '✦') + '</span><span class=\"pt\">' + esc(it.t) + '</span><span class=\"ph\">' + esc(it.h || '') + '</span></div>'; }).join('') : '<div class=\"pal-empty\">—</div>';\n      var on = list.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });\n    }\n    function close() { wrap.classList.add('out'); setTimeout(function () { wrap.remove(); }, 220); d.removeEventListener('keydown', key, true); }\n    function run(i) { var it = cur[i]; if (!it) return; close(); setTimeout(function () { it.run(); }, 60); }\n    function key(e) {\n      if (e.key === 'Escape') { e.preventDefault(); close(); }\n      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(cur.length - 1, sel + 1); draw(); }\n      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }\n      else if (e.key === 'Enter') { e.preventDefault(); run(sel); }\n    }\n    inp.addEventListener('input', function () { sel = 0; draw(); });\n    list.addEventListener('click', function (e) { var n = e.target.closest('.pal-it'); if (n) run(+n.getAttribute('data-i')); });\n    list.addEventListener('pointermove', function (e) { var n = e.target.closest('.pal-it'); if (n && +n.getAttribute('data-i') !== sel) { sel = +n.getAttribute('data-i'); list.querySelectorAll('.pal-it').forEach(function (x, i) { x.classList.toggle('on', i === sel); }); } });\n    wrap.addEventListener('pointerdown', function (e) { if (e.target === wrap) close(); });\n    d.addEventListener('keydown', key, true); d.body.appendChild(wrap); draw(); inp.focus();\n  }\n  NxFX.openPalette = openPalette;\n  d.addEventListener('keydown', function (e) {\n    var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);\n    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openPalette(); }\n    else if (e.key === '/' && !typing && !d.querySelector('.modal,.pal')) { e.preventDefault(); openPalette(); }\n  });\n\n  /* ---------- devtools signature ---------- */\n  try {\n    var art = ['███╗   ██╗ ██████╗ ██╗  ██╗███████╗███╗   ██╗', '████╗  ██║██╔═══██╗╚██╗██╔╝██╔════╝████╗  ██║', '██╔██╗ ██║██║   ██║ ╚███╔╝ █████╗  ██╔██╗ ██║', '██║╚██╗██║██║   ██║ ██╔██╗ ██╔══╝  ██║╚██╗██║', '██║ ╚████║╚██████╔╝██╔╝ ██╗███████╗██║ ╚████║', '╚═╝  ╚═══╝ ╚═════╝ ╚═╝  ╚═╝╚══════╝╚═╝  ╚═══╝'].join('\\n');\n    console.log('%c' + art, 'color:#8b7bff;font:11px/1.05 ui-monospace,Menlo,Consolas,monospace;text-shadow:0 0 8px #7c5cff');\n    console.log('%csignal · through · everything', 'color:#5b8cff;font:600 12px ui-monospace,Menlo,monospace;letter-spacing:.3em');\n    console.log('%cHello, curious human — or fellow machine. 🛰  Nothing hidden here, only stars.\\n%cTry: noxen.warp()  ·  noxen.theme(\"aurora\")  ·  noxen.help()', 'color:#c9b8ff;font:13px system-ui', 'color:#9aa0cf;font:12px ui-monospace,monospace');\n    g.noxen = { version: '2.0', warp: function (ms) { if (g.NxUI) g.NxUI.warp(ms || 1400); return '🚀 engaging hyperspace'; }, theme: function (k) { NxFX.theme(k); return NxFX.theme(); }, themes: function () { return Object.keys(THEMES); }, help: function () { return 'noxen.warp(ms) · noxen.theme(name) · noxen.themes() · press Ctrl/⌘+K for the command palette'; } };\n  } catch (e) { /* console may be unavailable */ }\n\n  g.NxFX = NxFX;\n})(window);\n","logoPng":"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","ico":"AAABAAQAEBAAAAAAIADPAgAARgAAACAgAAAAACAAqQcAABUDAAAwMAAAAAAgAFANAAC+CgAAQEAAAAAAIAByEwAADhgAAIlQTkcNChoKAAAADUlIRFIAAAAQAAAAEAgGAAAAH/P/YQAAApZJREFUeJyFkktIVHEUxr//nYfzbHTMUgpUqKTRrE0hBGFQkI90k0OEuVBqEdZCgtxdW0T0oJIwysAhhawrSaWLibKMXpgSKj5gTNQxFQ0d7zycO+PMnBbjpBctv93/D+d3zvnOB6yRUOE0z9ya0RMNGzlV9I+IGP4jDgCEElIAAPMac+3vEscbz+4afPtgyU7kiKthYJtBAAA8TxwA1J8QbzzKI3pYTvTysdsGBvA8KTcFAMCAQGoAaCz11F0rJKouJWpuWKhcafBvCK10H2oSc/pt4iUAeHLR13G5mKjqvH/5Y8fcEQAQhOiq6zyIyROnkFxjhtqeOs/Rsqq5guzswCgkjbLzs/EpeWeTrVYuHFt1QwAzBULf+iJwjMS1Ts+btmXkuPP3ZQU9oluzo77V2Ez0XDGUKTdVBpAkxo0tiNTVr4h//0ZvP5TfObozw3cmLTUM56I2t+1L4b0WKwu3tKzWcQBQs/LwIggxsMCGnZOh7l71Xtudwtbjxeb23Rbpis4E9P7WVn53+sutVhaO+SGbYNnlw4J/Bu7AtHJkfBY9A9qiulrxet4xw83krf4GrwrUP8eVAYB1ELQO4JryYdE/CX9ERJLJ0z4z7XY5nFuq65vcpyoKdBUqWl4SJchCJQPMO0PM55+jMC1TUPK+PmCJnJN8wM9pje1r9/xhtZJcenU0KxsCJn6JYSkYjGjVWqYzJHr4uwkv9qS77xs1KkPXiO5ZqpmLT9KwIADwkInnACBBfyEzK0Wgk/u7rzIGlJSQmghMeLVkFz4QdY4S/ZgMfAIAnqJ5kE2QqM1Qm7UJt9v6DvJEPGexIMQYoaRo9nTa9mBnujk8kaKPONdeTj7H35StBiUWGgaAaErncDji1tb8AVDaO+hX6S9OAAAAAElFTkSuQmCCiVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAHcElEQVR4nK2Xa2xUxxXH/+fe2ae9Xj8XgjHEYDA1pKaNaBLaynZJEG3aUtrYCFUqKJWABqVKq0aNqiqLqz4ShaZCSRtcGqWqWiXs0pQ2CW1Qxdqqa/MwrxobbGMMtnnZxrveXe/ufcycfjD0Q7o22MqRrkYa3Zn7u/85Z845wByMmbW5rJuVNW3v8A68FXEzB53cu9fFHHIyH3YxNzkAIBgMfiwQ9NGJYJC1xkZSf3760iot+cBfJ9OkKU2SnkuUVwlV9mkHcituP1OxYsHfmVknIvmxAgBAqJ71hjDJA/W3d8pE4Rs3kzYcbh2OPIJvHlDxhBH75KaRNR5adImZNSJScwXIKmNDmGSonvXN4aJ9lnv05WKfgKkyZiqdUTdHMvbFf7nyOz8sCjO3eRoaQMyc9UfmDHAHQjVtZ8fWQ4EXhG/kR4ECj1MyqVSGxMCAYZ876l19vKVyfzhMsrkZ+lwB7knO9axTmGRo2/gbmXTBzr5o2radJCZMtivXeMS6+ls/WLV6/i8jERZ1dWTPFmBGTz50qNVHYZKRIIv6twp3ef2Jo/PzPMKSbAvB+uljpn30/fxXRqPD6+rqyGbmWSuRFYBDUxutUJUbLx4af6GukWyEmR58uHfzvLJUfyDPIzQCO922dqKd8MGBgreZh8uISM72jhAz0pFIe8b9v+g9cr2d1lMLgLEzv+/bCHdZW7rf6bNNC5ZtquOtuSUF86wwc8fnw2EoZiYi4jkrgPqpwfUJtm8OEhKdRaFo9Eo5wPSpbcu6Fq8Y3bKyClSY65D5PqGlMin75HH/I21tS15raJidU2YFaG5uJgBQivQrY4xLHc7AlYMlf2E+523azo41W8sOL1wZ/X71KiFyPbpd6NfE1cGMffxkwY7+/pFv19WRHYnwjOrOrMAdkxKIZwhdQ2lj4Ky3+myo/E87fkfW4WfZ9Wh94FfzK6P7H6pyODwOsvP90LsuWvLYaf9vzMnra+rqyA7dh1Pe02GiKSCWUeL8FcO63p238ezfYi996TUyQkF2rv3a3mdKK+ItS8pdwusl5fFK6ugSzpYzhQeZe0saCOpeTjmjTKaUmEgrjKdMaAYc7efI/kyO/4fdbWPdVWvpD6Fu1je82fNUSomTcXgfvBE3VNwwZUefe1FxUek7zPQ4wDSTU84IICWQskwkMgZETEMGrLed0qTKyds/0D3UW15FxxDG2EDP8CZDF62TPcIDy9YGhiz7dJn3C3k58VeXLqLvRZgFgKyXVFZ5amtrGQB0DZy2JpE04oinJxFNWTQSM6jjlHB2thcf5OSVB+rrWS+vXHh26bLYtx6q1jV3ji49udDbz9t2Z9T33K0bY9vqaHp/yK5AeGqwpQ3DtpCWCQjDhkhJsJarDd1kKc7klipReDAU+m3t7t2sV1XRu2e7x4NxLmg83WdbOikR6ZbSl5O3LzY62plPdCpb5swehiV3w1BRRiaRkgmk7DgyRhITkwmOpdLUczVpn+n0rf3g3c37GhvJ3LuXXaurCn+yZF4yvGCxcEgdatKQPKgcrnHpeRIAmrN8L6sCo6NTR5AeMTCZmUBGTsApFaShoTAnl6SpUzKdou7LZDt8/qeP/GP0wvoNtKepiR2fXR3eeiv95MKRjPexCcMyoknoI2L6cmHGEDFigGFNwOIYTBVnwzIRKMpcK/SZF0j6SNkmdfdm5KnzBa+0t197YscOsojqja8/NvTVBfnmMOuaw1IgQ04fijMDJMCGmYSpErDUJDMU0oYZ/eLnEl8pyrduScutS8vknsuK2zuL/njp0tAygJROK8YAed3j1TUhAKFNn/azAnR1TfnA+E1JGSMNSyanHjsJqVTelheX91cvjz21IEC2sh2kDFNeHnQFWs4Vvsex/xRIZs0jKE8nQOiApmnTJqbsCjRPDdE4kWUbYDYglQ2GBJhNVux57uXFratXje9cXObRmXVkkmm7b9hbeeDE0ndcDlJgtnN0wCsAoU1fp8ycC9I6lFIAAbrmgEZuFrrLC8CqqYmI7c+Xvlm9cnRPRblbOHVCKmHaw7e96z/8d/T1fC+kz8XwOwAN2uyOoDswFQU9169lDNOA0BxQyqFKSxbSgpLcn2tEdiBQy8Egi23fCTy/cnny/cWL3CLfzZiYsFT/WP4up6ZX+3TbLnQBDtKmTUpZAcLhqZvo4D/f40TagBB+u7RglVg0z/PjPeGFv34RrIXDJIHdSkrWvrGu65uVFamL80tcojgHnMmYKpHQUJJH8HsAN4EBoPZ+Ae6a0+UgXfPKUn+1q7yk6KWmI+U/q6lh0Yip26yxsVGFQmGi4kfj1UtHNlUuN2PFRZpWmEuqwANV4IQq8kC5BGbbvIR0ACj2fvfLj5S18paHL78OADU1EQH8fw8QiUQEAAwM3tpw8oLNLZ3MJ/qYu68xS2a+MZr4KQAw31+R8j+AFSWvrn+8ovVtortz0zcgdzfv7x/ddXXU6ukZTF8Yvp2+YBhm37UbY8/eeWd2VfNHOp579hDBO8UHA8RBaMGpI9buZ+1M286qzJ5tWf5fQpvXFH2BASAAAAAASUVORK5CYIKJUE5HDQoaCgAAAA1JSERSAAAAMAAAADAIBgAAAFcC+YcAAA0XSURBVHic5VppcJ3VeX7ec863XN2rq922bMvybiN5i4Gk0CSWaNpM+NGEkqtOwAGm04aZZNqmJU0XIFeapGSahExopmkIDCkZ3Ex1HYakjVkCXLl2vCHveMHGyIpXWRK2pLt8yznn7Q/JXaYt3EtM6EzPzDffj2+Z85z3fZ53OYdQ+aC3esjMICKu4n//9wYzvyXI92xks3m15ZFHPGYQM8T/fGXk9Nu/WhBv7RYzk/nW3c/ULTY3Py117fyyDTVJKSEAlQIozbZ5HbixXTmqobRtWWfL7zGzJCIL4F13qbddLc6yoD6yuTuHukSpLT82JmHE9DoLD/DTgFsPkA+sugVouXmsr3V2Sy8zKyLS7zYA8XYvUB/Z/gzLzKZFAyZ9dmN9vUVggzDmoimHJTtRCOzEWGgLk2W7/6VQjx9uyp4fO3M7Eel8Pq/ecwAA0JMjk9/AqufJhZvixMW/nlfne2wkQBBaQ0QxRLksxdQUy33Psn3zZPP3J/jYiu7ubt3f3y/fcwAA0L2VTH+G5cb+eQ+E3sXvtDRIKVxlhGA2BiiXGaWSoJFxzfu3+LUjh+flmPOpzJEMv5vqVPWP+zMse3Jk+u/+xX0I275xfiLUMViVGLCSIJOEiFmvWO+pmz45llu6rKWH86yo+93hQ8UWAKZ1PtMPO/gZdnqeXPCwSFx4bH6zpwikCYAxjGLZItJQO7eX430vN2dGRi78JXWTZuZ3hQ9VW4BAsLCUy0AgQ3BeGv9Zcaqxe2i8bGJBskAMbQHjgsuxNLd9mtRHMuc+lnAWPTcjr+ZaAqjIAld9ePNTL7UzGMiCjnSAMz1s4wW7f7e+qTDUlE5ICLZKEAiA0USCtPhxjnlPvuUp5tcWE5Fh5qqsfk0AYAASADpTq+99bcvY/dRHtrcLIpfJiZ77bx11Zr/+O20Ly8X6GheuAjvONAgSJIIgsj/JJZsO7Jvdz3zCy+VA15LUVa2GYrcwK278ypFnhz9E3aQzmQzy2bz66APvO1DXdm7jiutY1LjK+A6xJwELwPNInhsu6hf/pe764dMNj/b0kAFwzaS1KmJRg9GjOwnuglm506eP30QLaYiZRR6sPvxH9Mz2vxu+b61Y8PC+Y1ZbBaVjQmAZtfVQewfLenZb891jb17YR0R/e60idWUW6Jq+eW0kp8AY2ePP1gfmPX2An0+iFxhAr81nWX3wc+3fbG6/9OjaDlf5CjqdJCR9BWKB2hTkiz+LzJ6djQ8zD3+IiDQz/9KWqFbaqBASTp+JguTh1Lr69I3/QH2UyedZDQz02v5+lu/P0GcH/+nK0hB1v3FiONJQpGAJkQAZo2nLFk82NTf+kPnAeiKMMrOYSfze0aiUxAAAa4HJAjBRYnXwYKSv7G345OvbRr7S3U26t6tXHDkCBjHL5Yc+NX9l4Y3WOa5KJKxN+gQFwPWEKBYj88JLqXknTi78ITPRwADEL0PqqkgsBFCKgNFJi8ua1Z5dkZ46Puv+of1n76Fu0l1dELn+nFi//sOjDUvP3XbdjeVCc4ODpMec9AWkEPASQp4aLuu9B+tuuXh+9Ovd0xH6HbtSVQCstZiKgamIcaXImDRWHtilzcSx5kfPDg3d1N1NOoMM8vm8Wnn9ykP1cy7cs+Z6iHRKmlQKXJMAlCQkk6S27Y70kVPNf/rm6PlPz/DhHUXqqj8KIqAQWKgyACWJC5qO7nbdzsSczWNjBz9AzXSWmQXnWdFN9KOjg+f+apWZ+9Ar+2OddFkhBkIQWBn5/A5tm5qavle88vpRItr7TiJ1VQAsgGIEFMIIMlaIQ0YUKBFfioza78+l1KLNzI9syOWgjxzptfk8q44b6KuHdo6vWBk33n34ZKR9j5QNARaCCoHmgQO+n65t3Tx5bvBGAOPVkroiFxq4CsCCg4gRxBrl0KBctJia0pgqkzx+KtRDh2s/cGz3xsd7esh0dfWKq8q0+teeurdt0cSuxQtd5YKN7xGEIjhSilPDodk7VLNwUizbNNPVqCpSV2kBS7GxiDhEEFswA6GU0JIQSan27I90or5x42uDF46uuIG+ynlW6IIl+nw4PHz97Ytp3a4rcbJt5EpoU5ZE0QBQUm47HOtZs9O/dfHim18noj+b4UNFQa66VILIhjZAGAcIdBnFsIxSFGEy0pgoWpRiltt3aD18vOWh4WPDvz1TA1B/v5Xt7R88X5c6e/u6NWFQn1bwE8zKBawAjCX17Ctaj3DDF0bP/DupK1KmKlVII9YhQh0giEsIdRlhGKBcDhGUYhQKliZLWuzeQfb1V2c9df70iQ4iMpkMOJ9ntXL1ylfmzh29d/16KciXxk8wyAXYAhMFK587bM1lt/m7l88Ova/SzLXK1FZAmxgxQsQcINAFBHEJgQ5QDkNMFkJMFK0YuRLxzh1+7fFDrU8zD9aBwAMDvZaZVXtb2w9am8f/ZnWnUkaQdlwALoMl0dkxTbtHnJpLYlbu8tBQPYC3LUerC2RSUowAoSkjsiFCW0YUl6DjAOU4QDEMMFkOUQysHDpf1oN7Uyu2v7TkH6Ug7uzspd7eaWVatqj5L5bPmfjpiuWO0mBNDkCSwETi1YuxnXBqlngJ5zoi4lwu95ZzrIrE5akQpaCAyBbgGAUBB7ASiEMAAlaQ5RIJFoRESqkjJ8o6UVd/667tl77x/pvpC1dzpmyWxcqGF+8sxjdvP325ZtX58chIRZIZkAooReDQSg8AMpnMW86pKgDRuEUUBYhRQmwdCDIgK2AjIOF7SPq1YjIsMEkiVkDKJTW4L9Q1tS33HT147njHWno8n8+rri5Yot+cKF889PHxxUu3P28SrcUgtkpATBWBC1OgzqSuyDuqk9FIILYlaC7AsA8GEDPBRkBbOo1F7aVTr55MLLGsLVmIILCoSWm5Y48w0mv6zsmjJ48s61i2s7+f5UzUfYMvD916KZj78rZTsh7CMDNBysonVlU2Gk0BcRxC2zI0l6FtCcaGsKyNRAqrll35YmNt6buN6Vki1lrbyCKKQDFHtOeQ6+x/bc4m5sG6nh4yvb29nM2zooZFB6CDf03VSyIBIxVAVTCzKhLHRbA2wTQAG8JwCLYGjBih1hi7nHaffKHtc3Ob3txf4zUobYzRoQUsiVKxbF45mlr005eXPcP8iIfeXnSOgrPMwnFkrVSAlCAhASUBY8W1jwOTY1oEYQDLEa4CiW0JxkTTMcIYjwh2zdLTt61YUL4gZY1ktlZHDGKS45cCfehUuuvne+96oo/IXl4M0UdkHYIvGJACUIJmetq6os52VQCKZZDWDOYAxgYwNoLlCMwWgIVU05F344PXD69oP3P7ug6KlOexADMz4CqoN4ai+MBQ/R079o1++d4bKOYsC4DhCkARIIjhSEDHfO0ADFwFUJIwHIMRg2Z6YgQBgEEkmFkyAM5mh/w7v9ixc03HyB90LPYlCWWUBHQM+Iqdw8e0fmO0+YGDJy7eQX1kQfA8CSQEkFSAJwFtqKKErioLlEshWxODADAsCAQhXAih2LIirY0//eZpnc+z+sQ97T9Y13nhobVrfGWN0AmfwAwkXSMPnTB26GLj45fPvraOiK8kfcBRQEoRHAFUWhRUmUp4AhBgMAgCUvgQpNhRtdRc78Jz+AQAHD06yt3dZPJ5Vh+/a+79HUsvP7Oqw1MC0CmX4CkiCYOjv3AS207P3zInrTqUtqh1SdRKwBEACaqIxBXJ7cDAAADg8NDQpVIYQAo5vfJEbIxjVi9eqtrnms98/pvt27NZFn1901VVVxfMlx5k8bFf//FdjnfLzyNbu7oUh8ZVQpJPQkcxnx+vaZVJQNgYKZ/IccEJARiqTEwrArB16zSA3Ms/SSTcFrhOCkomwJw0K9vWqvlz6M8ffGL+Y/0Zlj19/1ESEhEzMxF9YurE4OHb4C7dc+ik20DQFh4J4YIiHfKZCwINDYIcB3B8hi8AFqKiqqwqF0q4PrlOHVyVBltPr5hzo5rX4n35a5vnfS27gVVP7r/Xs0Rk8/m8Wn7D6lOtTRfvXNth4CcFpz3LaQ9I+5LSvqCkBGpcoMYDaqbLmWsvo9ZGLEmBUKMXN92o5jd53/r2c/O+lN3Aqm/r/16Md3d3a2ZWq9Ytem5ey+gf37BeSTclTCJJSCaA1Myq13lAkwPUOABLrsgCVeVCQgowS9NWv9Zf0FL3xN8PtP3Jhg151bcVBm+zpXq1dUJE3z49PLbSXd702TfO6agmycqVgO8xahwg4ZF1hAVzZQCqskAYF8Xs5DrZmm780WPb2n4/A5Zbt3YZoOIjBoaZ5fefaP7DOmfyhXWdym1pdMSsWY6YPccRra2OmNOkVL0nBFFlqURFFsigk3MAZqWWnKur4X9eumTyjukGQi8DfRVvZhMRZ7PMfX1kMx/d+ammpTdvooRqYWvZtSRQBjTAUw6JUmnqysxn126z/L/Gxnfez3xPz1RkweJanIdgZmJmMXMnIsJ/vv7fjH8DVhjfrbV8DBwAAAAASUVORK5CYIKJUE5HDQoaCgAAAA1JSERSAAAAQAAAAEAIBgAAAKppcd4AABM5SURBVHic7VtrkF1Vlf7W3vs87qNf6aS7E/KEQMiLJAQmCQwm7YAgDiUOdKswgmjNDM4U6ujgaDnYfdFyBh1FLRiVEUGGR6UbVBQRBek0EQnQgTzIO50Qkk5Cd9LpdPe99zz23mt+nNskYawpOjdppqZcVafuvVXnnLvXd9b61mOvA/xJ/iQnKfQOD4CIwMzi3VnnqRdqaWlRybc/cvyPs499ZeY/dsa7KqNaELewoBzhpzd1f6fKNlxaQLEoBBQYLBxFDLDMMrELeJOsrlssZaoGIl0pwn39uz9xwYIFG9va2mRzc7M5XQqNVkYFQAtaRCta+cfXbZwx3py5JhrKTOgvAI4ADAAWgPQBlQa8LOBPAIQPTJgGTHvv8PbXh59ftmzu5UdaW1spl8vZ06PS6GTUJlmyAvvw555fVLF/0eqeHtcLEIEp8XEmQGUE3BSBXIZbQZCKzXmX+86kiweeqhtfc2WJDywR8SnXaJQyamKiHNmO5ayu+/bFrw64r//NxDpSAhJEICISBBJxDBGFJEwoRFQgYQWcdc+GemBL9RX7ew/eQUQGgDwN+oxaToqZGztJdyxn9bEH5jwy6O9umVjjKmOEBphBgLUMHVnEGghDYPiogA6h/vCzWMe99bfu693zYSLSzKxOtUKjlZMOTY2dZDqWs/rYQzNvL3oH288a7zsSysIhCEkgQdCaEWggKADDASEfsOx8RFtzdMJ/7jm8aS4R6ba2tnfVEsqJzbyiE6alhcXv0l+8YSi147MN9SwdR1kSSCyBgThkRBGjkAfyedDBHoMXf5GqcIuTH+3qfrqqqamJW1pa3rUc4VTEZWIwCMRtN+681dNnfWPPQKTZsgoABMwwAMglkEcQHlAMWC99v6eWXtX7eH1d/dXMrEq8MOakeCqQZwDo+lt2mn8y85va33fv9AmuEg60U4KXGIg1IwgZw4MMK1n99pd5vaOr7oP9g/u/UuKDd8UVygKgpSUJfQTixfdAtzWx/N7kKTfD7+2YWOMpAhslCAIJSpGxiLRFocAQUspH7g31nk0TckfyO64mIt3R0THmpFgWALkcWRrJ90G8aQ74uRzpbfjNR9KVg7vGV/tSCGuFIIAAZsAahtVAHILC0IqHvm9t356J9w0U185sbGzUY10zlPVnT7Q/t4TB4JIl5HJkVzZZeesPbugt+uuaGuoLhSrfhVSWlSQ4giBEApixgBQQB/pi/umD6epi/8xH1x14IAOMbc1wUgCM+OtZ/rlf3PD4gS9Rjix3JDG9uZ1MRwura765/JWw+vWPn3M2RMp3jK/AjhJQkt6qm7QBfJ/kK10F/bsnKxdMdi6/h4gsxjBJKssCHOsMzayp+3rXk1v/nBpJc1sCTGOOdEcLq79smduO2j1fXjhfKUfB+A7gOQKuKvGCYBjLqMxA/aI9rzd21V13dHjfrWOZJJUFgPCt7lsrMK44tX3NmjUzqJnMiA+PgHDpP5319XRdz70L5niKBGvfARxFcB2CZAJski9kK0g+cH/RdG8Zf8fA8K73jVVkKA+ALOThI4yhzamGKfHsx37Y9cM0cMyHV+RguI3lFx6ZfHPNxL6O+Wd7Sihr0imC5xI8V8CVAhAEqYiMAT34AKG/t/7Bw4c3TiE6BujpkvJcYIpgt4bQsysKCusqF71v+NqfEJHFKkgARCBu3QR+7jnSh1TXh6eePbjzzMm+9KS1aZeRThHSroArBKwFfIdEb6+xv/pleoLWk1e2tbW4AOh0kmJZAEgBygfAUAi1ZW2kxd5x1+5ef+B2ajxmvrkc2ZUrV8orP3llX3/1hqtnLygM1k1wUZGGzbiA5wl4iuB5AiwI2TTJF14o6DUvVC+77LJPfed0V45lAWCMpcECMFBg5JnlxlVaq131t+3cuPsjRKTfigzNzaajo0P9xQcv2RSM23vDecusqMxKm06BPZfhZQmuYjgOwzCjskKonz1e1Dt21H/qaP++G08nKZbtX2EM5IeAgUGiwwUjX/mVsWJPw483d21eekJkaGzU3MFq6fvPfVxU7//Sgj9TylVksllCSiXEKBgQksAguA7Jh1dG5uDh2h/09W254HSRYnkAEBDHwHDRYrBoMRgQvXlUY/MqN1WRn/5YV9fqqcdHBmpMrOL8y6b9W8XkN+9bfLGjXMU6mxbIOISUQ3AkJeyhiAqhpqee8XyrJ6/cs2F1DQB7qivHsm82rIGjMTBsGEdDi4IRYu+ByOzpSk2qjea1Pbn9ux5wXHa3IokMKw/ccvP4qYf+MHu2q5QyJlMh4GcJrkeQMlmZ40mxdUdg/rA2e2Zm4twHiYhbW1tF0ng7NXJKXEBrRrEABAGjEDFCFnLrpkAf2Vy9ZF7h+h+dEBmIGJvAueZHo32H1jdPmzO0b9pUVzrC2LRDSLtA2gNckWSMblrIZ18I9J6DNVce6t1/R+IKp44UywYg0kA+tihogzAC8hFjqAgUrFCvvBjqga21f73zlX23HR8ZKEeW26y89KpLe4rovuachUGxskbCTVl2UgTXBZTPEAKINUAuqZ89HeuheOIXenq6rzuVpFheFOCk5VWIYhQjjbzRGNIGw5HF4SFgMIZc83utiwcbbt+5cedfJSVvsnBqJtPRwWrRRYte4lTPTYuWCuH4wqTTYCcj4HgEJQEhAWbCcGTlk6u1Ve4ZP9q9adOipJ1WPimWZwGWOYyB2FhobVAMLaLAIl80yAcWg0WiwaKWL3WQjY+c8ZNt215b2Nh4bOGNiVWo+YvPXpmq2Pe1ZUsdpWBNRgG+JDgOQUoCMwMsaNd+g+c3e6mKhmntTz311LimpvJJ8RS4gEVkNAITQ2uDKGJEBYsgMBgatjhaEPTm4RjrVvtZGpj6WNfWjvHJwkuRgchwB6tzz592W+X4vvaFSzxFwmovDSiXoBxAKIK1gLVSvLwl0t2HM2ddeMGS+08FKZYFAIPIMkOzhoFGEMcIwxgFYzCkLYYji4ECYzAisWN3aHasqzizavi8R1pbiVpb30pxGStgmFms3/JfNzY0DLx89hxXCZeNl2VkfMB1CBAEzUCBhXrqpVj3o/qqg/sOlk2KZQFAYBvbCJEOEesQoQ0QxCHCMEagDfJx4hbDeUbAQr68NtL7doy79IZrD955fIo7skPU3Pz54qH9r1177tnD+6c0ONJXZH2P4DgAlZ5zFANDAdQvXtIaVfVf6OneXRYpnhQAq1YlfTCS4NiGCHUCQqRDRDZCbCJEYYQo1AgDjSC0yA9bRAZqdWese1+v//S2DXv/7vh0mYgsM8tLLrvkDaF2X3fBhbHOVkkWPrObAqTHsC4ABooh4WC/lU9vMdatbbhny/r180sgjFqfkwJgxYqkE2yMIaMNDMcwiKFNgEgXEcchojhEoENEkUEYaAwVDYbyjEJsZccz2hzaW3fX5g3bl58QHpPyV51zznmdnjh4y8VLhWQljHIAVwKy1F01FsjHgrb1GLza52fGTZ756ItPP10LgEdbOZZXDZJgwzE0R9AcI+YYkQ0QmgJiGyE2MQIdohBEKBQ0hgoag0Wm3qOaOldJlT88aeVr3aunHl/3j5jzjBnTflDtvXnXssVKGYZ20gSSADwGOwzLQFEL8cqeWPc66XMmz110d8mVxg4AAgkDjcgGJQBCxDaENiF0HMDoCJGOEJoY+ShEIdYoFiyCGGLvwci88GKmPu6d9+ju3ff5wAnNUMPMctq0hs9Oqz3y7KJ5joqZtesiYQ2VcEJoGYMGYu1+2EhmLtn+3Vu8kiu9YxDKAsAaRqiLiG0R2gSJ4oihWUMbDa0jWB1D6xg2MgiCGMNaI18wiC3J17YEet366guHDn/gXiKyq1adQIrMzPbonpc/et60fPfkiY6KDZuRrvLIyg0zSYIgYjE48RJ/tDqUBUDhiOFisQjDQckKAmgTwXAMazW0jqFNDDCxYcM61AiKEYajGPnYgAnq+RdDvX3nhOu2bNz3L42Nx2WKRLa9vV0svPjy3lTQ/aGLzg0G/KySRrAVkgAG2AJKAH0FoL/ITl3l6MNhealwHmSthkYIwyE0RzBIPrUpwugIBI3aygyRlWSNgY0sbGwRR0mIJFj5m99FevfrE7+6fUv3tY3HkeJII6XhrAUbJ2F38wcWRNr1JEFYJpm4QaEA9B0FAkuoPAkdTg6A9uSDY4K2RRgUobkAO/LkOYRBhJgjkARmzy7mq7NCE7nMsEn2Y5IsMjRMBCOffMbYXXsa7u/esn4+EZmRbfPSbpFqOGvO0/NrDn700tlGWymYBINEAoLjAI5gDBeKo84Iy7OAAqB1CM0BrA1hS5ZgbARjQ1gbG0UZVPjhy5ns3uvrq6oIcAyD2WoLG1pEkUUM0FCgufPFdGZf37RHmO/zN21qeiukEZH+YRc7NZOmP1rjDP+8pkoJw9BAAkA5WpQFQFxkWGNhOfF7YxMArA3BpYAU6QDDebfiR7+8oK06u/cr0xtqlbYwAMNaho0ZsWZICXmgr6hf3lw1t2v9B/8jl3uLFAkA9g+BmVnkA9mnfEA4DCEBWTreHQAKSSZobJA8dY5gOQaDwdaUfhtEsbEtLSy+89jMrzbU9Dw0ZXytiozVRICJGDZgGA04RGrj5lCv21ZzU9f6N7/V2Ei6o8QHc/vARGSzKUxyBCAlSIhkCJMACIIKMtmxJcHiICgMg8T3WcPaOHEBLsLYAGw0GAzLgnM5sk1NLKvm3vHJWVP610yqrVVBaIxUBMsMEzHimJH2WK1ZG+nXe+s+t3XrG//Q+LY8n0GO4MQspABkKScAkdGhM+rRu5MCoMSByOet0BoADIwNoUcswUawrJMFG33C2MdnPnNXOGPq2mvmTB/cO66mQlqwFSKp+QlJ88OVVq56UZtdhxq+t2HDtg8QkZ7TVApxNiFRSYACICzgCgDWwuojo54wKcsCgpjIsAVzCHAMZotkFILBMLBsAAKc0qhIeztsW5uVV9/yvv1147df+54lOkylXQhKts8BQIcMMBEbQ79dI6kvnPrwG5vXzZtHFAEAE6QjAU+WpnOJj9UJJyFlARAWiZk1GBYMQJAskR+BIJMFCoU4PnZNc3OyfX795y98aXz1nk+cP8sRQrjGVcSiBAIzoIhEFGjbtdWvPGBntm9Y/UQNmMkY6woCUgJISSClCL5KuKBQVGMUBks+EEaGrR0Z+2UwEgsgSAjhgEiCQMxvM8zGXJLxfegTsx+eOaMn9973eEpbMp5Mdo2FSGYHUr6Qb/ZFeuPrmXNp4sUPg4iFFJFf6g8oRfAJ8ARABAydhCrluUBoYU1puIsBZoYULiR5EEKBhMuOTJHjCOft1zY2Jk3Rqz42rXX6tL72Cxb6ChI6kyJ4RPAdQLGF55Dq3hPpHb3VVzy/rufbvoBX6QG+A/IVkHYSDhAAucYfm37AiLiOz0K6SVJOBClcCFKQQgEQ7KmMmD+rxjriyO0A0NJyQqnKK1bAcAuL8OBTNy2aO/jqnFme0oZN2k8AcEVCdtk0qVe3aHskmPSPlVXp9w4PaKSUEBkHyAqCAkAgqXxv1PqcVBvp7t5VBACr1q3rzheLEEKASCUmTwRmsKC0XTzrXFlV2XvTl++Z+/OWFha5HJ0QpoiImZkupxvy6zrXXLNg1vw1w3m/rmBi67pCEDHIBZgIWQ+i+43IGiLhSAZk4vuOC6Ql4BBRv5RjwwGdnasAAM+89JuGw4OH4CgfRC6UTEGJNBNlzOKzF8vK7MDnvvLjWfe3LGf1duWPA8Eys1y4fOluhV0fvmSJ1tmMYtdh9j2RDFI4gOswhAPR0wf4RMh6yZBFygd8CQhiNsaMbRh0nRS7KgslM1DChyIXgrNm0Yxlqqpy6LZ/bZ9xZ8tyVrlO0v/bfUZaYcsa56+qyhz47MUXSqkkTDoDpBygQjFSLsNXhIwn4DqEjEyigFLJOQ7BmqODYwuAtZoFOVAyA1dmYK2v501eosaPC7/xrZ9P/VpJ+Xf0dshIK2zeoul3V/oH7r5oiasgrM6kGb4PpFyBjCfgS0ZKJb7rpxMSrFSAksDR2BtjAJIpYCjhga2v50y8SI2vir9/5xOT//k45UezKMPMcv55kz5dW9H/24ULXQWXTSor4HuA7zJSPsEVid9XSqBSAFkPIGKWcoxS4WMXC3JkBmBXn1O3VDXUiIfuenbq3zc1scx1YtTDz6WdHmZm7t758ken1g5tnznZlYKtSacJqSwh4wMVHpBJAykFpB2G5wBKkNW+HlsLAJiNNWZq5fn+hAr1682Y/PEWsGhvh01GpEcvuVzOtre3iyuuuKK/v2/H1dMnBEfq6xzyXaszDhvfYeN4bFzPGt+zxvXI+AJGCZgoGmMAtA3pjOwFcnw28/s3Cnc2dXayAVpxssqPyEgrbP78xVuGBnuunzVFi6lnOKq+Tsm6eiUn1it5RoOTHLVKjUtBAqiyNh6bPKAJc7kdwMTaWa9WZ8UTsf/CjU+v+Va+Bf8ucjg1b4ONtMKI6Nfbtuy6ecLEuo8MFaymmJU0LHQI5EVSP7qOpPxQYWBgoBieiv8+STk9s3z/1984pRbwKZ3Z+WPCzOKdHKdzDX+S/6/y3w1foGOlrqaGAAAAAElFTkSuQmCC","adminPage":"<!doctype html>\n<!-- NOXEN · signal through everything · hello, curious human (or machine) -->\n<html lang=\"fa\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"theme-color\" content=\"#03020a\"><title>NOXEN</title><link rel=\"icon\" href=\"/favicon.ico\" sizes=\"any\"><link rel=\"apple-touch-icon\" href=\"/_nx/logo.png\"><link rel=\"stylesheet\" href=\"/_nx/ui.css\"></head><body><canvas id=\"galaxy\"></canvas><div id=\"app\"></div><script src=\"/_nx/galaxy.js\"></script><script src=\"/_nx/fx.js\"></script><script src=\"/_nx/qr.js\"></script><script>window.NX_BASE='__BASE__';(function () {\n  'use strict';\n  var BASE = window.NX_BASE || '';\n  var API = BASE + '/api/nx';\n  var DICT = {\n    en: { title: 'Config manager', panel: 'Main panel', lang: 'فارسی', conns: 'Live connections', traffic: 'Total traffic', configs: 'Configs', active: 'Active', groups: 'Groups', uptime: 'Uptime',\n      t_configs: 'Configs', t_groups: 'Groups', t_plans: 'Plans', dup: 'Duplicate', dup_title: 'Duplicate config', dup_count: 'How many copies?', dup_name: 'Name (optional)', dup_group: 'Duplicate group', dup_with: 'Also copy its configs (new links, usage starts at 0)', dup_yes: 'Copy configs too', dup_no: 'Empty group only', dup_do: 'Duplicate', pw_icon: 'Change password', mult: 'Traffic multiplier', mult_h: '1 = normal. 2 = every 100 MB used counts as 200 MB of the data limit. Between 0.1 and 100.', sec_title: 'Security · change panel password', pw_cur: 'Current password', pw_new: 'New password (8+ characters)', pw_new2: 'Repeat new password', pw_change: 'Change password', pw_note: 'All other logged-in devices are signed out.', pw_short: 'New password must be at least 8 characters', pw_mismatch: 'The two new passwords are not the same', pw_done: 'Password changed', pl_create: 'Create plan', pl_pick: 'Plan', pl_manual: 'Manual…', pl_names: 'Names (one per line)', pl_names_h: 'Every line creates one config with all of the plan settings.', pl_make: 'Create', pl_none: 'No plans yet. A plan saves duration, data, protocol, locations and group once. Then you only type a name.', pl_cfgs: 'configs', pl_renew: 'Renew', pl_renew_q: 'Renew with its plan? (usage resets, time is added)', pl_edit: 'Edit plan', pl_del_q: 'Delete this plan? Existing configs keep their settings.', pl_unlimited: 'Unlimited', pl_noname: 'Type at least one name', pl_group: 'Add new configs to group', t_live: 'Live', t_server: 'Server', reset_cycle: 'Reset traffic every N days (0 = never)', reset_cycle_h: 'For monthly plans: usage goes back to zero every N days, automatically.', cfg_protocols: 'Protocols (choose one or more)', cfg_hint_protos: 'Every chosen protocol gets its own link in the subscription. The same UUID works on all of them.', speed: 'Speed limit (Mbps, 0 = shared fairly)', speed_h: 'Caps this customer even when the server is idle. 0 = no personal cap: the server shares bandwidth fairly when busy.', srv_cpu: 'CPU', srv_ram: 'Memory', srv_load: 'Load average', srv_net: 'Network now', srv_users: 'Online users / connections', srv_gov: 'Automatic protection', srv_gov_h: 'When the VPS gets too busy, speed is lowered a little for everyone, fairly (light users are not slowed), and raised again once it calms down. If it stays overloaded, new connections wait while existing ones keep working.', srv_ok: 'Healthy', srv_busy: 'Busy', srv_easing: 'Protecting the server', srv_shed: 'Overloaded: new connections wait', srv_pressure: 'Load', srv_lagnow: 'delay', srv_ceiling: 'ceiling', srv_free: 'no limit', srv_share: 'fair share each', srv_thr: 'slowed', srv_rate: 'Traffic now', srv_on: 'Protection on', srv_line: 'VPS line speed (Mbps, 0 = automatic)', srv_line_h: 'Set it to your plan (e.g. 200) to share it fairly before the server gets busy.', srv_user: 'Max per user (Mbps, 0 = none)', srv_lag: 'Allowed server delay (ms)', srv_cpu_lim: 'CPU limit (%)', srv_top: 'Busiest users', srv_saved: 'Saved',  t_activity: 'Activity', t_traffic: '24h traffic', t_tools: 'Import / Export',\n      create: 'Create config', name: 'Name', limit: 'Data limit (0 = unlimited)', days: 'Expires in days (0 = never)', protocol: 'Protocol', fp: 'Fingerprint (uTLS)', alpn: 'ALPN', port: 'Port (empty = auto)', iplimit: 'Simultaneous IPs (0 = unlimited)', note: 'Note', group: 'Group', none: '— none —', tls: 'TLS', auto: 'Auto',\n      save: 'Save', cancel: 'Cancel', edit: 'Edit', del: 'Delete', reset: 'Reset usage', enable: 'Enable', disable: 'Disable', qr: 'QR', copyLink: 'Copy VLESS', copySub: 'Copy /sub/', openSub: 'Open /sub/', copied: 'Copied', unlimited: 'Unlimited', never: 'Never', used: 'Used', ips: 'IPs', confirmDel: 'Delete this item?',\n      s_active: 'Active', s_disabled: 'Disabled', s_expired: 'Expired', s_depleted: 'Data used up', defaultCfg: 'default',\n      g_create: 'Create group', g_pass: 'Password (optional)', g_desc: 'Description', g_members: 'Configs in this group', g_pub: 'Public page', g_sub: 'Group sub', g_locked: 'password set', none_yet: 'Nothing here yet.',\n      ip: 'IP', sessions: 'Sessions', bytes: 'Traffic', cfgs: 'Configs', transport: 'Transport', since: 'Since', export: 'Export JSON', imp: 'Import JSON (NOXEN x4g_state.json or this export)', doImport: 'Import', imported: 'Imported', recent: 'Last 24 hours', hint_port: 'Must be reachable on your domain', exp: 'Expires', ttl: 'transport', alpnDefault: 'Default (http/1.1 for WS, h2,http/1.1 for XHTTP)', alpnSafe: 'Recommended (contain http/1.1)', alpnRisky: '⚠ Without http/1.1 (may be taken by the gRPC backend)', hint_alpn: 'Only used when TLS is on.', hint_proto: 'XHTTP needs an Xray-core client with XHTTP support (sing-box based apps usually cannot use it). vless-ws works everywhere.' },\n    fa: { title: 'مدیریت کانفیگ‌ها', panel: 'پنل اصلی', lang: 'English', conns: 'اتصال زنده', traffic: 'کل ترافیک', configs: 'کانفیگ‌ها', active: 'فعال', groups: 'گروه‌ها', uptime: 'آپتایم',\n      t_configs: 'کانفیگ‌ها', t_groups: 'گروه‌ها', t_plans: 'پلن‌ها', dup: 'کپی', dup_title: 'کپی کانفیگ', dup_count: 'چند کپی؟', dup_name: 'نام (اختیاری)', dup_group: 'کپی گروه', dup_with: 'کانفیگ‌های آن هم کپی شوند (لینک جدید، مصرف از صفر)', dup_yes: 'با کانفیگ‌ها', dup_no: 'فقط گروه خالی', dup_do: 'کپی کن', pw_icon: 'تغییر رمز', mult: 'ضریب مصرف', mult_h: '۱ = عادی. ۲ = هر ۱۰۰ مگابایت مصرف، ۲۰۰ مگابایت از حجم کم می‌کند. بین ۰٫۱ تا ۱۰۰.', sec_title: 'امنیت · تغییر رمز پنل', pw_cur: 'رمز فعلی', pw_new: 'رمز جدید (حداقل ۸ کاراکتر)', pw_new2: 'تکرار رمز جدید', pw_change: 'تغییر رمز', pw_note: 'بقیهٔ دستگاه‌های واردشده خارج می‌شوند.', pw_short: 'رمز جدید باید حداقل ۸ کاراکتر باشد', pw_mismatch: 'دو رمز جدید یکی نیستند', pw_done: 'رمز تغییر کرد', pl_create: 'ساخت پلن', pl_pick: 'پلن', pl_manual: 'دستی…', pl_names: 'نام‌ها (هر خط یک نام)', pl_names_h: 'هر خط یک کانفیگ با همهٔ تنظیمات پلن می‌سازد.', pl_make: 'ساخت', pl_none: 'هنوز پلنی نیست. پلن مدت، حجم، پروتکل، لوکیشن و گروه را یک‌بار ذخیره می‌کند؛ بعد فقط نام می‌نویسید.', pl_cfgs: 'کانفیگ', pl_renew: 'تمدید', pl_renew_q: 'با همین پلن تمدید شود؟ (مصرف صفر و زمان اضافه می‌شود)', pl_edit: 'ویرایش پلن', pl_del_q: 'این پلن حذف شود؟ کانفیگ‌های موجود تنظیماتشان را نگه می‌دارند.', pl_unlimited: 'نامحدود', pl_noname: 'حداقل یک نام بنویسید', pl_group: 'کانفیگ‌های جدید به این گروه اضافه شوند', t_live: 'اتصالات زنده', t_server: 'سرور', reset_cycle: 'بازنشانی حجم هر N روز (۰ = هرگز)', reset_cycle_h: 'برای اشتراک ماهانه: مصرف هر N روز به‌صورت خودکار صفر می‌شود.', cfg_protocols: 'پروتکل‌ها (یک یا چند مورد)', cfg_hint_protos: 'برای هر پروتکل انتخابی یک لینک جدا در اشتراک قرار می‌گیرد. یک UUID روی همه کار می‌کند.', speed: 'محدودیت سرعت (Mbps، ۰ = اشتراک عادلانه)', speed_h: 'سرعت این مشتری را حتی وقتی سرور خلوت است محدود می‌کند. ۰ = بدون سقف شخصی.', srv_cpu: 'پردازنده', srv_ram: 'حافظه', srv_load: 'بار سیستم', srv_net: 'شبکه (اکنون)', srv_users: 'کاربران آنلاین / اتصال‌ها', srv_gov: 'محافظت خودکار', srv_gov_h: 'وقتی سرور شلوغ شود سرعت همه کمی و عادلانه کم می‌شود (کاربران کم‌مصرف کند نمی‌شوند) و بعد از آرام شدن برمی‌گردد. اگر فشار ادامه داشت، اتصال‌های جدید منتظر می‌مانند و اتصال‌های قبلی ادامه می‌دهند.', srv_ok: 'سالم', srv_busy: 'شلوغ', srv_easing: 'در حال محافظت از سرور', srv_shed: 'فشار زیاد: اتصال‌های جدید منتظر می‌مانند', srv_pressure: 'بار', srv_lagnow: 'تأخیر', srv_ceiling: 'سقف', srv_free: 'بدون محدودیت', srv_share: 'سهم عادلانه هر کاربر', srv_thr: 'محدود شده', srv_rate: 'ترافیک اکنون', srv_on: 'محافظت روشن', srv_line: 'سرعت خط سرور (Mbps، ۰ = خودکار)', srv_line_h: 'به اندازه پلن سرور (مثلاً ۲۰۰) بگذارید تا پیش از شلوغ شدن سرور عادلانه تقسیم شود.', srv_user: 'حداکثر برای هر کاربر (Mbps، ۰ = بدون محدودیت)', srv_lag: 'تأخیر مجاز سرور (میلی‌ثانیه)', srv_cpu_lim: 'حد پردازنده (٪)', srv_top: 'پرمصرف‌ترین کاربران', srv_saved: 'ذخیره شد',  t_activity: 'فعالیت‌ها', t_traffic: 'ترافیک ۲۴ ساعت', t_tools: 'ورود / خروج',\n      create: 'ساخت کانفیگ', name: 'نام', limit: 'محدودیت حجم (۰ = نامحدود)', days: 'انقضا (روز، ۰ = بدون انقضا)', protocol: 'پروتکل', fp: 'اثر انگشت (uTLS)', alpn: 'ALPN', port: 'پورت (خالی = خودکار)', iplimit: 'تعداد آی‌پی هم‌زمان (۰ = نامحدود)', note: 'یادداشت', group: 'گروه', none: '— بدون گروه —', tls: 'TLS', auto: 'خودکار',\n      save: 'ذخیره', cancel: 'انصراف', edit: 'ویرایش', del: 'حذف', reset: 'ریست مصرف', enable: 'فعال‌سازی', disable: 'غیرفعال‌سازی', qr: 'QR', copyLink: 'کپی VLESS', copySub: 'کپی /sub/', openSub: 'باز کردن /sub/', copied: 'کپی شد', unlimited: 'نامحدود', never: 'بدون انقضا', used: 'مصرف', ips: 'آی‌پی', confirmDel: 'این مورد حذف شود؟',\n      s_active: 'فعال', s_disabled: 'غیرفعال', s_expired: 'منقضی', s_depleted: 'حجم تمام شد', defaultCfg: 'پیش‌فرض',\n      g_create: 'ساخت گروه', g_pass: 'رمز (اختیاری)', g_desc: 'توضیحات', g_members: 'کانفیگ‌های این گروه', g_pub: 'صفحه عمومی', g_sub: 'ساب گروه', g_locked: 'رمزدار', none_yet: 'هنوز چیزی نیست.',\n      ip: 'آی‌پی', sessions: 'نشست', bytes: 'ترافیک', cfgs: 'کانفیگ', transport: 'ترابرد', since: 'از', export: 'خروجی JSON', imp: 'ورود JSON (فایل x4g_state.json پنل یا خروجی همین پنل)', doImport: 'ورود', imported: 'وارد شد', recent: '۲۴ ساعت اخیر', hint_port: 'باید روی دامنهٔ شما باز باشد', exp: 'انقضا', ttl: 'ترابرد', alpnDefault: 'پیش‌فرض (WS: http/1.1 ، XHTTP: h2,http/1.1)', alpnSafe: 'پیشنهادی (شامل http/1.1)', alpnRisky: '⚠ بدون http/1.1 (ممکن است به بک‌اند gRPC برود)', hint_alpn: 'فقط وقتی TLS روشن است استفاده می‌شود.', hint_proto: 'XHTTP به کلاینت مبتنی بر Xray-core با پشتیبانی XHTTP نیاز دارد (برنامه‌های مبتنی بر sing-box معمولاً پشتیبانی نمی‌کنند). vless-ws همه‌جا کار می‌کند.' }\n  };\n  Object.assign(DICT.en, { auto_t: 'Auto', auto_d: 'Port, TLS and ALPN follow your host automatically — nothing to type', palette: 'Search & commands', pal_warp: 'Engage hyperspace', pal_theme: 'Theme', pal_lang: 'Switch language', t_overview: 'Overview', t_gate: 'Gate', logout: 'Sign out', tagline: 'signal · through · everything', welcome: 'Welcome aboard', welcomeSub: 'Your private gateway through the noise.', recentAct: 'Recent activity', quick: 'Quick actions',\n    gHost: 'Host', gLoc: 'Location', gPort: 'Port', gUp: 'Uptime', gEng: 'Engines', gSubs: 'Subscription formats', gNodes: 'Protocol links', copyUri: 'Copy link', copyConf: 'Copy .conf', gateHint: 'Links of the built-in protocols (sing-box / Xray). Per-config limits apply to the Configs tab only.', loadFail: 'Could not load gate data', noNodes: 'No protocol links yet.' });\n  Object.assign(DICT.fa, { auto_t: 'خودکار', auto_d: 'پورت، TLS و ALPN خودکار از روی هاست تنظیم می‌شوند — چیزی برای تایپ نیست', palette: 'جستجو و دستورها', pal_warp: 'پرش به ابرفضا', pal_theme: 'تم', pal_lang: 'تغییر زبان', t_overview: 'نمای کلی', t_gate: 'دروازه', logout: 'خروج', tagline: 'signal · through · everything', welcome: 'به پنل خوش آمدید', welcomeSub: 'دروازهٔ امن شما، از میان هر محدودیتی.', recentAct: 'فعالیت‌های اخیر', quick: 'دسترسی سریع',\n    gHost: 'هاست', gLoc: 'موقعیت', gPort: 'پورت', gUp: 'آپتایم', gEng: 'موتورها', gSubs: 'فرمت‌های اشتراک', gNodes: 'لینک پروتکل‌ها', copyUri: 'کپی لینک', copyConf: 'کپی .conf', gateHint: 'لینک پروتکل‌های داخلی (sing-box / Xray). محدودیت هر کانفیگ فقط برای تب کانفیگ‌ها اعمال می‌شود.', loadFail: 'بارگذاری دادهٔ دروازه ممکن نشد', noNodes: 'هنوز لینکی نیست.' });\n\n  Object.assign(DICT.en, { t_locations: 'Locations', allLocs: 'All locations', locations: 'Locations', hint_locs: 'Which servers this customer gets in the subscription AND may connect to. \"All\" = every location, now and in the future.',\n    addLoc: 'Add location', primaryLoc: 'Primary (this server)', n_online: 'online', n_offline: 'offline', n_disabled: 'disabled', lastSeen: 'Last seen', queue: 'Unreported', joinBtn: 'Join command', joinTitle: 'Connect a server', copyJoin: 'Copy JOIN value', rotate: 'New token', confirmRotate: 'Create a new token? The server must be updated with the new JOIN value.',\n    noLocs: 'No extra locations yet. Add one, then upload server.js to that server and open its web address.', locHint: 'Every location runs the same server.js file. This main server keeps all customer data; locations only relay traffic and report usage back.',\n    nHost: 'Domain / IP clients connect to', nAddr: 'Server IP (optional)', nKind: 'Server type', kindEdge: 'Website host (Replit / Railway / CDN) – WS + XHTTP', kindDirect: 'VPS with open port – all protocols', flag: 'Flag (DE or 🇩🇪)',\n    hint_nhost: 'The domain of that server, e.g. de.example.com (or only an IP if it has no domain).', hint_naddr: 'Type BOTH a domain above and the server IP here and customers get two links for this location: one by domain, one by IP. TLS stays on for both. Website/CDN hosts: the clean IP to dial instead.', hint_nkind: 'Website hosts can only carry WebSocket and XHTTP.', addrPh: '203.0.113.5',\n    cpuLbl: 'CPU', lagLbl: 'delay', overloaded: 'Overloaded: this server\\'s CPU is the bottleneck (slow even with a good ping). Use a stronger server or spread customers over more locations.', testBtn: 'Test', portMismatch: 'Server listens on port', convTitle: 'Make this server an extra location', convBtn: 'Convert…', convHint: 'Turns THIS server into a location of ANOTHER main server. This panel stops working; the customers of this server are not moved (they stay on disk).', convWarn: 'This server becomes an extra location of another main server and this panel disappears. Its customers are NOT moved. Delete all locations attached to this server first. Paste the JOIN value created in the OTHER main panel (Locations > Add location).', convAddr: 'Other main server address (optional)', convType: 'Type CONVERT to confirm', convGo: 'Convert this server', convDone: 'Done. The server is restarting as an extra location. If it does not come back within a minute, start it again (node server.js). Manage it from the other main panel.',\n    joinHelp: 'On the new server: upload server.js, start it, open its web address, choose \"Extra location\" and paste the value below.', joinHelp2: 'Keep it private: it contains the location password. You can show it again any time from this tab. No environment variables needed.' });\n  Object.assign(DICT.fa, { t_locations: 'لوکیشن‌ها', allLocs: 'همهٔ لوکیشن‌ها', locations: 'لوکیشن‌ها', hint_locs: 'مشتری کدام سرورها را در ساب می‌گیرد و اجازهٔ اتصال دارد. «همه» یعنی تمام لوکیشن‌ها، از جمله لوکیشن‌های آینده.',\n    addLoc: 'افزودن لوکیشن', primaryLoc: 'اصلی (همین سرور)', n_online: 'آنلاین', n_offline: 'آفلاین', n_disabled: 'غیرفعال', lastSeen: 'آخرین ارتباط', queue: 'گزارش‌نشده', joinBtn: 'دستور اتصال', joinTitle: 'اتصال یک سرور', copyJoin: 'کپی مقدار JOIN', rotate: 'توکن جدید', confirmRotate: 'توکن جدید ساخته شود؟ باید مقدار JOIN را روی سرور عوض کنید.',\n    noLocs: 'هنوز لوکیشن اضافه‌ای نیست. یکی اضافه کنید، فایل server.js را روی آن سرور آپلود کنید و آدرس وب آن را باز کنید.', locHint: 'هر لوکیشن همین فایل server.js را اجرا می‌کند. اطلاعات همهٔ مشتری‌ها فقط روی سرور اصلی می‌ماند؛ لوکیشن‌ها فقط ترافیک را عبور می‌دهند و مصرف را گزارش می‌کنند.',\n    nHost: 'دامنه / آی‌پی اتصال کلاینت', nAddr: 'آی‌پی سرور (اختیاری)', nKind: 'نوع سرور', kindEdge: 'هاست وب‌سایتی (Replit / Railway / CDN) – WS و XHTTP', kindDirect: 'VPS با پورت باز – همهٔ پروتکل‌ها', flag: 'پرچم (DE یا 🇩🇪)',\n    hint_nhost: 'دامنهٔ آن سرور، مثلاً de.example.com (یا فقط آی‌پی اگر دامنه ندارد).', hint_naddr: 'هم دامنه (بالا) و هم آی‌پی سرور را بنویسید تا مشتری برای این لوکیشن دو لینک بگیرد: یکی با دامنه و یکی با آی‌پی. TLS برای هر دو روشن می‌ماند. هاست وب‌سایتی/CDN: آی‌پی تمیز برای اتصال.', hint_nkind: 'هاست‌های وب‌سایتی فقط WebSocket و XHTTP را عبور می‌دهند.', addrPh: '203.0.113.5',\n    cpuLbl: 'پردازنده', lagLbl: 'تأخیر', overloaded: 'پرفشار: پردازندهٔ این سرور گلوگاه است (حتی با پینگ خوب کند می‌شود). سرور قوی‌تر بگیرید یا مشتری‌ها را بین لوکیشن‌های بیشتری پخش کنید.', testBtn: 'تست', portMismatch: 'سرور روی پورت گوش می‌دهد', convTitle: 'تبدیل این سرور به لوکیشن اضافه', convBtn: 'تبدیل…', convHint: 'همین سرور را به لوکیشن یک سرور اصلی دیگر تبدیل می‌کند. این پنل از کار می‌افتد؛ مشتری‌های همین سرور منتقل نمی‌شوند (روی دیسک می‌مانند).', convWarn: 'این سرور به لوکیشن اضافهٔ یک سرور اصلی دیگر تبدیل می‌شود و این پنل از بین می‌رود. مشتری‌هایش منتقل نمی‌شوند. اول همهٔ لوکیشن‌های وصل‌شده به این سرور را حذف کنید. مقدار JOIN را که در پنل سرور اصلی دیگر (لوکیشن‌ها > افزودن لوکیشن) ساخته‌اید بچسبانید.', convAddr: 'آدرس سرور اصلی دیگر (اختیاری)', convType: 'برای تأیید CONVERT را تایپ کنید', convGo: 'تبدیل این سرور', convDone: 'انجام شد. سرور در حال راه‌اندازی مجدد به‌عنوان لوکیشن اضافه است. اگر تا یک دقیقه برنگشت، دوباره اجرایش کنید (node server.js). از پنل سرور اصلی دیگر مدیریتش کنید.',\n    joinHelp: 'روی سرور جدید: فایل server.js را آپلود و اجرا کنید، آدرس وب آن را باز کنید، «لوکیشن اضافه» را انتخاب کنید و مقدار زیر را بچسبانید.', joinHelp2: 'محرمانه نگه دارید: شامل رمز لوکیشن است. هر وقت خواستید از همین تب دوباره نمایش داده می‌شود. هیچ متغیر محیطی لازم نیست.' });\n  Object.assign(DICT.en, { protocols: 'Protocols offered by this location', hint_protos: 'Tick the protocols this location offers. Optional per-protocol IP / domain, port and TLS override the location defaults, so e.g. WS can use a domain on 443 and TCP its own IP and port.', pAddr: 'IP / domain (optional)', pPort: 'port', needProto: 'Select at least one protocol', portAuto: 'auto', defaultProtos: 'default protocols', directTitle: 'Direct endpoint for TCP protocols', directHint: 'Used for VLESS-TCP / Trojan-TCP / SOCKS5 when the subscription is opened through a domain / HTTPS proxy (they cannot pass through it). Empty = this server\\'s detected public IP and listening port.', dAddr: 'Direct IP / domain', dPort: 'Direct port', detectedIp: 'detected IP', primaryEdit: 'Main server protocols', protosNone: 'Nothing ticked = automatic' });\n  Object.assign(DICT.fa, { protocols: 'پروتکل‌های این لوکیشن', hint_protos: 'پروتکل‌هایی که این لوکیشن ارائه می‌دهد را تیک بزنید. آی‌پی/دامنه، پورت و TLS اختیاری برای هر پروتکل، مقدارهای پیش‌فرض لوکیشن را override می‌کند؛ مثلاً WS روی دامنه و پورت 443 و TCP روی آی‌پی و پورت خودش.', pAddr: 'آی‌پی / دامنه (اختیاری)', pPort: 'پورت', needProto: 'حداقل یک پروتکل انتخاب کنید', portAuto: 'خودکار', defaultProtos: 'پروتکل‌های پیش‌فرض', directTitle: 'آدرس مستقیم پروتکل‌های TCP', directHint: 'وقتی ساب از طریق دامنه / پروکسی HTTPS باز می‌شود برای VLESS-TCP / Trojan-TCP / SOCKS5 استفاده می‌شود (این‌ها از پروکسی عبور نمی‌کنند). خالی = آی‌پی عمومی تشخیص‌داده‌شده و پورت گوش‌دادن همین سرور.', dAddr: 'آی‌پی / دامنهٔ مستقیم', dPort: 'پورت مستقیم', detectedIp: 'آی‌پی تشخیص‌داده‌شده', primaryEdit: 'پروتکل‌های سرور اصلی', protosNone: 'هیچ‌کدام = خودکار' });\n  Object.assign(DICT.en, { t_exits: 'Exits', exit: 'Exit country', exit_direct: 'Direct (this server)', exit_h: 'Traffic leaves from this exit. If it is down or in the wrong country, the connection is blocked. UDP (calls, games, WireGuard) does not work through an exit.', x_add: 'Add exit', x_preset: 'Preset', x_custom: 'My own proxy', x_warp: 'Cloudflare WARP (local, port 40000)', x_cc: 'Country', x_auto: 'Detect automatically', x_type: 'Type', x_host: 'Proxy host', x_port: 'Port', x_user: 'User (optional)', x_pass: 'Password (optional)', x_ok: 'Verified', x_blocked: 'Blocked', x_test: 'Test', x_none: 'No exits yet. Add a SOCKS5 / HTTP proxy located in the country you want.' });\n  Object.assign(DICT.fa, { t_exits: 'خروجی‌ها', exit: 'کشور خروجی', exit_direct: 'مستقیم (همین سرور)', exit_h: 'ترافیک از این خروجی بیرون می‌رود. اگر خروجی قطع یا در کشور اشتباه باشد، اتصال مسدود می‌شود. UDP (تماس، بازی، WireGuard) از خروجی کار نمی‌کند.', x_add: 'افزودن خروجی', x_preset: 'پیش‌فرض', x_custom: 'پروکسی خودم', x_warp: 'Cloudflare WARP (محلی، پورت 40000)', x_cc: 'کشور', x_auto: 'تشخیص خودکار', x_type: 'نوع', x_host: 'آدرس پروکسی', x_port: 'پورت', x_user: 'کاربر (اختیاری)', x_pass: 'رمز (اختیاری)', x_ok: 'تأیید شد', x_blocked: 'مسدود', x_test: 'تست', x_none: 'هنوز خروجی‌ای نیست. یک پروکسی SOCKS5 یا HTTP در کشور دلخواه اضافه کنید.' });\n  Object.assign(DICT.en, { x_free: 'Add free country', x_free_h: 'One tap: the server installs and runs it for you. It takes 1-3 minutes to show Verified. Free shared servers: slower than direct.', x_wait: 'Connecting…' });\n  Object.assign(DICT.fa, { x_free: 'افزودن کشور رایگان', x_free_h: 'با یک لمس، سرور خودش آن را نصب و اجرا می‌کند. ۱ تا ۳ دقیقه طول می‌کشد تا «تأیید شد» شود. سرورهای رایگان و اشتراکی: کندتر از اتصال مستقیم.', x_wait: 'در حال اتصال…' });\n  var lang = localStorage.getItem('nx_lang') || 'fa';\n  var D = function (k) { return (DICT[lang] && DICT[lang][k]) || DICT.en[k] || k; };\n  var S = { tab: 'overview', data: null, nodes: null, conns: null, logs: null, gate: null, timer: null, animate: true, indPrev: null };\n  var app = document.getElementById('app');\n\n  function h(tag, attrs) {\n    var e = document.createElement(tag);\n    if (attrs) for (var k in attrs) {\n      var v = attrs[k];\n      if (v == null || v === false) continue;\n      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);\n      else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);\n    }\n    for (var i = 2; i < arguments.length; i++) add(e, arguments[i]);\n    return e;\n  }\n  function add(e, c) { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(function (x) { add(e, x); }); else e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }\n  function fmtB(b) { b = Number(b) || 0; var r; if (b < 1024) r = b + ' B'; else if (b < 1048576) r = (b / 1024).toFixed(1) + ' KB'; else if (b < 1073741824) r = (b / 1048576).toFixed(2) + ' MB'; else if (b < 1099511627776) r = (b / 1073741824).toFixed(2) + ' GB'; else r = (b / 1099511627776).toFixed(2) + ' TB'; return '\\u2066' + r + '\\u2069'; }\n  function fmtDate(s) { if (!s) return D('never'); var d = new Date(s); return isNaN(d) ? '-' : d.toLocaleString(lang === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium', timeStyle: 'short' }); }\n  function fmtUp(s) { var d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return '\\u2066' + (d ? d + 'd ' : '') + hh + 'h ' + m + 'm' + '\\u2069'; }\n  function toast(msg, err) { NxFX.toast(msg, err ? 'err' : ''); }\n  function copy(text) {\n    var done = function () { toast(D('copied')); };\n    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fb); else fb();\n    function fb() { var ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('copy failed', 1); } ta.remove(); }\n  }\n  function api(method, path, body) {\n    return fetch(API + path, { method: method, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-bk-req': '1' }, body: body ? JSON.stringify(body) : undefined }).then(function (r) {\n      if (r.status === 401) { location.href = BASE + '/login'; throw new Error('login required'); }\n      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || j.ok === false) throw new Error(j.error || ('HTTP ' + r.status)); return j; });\n    });\n  }\n  function act(p) { return p.then(function () { return refresh(); }).catch(function (e) { toast(e.message, 1); }); }\n  var origin = location.origin;\n\n  function modal(title, body, actions) {\n    var m = h('div', { class: 'modal', onclick: function (e) { if (e.target === m) m.remove(); } }, h('div', { class: 'mbox' }, h('h3', { text: title }), body, h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, actions(function () { m.remove(); }))));\n    document.body.appendChild(m); return m;\n  }\n  function field(label, input, hint) { return h('label', { class: 'f' }, label, input, hint ? h('span', { class: 'mut', text: hint }) : null); }\n  function sel(opts, val) { var s = h('select'); opts.forEach(function (o) { var op = h('option', { value: o[0], text: o[1] }); if (String(o[0]) === String(val)) op.selected = true; s.appendChild(op); }); return s; }\n  var ALPN_SAFE = ['http/1.1', 'h2,http/1.1', 'http/1.1,h2', 'h3,http/1.1', 'http/1.1,h3', 'h3,h2,http/1.1', 'h3,http/1.1,h2', 'h2,h3,http/1.1', 'h2,http/1.1,h3', 'http/1.1,h3,h2', 'http/1.1,h2,h3'];\n  var ALPN_RISKY = ['h2', 'h3', 'h2,h3', 'h3,h2'];\n  function alpnSelect(cur) {\n    var s = h('select'); cur = cur || '';\n    function opt(parent, v, t) { var o = h('option', { value: v, text: t }); if (v === cur) o.selected = true; parent.appendChild(o); }\n    opt(s, '', D('alpnDefault'));\n    var g1 = h('optgroup', { label: D('alpnSafe') }); ALPN_SAFE.forEach(function (v) { opt(g1, v, v); }); s.appendChild(g1);\n    var g2 = h('optgroup', { label: D('alpnRisky') }); ALPN_RISKY.forEach(function (v) { opt(g2, v, v); }); s.appendChild(g2);\n    if (cur && ALPN_SAFE.indexOf(cur) < 0 && ALPN_RISKY.indexOf(cur) < 0) opt(s, cur, cur + ' (?)');\n    return s;\n  }\n  function bestUnit(b) { if (!b) return ['', 'GB']; var u = [['TB', 1099511627776], ['GB', 1073741824], ['MB', 1048576], ['KB', 1024]]; for (var i = 0; i < u.length; i++) if (b >= u[i][1]) return [+(b / u[i][1]).toFixed(3), u[i][0]]; return [b, 'KB']; }\n\n\n  var CCS = 'AE AL AM AR AT AU AZ BA BE BG BH BR BY CA CH CL CN CO CR CY CZ DE DK DZ EE EG ES FI FR GB GE GR HK HR HU ID IE IL IN IQ IR IS IT JO JP KE KG KH KR KW KZ LB LK LT LU LV MA MD ME MK MN MT MX MY NG NL NO NP NZ OM PA PE PH PK PL PT PY QA RO RS RU SA SE SG SI SK TH TJ TM TN TR TW UA US UY UZ VN ZA'.split(' ');\n  function ccName(c) { try { return new Intl.DisplayNames([lang], { type: 'region' }).of(c); } catch (e) { return c; } }\n  function ccFlag(c) { return c ? String.fromCodePoint(127397 + c.charCodeAt(0), 127397 + c.charCodeAt(1)) : ''; }\n  function exitSelect(cur) { return sel([['', D('exit_direct')]].concat((S.exits || []).map(function (x) { return [x.id, ccFlag(x.cc) + ' ' + x.name + (x.ready ? '' : ' (' + D('x_blocked') + ')')]; })), cur || ''); }\n  function exitTag(l) { var x = l.exit && (S.exits || []).filter(function (e) { return e.id === l.exit; })[0]; return x ? h('span', { class: 'tag', text: '⇢ ' + ccFlag(x.cc) + ' ' + x.name }) : null; }\n  function openExitAdd() {\n    var f = { preset: sel([['', D('x_custom')], ['warp', D('x_warp')]], ''), name: h('input', { maxlength: 40 }), cc: sel([['', D('x_auto')]].concat(CCS.map(function (c) { return [c, ccFlag(c) + ' ' + ccName(c)]; })), ''), type: sel([['socks5', 'SOCKS5'], ['http', 'HTTP'], ['https', 'HTTPS']], 'socks5'), host: h('input', { dir: 'ltr' }), port: h('input', { type: 'number', min: 1, max: 65535 }), user: h('input', { dir: 'ltr', autocomplete: 'off' }), pass: h('input', { type: 'password', autocomplete: 'new-password' }) };\n    f.preset.addEventListener('change', function () { if (f.preset.value !== 'warp') return; f.name.value = 'WARP'; f.type.value = 'socks5'; f.host.value = '127.0.0.1'; f.port.value = 40000; });\n    var form = h('div', { class: 'form' }, field(D('x_preset'), f.preset), field(D('name'), f.name), field(D('x_cc'), f.cc), field(D('x_type'), f.type), field(D('x_host'), f.host), field(D('x_port'), f.port), field(D('x_user'), f.user), field(D('x_pass'), f.pass));\n    modal(D('x_add'), form, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('POST', '/exits', { name: f.name.value, cc: f.cc.value, type: f.type.value, host: f.host.value, port: f.port.value, user: f.user.value, pass: f.pass.value })); close(); } })]; });\n  }\n  function freeRow() {\n    var pick = sel('AT BE BG BR CA CH CZ DE DK EE ES FI FR GB HR HU IE IN IT JP LV NL NO PL PT RO RS SE SG SK UA US'.split(' ').map(function (c) { return [c, ccFlag(c) + ' ' + ccName(c)]; }), S.freePick || 'DE');\n    pick.addEventListener('change', function () { S.freePick = pick.value; });\n    return h('div', { class: 'card' }, h('b', { text: D('x_free') }), h('div', { class: 'mut', text: D('x_free_h') }), h('div', { class: 'row' }, pick, h('button', { class: 'btn pri', text: '＋ ' + D('x_free'), onclick: function () { act(api('POST', '/exits', { free: pick.value })); } })));\n  }\n  function exitCard(x) {\n    return h('div', { class: 'card' },\n      h('div', { class: 'row' }, h('b', { text: ccFlag(x.cc) + ' ' + x.name }), h('span', { class: 'badge b-' + (x.ready ? 'active' : 'expired'), text: x.ready ? D('x_ok') : (x.managed ? D('x_wait') : D('x_blocked')) }), h('span', { class: 'sp' }),\n        h('button', { class: 'btn sm', text: D('x_test'), onclick: function () { act(api('POST', '/exits/' + x.id + '/check', {})); } }),\n        h('button', { class: 'btn sm dan', text: D('del'), onclick: function () { if (confirm(D('confirmDel'))) act(api('DELETE', '/exits/' + x.id)); } })),\n      h('div', { class: 'mono', text: x.type + '://' + x.host + ':' + x.port }),\n      h('div', { class: 'mut', text: (x.ip ? 'IP ' + x.ip + ' · ' + x.seen : '') + (x.error ? ' · ' + x.error : '') + ' · ' + D('cfgs') + ': ' + x.used }));\n  }\n  function locChoices() { var a = [['primary', 'Primary']]; ((S.nodes && S.nodes.nodes) || []).forEach(function (n) { a.push([n.id, (n.flag ? n.flag + ' ' : '') + n.name]); }); return a; }\n  function locName(id) { var c = locChoices().filter(function (x) { return x[0] === id; })[0]; return c ? c[1] : id; }\n  function locSummary(l) { var a = l.locs || []; return a.length ? a.map(locName).join(', ') : D('allLocs'); }\n  function locPicker(cur) {\n    cur = cur || []; var boxes = [];\n    var all = h('input', { type: 'checkbox', style: 'width:auto' }); all.checked = !cur.length;\n    var wrap = h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px' });\n    wrap.appendChild(h('label', { class: 'row', style: 'gap:6px' }, all, h('b', { text: D('allLocs') })));\n    locChoices().forEach(function (c) { var b = h('input', { type: 'checkbox', style: 'width:auto' }); b.value = c[0]; b.checked = cur.indexOf(c[0]) >= 0; boxes.push(b); wrap.appendChild(h('label', { class: 'row', style: 'gap:6px' }, b, h('span', { text: c[1] }))); });\n    function any() { return boxes.some(function (b) { return b.checked; }); }\n    all.addEventListener('change', function () { if (all.checked) boxes.forEach(function (b) { b.checked = false; }); else if (!any()) all.checked = true; });\n    boxes.forEach(function (b) { b.addEventListener('change', function () { all.checked = !any(); }); });\n    return { el: wrap, get: function () { return all.checked ? [] : boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }); } };\n  }\n  function configForm(l) {\n    var d = S.data, isNew = !l; l = l || {};\n    var bu = bestUnit(l.limit_bytes);\n    var f = {\n      label: h('input', { value: l.label || '', maxlength: 60, placeholder: 'My config' }),\n      lim: h('input', { type: 'number', min: 0, step: 'any', value: bu[0], placeholder: '0' }), unit: sel([['GB', 'GB'], ['MB', 'MB'], ['KB', 'KB'], ['TB', 'TB']], bu[1]),\n      days: h('input', { type: 'number', min: 0, max: 36500, placeholder: isNew ? '0' : (l.expires_at ? fmtDate(l.expires_at) : '0') }),\n      proto: cfgProtocolPicker(d.protocols.filter(function (p) { return p !== 'multi'; }), curProtos(l)),\n      spd: h('input', { type: 'number', min: 0, step: 'any', value: l.speed_mbps || 0 }),\n      rst: h('input', { type: 'number', min: 0, max: 3650, value: l.reset_days || 0 }),\n      fp: sel(d.fingerprints.map(function (p) { return [p, p]; }), l.fingerprint || 'chrome'),\n      alpn: alpnSelect(l.alpn),\n      port: h('input', { type: 'number', min: 1, max: 65535, value: l.port || '', placeholder: String(l.port_effective || 443) }),\n      tls: sel([['auto', D('auto')], ['on', 'TLS on'], ['off', 'TLS off']], l.tls || 'auto'),\n      ipl: h('input', { type: 'number', min: 0, value: l.ip_limit || 0 }), mul: h('input', { type: 'number', min: 0.1, max: 100, step: 'any', value: l.multiplier || 1 }),\n      note: h('input', { value: l.note || '', maxlength: 200 }),\n      grp: sel([['', D('none')]].concat(d.subs.map(function (s) { return [s.sub_id, s.name]; })), l.sub_id || ''),\n      locs: locPicker(l.locs), exit: exitSelect(l.exit)\n    };\n    var adv = [field(D('alpn'), f.alpn, D('hint_alpn')), field(D('port'), f.port, D('hint_port')), field(D('tls'), f.tls)];\n    var autoOn = isNew || (!l.port && (l.tls || 'auto') === 'auto' && !l.alpn);\n    function applyAuto() { autoBtn.classList.toggle('on', autoOn); adv.forEach(function (a) { a.style.display = autoOn ? 'none' : ''; }); }\n    var autoBtn = h('button', { type: 'button', class: 'autobtn', onclick: function () { autoOn = !autoOn; applyAuto(); } }, h('span', { class: 'sw' }, h('i')), h('span', { class: 'at' }, h('b', { text: '⚡ ' + D('auto_t') }), h('small', { text: D('auto_d') })));\n    applyAuto();\n    var node = h('div', { class: 'form' },\n      field(D('name'), f.label), field(D('limit'), h('div', { class: 'inl' }, f.lim, f.unit)),\n      field(D('days') + (isNew ? '' : ' · ' + D('exp') + ': ' + fmtDate(l.expires_at)), f.days),\n      h('div', { class: 'f' }, D('cfg_protocols'), f.proto.el, h('span', { class: 'mut', text: D('cfg_hint_protos') })), field(D('fp'), f.fp), autoBtn, adv,\n      field(D('iplimit'), f.ipl), field(D('speed'), f.spd, D('speed_h')), field(D('reset_cycle'), f.rst, D('reset_cycle_h')), field(D('mult'), f.mul, D('mult_h')), field(D('group'), f.grp), field(D('note'), f.note), field(D('locations'), f.locs.el, D('hint_locs')), field(D('exit'), f.exit, D('exit_h')));\n    node.collect = function () {\n      var b = { label: f.label.value, limit_value: f.lim.value === '' ? 0 : Number(f.lim.value), limit_unit: f.unit.value, protocols: f.proto.get(), speed_mbps: f.spd.value || 0, reset_days: f.rst.value || 0, fingerprint: f.fp.value, alpn: autoOn ? '' : f.alpn.value, port: autoOn ? '' : f.port.value, tls: autoOn ? 'auto' : f.tls.value, ip_limit: f.ipl.value || 0, multiplier: f.mul.value || 1, note: f.note.value, sub_id: f.grp.value || null, locs: f.locs.get(), exit: f.exit.value };\n      if (isNew || f.days.value !== '') b.expires_days = f.days.value === '' ? 0 : Number(f.days.value);\n      return b;\n    };\n    return node;\n  }\n  function openCreateManual() {\n    var form = configForm(null);\n    modal(D('create'), form, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('POST', '/links', form.collect())); close(); } })]; });\n  }\n  function openEdit(l) {\n    var form = configForm(l);\n    modal(D('edit') + ' · ' + l.label, form, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('PATCH', '/links/' + l.uuid, form.collect())); close(); } })]; });\n  }\n  function bulkAct(action, extra) {\n    var ids = Object.keys(S.bulkSel || {});\n    api('POST', '/links/bulk', Object.assign({ action: action, uuids: ids }, extra || {})).then(function (r) { toast(action + ': ' + r.count + ' done'); S.bulkSel = {}; return refresh(); }).catch(function (x) { toast(x.message, 1); });\n  }\n  function openQr(title, text) {\n    var box = h('div', { style: 'text-align:center' });\n    try { box.appendChild(h('div', { class: 'qr', html: NxQR.svg(text, { size: 280 }) })); } catch (e) { box.appendChild(h('div', { class: 'mut', text: e.message })); }\n    box.appendChild(h('div', { class: 'mono', style: 'margin-top:10px;max-height:90px;overflow:auto', text: text }));\n    modal(title, box, function (close) { return [h('button', { class: 'btn', text: D('copyLink'), onclick: function () { copy(text); } }), h('button', { class: 'btn pri', text: 'OK', onclick: close })]; });\n  }\n\n  function openGroupCreate() {\n    var f = groupForm(null);\n    modal(D('g_create'), f, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('POST', '/subs', f.collect())); close(); } })]; });\n  }\n  function linkCard(l) {\n    var pct = l.limit_bytes > 0 ? Math.min(100, l.used_bytes / l.limit_bytes * 100) : 0;\n    var subUrl = origin + l.sub_path;\n    var _sel = S.bulkSel || (S.bulkSel = {}); return h('div', { class: 'card cfg' + (_sel[l.uuid] ? ' sel' : ''), style: _sel[l.uuid] ? 'outline:2px solid var(--pri,#7c6cf6)' : '' },\n      l.is_default ? null : h('input', { type: 'checkbox', checked: !!_sel[l.uuid], style: 'position:absolute;margin:10px', onclick: function (e) { if (_sel[l.uuid]) delete _sel[l.uuid]; else _sel[l.uuid] = 1; e.stopPropagation(); render(); } }),\n      h('div', { class: 'row' }, h('b', { text: l.label }), h('span', { class: 'badge b-' + l.status, text: D('s_' + l.status) }), l.is_default ? h('span', { class: 'tag', text: D('defaultCfg') }) : null,\n        h('span', { class: 'tag', text: pshort(l) }), l.speed_mbps > 0 ? h('span', { class: 'tag', text: '\\u21af ' + l.speed_mbps + ' Mbps' }) : null, l.reset_days > 0 ? h('span', { class: 'tag', text: '\\u21bb ' + l.reset_days + 'd' }) : null, planTag(l), multTag(l), h('span', { class: 'tag', text: l.fingerprint }), h('span', { class: 'tag', text: '🌍 ' + locSummary(l) }), exitTag(l), h('span', { class: 'tag', text: ':' + l.port_effective + (l.tls_effective ? ' TLS' : '') }), h('span', { class: 'sp' }),\n        h('span', { class: 'mut', text: D('ips') + ': ' + l.connected_ips + '/' + (l.ip_limit || '∞') })),\n      h('div', { class: 'bar' }, h('i', { class: pct > 85 ? 'hi' : '', style: 'width:' + (l.limit_bytes > 0 ? pct : 0) + '%' })),\n      h('div', { class: 'row mut' }, h('span', { text: D('used') + ': ' + fmtB(l.used_bytes) + ' / ' + (l.limit_bytes > 0 ? fmtB(l.limit_bytes) : D('unlimited')) }), h('span', { class: 'sp' }), h('span', { text: D('exp') + ': ' + fmtDate(l.expires_at) })),\n      h('div', { class: 'row mut' }, h('span', { text: '↑ ' + fmtB(l.up_bytes || 0) }), h('span', { text: '↓ ' + fmtB(l.down_bytes || 0) })),\n      l.note ? h('div', { class: 'mut', text: l.note }) : null,\n      h('div', { class: 'row', style: 'margin-top:10px' },\n        h('button', { class: 'btn sm', text: D('copyLink'), onclick: function () { copy(l.vless_link); } }),\n        h('button', { class: 'btn sm', text: D('copySub'), onclick: function () { copy(subUrl); } }),\n        h('a', { class: 'btn sm', text: D('openSub'), href: l.sub_path, target: '_blank', rel: 'noopener' }),\n        h('button', { class: 'btn sm', text: D('qr'), onclick: function () { openQr(l.label, l.vless_link); } }),\n                h('span', { class: 'sp' }),\n        h('button', { class: 'btn sm', text: '⧉', title: D('dup'), onclick: function () { openDup(l); } }), planRenewBtn(l), h('button', { class: 'btn sm', text: l.active ? D('disable') : D('enable'), onclick: function () { act(api('PATCH', '/links/' + l.uuid, { active: !l.active })); } }),\n        h('button', { class: 'btn sm', text: D('reset'), onclick: function () { act(api('PATCH', '/links/' + l.uuid, { reset_usage: true })); } }),\n        h('button', { class: 'btn sm', text: D('edit'), onclick: function () { openEdit(l); } }),\n        l.is_default ? null : h('button', { class: 'btn sm dan', text: D('del'), onclick: function () { if (confirm(D('confirmDel'))) act(api('DELETE', '/links/' + l.uuid)); } })));\n  }\n\n  /* ---- NOXEN plans: saved presets; a new config only needs a name ---- */\n  function planById(id) { return ((S.data && S.data.plans) || []).filter(function (p) { return p.plan_id === id; })[0]; }\n  function planSummary(p) {\n    return [p.limit_bytes > 0 ? fmtB(p.limit_bytes) : D('pl_unlimited'), p.expires_days > 0 ? p.expires_days + ' d' : D('never'), p.protocol, '🌍 ' + locSummary(p), p.ip_limit ? D('ips') + ' ' + p.ip_limit : null, p.multiplier && p.multiplier !== 1 ? '×' + p.multiplier : null].filter(Boolean).join(' · ');\n  }\n  function planForm(p) {\n    var d = S.data, isNew = !p; p = p || {};\n    var bu = bestUnit(p.limit_bytes);\n    var f = {\n      name: h('input', { value: p.name || '', maxlength: 60, placeholder: '30 days / 100 GB' }), desc: h('input', { value: p.desc || '', maxlength: 200 }),\n      lim: h('input', { type: 'number', min: 0, step: 'any', value: bu[0], placeholder: '0' }), unit: sel([['GB', 'GB'], ['MB', 'MB'], ['KB', 'KB'], ['TB', 'TB']], bu[1]),\n      days: h('input', { type: 'number', min: 0, max: 36500, value: p.expires_days || '', placeholder: '0' }),\n      proto: sel(d.protocols.map(function (x) { return [x, x]; }), p.protocol || 'vless-ws'),\n      fp: sel(d.fingerprints.map(function (x) { return [x, x]; }), p.fingerprint || 'chrome'),\n      alpn: alpnSelect(p.alpn), port: h('input', { type: 'number', min: 1, max: 65535, value: p.port || '', placeholder: '443' }),\n      tls: sel([['auto', D('auto')], ['on', 'TLS on'], ['off', 'TLS off']], p.tls || 'auto'),\n      ipl: h('input', { type: 'number', min: 0, value: p.ip_limit || 0 }), mul: h('input', { type: 'number', min: 0.1, max: 100, step: 'any', value: p.multiplier || 1 }), note: h('input', { value: p.note || '', maxlength: 200 }),\n      grp: sel([['', D('none')]].concat(d.subs.map(function (s) { return [s.sub_id, s.name]; })), p.sub_id || ''),\n      locs: locPicker(p.locs), exit: exitSelect(p.exit)\n    };\n    var node = h('div', { class: 'form' },\n      field(D('name'), f.name), field(D('g_desc'), f.desc), field(D('limit'), h('div', { class: 'inl' }, f.lim, f.unit)), field(D('days'), f.days),\n      field(D('protocol'), f.proto, D('hint_proto')), field(D('fp'), f.fp), field(D('alpn'), f.alpn, D('hint_alpn')), field(D('port'), f.port, D('hint_port')), field(D('tls'), f.tls),\n      field(D('iplimit'), f.ipl), field(D('mult'), f.mul, D('mult_h')), field(D('pl_group'), f.grp), field(D('note'), f.note), field(D('locations'), f.locs.el, D('hint_locs')), field(D('exit'), f.exit, D('exit_h')));\n    node.collect = function () {\n      return { name: f.name.value, desc: f.desc.value, limit_value: f.lim.value === '' ? 0 : Number(f.lim.value), limit_unit: f.unit.value, expires_days: f.days.value === '' ? 0 : Number(f.days.value),\n        protocol: f.proto.value, fingerprint: f.fp.value, alpn: f.alpn.value, port: f.port.value, tls: f.tls.value, ip_limit: f.ipl.value || 0, multiplier: f.mul.value || 1, note: f.note.value, sub_id: f.grp.value || null, locs: f.locs.get(), exit: f.exit.value };\n    };\n    return node;\n  }\n  function openPlanCreate() {\n    var form = planForm(null);\n    modal(D('pl_create'), form, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('POST', '/plans', form.collect())); close(); } })]; });\n  }\n  function openPlanEdit(p) {\n    var form = planForm(p);\n    modal(D('pl_edit') + ' · ' + p.name, form, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('PATCH', '/plans/' + p.plan_id, form.collect())); close(); } })]; });\n  }\n  function planCard(p) {\n    return h('div', { class: 'card' },\n      h('div', { class: 'row' }, h('b', { text: p.name }), h('span', { class: 'tag', text: p.links_count + ' ' + D('pl_cfgs') }), h('span', { class: 'sp' }),\n        h('button', { class: 'btn sm', text: '⧉', title: D('dup'), onclick: function () { act(api('POST', '/plans/' + p.plan_id + '/duplicate', {})); } }),\n        h('button', { class: 'btn sm', text: D('edit'), onclick: function () { openPlanEdit(p); } }),\n        h('button', { class: 'btn sm dan', text: D('del'), onclick: function () { if (confirm(D('pl_del_q'))) act(api('DELETE', '/plans/' + p.plan_id)); } })),\n      h('div', { class: 'mut', text: planSummary(p) }), p.desc ? h('div', { class: 'mut', text: p.desc }) : null);\n  }\n  function multTag(l) { return l.multiplier && l.multiplier !== 1 ? h('span', { class: 'tag', text: '×' + l.multiplier, title: D('mult_h') }) : null; }\n  function pwCard() {\n    var cur = h('input', { type: 'password', autocomplete: 'current-password' }), n1 = h('input', { type: 'password', autocomplete: 'new-password' }), n2 = h('input', { type: 'password', autocomplete: 'new-password' });\n    return h('div', { class: 'card' }, h('b', { text: D('sec_title') }),\n      h('div', { class: 'form' }, field(D('pw_cur'), cur), field(D('pw_new'), n1), field(D('pw_new2'), n2)),\n      h('div', { class: 'row', style: 'margin-top:9px' }, h('span', { class: 'mut', text: D('pw_note') }), h('span', { class: 'sp' }), h('button', { class: 'btn pri', text: D('pw_change'), onclick: function () {\n        if (n1.value.length < 8) return toast(D('pw_short'), 1);\n        if (n1.value !== n2.value) return toast(D('pw_mismatch'), 1);\n        api('POST', '/password', { current: cur.value, next: n1.value }).then(function () { cur.value = n1.value = n2.value = ''; toast(D('pw_done')); }).catch(function (e) { toast(e.message, 1); });\n      } })));\n  }\n  function planTag(l) { var p = l.plan_id && planById(l.plan_id); return p ? h('span', { class: 'tag', text: '❖ ' + p.name }) : null; }\n  function planRenewBtn(l) {\n    var p = l.plan_id && planById(l.plan_id); if (!p) return null;\n    return h('button', { class: 'btn sm', text: D('pl_renew'), onclick: function () { if (confirm(D('pl_renew_q'))) act(api('PATCH', '/links/' + l.uuid, { plan_id: l.plan_id, renew: true })); } });\n  }\n  function openCreate() {\n    var plans = (S.data && S.data.plans) || [];\n    if (!plans.length) return openCreateManual();\n    var pick = sel(plans.map(function (p) { return [p.plan_id, p.name]; }), plans[0].plan_id);\n    var names = h('textarea', { rows: 4, placeholder: 'ali\\nsara\\nreza', style: 'width:100%' });\n    var info = h('div', { class: 'mut' });\n    function upd() { var p = planById(pick.value); info.textContent = p ? planSummary(p) : ''; }\n    pick.addEventListener('change', upd); upd();\n    var form = h('div', { class: 'form' }, field(D('pl_pick'), pick), info, field(D('pl_names'), names, D('pl_names_h')));\n    modal(D('create'), form, function (close) {\n      return [h('button', { class: 'btn', text: D('cancel'), onclick: close }),\n        h('button', { class: 'btn', text: D('pl_manual'), onclick: function () { close(); openCreateManual(); } }),\n        h('button', { class: 'btn pri', text: D('pl_make'), onclick: function () {\n          if (!names.value.trim()) { toast(D('pl_noname'), 1); return; }\n          act(api('POST', '/links', { plan_id: pick.value, names: names.value.split(/\\r?\\n/) })); close();\n        } })];\n    });\n  }\n\n  /* ---- duplicate + always-visible password key ---- */\n  function openDup(l) {\n    var cnt = h('input', { type: 'number', min: 1, max: 50, value: 1 }), nm = h('input', { maxlength: 56, placeholder: l.label + ' (copy)' });\n    modal(D('dup_title') + ' · ' + l.label, h('div', { class: 'form' }, field(D('dup_count'), cnt), field(D('dup_name'), nm)), function (close) {\n      return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('dup_do'), onclick: function () { act(api('POST', '/links/' + l.uuid + '/duplicate', { count: Number(cnt.value) || 1, label: nm.value })); close(); } })];\n    });\n  }\n  function openGroupDup(s) {\n    var nm = h('input', { maxlength: 60, value: s.name + ' (copy)' }), w = sel([['1', D('dup_yes')], ['0', D('dup_no')]], '1');\n    modal(D('dup_group') + ' · ' + s.name, h('div', { class: 'form' }, field(D('name'), nm), field(D('dup_with'), w)), function (close) {\n      return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('dup_do'), onclick: function () { act(api('POST', '/subs/' + s.sub_id + '/duplicate', { name: nm.value, with_configs: w.value === '1' })); close(); } })];\n    });\n  }\n  function openPwModal() {\n    var cur = h('input', { type: 'password', autocomplete: 'current-password' }), n1 = h('input', { type: 'password', autocomplete: 'new-password' }), n2 = h('input', { type: 'password', autocomplete: 'new-password' });\n    modal(D('sec_title'), h('div', { class: 'form' }, field(D('pw_cur'), cur), field(D('pw_new'), n1), field(D('pw_new2'), n2), h('div', { class: 'mut', text: D('pw_note') })), function (close) {\n      return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('pw_change'), onclick: function () {\n        if (n1.value.length < 8) return toast(D('pw_short'), 1);\n        if (n1.value !== n2.value) return toast(D('pw_mismatch'), 1);\n        api('POST', '/password', { current: cur.value, next: n1.value }).then(function () { close(); toast(D('pw_done')); }).catch(function (e) { toast(e.message, 1); });\n      } })];\n    });\n  }\n  function groupForm(s) {\n    var d = S.data, f = { name: h('input', { value: s ? s.name : '', maxlength: 60 }), desc: h('input', { value: s ? s.desc : '', maxlength: 200 }), pw: h('input', { type: 'text', placeholder: s && s.has_password ? '••••••' : '', autocomplete: 'off' }) };\n    var checks = d.links.map(function (l) { var c = h('input', { type: 'checkbox', style: 'width:auto' }); c.checked = !!(s && s.link_ids.indexOf(l.uuid) >= 0); c.value = l.uuid; return h('label', { class: 'row', style: 'gap:6px' }, c, h('span', { text: l.label })); });\n    var node = h('div', null, h('div', { class: 'form' }, field(D('name'), f.name), field(D('g_desc'), f.desc), field(D('g_pass'), f.pw, s && s.has_password ? '(empty = keep, ' + '- = remove)' : '')),\n      h('div', { class: 'mut', style: 'margin:10px 0 4px', text: D('g_members') }), h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(180px,1fr))' }, checks));\n    node.collect = function () {\n      var b = { name: f.name.value, desc: f.desc.value, link_ids: checks.map(function (r) { return r.firstChild; }).filter(function (c) { return c.checked; }).map(function (c) { return c.value; }) };\n      if (!s) b.password = f.pw.value; else if (f.pw.value === '-') b.password = ''; else if (f.pw.value !== '') b.password = f.pw.value;\n      return b;\n    };\n    return node;\n  }\n  function groupCard(s) {\n    return h('div', { class: 'card' },\n      h('div', { class: 'row' }, h('b', { text: s.name }), s.has_password ? h('span', { class: 'tag', text: '🔒 ' + D('g_locked') }) : null, h('span', { class: 'sp' }), h('span', { class: 'mut', text: s.active_count + '/' + s.links_count + ' · ' + fmtB(s.total_used) + ' · ↑ ' + fmtB(s.total_up || 0) + ' ↓ ' + fmtB(s.total_down || 0) })),\n      s.desc ? h('div', { class: 'mut', text: s.desc }) : null,\n      h('div', { class: 'row', style: 'margin-top:10px' },\n        h('button', { class: 'btn sm', text: D('g_sub'), onclick: function () { copy(origin + s.sub_path); } }),\n        h('button', { class: 'btn sm', text: D('g_pub'), onclick: function () { copy(origin + s.public_path); } }),\n        h('a', { class: 'btn sm', text: D('openSub'), href: s.public_path, target: '_blank', rel: 'noopener' }),\n        h('button', { class: 'btn sm', text: D('qr'), onclick: function () { openQr(s.name, origin + s.sub_path); } }), h('span', { class: 'sp' }),\n        h('button', { class: 'btn sm', text: '⧉', title: D('dup'), onclick: function () { openGroupDup(s); } }),\n        h('button', { class: 'btn sm', text: D('edit'), onclick: function () { var f = groupForm(s); modal(D('edit') + ' · ' + s.name, f, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('PATCH', '/subs/' + s.sub_id, f.collect())); close(); } })]; }); } }),\n        h('button', { class: 'btn sm dan', text: D('del'), onclick: function () { if (confirm(D('confirmDel'))) act(api('DELETE', '/subs/' + s.sub_id)); } })));\n  }\n\n\n  /* ---------- several protocols per config: grouped chips ---------- */\n  var PNAME = { 'vless-ws': 'VLESS \\u00b7 WS', 'vless-httpupgrade': 'VLESS \\u00b7 HTTPUpgrade', 'trojan-ws': 'Trojan \\u00b7 WS', 'trojan-httpupgrade': 'Trojan \\u00b7 HTTPUpgrade',\n    'xhttp-stream-one': 'XHTTP stream-one', 'xhttp-stream-up': 'XHTTP stream-up', 'xhttp-packet-up': 'XHTTP packet-up', 'vless-grpc': 'VLESS \\u00b7 gRPC', 'trojan-grpc': 'Trojan \\u00b7 gRPC',\n    'vless-tcp': 'VLESS \\u00b7 RAW', 'trojan-tcp': 'Trojan \\u00b7 RAW', 'socks5': 'SOCKS5', 'vless-reality': 'Reality \\u00b7 Vision', 'reality-xhttp': 'Reality \\u00b7 XHTTP', 'reality-grpc': 'Reality \\u00b7 gRPC',\n    'hysteria2': 'Hysteria2', 'tuic': 'TUIC', 'wireguard': 'WireGuard', 'shadowsocks': 'Shadowsocks 2022', 'vmess': 'VMess \\u00b7 WS \\u00b7 TLS' };\n  var PROTO_GROUPS = [['WebSocket / HTTPUpgrade', ['vless-ws', 'vless-httpupgrade', 'trojan-ws', 'trojan-httpupgrade']], ['XHTTP', ['xhttp-stream-one', 'xhttp-stream-up', 'xhttp-packet-up']], ['gRPC', ['vless-grpc', 'trojan-grpc']],\n    ['RAW (TCP)', ['vless-tcp', 'trojan-tcp', 'socks5']], ['Reality (TLS)', ['vless-reality', 'reality-xhttp', 'reality-grpc']], ['UDP / QUIC', ['hysteria2', 'tuic', 'wireguard']], ['Other', ['shadowsocks', 'vmess']]];\n  function curProtos(l) { if (l.protocols && l.protocols.length) return l.protocols; if (l.protocol === 'multi') return ['vless-ws', 'xhttp-packet-up', 'vless-tcp', 'trojan-tcp']; return [l.protocol || 'vless-ws']; }\n  function pshort(l) { var ps = curProtos(l); return ps.map(function (p) { return PNAME[p] || p; }).join(' + '); }\n  function cfgProtocolPicker(all, cur) {\n    var chosen = {}; cur.forEach(function (p) { chosen[p] = true; }); var boxes = []; var wrap = h('div', { class: 'pp' });\n    PROTO_GROUPS.forEach(function (g) {\n      var items = g[1].filter(function (p) { return all.indexOf(p) >= 0; }); if (!items.length) return;\n      wrap.appendChild(h('div', { class: 'pg' }, h('div', { class: 'pgt', text: g[0] }), h('div', { class: 'chips' }, items.map(function (p) {\n        var cb = h('input', { type: 'checkbox', value: p }); cb.checked = !!chosen[p]; boxes.push(cb);\n        var lab = h('label', { class: 'chip' + (cb.checked ? ' on' : '') }, cb, h('span', { text: PNAME[p] || p }));\n        cb.addEventListener('change', function () { lab.classList.toggle('on', cb.checked); }); return lab; }))));\n    });\n    return { el: wrap, get: function () { var v = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }); return v.length ? v : ['vless-ws']; } };\n  }\n\n  /* ---------- Server tab: live health + automatic protection ---------- */\n  DICT.en.t_protect = 'Protection'; DICT.fa.t_protect = 'محافظت';\n  function mbps(bytesPerSec) { var v = Number(bytesPerSec) * 8 / 1000000; return v >= 100 ? v.toFixed(0) : v.toFixed(1); }\n  function lineSvg(vals, w, hh, color, ref) {\n    if (!vals.length) return ''; var mx = Math.max.apply(null, vals.concat([ref || 0, 0.0001])), n = vals.length, pts = vals.map(function (v, i) { return (n < 2 ? 0 : i * w / (n - 1)).toFixed(1) + ',' + (hh - 2 - (hh - 6) * v / mx).toFixed(1); }).join(' ');\n    var rl = ref ? '<line x1=\"0\" x2=\"' + w + '\" y1=\"' + (hh - 2 - (hh - 6) * ref / mx).toFixed(1) + '\" y2=\"' + (hh - 2 - (hh - 6) * ref / mx).toFixed(1) + '\" stroke=\"rgba(251,191,36,.55)\" stroke-dasharray=\"4 4\"/>' : '';\n    return '<svg viewBox=\"0 0 ' + w + ' ' + hh + '\" preserveAspectRatio=\"none\" style=\"width:100%;height:' + hh + 'px\">' + rl + '<polyline fill=\"none\" stroke=\"' + color + '\" stroke-width=\"2\" points=\"' + pts + '\"/></svg>';\n  }\n  /* the main protection switch + RAM limit (saved through the settings endpoint, applied at once) */\n  function guardCard() {\n    var fa = lang === 'fa', U = API.replace(/nx$/, 'nx-settings');\n    var isOn = null, power = h('button', { type: 'button', class: 'nx-power', text: '…', onclick: function () {\n      if (isOn === null) return; power.disabled = true;\n      api('POST', '/protection', { on: !isOn }).then(function (r) { show(r.on); toast(D('srv_saved')); load(); }).catch(function (e) { toast(e.message, 1); }).then(function () { power.disabled = false; });\n    } });\n    function show(v) { isOn = v; power.className = 'nx-power ' + (v ? 'on' : 'off'); power.textContent = '\\u23fb ' + (fa ? (v ? 'همهٔ محافظت‌ها روشن است · برای خاموش کردن بزنید' : 'همهٔ محافظت‌ها خاموش است · برای روشن کردن بزنید') : (v ? 'All protection is ON · tap to turn off' : 'All protection is OFF · tap to turn on')); }\n    var ram = h('input', { type: 'number', min: 128 }), pw = h('input', { type: 'password', autocomplete: 'current-password' });\n    var state = h('div', { class: 'mut', style: 'margin-bottom:10px' }), ready = false, oldRam = '';\n    var btn = h('button', { class: 'btn pri', text: D('save'), onclick: function () {\n      if (!ready) return;\n      var q = { live: '1', password: pw.value };\n      if (ram.value !== oldRam) q.ram = ram.value;\n      fetch(U, { method: 'POST', headers: { 'x-bk-req': '1' }, body: new URLSearchParams(q) }).then(function (r) { return r.json(); }).then(function (j) {\n        if (!j.ok) return toast(j.error, 1);\n        pw.value = ''; toast(j.restart ? (fa ? 'ذخیره شد، سرور دوباره راه‌اندازی می‌شود' : 'Saved, the server is restarting') : D('srv_saved'));\n        setTimeout(load, j.restart ? 8000 : 300);\n      }).catch(function () { toast(fa ? 'ذخیره نشد' : 'could not save', 1); });\n    } });\n    function load() {\n      fetch(U).then(function (r) { return r.json(); }).then(function (j) {\n        if (!j.ok) return; ready = true; ram.value = oldRam = String(j.ram || '');\n        state.textContent = (j.mem_off ? (fa ? 'اکنون: خاموش. سرور ممکن است زیر فشار از کار بیفتد.' : 'Now: OFF. The server can crash under heavy load.') : (fa ? 'اکنون: روشن' : 'Now: ON')) + ' · ' + (fa ? 'سقف حافظه ' : 'memory budget ') + j.budget + ' MB';\n      }).catch(function () {});\n    }\n    load();\n    api('GET', '/protection').then(function (r) { show(r.on); }).catch(function () {});\n    return h('div', { class: 'card' }, h('style', { text: '.nx-power{display:block;width:100%;min-height:84px;padding:18px;border-radius:18px;border:2px solid;font:inherit;font-size:1.2rem;font-weight:700;color:inherit;cursor:pointer;margin-bottom:14px;transition:transform .15s}.nx-power:hover{transform:scale(1.02)}.nx-power:active{transform:scale(.98)}.nx-power.on{border-color:var(--ok);background:rgba(34,197,94,.18)}.nx-power.off{border-color:var(--err);background:rgba(239,68,68,.18)}' }), power, h('h3', { text: '\\u26e8 ' + (fa ? 'محافظت حافظه و پردازنده' : 'Memory and CPU protection') }),\n      h('div', { class: 'mut', style: 'margin-bottom:10px', text: fa ? 'دکمهٔ بالا همهٔ محافظت‌ها (حافظه، پردازنده و محافظت خودکار) را با هم روشن یا خاموش می‌کند. سقف سرعت هر کاربر می‌ماند.' : 'The button above turns all protection (memory, CPU and automatic) on or off together. Per-user speed caps stay.' }),\n      state,\n      h('div', { class: 'form' }, field(fa ? 'رم این سرور (مگابایت)' : 'This server’s RAM (MB)', ram, fa ? 'خالی = تشخیص خودکار' : 'empty = detect'),\n        field(fa ? 'رمز پنل (برای ذخیره)' : 'Panel password (to save)', pw)),\n      h('div', { class: 'row', style: 'margin-top:10px' }, btn));\n  }\n  function secCard() {\nvar U = API.replace(/nx$/, 'nx-settings');\nvar box = h('div', { class: 'card' });\nvar f = function (label, type, ph) { var i = h('input', { type: type || 'text', placeholder: ph || '', autocomplete: 'new-password', style: 'width:100%;box-sizing:border-box;margin:4px 0 10px' }); box.appendChild(h('div', { class: 'mut', text: label })); box.appendChild(i); return i; };\nbox.appendChild(h('h3', { text: 'تنظیمات و امنیت · Settings & security' }));\nbox.appendChild(h('div', { class: 'mut', style: 'margin-bottom:10px', text: 'Everything here is OPTIONAL. Fill in only what you want to change, then enter your password and save.' }));\nvar p = f('Secret panel address (replaces /noxen)');\nvar d = f('Domain (empty = the address you use now)');\nvar sec = f('Two-step login key (press Generate, add it to your authenticator app)', 'text');\nvar rnd = function (n, abc) { var r = crypto.getRandomValues(new Uint8Array(n)), s = ''; for (var k = 0; k < n; k++) s += abc[r[k] % abc.length]; return s; };\nvar app2fa = h('a', { class: 'btn', text: 'Add to authenticator app', style: 'display:none;margin-inline-start:8px' });\nbox.appendChild(h('button', { class: 'btn', text: 'Random address', style: 'margin-inline-end:8px', onclick: function () { p.value = 'door-' + rnd(12, 'abcdefghijkmnpqrstuvwxyz23456789'); } }));\nbox.appendChild(app2fa);\nbox.appendChild(h('button', { class: 'btn', text: 'Generate key', onclick: function () { var r = crypto.getRandomValues(new Uint8Array(24)), s = ''; for (var k = 0; k < 24; k++) s += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[r[k] % 32]; sec.value = s; app2fa.href = 'otpauth://totp/NOXEN?secret=' + s + '&issuer=NOXEN'; app2fa.style.display = 'inline-block'; } }));\nvar code = f('6-digit code from the app (needed to turn it on)');\nvar off = h('input', { type: 'checkbox' }); box.appendChild(h('label', { class: 'mut' }, off, ' Turn two-step login off'));\nvar t = f('GitHub backup token (empty = keep)', 'password');\nvar bk = f('Backup secret (empty = keep)', 'password');\nvar force = h('input', { type: 'checkbox' }); box.appendChild(h('label', { class: 'mut', style: 'display:block;margin:-6px 0 10px' }, force, ' Always run every protocol here, even on a server with little RAM (uses more memory; can crash on a very small server)'));\nvar pt = f('Panel port. Changing it changes every customer link, and your host must allow the new port');\nvar P = { reality: f('Reality port, TCP (empty = 8443)'), hy2: f('Hysteria2 port, UDP (empty = 8444)'), tuic: f('TUIC port, UDP (empty = 8445)'), wg: f('WireGuard port, UDP (empty = 8448)') };\nvar pw = f('Your panel password (required to save)', 'password');\nbox.appendChild(h('button', { class: 'btn pri', text: 'Save and restart', onclick: function () {\n  var q = new URLSearchParams({ path: p.value, domain: d.value, secret: sec.value, code: code.value, off2fa: off.checked ? '1' : '', token: t.value, key: bk.value, password: pw.value, mode: force.checked ? 'on' : 'auto', port: pt.value, reality: P.reality.value, hy2: P.hy2.value, tuic: P.tuic.value, wg: P.wg.value });\n  fetch(U, { method: 'POST', headers: { 'x-bk-req': '1' }, body: q }).then(function (r) { return r.json(); }).then(function (j) {\n    if (!j.ok) return toast(j.error, 1);\n    var np = pt.value && pt.value !== location.port ? location.protocol + '//' + location.hostname + ':' + pt.value : location.origin;\n    window.alert('Saved. Bookmark your panel address: ' + np + '/' + j.path);\n    setTimeout(function () { location.href = np + '/' + j.path + '/login'; }, 6000);\n  }).catch(function () { toast('could not save', 1); });\n} }));\nfetch(U).then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) return; force.checked = j.mode === 'on'; pt.value = j.port; Object.keys(P).forEach(function (k) { P[k].value = j.ports[k]; }); p.value = j.path; d.value = j.domain; sec.placeholder = j.has2fa ? 'ON (leave empty to keep)' : 'OFF'; t.placeholder = j.hasToken ? 'set' : 'not set'; bk.placeholder = j.hasKey ? 'set' : 'not set'; });\nreturn box;\n}\n  function serverTab(prot) {\n    var root = h('div', null), cards = h('div', { class: 'grid stats' }), govStatus = h('div', null), govForm = h('div', null), topBox = h('div', null);\n    if (!prot) root.appendChild(cards);\n    if (prot) root.appendChild(guardCard());\n    if (prot) root.appendChild(h('div', { class: 'card' }, h('h3', { text: '\\u26e8 ' + D('srv_gov') }), h('div', { class: 'mut', text: D('srv_gov_h'), style: 'margin-bottom:10px' }), govStatus, govForm));\n    if (!prot) root.appendChild(topBox);\n    if (prot) { root.appendChild(pwCard()); root.appendChild(h('div', { style: 'height:12px' })); root.appendChild(secCard()); }\n    var built = false, timer = null;\n    function stat(label, value, pct) { return h('div', { class: 'stat' }, h('i', { class: 'gl' }), h('b', { text: value }), h('span', { text: label }), pct === null || pct === undefined ? null : h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.max(2, Math.min(100, pct)) + '%' }))); }\n    function buildForm(g) {\n      var s = g.settings;\n      var f = { line: h('input', { type: 'number', min: 0, step: 'any', value: s.line_mbps }), user: h('input', { type: 'number', min: 0, step: 'any', value: s.user_mbps }), lag: h('input', { type: 'number', min: 10, value: s.target_lag_ms }), cpu: h('input', { type: 'number', min: 30, max: 100, value: s.cpu_pct }) };\n      govForm.appendChild(h('div', { class: 'form', style: 'margin-top:12px' }, field(D('srv_line'), f.line, D('srv_line_h')), field(D('srv_user'), f.user), field(D('srv_lag'), f.lag), field(D('srv_cpu_lim'), f.cpu)));\n      govForm.appendChild(h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn pri', text: D('save'), onclick: function () { api('PATCH', '/governor', { line_mbps: Number(f.line.value) || 0, user_mbps: Number(f.user.value) || 0, target_lag_ms: Number(f.lag.value) || 80, cpu_pct: Number(f.cpu.value) || 90 }).then(function () { toast(D('copied').replace(/.*/, D('srv_saved'))); }).catch(function (e) { toast(e.message, 1); }); } })));\n    }\n    function paint(j) {\n      var s = j.system, g = j.governor, st = g.state, used = s.mem_total - s.mem_free;\n      cards.textContent = '';\n      [[D('srv_cpu'), Math.round(s.cpu * 100) + '%', s.cpu * 100], [D('srv_ram'), fmtB(used) + ' / ' + fmtB(s.mem_total), used / s.mem_total * 100], [D('srv_load'), s.load.map(function (x) { return x.toFixed(2); }).join('  '), s.load[0] / s.cores * 100],\n        [D('srv_net'), '\\u2193 ' + mbps(s.net_rx) + '  \\u2191 ' + mbps(s.net_tx) + ' Mbps', null], [D('srv_users'), j.online_users + ' / ' + j.connections, null], [D('uptime'), fmtUp(s.uptime_s), null], ['Node.js', s.node + ' \\u00b7 RSS ' + fmtB(s.rss), null]\n      ].forEach(function (x) { cards.appendChild(stat(x[0], x[1], x[2])); });\n      var p = st.pressure, label = st.refusing_new ? D('srv_shed') : p > 1.05 ? D('srv_easing') : p > 0.8 ? D('srv_busy') : D('srv_ok');\n      var col = st.refusing_new ? 'var(--err)' : p > 1.05 ? 'var(--warn)' : 'var(--ok)';\n      var hist = g.history || [];\n      govStatus.textContent = '';\n      govStatus.appendChild(h('div', { class: 'row' }, h('span', { class: 'badge', style: 'color:' + col + ';border-color:' + col, text: label }), h('span', { class: 'mut', text: D('srv_pressure') + ' ' + p.toFixed(2) + ' \\u00b7 ' + D('srv_lagnow') + ' ' + st.lag_ms + ' ms \\u00b7 ' + D('srv_ceiling') + ' ' + (st.ceiling_mbps ? st.ceiling_mbps + ' Mbps' : D('srv_free')) + (st.share_mbps ? ' \\u00b7 ' + D('srv_share') + ' ' + st.share_mbps + ' Mbps' : '') + ' \\u00b7 ' + st.throttled_users + ' ' + D('srv_thr') })));\n      govStatus.appendChild(h('div', { class: 'bar' }, h('i', { style: 'width:' + Math.max(2, Math.min(100, p / 2 * 100)) + '%;background:' + col })));\n      govStatus.appendChild(h('div', { class: 'cols', style: 'margin-top:10px' },\n        h('div', null, h('div', { class: 'mut', text: D('srv_rate') + ' (' + mbps(st.rate_mbps * 125000) + ' Mbps)' }), h('div', { html: lineSvg(hist.map(function (x) { return x.rate * 8 / 1e6; }), 300, 70, 'rgb(var(--c2))') })),\n        h('div', null, h('div', { class: 'mut', text: D('srv_pressure') }), h('div', { html: lineSvg(hist.map(function (x) { return x.p; }), 300, 70, 'rgb(var(--c3))', 1) }))));\n      if (!built) { built = true; buildForm(g); }\n      topBox.textContent = '';\n      var top = g.top || [];\n      topBox.appendChild(h('div', { class: 'card' }, h('h3', { text: D('srv_top') }), top.length ? h('table', null, h('tr', null, [D('name'), 'Mbps', ''].map(function (x) { return h('th', { text: x }); })),\n        top.slice(0, 12).map(function (u) { return h('tr', null, h('td', { text: u.label }), h('td', { class: 'mono', text: (u.kbps / 1000).toFixed(2) }), h('td', null, u.limited ? h('span', { class: 'badge b-limited', text: D('srv_thr') + (u.cap_kbps ? ' \\u2264 ' + (u.cap_kbps / 1000).toFixed(1) : '') }) : null)); })) : h('div', { class: 'mut', text: D('none_yet') })));\n    }\n    function tick() { if (!document.body.contains(root)) { clearInterval(timer); return; } api('GET', '/system').then(function (j) { if (document.body.contains(root)) paint(j); }).catch(function () {}); }\n    timer = setInterval(tick, 2000); setTimeout(tick, 30);\n    return root;\n  }\n\n  var ICON = { protect: '\\u26e8', server: '\\u2699', overview: '✦', configs: '☄', locations: '🌍', exits: '⇢', groups: '❂', plans: '❖', live: '◉', activity: '☷', traffic: '∿', gate: '⌬', tools: '⚙' };\n  var TABS = ['overview', 'configs', 'locations', 'exits', 'groups', 'plans', 'live', 'server', 'protect', 'activity', 'traffic', 'gate', 'tools'];\n\n  /* smooth SVG area chart with hover crosshair */\n  function areaChart(hours) {\n    var W = 640, H = 200, pl = 10, pr = 10, pt = 16, pb = 26, n = hours.length, i;\n    var mx = Math.max.apply(null, hours.map(function (x) { return x.bytes; }).concat([1]));\n    var xs = function (k) { return pl + k * (W - pl - pr) / (n - 1); }, ys = function (v) { return pt + (H - pt - pb) * (1 - v / mx); };\n    var pts = hours.map(function (x, k) { return [xs(k), ys(x.bytes)]; }), base = H - pb, len = 0;\n    var dp = 'M' + pts[0][0] + ',' + pts[0][1];\n    for (i = 0; i < n - 1; i++) {\n      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];\n      var c1y = Math.min(base, Math.max(pt, p1[1] + (p2[1] - p0[1]) / 6)), c2y = Math.min(base, Math.max(pt, p2[1] - (p3[1] - p1[1]) / 6));\n      dp += ' C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ',' + c1y.toFixed(1) + ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ',' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);\n      len += Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);\n    }\n    var area = dp + ' L' + xs(n - 1) + ',' + base + ' L' + xs(0) + ',' + base + ' Z', grid = '', lab = '';\n    for (i = 0; i <= 3; i++) { var gy = pt + (base - pt) * i / 3; grid += '<line x1=\"' + pl + '\" x2=\"' + (W - pr) + '\" y1=\"' + gy + '\" y2=\"' + gy + '\"/>'; }\n    for (i = 0; i < n; i += 4) lab += '<text x=\"' + xs(i) + '\" y=\"' + (H - 6) + '\" text-anchor=\"middle\">' + new Date(hours[i].t).getHours() + ':00</text>';\n    var box = h('div', { class: 'chart', html: '<svg viewBox=\"0 0 ' + W + ' ' + H + '\" preserveAspectRatio=\"none\"><defs><linearGradient id=\"nxl\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" x2=\"640\" y1=\"0\" y2=\"0\"><stop offset=\"0\" style=\"stop-color:rgb(var(--c2))\"/><stop offset=\".55\" style=\"stop-color:rgb(var(--c1))\"/><stop offset=\"1\" style=\"stop-color:rgb(var(--c3))\"/></linearGradient><linearGradient id=\"nxa\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" style=\"stop-color:rgb(var(--c1));stop-opacity:.42\"/><stop offset=\"1\" style=\"stop-color:rgb(var(--c1));stop-opacity:0\"/></linearGradient></defs><g class=\"grid\">' + grid + '</g><path class=\"area\" d=\"' + area + '\"/><path class=\"line\" style=\"--len:' + Math.ceil(len * 1.2) + '\" d=\"' + dp + '\"/>' + lab + '<line class=\"cur\" y1=\"' + pt + '\" y2=\"' + base + '\"/><circle class=\"pt\" r=\"5\"/></svg><div class=\"tip\"></div>' });\n    var svg = box.querySelector('svg'), cur = box.querySelector('.cur'), pt2 = box.querySelector('.pt'), tip = box.querySelector('.tip');\n    box.addEventListener('pointermove', function (e) {\n      var r = svg.getBoundingClientRect(), k = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width * W - pl) / ((W - pl - pr) / (n - 1)))));\n      var px = pts[k][0], py = pts[k][1]; cur.setAttribute('x1', px); cur.setAttribute('x2', px); pt2.setAttribute('cx', px); pt2.setAttribute('cy', py);\n      tip.style.left = (px / W * r.width) + 'px'; tip.style.top = (py / H * r.height) + 'px'; tip.textContent = new Date(hours[k].t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '  ·  ' + fmtB(hours[k].bytes);\n    });\n    return box;\n  }\n\n  function gateBody() {\n    var g = S.gate;\n    if (!g) return h('div', null, h('div', { class: 'sk', style: 'height:140px;margin-bottom:12px' }), h('div', { class: 'sk', style: 'height:90px' }));\n    if (g.error) return h('div', { class: 'card', text: D('loadFail') + ': ' + g.error });\n    var tok = g.subToken ? '?token=' + encodeURIComponent(g.subToken) : '';\n    var fmts = [['Base64', '/base64'], ['Clash', '/clash'], ['sing-box', '/sb'], ['Xray', '/xray/base64'], ['WireGuard', '/wg.conf']];\n    var eng = g.engines || {};\n    var engTags = Object.keys(eng).map(function (k) { var v = eng[k]; var t = typeof v === 'boolean' ? (v ? 'on' : 'off') : (v && typeof v === 'object') ? (v.status || v.state || (v.running === true ? 'running' : v.running === false ? 'stopped' : JSON.stringify(v).slice(0, 36))) : String(v); return h('span', { class: 'tag', text: k + ': ' + t }); });\n    var info = h('div', { class: 'card' }, h('div', { class: 'kv' },\n      h('div', null, h('span', { text: D('gHost') }), h('b', { class: 'mono', text: g.host || '-' })), h('div', null, h('span', { text: D('gLoc') }), h('b', { text: g.location || '-' })),\n      h('div', null, h('span', { text: D('gPort') }), h('b', { text: String(g.publicPort || '') })), h('div', null, h('span', { text: D('gUp') }), h('b', { text: fmtUp(g.uptime || 0) }))),\n      engTags.length ? h('div', { class: 'row' }, h('span', { class: 'mut', text: D('gEng') }), engTags) : null,\n      h('div', { class: 'mut', style: 'margin-top:10px', text: D('gateHint') }));\n    var subs = h('div', { class: 'card' }, h('b', { text: D('gSubs') }), h('div', { class: 'row', style: 'margin-top:10px' }, fmts.map(function (f) { var u = origin + BASE + f[1] + tok; return h('button', { class: 'btn sm', text: '⧉ ' + f[0], onclick: function () { copy(u); } }); })));\n    var nodes = (g.nodes || []).map(function (n) {\n      return h('div', { class: 'card' },\n        h('div', { class: 'row' }, h('b', { text: n.name }), h('span', { class: 'tag', text: n.type }), typeof n.compat === 'string' && n.compat ? h('span', { class: 'tag', text: n.compat }) : null),\n        n.note ? h('div', { class: 'mut', text: n.note }) : null,\n        h('div', { class: 'row', style: 'margin-top:9px' },\n          n.uri ? h('button', { class: 'btn sm', text: D('copyUri'), onclick: function () { copy(n.uri); } }) : null,\n          n.uri ? h('button', { class: 'btn sm', text: D('qr'), onclick: function () { openQr(n.name, n.uri); } }) : null,\n          n.wgConf ? h('button', { class: 'btn sm', text: D('copyConf'), onclick: function () { copy(n.wgConf); } }) : null));\n    });\n    return h('div', null, info, subs, nodes.length ? nodes : h('div', { class: 'mut', text: D('noNodes') }));\n  }\n\n\n  function ago(iso) { if (!iso) return '—'; var s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); if (s < 60) return s + 's'; if (s < 3600) return Math.round(s / 60) + 'm'; if (s < 86400) return Math.round(s / 3600) + 'h'; return Math.round(s / 86400) + 'd'; }\n  var NODE_PROTOS = ['vless-ws', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one', 'vless-tcp', 'trojan-tcp', 'socks5'];\n  var PSHORT = { 'vless-ws': 'WS', 'xhttp-packet-up': 'XHTTP', 'xhttp-stream-up': 'XHTTP-S', 'xhttp-stream-one': 'XHTTP-1', 'vless-tcp': 'TCP', 'trojan-tcp': 'Trojan', 'socks5': 'SOCKS5' };\n  var PROTO_DEF = { edge: ['vless-ws', 'xhttp-packet-up'], direct: ['vless-ws', 'xhttp-packet-up', 'vless-tcp', 'trojan-tcp'] };\n  function guessKind(host) { host = String(host || '').toLowerCase(); return /(^|\\.)(up\\.railway\\.app|replit\\.app|replit\\.dev)$/.test(host) ? 'edge' : 'direct'; }\n  function protoTags(list, dflt) { return (list && list.length ? list : dflt || []).map(function (p) { return h('span', { class: 'tag', text: PSHORT[p] || p }); }); }\n  function protoPicker(selected, pe, withOverrides) {\n    pe = pe || {}; var rows = {}, wrap = h('div', { class: 'grid', style: 'gap:8px' });\n    NODE_PROTOS.forEach(function (p) {\n      var cb = h('input', { type: 'checkbox', style: 'width:auto' }); cb.checked = selected.indexOf(p) >= 0;\n      var o = pe[p] || {};\n      var ad = h('input', { value: o.addr || '', placeholder: D('pAddr'), dir: 'ltr' });\n      var pt = h('input', { type: 'number', min: 1, max: 65535, value: o.port || '', placeholder: D('pPort') });\n      var tl = sel([['', D('auto')], ['on', 'TLS on'], ['off', 'TLS off']], o.tls || '');\n      rows[p] = { cb: cb, ad: ad, pt: pt, tl: tl };\n      wrap.appendChild(h('div', { class: 'row', style: 'gap:6px' }, h('label', { class: 'row', style: 'gap:6px;min-width:112px;flex:none' }, cb, h('span', { text: PSHORT[p] || p })),\n        withOverrides ? [h('div', { style: 'flex:2;min-width:120px' }, ad), h('div', { style: 'flex:1;min-width:80px' }, pt), h('div', { style: 'flex:1;min-width:90px' }, tl)] : null));\n    });\n    return { el: wrap,\n      set: function (list) { NODE_PROTOS.forEach(function (p) { rows[p].cb.checked = list.indexOf(p) >= 0; }); },\n      get: function () { return NODE_PROTOS.filter(function (p) { return rows[p].cb.checked; }); },\n      getPe: function () { var out = {}; NODE_PROTOS.forEach(function (p) { var r = rows[p]; if (!r.cb.checked) return; var x = {}; if (r.ad.value.trim()) x.addr = r.ad.value.trim(); if (r.pt.value) x.port = Number(r.pt.value); if (r.tl.value) x.tls = r.tl.value; if (Object.keys(x).length) out[p] = x; }); return out; } };\n  }\n  function nodeForm(n) {\n    var isNew = !n; n = n || {}; var legacy = (n.edge || n.cdn) ? 'edge' : 'direct';\n    var f = {\n      name: h('input', { value: n.name || '', maxlength: 40, placeholder: 'Germany' }), flag: h('input', { value: n.flag || '', maxlength: 8, placeholder: 'DE / 🇩🇪' }),\n      host: h('input', { value: n.host || '', placeholder: 'de.example.com / 203.0.113.5', dir: 'ltr' }), addr: h('input', { value: n.addr || '', placeholder: D('addrPh'), dir: 'ltr' }),\n      port: h('input', { type: 'number', min: 1, max: 65535, value: n.port || '', placeholder: n.port_effective ? D('portAuto') + ' (' + n.port_effective + ')' : D('portAuto') }), tls: sel([['on', 'TLS on'], ['off', 'TLS off']], n.tls || 'on'),\n      kind: sel([['edge', D('kindEdge')], ['direct', D('kindDirect')]], isNew ? 'direct' : legacy)\n    };\n    var picker = protoPicker((n.protos && n.protos.length) ? n.protos : PROTO_DEF[isNew ? 'direct' : legacy], n.pe, true);\n    var kindTouched = !isNew, protoTouched = !isNew && !!(n.protos && n.protos.length);\n    f.kind.addEventListener('change', function () { kindTouched = true; if (!protoTouched) picker.set(PROTO_DEF[f.kind.value]); });\n    f.host.addEventListener('input', function () { if (kindTouched) return; f.kind.value = guessKind(f.host.value); if (!protoTouched) picker.set(PROTO_DEF[f.kind.value]); });\n    picker.el.addEventListener('change', function () { protoTouched = true; });\n    var node = h('div', { class: 'form' }, field(D('name'), f.name), field(D('flag'), f.flag), field(D('nHost'), f.host, D('hint_nhost')), field(D('nAddr'), f.addr, D('hint_naddr')), field(D('port'), f.port), field(D('tls'), f.tls), field(D('nKind'), f.kind, D('hint_nkind')),\n      h('div', { style: 'grid-column:1/-1' }, h('div', { class: 'mut', style: 'margin-bottom:6px', text: D('protocols') }), picker.el, h('div', { class: 'mut', style: 'margin-top:6px', text: D('hint_protos') })));\n    node.collect = function () {\n      var protos = picker.get(); if (!protos.length) throw new Error(D('needProto'));\n      return { name: f.name.value, flag: f.flag.value, host: f.host.value, addr: f.addr.value, port: f.port.value, tls: f.tls.value, edge: f.kind.value === 'edge', protos: protos, pe: picker.getPe() };\n    };\n    return node;\n  }\n  function primaryTags() {\n    var p = S.nodes && S.nodes.primary; if (!p) return null; var d = p.direct || {}, bits = protoTags(p.protos, null);\n    if (!bits.length) bits = [h('span', { class: 'tag', text: D('defaultProtos') })];\n    var ip = d.addr || p.detected_ip; if (ip) bits.push(h('span', { class: 'tag', text: 'TCP → ' + ip + ':' + (d.port || p.public_port) }));\n    return h('div', { class: 'row mut', style: 'margin-top:8px' }, bits);\n  }\n  function openPrimaryEdit() {\n    var p = (S.nodes && S.nodes.primary) || {}, d = p.direct || {};\n    var picker = protoPicker(p.protos || [], {}, false);\n    var f = { addr: h('input', { value: d.addr || '', placeholder: p.detected_ip || '', dir: 'ltr' }), port: h('input', { type: 'number', min: 1, max: 65535, value: d.port || '', placeholder: String(p.public_port || '') }), tls: sel([['', D('auto')], ['on', 'TLS on'], ['off', 'TLS off']], d.tls || '') };\n    var body = h('div', null, h('div', { class: 'mut', style: 'margin-bottom:6px', text: D('protocols') + ' — ' + D('protosNone') }), picker.el,\n      h('div', { class: 'mut', style: 'margin:14px 0 6px', text: D('directTitle') }), h('div', { class: 'form' }, field(D('dAddr'), f.addr, D('detectedIp') + ': ' + (p.detected_ip || '—')), field(D('dPort'), f.port), field(D('tls'), f.tls)), h('div', { class: 'mut', style: 'margin-top:6px', text: D('directHint') }));\n    modal(D('primaryEdit'), body, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { act(api('PATCH', '/primary', { protos: picker.get(), direct: { addr: f.addr.value, port: f.port.value, tls: f.tls.value } })); close(); } })]; });\n  }\n  function openJoin(id, name) {\n    api('GET', '/nodes/' + id + '/join').then(function (r) {\n      var cmd = 'JOIN=' + r.join;\n      var body = h('div', null, h('div', { class: 'mut', text: D('joinHelp') }), h('div', { class: 'mono', style: 'margin:10px 0;max-height:140px;overflow:auto', text: cmd }), h('div', { class: 'mut', text: D('joinHelp2') }));\n      modal(D('joinTitle') + ' · ' + name, body, function (close) { return [h('button', { class: 'btn', text: D('copyJoin'), onclick: function () { copy(r.join); } }), h('button', { class: 'btn pri', text: 'OK', onclick: close })]; });\n    }).catch(function (e) { toast(e.message, 1); });\n  }\n  function perfTag(cpu, lag) { var bad = lag > 100 || cpu > 90; return h('span', { class: 'tag', title: bad ? D('overloaded') : '', style: bad ? 'color:#fca5a5' : '', text: (bad ? '⚠ ' : '') + D('cpuLbl') + ' ' + (cpu || 0) + '% · ' + D('lagLbl') + ' ' + (lag || 0) + 'ms' }); }\n  function nodeCard(n) {\n    var bst = !n.enabled ? 'disabled' : (n.online ? 'active' : 'expired'), btxt = !n.enabled ? D('n_disabled') : (n.online ? D('n_online') : D('n_offline'));\n    return h('div', { class: 'card cfg' },\n      h('div', { class: 'row' }, h('b', { text: (n.flag ? n.flag + ' ' : '') + n.name }), h('span', { class: 'badge b-' + bst, text: btxt }), h('span', { class: 'tag', text: n.host + ':' + (n.port_effective || n.port) + (n.tls === 'on' ? ' TLS' : '') + (n.port ? '' : ' (' + D('portAuto') + ')') }), protoTags(n.protos, n.edge ? PROTO_DEF.edge : PROTO_DEF.direct), h('span', { class: 'sp' }), h('span', { class: 'mut', text: D('lastSeen') + ': ' + ago(n.last_seen) })),\n      h('div', { class: 'row mut', style: 'margin-top:8px' }, h('span', { text: D('conns') + ': ' + n.connections }), h('span', { text: D('ips') + ': ' + n.unique_ips }), h('span', { text: D('traffic') + ': ' + fmtB(n.usage_total) }), h('button', { class: 'btn', text: 'RAM: ' + (n.ram_mb ? n.ram_mb + ' MB' : 'auto') + (n.online && n.mem_budget ? ' (using ' + n.mem_used + ' of ' + n.mem_budget + ')' : ''), onclick: function () { var v = window.prompt('RAM of this location server in MB (0 = detect)', n.ram_mb || ''); if (v === null) return; api('PATCH', '/nodes/' + n.id, { ram_mb: Number(v) || 0 }).then(function () { toast('saved'); return refresh(); }).catch(function (x) { toast(x.message, 1); }); } }), n.online ? perfTag(n.cpu, n.lag_ms) : null, n.version ? h('span', { text: 'v' + n.version }) : null, (!n.edge && n.listen_port && n.listen_port !== (n.port_effective || n.port)) ? h('span', { class: 'tag', text: '⚠ ' + D('portMismatch') + ' :' + n.listen_port }) : null, n.queue ? h('span', { text: D('queue') + ': ' + fmtB(n.queue) }) : null, h('span', { class: 'sp' }), n.ip ? h('span', { class: 'mono', text: n.ip }) : null),\n      h('div', { class: 'row', style: 'margin-top:10px' },\n        h('button', { class: 'btn sm', text: D('joinBtn'), onclick: function () { openJoin(n.id, n.name); } }), h('button', { class: 'btn sm', text: D('testBtn'), onclick: function (ev) { var b = ev.target; b.disabled = true; api('GET', '/nodes/' + n.id + '/check').then(function (r) { b.disabled = false; modal(D('testBtn') + ' · ' + n.name, h('div', { class: 'mut', text: (r.good ? '✅ ' : '❌ ') + r.text }), function (close) { return [h('button', { class: 'btn pri', text: 'OK', onclick: close })]; }); }).catch(function (e) { b.disabled = false; toast(e.message, 1); }); } }), h('span', { class: 'sp' }),\n        h('button', { class: 'btn sm', text: n.enabled ? D('disable') : D('enable'), onclick: function () { act(api('PATCH', '/nodes/' + n.id, { enabled: !n.enabled })); } }),\n        h('button', { class: 'btn sm', text: D('edit'), onclick: function () { var f = nodeForm(n); modal(D('edit') + ' · ' + n.name, f, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { var b; try { b = f.collect(); } catch (er) { return toast(er.message, 1); } act(api('PATCH', '/nodes/' + n.id, b)); close(); } })]; }); } }),\n        h('button', { class: 'btn sm', text: D('rotate'), onclick: function () { if (confirm(D('confirmRotate'))) api('PATCH', '/nodes/' + n.id, { rotate_token: true }).then(function () { return refresh(); }).then(function () { openJoin(n.id, n.name); }).catch(function (e) { toast(e.message, 1); }); } }),\n        h('button', { class: 'btn sm dan', text: D('del'), onclick: function () { if (confirm(D('confirmDel'))) act(api('DELETE', '/nodes/' + n.id)); } })));\n  }\n  function openNodeCreate() {\n    var f = nodeForm(null);\n    modal(D('addLoc'), f, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri', text: D('save'), onclick: function () { var b; try { b = f.collect(); } catch (er) { return toast(er.message, 1); } api('POST', '/nodes', b).then(function (r) { close(); return refresh().then(function () { openJoin(r.node.id, r.node.name); }); }).catch(function (e) { toast(e.message, 1); }); } })]; });\n  }\n  function openConvert() {\n    var ta = h('textarea', { rows: 4, dir: 'ltr', placeholder: 'nx1.…', style: 'width:100%' }), addr = h('input', { dir: 'ltr', placeholder: 'https://other-main.example.com' }), conf = h('input', { dir: 'ltr', placeholder: 'CONVERT' });\n    var f = h('div', { class: 'form' }, h('div', { class: 'mut', text: D('convWarn') }), field('JOIN', ta), field(D('convAddr'), addr), field(D('convType'), conf));\n    modal(D('convTitle'), f, function (close) { return [h('button', { class: 'btn', text: D('cancel'), onclick: close }), h('button', { class: 'btn pri dan', text: D('convGo'), onclick: function () {\n      api('POST', '/convert', { join: ta.value, addr: addr.value, confirm: conf.value }).then(function () { close(); document.body.innerHTML = '<div style=\"padding:40px;font:16px system-ui;color:#e8e6ff;background:#080514;min-height:100vh\">' + D('convDone') + '</div>'; }).catch(function (e) { toast(e.message, 1); });\n    } })]; });\n  }\n  function convertCard() { return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { text: D('convTitle') }), h('span', { class: 'sp' }), h('button', { class: 'btn sm dan', text: D('convBtn'), onclick: openConvert })), h('div', { class: 'mut', style: 'margin-top:8px', text: D('convHint') })); }\n  function locationsBody() {\n    var nd = (S.nodes && S.nodes.nodes) || [], online = nd.filter(function (n) { return n.online; }).length;\n    return h('div', null,\n      h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { text: D('t_locations') }), h('span', { class: 'tag', text: '1 + ' + nd.length }), h('span', { class: 'mut', text: online + '/' + nd.length + ' ' + D('n_online') }), h('span', { class: 'sp' }), h('button', { class: 'btn pri sm', text: '＋ ' + D('addLoc'), onclick: openNodeCreate })), h('div', { class: 'mut', style: 'margin-top:8px', text: D('locHint') })),\n      h('div', { class: 'card cfg' }, h('div', { class: 'row' }, h('b', { text: '⭐ ' + D('primaryLoc') }), h('span', { class: 'badge b-active', text: D('n_online') }), h('span', { class: 'sp' }), (S.nodes && S.nodes.primary_perf) ? perfTag(S.nodes.primary_perf.cpu, S.nodes.primary_perf.lag_ms) : null, h('span', { class: 'mono', text: (S.nodes && S.nodes.primary_host) || location.host }), h('button', { class: 'btn sm', text: D('edit'), onclick: openPrimaryEdit })), primaryTags()),\n      nd.length ? nd.map(nodeCard) : h('div', { class: 'mut', text: D('noLocs') }), convertCard());\n  }\n  function overviewBody(d) {\n    var logs = (S.logs || []).slice(0, 6);\n    return h('div', null,\n      h('div', { class: 'card hero-card' }, h('div', { class: 'logo', html: NxUI.logo(64) }), h('h2', { text: D('welcome') }), h('p', { text: D('welcomeSub') })),\n      h('div', { class: 'cols' },\n        h('div', { class: 'card' }, h('b', { text: D('t_traffic') }), areaChart(d.hourly)),\n        h('div', { class: 'card' }, h('b', { text: D('recentAct') }), logs.length ? logs.map(function (x, i) { var e = h('div', { class: 'log ' + x.level }, h('small', { text: new Date(x.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }), x.message); e.style.setProperty('--i', i); return e; }) : h('div', { class: 'mut', style: 'margin-top:8px', text: D('none_yet') }),\n          h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn pri sm', text: '＋ ' + D('create'), onclick: openCreate }), h('button', { class: 'btn sm', text: '＋ ' + D('g_create'), onclick: openGroupCreate })))));\n  }\n\n  function setTab(t) { S.tab = t; S.animate = true; NxUI.warp(520); render(); loadExtra().then(function () { render(); }); }\n  function placeInd() {\n    var tabs = document.querySelector('.tabs'); if (!tabs) return; var on = tabs.querySelector('.tab.on'), ind = tabs.querySelector('.ind'); if (!on || !ind) return;\n    var to = { l: on.offsetLeft, w: on.offsetWidth };\n    if (S.indPrev) { ind.style.transition = 'none'; ind.style.left = S.indPrev.l + 'px'; ind.style.width = S.indPrev.w + 'px'; ind.getBoundingClientRect(); ind.style.transition = ''; requestAnimationFrame(function () { ind.style.left = to.l + 'px'; ind.style.width = to.w + 'px'; }); }\n    else { ind.style.left = to.l + 'px'; ind.style.width = to.w + 'px'; }\n    S.indPrev = to;\n  }\n  function stagger(el) { Array.prototype.forEach.call(el.children, function (c, i) { c.style.setProperty('--i', i); }); el.classList.add('stag'); return el; }\n\n  function view() {\n    var d = S.data;\n    if (!d) return h('div', { class: 'wrap' }, h('div', { class: 'grid stats' }, [1, 2, 3, 4, 5, 6].map(function () { return h('div', { class: 'sk', style: 'height:78px' }); })), h('div', { class: 'sk', style: 'height:320px' }));\n    var st = d.stats, anim = S.animate; S.animate = false;\n    var themeDots = h('div', { class: 'themes' }, Object.keys(NxFX.themes).map(function (k) { return h('button', { class: 'dot-theme' + (NxFX.theme() === k ? ' on' : ''), title: k, style: '--a:' + NxFX.themes[k][0] + ';--b:' + NxFX.themes[k][1], onclick: function () { NxFX.theme(k); NxUI.warp(700); render(); } }); }));\n    var nav = h('div', { class: 'nav' }, h('div', { class: 'in' },\n      h('div', { class: 'brandrow' }, h('span', { class: 'logo', html: NxUI.logo(40) }), h('div', null, h('h1', { class: 'wordmark', text: 'NOXEN' }), h('div', { class: 'tagline', text: D('tagline') }))),\n      h('span', { class: 'sp' }), themeDots,\n      h('button', { class: 'btn sm', title: D('palette'), onclick: function () { NxFX.openPalette(); } }, h('span', { html: '<svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" aria-hidden=\"true\"><circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/></svg>', style: 'display:inline-flex' }), h('kbd', { text: 'Ctrl K' })),\n      h('button', { class: 'btn sm', text: D('lang'), onclick: function () { lang = lang === 'fa' ? 'en' : 'fa'; localStorage.setItem('nx_lang', lang); render(); } }),\n      h('button', { class: 'btn sm', text: '🔑', title: D('pw_icon'), 'aria-label': D('pw_icon'), onclick: openPwModal }),\n      h('a', { class: 'btn sm dan', text: D('logout'), href: BASE + '/logout' })));\n    var stats = stagger(h('div', { class: 'grid stats' }, [[st.active_connections, D('conns')], [fmtB(st.total_bytes), D('traffic')], [st.links_count, D('configs')], [st.active_links, D('active')], [st.subs_count, D('groups')], [fmtUp(st.uptime), D('uptime')]].map(function (x) { return h('div', { class: 'stat' }, h('i', { class: 'gl' }), h('b', { text: String(x[0]) }), h('span', { text: x[1] })); })));\n    var tabs = h('div', { class: 'tabs' }, h('span', { class: 'ind' }), TABS.map(function (t) { return h('button', { class: 'tab' + (S.tab === t ? ' on' : ''), onclick: function () { if (S.tab !== t) setTab(t); } }, h('i', { text: ICON[t] }), D('t_' + t)); }));\n    var body;\n    if (S.tab === 'overview') body = stagger(overviewBody(d));\n    else if (S.tab === 'configs') {\n      var sel = S.bulkSel || (S.bulkSel = {}); var selIds = Object.keys(sel).filter(function (id) { return d.links.some(function (l) { return l.uuid === id; }); });\n      var bar = h('div', { class: 'row', style: 'margin-bottom:2px;flex-wrap:wrap;gap:6px' },\n        h('button', { class: 'btn pri', text: '＋ ' + D('create'), onclick: openCreate }),\n        h('span', { class: 'sp' }),\n        selIds.length ? h('span', { class: 'mut', text: selIds.length + ' selected' }) : null,\n        selIds.length ? h('button', { class: 'btn', text: 'Enable', onclick: function () { bulkAct('enable'); } }) : null,\n        selIds.length ? h('button', { class: 'btn', text: 'Disable', onclick: function () { bulkAct('disable'); } }) : null,\n        selIds.length ? h('button', { class: 'btn', text: 'Reset usage', onclick: function () { bulkAct('reset_usage'); } }) : null,\n        selIds.length ? h('button', { class: 'btn', text: '+30 days', onclick: function () { bulkAct('extend_days', { days: 30 }); } }) : null,\n        selIds.length ? h('button', { class: 'btn', text: 'Delete', onclick: function () { if (window.confirm('Delete ' + selIds.length + ' config(s)? This cannot be undone.')) bulkAct('delete'); } }) : null,\n        d.links.length ? h('button', { class: 'btn', text: selIds.length === d.links.filter(function (l) { return !l.is_default; }).length ? 'Clear selection' : 'Select all', onclick: function () { var all = {}; if (selIds.length !== d.links.filter(function (l) { return !l.is_default; }).length) d.links.forEach(function (l) { if (!l.is_default) all[l.uuid] = 1; }); S.bulkSel = all; render(); } }) : null);\n      body = stagger(h('div', null, bar, d.links.length ? d.links.map(linkCard) : h('div', { class: 'mut', text: D('none_yet') })));\n    }\n    else if (S.tab === 'plans') body = stagger(h('div', null, h('div', { class: 'row', style: 'margin-bottom:2px' }, h('button', { class: 'btn pri', text: '＋ ' + D('pl_create'), onclick: openPlanCreate })), (d.plans || []).length ? d.plans.map(planCard) : h('div', { class: 'mut', text: D('pl_none') })));\n    else if (S.tab === 'groups') body = stagger(h('div', null, h('div', { class: 'row', style: 'margin-bottom:2px' }, h('button', { class: 'btn pri', text: '＋ ' + D('g_create'), onclick: openGroupCreate })), d.subs.length ? d.subs.map(groupCard) : h('div', { class: 'mut', text: D('none_yet') })));\n    else if (S.tab === 'exits') body = stagger(h('div', null, freeRow(), h('div', { class: 'row' }, h('button', { class: 'btn pri', text: '＋ ' + D('x_add'), onclick: openExitAdd })), h('div', { class: 'mut', text: D('exit_h') }), (S.exits || []).length ? S.exits.map(exitCard) : h('div', { class: 'mut', text: D('x_none') })));\n    else if (S.tab === 'server') body = serverTab();\n    else if (S.tab === 'protect') body = serverTab(true);\n    else if (S.tab === 'live') {\n      var c = S.conns || { connections: [] };\n      body = h('div', { class: 'card' }, c.connections.length ? h('table', null, h('tr', null, [D('ip'), D('sessions'), D('bytes'), D('cfgs'), D('transport'), D('since')].map(function (x) { return h('th', { text: x }); })), c.connections.map(function (r, i) { var tr = h('tr', { class: 'rowin' }, h('td', { class: 'mono', text: r.ip }), h('td', { text: String(r.sessions) }), h('td', { text: fmtB(r.bytes) }), h('td', { text: r.labels.join(', ') }), h('td', { text: r.transports.join(', ') }), h('td', { text: fmtDate(r.connected_at) })); tr.style.setProperty('--i', i); return tr; })) : h('div', { class: 'mut', text: D('none_yet') }));\n    } else if (S.tab === 'activity') {\n      body = h('div', { class: 'card' }, (S.logs && S.logs.length) ? S.logs.map(function (x, i) { var e = h('div', { class: 'log ' + x.level }, h('small', { text: new Date(x.time).toLocaleTimeString() }), x.message); e.style.setProperty('--i', Math.min(i, 14)); return e; }) : h('div', { class: 'mut', text: D('none_yet') }));\n    } else if (S.tab === 'traffic') body = h('div', { class: 'card' }, h('div', { class: 'mut', text: D('recent') }), areaChart(d.hourly));\n    else if (S.tab === 'locations') body = stagger(locationsBody());\n    else if (S.tab === 'gate') body = stagger(gateBody());\n    else {\n      var ta = h('textarea', { rows: 6, placeholder: '{ \"links\": {...}, \"subs\": {...} }' });\n      body = h('div', { class: 'card' }, h('div', { class: 'row' }, h('a', { class: 'btn', text: D('export'), href: API + '/export', download: 'export.json' })), h('div', { class: 'mut', style: 'margin:14px 0 6px', text: 'پشتیبان کامل (مشتریان، لینک‌ها، لوکیشن‌ها، کلیدها و رمز) · Full backup: customers, links, locations, keys, password. Keep it private.' }), h('div', { class: 'row' }, h('a', { class: 'btn pri', text: 'دانلود · Full backup', href: API + '/full-backup', download: 'noxen-full-backup.json' })), h('div', { class: 'mut', style: 'margin:14px 0 6px', text: 'بازگردانی · Restore a full backup (replaces everything, then restarts)' }), h('input', { type: 'file', accept: '.json', onchange: function (e) { var f = e.target.files[0]; if (!f || !window.confirm('Replace ALL data with this backup and restart?')) return; var r = new FileReader(); r.onload = function () { var j; try { j = JSON.parse(r.result); } catch (x) { return toast('invalid JSON', 1); } api('POST', '/restore', j).then(function () { toast('Restored. Restarting, sign in again in a few seconds.'); setTimeout(function () { location.reload(); }, 8000); }).catch(function (x) { toast(x.message || 'restore failed', 1); }); }; r.readAsText(f); } }), h('div', { class: 'mut', style: 'margin:14px 0 6px', text: D('imp') }), ta,\n        h('div', { class: 'row', style: 'margin-top:9px' }, h('input', { type: 'file', accept: '.json,application/json', style: 'max-width:260px', onchange: function (e) { var f = e.target.files[0]; if (!f) return; var r = new FileReader(); r.onload = function () { ta.value = String(r.result); }; r.readAsText(f); } }), h('span', { class: 'sp' }),\n          h('button', { class: 'btn pri', text: D('doImport'), onclick: function () { var j; try { j = JSON.parse(ta.value); } catch (e) { return toast('invalid JSON', 1); } api('POST', '/import', j).then(function (r) { toast(D('imported') + ': ' + r.imported_links + ' / ' + r.imported_subs); ta.value = ''; return refresh(); }).catch(function (e) { toast(e.message, 1); }); } })));\n    }\n    var frag = document.createDocumentFragment();\n    frag.appendChild(nav); frag.appendChild(h('div', { class: 'wrap' + (anim ? ' anim' : '') }, stats, tabs, h('div', { class: 'pane' }, body)));\n    return frag;\n  }\n  function render() {\n    document.documentElement.lang = lang; document.documentElement.dir = document.body.dir = lang === 'fa' ? 'rtl' : 'ltr';\n    if (document.querySelector('.modal')) return; // never rebuild under an open dialog\n    var y = window.scrollY; app.textContent = ''; app.appendChild(view()); window.scrollTo(0, y); placeInd(); if (window.NxFX && NxFX.replay) setTimeout(NxFX.replay, 30);\n  }\n  function loadExtra() {\n    var ps = [];\n    if (S.tab === 'live') ps.push(api('GET', '/connections').then(function (r) { S.conns = r; }));\n    if (S.tab === 'activity' || S.tab === 'overview') ps.push(api('GET', '/activity').then(function (r) { S.logs = r.logs; }));\n    if (S.tab === 'gate') ps.push(fetch('/health', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { if (r.status === 401 || r.status === 302) throw new Error('login'); return r.json(); }).then(function (j) { S.gate = j; }).catch(function (e) { S.gate = { error: e.message }; }));\n    return Promise.all(ps).catch(function () {});\n  }\n  // the screen is redrawn on a timer: never do that while the person is filling something in\n  document.addEventListener('input', function (e) { if (e.target && e.target.setAttribute) e.target.setAttribute('data-typed', '1'); });\n  function busy() {\n    var el = document.activeElement;\n    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;\n    if (document.querySelector('textarea, input[type=password]')) return true;\n    return [].some.call(document.querySelectorAll('input[data-typed]'), function (i) { return i.value !== ''; });\n  }\n  function refresh(auto) { return Promise.all([api('GET', '/overview'), api('GET', '/nodes').catch(function () { return S.nodes; }), api('GET', '/exits').catch(function () { return { exits: S.exits }; })]).then(function (r) { S.data = r[0]; S.nodes = r[1]; S.exits = r[2].exits; return loadExtra(); }).then(function () { if (!(auto && busy())) render(); }); }\n\n  NxFX.palette(function () {\n    var d = S.data, items = [], both = function (k) { return (DICT.en[k] || '') + ' ' + (DICT.fa[k] || ''); };\n    TABS.forEach(function (t) { items.push({ t: D('t_' + t), h: 'tab', k: both('t_' + t), i: ICON[t], run: function () { setTab(t); } }); });\n    items.push({ t: D('create'), h: D('t_configs'), k: both('create'), i: '＋', run: openCreate }); items.push({ t: D('g_create'), h: D('t_groups'), k: both('g_create'), i: '❂', run: openGroupCreate });\n    (d ? d.links : []).forEach(function (l) { items.push({ t: l.label, h: D('copyLink'), i: '⧉', run: function () { copy(l.vless_link); } }); items.push({ t: l.label, h: D('copySub'), i: '⧉', run: function () { copy(origin + l.sub_path); } }); items.push({ t: l.label, h: D('qr'), i: '▦', run: function () { openQr(l.label, l.vless_link); } }); });\n    Object.keys(NxFX.themes).forEach(function (k) { items.push({ t: D('pal_theme') + ': ' + k, h: 'theme', i: '◐', run: function () { NxFX.theme(k); NxUI.warp(700); render(); } }); });\n    items.push({ t: D('pal_lang'), h: DICT[lang].lang, k: both('pal_lang') + ' language', i: 'A', run: function () { lang = lang === 'fa' ? 'en' : 'fa'; localStorage.setItem('nx_lang', lang); render(); } });\n    items.push({ t: D('pal_warp'), h: 'noxen.warp()', k: both('pal_warp') + ' warp', i: '🚀', run: function () { NxUI.warp(1600); } });\n    items.push({ t: D('pw_icon'), h: '', k: both('pw_icon') + ' password', i: '🔑', run: function () { openPwModal(); } });\n    items.push({ t: D('logout'), h: '', k: both('logout'), i: '⏻', run: function () { location.href = BASE + '/logout'; } });\n    return items;\n  });\n  NxFX.splash();\n  render();\n  refresh().catch(function (e) { app.textContent = e.message; });\n  setInterval(function () { if (!document.hidden && !busy()) refresh(true).catch(function () {}); }, 8000);\n})();\n</script></body></html>","subPage":"<!doctype html>\n<!-- NOXEN · signal through everything · hello, curious human (or machine) -->\n<html lang=\"fa\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"theme-color\" content=\"#03020a\"><title>NOXEN · Subscription</title><link rel=\"icon\" href=\"/favicon.ico\" sizes=\"any\"><link rel=\"apple-touch-icon\" href=\"/_nx/logo.png\"><link rel=\"stylesheet\" href=\"/_nx/ui.css\"><style>.sp{max-width:580px;margin:0 auto;padding:6px 14px 70px;position:relative;overflow-x:hidden;overflow-x:clip}\n.rv{opacity:0;transform:translateY(24px) scale(.98);animation:up .85s var(--ease) forwards;animation-delay:calc(var(--d,0) * 85ms)}\n@keyframes up{to{opacity:1;transform:none}}\n.greet{text-align:center;margin:4px 0 0}.greet small{display:block;color:var(--mut);font-size:11px;letter-spacing:.3em;text-transform:uppercase}\n.name{font-size:28px;font-weight:800;margin:2px 0;background:linear-gradient(90deg,#fff 0%,#c9b8ff 25%,#7ee7ff 50%,#f9a8d4 75%,#fff 100%);background-size:260% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shine 7s linear infinite}\n@keyframes shine{to{background-position:-260% 0}}\n.chips{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:10px 0 2px}\n.chip{display:inline-flex;align-items:center;gap:8px;padding:5px 13px;border-radius:999px;font-size:12px;border:1px solid var(--line);background:rgba(20,14,48,.55);backdrop-filter:blur(10px)}\n.chip.ok{color:var(--ok);border-color:rgba(52,211,153,.4)}.chip.bad{color:var(--err);border-color:rgba(251,113,133,.45)}.chip.idle{color:var(--mut)}.chip.warn{color:var(--warn);border-color:rgba(251,191,36,.45)}\n.dot{width:8px;height:8px;border-radius:50%;background:currentColor;position:relative;flex:none}\n.dot::after{content:\"\";position:absolute;inset:-4px;border-radius:50%;border:2px solid currentColor;animation:ripple 1.9s ease-out infinite}\n.chip.idle .dot::after{animation:none;opacity:0}\n@keyframes ripple{from{transform:scale(.4);opacity:.95}to{transform:scale(2);opacity:0}}\n/* gauge */\n.gauge{position:relative;width:250px;height:250px;margin:18px auto 8px}\n.gauge .arc{position:absolute;inset:0;transform:rotate(-90deg);overflow:visible;filter:drop-shadow(0 0 14px rgba(139,92,246,.65))}\n.gauge .prog{transition:stroke-dashoffset 2s cubic-bezier(.22,1,.36,1),stroke .6s}\n.gauge svg{display:block}.gauge .arc{width:100%;height:100%}.gauge .ticks{position:absolute;inset:7px;width:calc(100% - 14px);height:calc(100% - 14px);animation:spin 90s linear infinite;opacity:.7}\n.orbit{position:absolute;border-radius:50%;border:1px dashed rgba(160,140,255,.25);animation:spin var(--t) linear infinite}\n.orbit i{position:absolute;top:-4.5px;left:50%;width:9px;height:9px;margin-left:-4.5px;border-radius:50%;background:var(--c);box-shadow:0 0 14px 4px var(--c)}\n@keyframes spin{to{transform:rotate(360deg)}}\n.core{position:absolute;inset:38px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 30%,rgba(139,92,246,.4),rgba(6,4,22,.9) 72%);box-shadow:inset 0 0 44px rgba(34,211,238,.16),0 0 70px -12px rgba(139,92,246,.8)}\n.core .planet{animation:float 6s ease-in-out infinite;margin-bottom:2px}\n.core .pct{font-size:38px;font-weight:800;line-height:1.05;direction:ltr}\n.core .lbl{font-size:10px;color:var(--mut);letter-spacing:.2em}\n.gauge.crit .core{box-shadow:inset 0 0 44px rgba(251,113,133,.25),0 0 70px -12px rgba(251,113,133,.8)}\n.gauge.crit .pct{animation:throb 1.1s ease-in-out infinite}\n@keyframes throb{50%{transform:scale(1.08);color:#ffb3bf}}\n/* tiles */\n.tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0}\n.tile{padding:13px 12px;text-align:center;border-radius:16px;position:relative;overflow:hidden;background:linear-gradient(160deg,rgba(40,28,92,.55),rgba(12,9,32,.62));border:1px solid var(--line);transition:transform .25s var(--ease),border-color .25s}\n.tile:hover{transform:translateY(-3px);border-color:rgba(190,170,255,.45)}\n.tile::before{content:\"\";position:absolute;inset:0;background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.07) 50%,transparent 70%);transform:translateX(-120%);animation:sweep 6s ease-in-out infinite;animation-delay:calc(var(--d,0) * 700ms)}\n@keyframes sweep{60%,100%{transform:translateX(120%)}}\n.tile span{display:block;color:var(--mut);font-size:11px;letter-spacing:.06em}.tile b{display:block;font-size:20px;margin-top:3px;direction:ltr;font-variant-numeric:tabular-nums}\n.pbar{height:10px;border-radius:99px;background:rgba(6,4,22,.8);border:1px solid rgba(160,140,255,.14);overflow:hidden;margin:8px 0 4px}\n.pbar i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,var(--cy),var(--vio),var(--pk));background-size:200% 100%;animation:flow 3s linear infinite;transition:width 1.8s var(--ease)}\n@keyframes flow{to{background-position:-200% 0}}\n.cap{display:flex;justify-content:space-between;color:var(--mut);font-size:11px}\n/* alerts */\n.al{display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:16px;margin:12px 0;border:1px solid;animation:up .7s var(--ease) both}\n.al.bad{background:rgba(251,113,133,.1);border-color:rgba(251,113,133,.4);color:#ffc7d0}.al.warn{background:rgba(251,191,36,.09);border-color:rgba(251,191,36,.4);color:#ffe3a1}.al.off{background:rgba(160,140,255,.08);border-color:var(--line);color:var(--mut)}\n.al .ic{font-size:22px;animation:throb 1.6s ease-in-out infinite}.al .tx{flex:1}.al b{display:block}\n/* steps + apps */\n.sec{margin:16px 0 8px;font-size:13px;color:var(--mut);letter-spacing:.14em;text-transform:uppercase;display:flex;align-items:center;gap:10px}.sec::after{content:\"\";flex:1;height:1px;background:linear-gradient(90deg,var(--line),transparent)}\n.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;position:relative}\n.step{padding:11px 8px;text-align:center;border-radius:14px;border:1px solid var(--line);background:rgba(20,14,48,.5);font-size:12px;transition:all .5s var(--ease);opacity:.55}\n.step em{display:flex;margin:0 auto 6px;width:28px;height:28px;border-radius:50%;align-items:center;justify-content:center;font-style:normal;font-weight:700;background:rgba(139,92,246,.2);border:1px solid var(--line)}\n.step.on{opacity:1;transform:translateY(-4px);border-color:rgba(34,211,238,.6);box-shadow:0 10px 30px -12px rgba(34,211,238,.7)}.step.on em{background:linear-gradient(135deg,var(--vio),var(--cy));border-color:transparent}\n.plats{display:flex;gap:6px;overflow-x:auto;margin:10px 0;scrollbar-width:none}.plats::-webkit-scrollbar{display:none}\n.plat{flex:none}.app{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;border:1px solid var(--line);background:rgba(20,14,48,.5);margin-bottom:8px;transition:all .25s var(--ease)}\n.app:hover{border-color:rgba(190,170,255,.45);transform:translateX(calc(4px * var(--dir,1)))}.app .an{font-weight:700;flex:1}.app .am{display:flex;gap:6px;flex-wrap:wrap}\n.btn.shine{position:relative;overflow:hidden}.btn.shine::after{content:\"\";position:absolute;inset:0;background:linear-gradient(110deg,transparent 35%,rgba(255,255,255,.35) 50%,transparent 65%);transform:translateX(-130%);animation:sweep 3.4s ease-in-out infinite}\n/* link + qr */\n.urlbox{display:flex;gap:8px;align-items:center}.urlbox input{direction:ltr;text-align:left;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}\n.seg{display:inline-flex;border:1px solid var(--line);border-radius:12px;overflow:hidden;margin:6px 0 10px}.seg button{border:0;background:transparent;color:var(--mut);padding:6px 14px;font:inherit;font-size:12px;cursor:pointer;transition:all .25s}.seg button.on{background:linear-gradient(135deg,rgba(124,58,237,.9),rgba(34,211,238,.7));color:#fff}\n.qrw{position:relative;display:inline-block;border-radius:16px;overflow:hidden;animation:pop .6s var(--ease) both}.qrw .qr{display:block;margin:0}\n.qrw::after{content:\"\";position:absolute;left:0;right:0;height:3px;top:0;background:linear-gradient(90deg,transparent,#22d3ee,transparent);box-shadow:0 0 18px 5px rgba(34,211,238,.8);animation:scan 2.6s ease-in-out infinite}\n@keyframes scan{0%,100%{top:2%}50%{top:96%}}@keyframes pop{from{opacity:0;transform:scale(.85) rotate(-2deg)}to{opacity:1;transform:none}}\ndetails.more{margin-top:12px}details.more summary{cursor:pointer;color:var(--mut);font-size:13px;list-style:none}details.more summary::before{content:\"▸ \";transition:transform .2s;display:inline-block}details.more[open] summary::before{transform:rotate(90deg)}\n.kvs{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin-top:10px;font-size:13px}.kvs span{color:var(--mut)}.kvs b{direction:ltr;text-align:start;font-weight:600}\n.foot{text-align:center;color:var(--mut);font-size:12px;margin-top:22px;display:flex;flex-direction:column;gap:8px;align-items:center}\n.live{display:inline-flex;align-items:center;gap:6px;font-size:11px}.live i{width:6px;height:6px;border-radius:50%;background:var(--ok);animation:ripple 2s ease-out infinite}\n.lost{text-align:center;padding:40px 20px}.lost .planet{animation:drift 9s ease-in-out infinite;display:inline-block}@keyframes drift{0%,100%{transform:translate(-10px,0) rotate(-8deg)}50%{transform:translate(10px,-14px) rotate(8deg)}}\n.lost h2{margin:14px 0 4px}.fx{position:fixed;inset:0;z-index:90;pointer-events:none}\n[dir=rtl]{--dir:-1}\n@media (max-width:420px){.gauge{width:224px;height:224px}.core{inset:34px}.core .pct{font-size:34px}.name{font-size:23px}}\n@media (prefers-reduced-motion:reduce){.rv{opacity:1;transform:none}}\n\n.gauge,.gauge *{pointer-events:none}.greet{position:relative;z-index:3}\n</style></head><body><canvas id=\"galaxy\"></canvas><div id=\"app\"></div><script src=\"/_nx/galaxy.js\"></script><script src=\"/_nx/fx.js\"></script><script src=\"/_nx/qr.js\"></script><script>(function () {\n  'use strict';\n  var UUID = '__UUID__';\n  var DICT = {\n    en: { hello: 'Welcome back', used: 'Used', total: 'Total', left: 'Remaining', time: 'Time left', unlimited: 'Unlimited', never: 'No expiry', online: 'Connected', idle: 'Idle', devices: 'Devices', usage: 'DATA USED', nolimit: 'UNLIMITED',\n      s_active: 'Active', s_disabled: 'Disabled', s_expired: 'Expired', s_depleted: 'Data used up',\n      a_depleted: 'Your data is used up', a_depletedS: 'Contact support to top up and reconnect.', a_expired: 'Your subscription has expired', a_expiredS: 'Renew it to get back online.', a_disabled: 'This subscription is disabled', a_disabledS: 'Contact support for details.',\n      a_low: 'Running low on data', a_lowS: 'You have used most of your plan.', a_soon: 'Expiring soon', a_soonS: 'Renew before it ends to stay connected.', support: 'Contact support',\n      steps: 'GET CONNECTED', st1: 'Install an app', st2: 'Add your link', st3: 'Connect', apps: 'Apps for your device', dl: 'Download', add: 'Add to app', manual: 'OR ADD MANUALLY', subLink: 'Subscription link', cfgLink: 'Single config', copy: 'Copy', copied: 'Copied!', share: 'Share', qr: 'Scan with your phone',\n      more: 'Technical details', proto: 'Protocol', devLim: 'Device limit', exp: 'Expires', gone: 'Lost in space', goneS: 'This subscription does not exist or was removed.', live: 'Live · updates automatically', winN: 'Manual import: copy the link, then Add → From clipboard.', lang: 'فارسی', days: 'd' },\n    fa: { hello: 'خوش آمدید', used: 'مصرف‌شده', total: 'کل حجم', left: 'باقی‌مانده', time: 'زمان باقی‌مانده', unlimited: 'نامحدود', never: 'بدون انقضا', online: 'متصل', idle: 'آزاد', devices: 'دستگاه‌ها', usage: 'مصرف', nolimit: 'نامحدود',\n      s_active: 'فعال', s_disabled: 'غیرفعال', s_expired: 'منقضی شده', s_depleted: 'حجم تمام شده',\n      a_depleted: 'حجم شما تمام شده است', a_depletedS: 'برای تمدید با پشتیبانی تماس بگیرید.', a_expired: 'اشتراک شما منقضی شده است', a_expiredS: 'برای اتصال دوباره آن را تمدید کنید.', a_disabled: 'این اشتراک غیرفعال است', a_disabledS: 'برای اطلاعات بیشتر با پشتیبانی تماس بگیرید.',\n      a_low: 'حجم رو به اتمام است', a_lowS: 'بیشتر حجم بسته‌تان مصرف شده است.', a_soon: 'به‌زودی منقضی می‌شود', a_soonS: 'برای ادامهٔ اتصال قبل از پایان تمدید کنید.', support: 'ارتباط با پشتیبانی',\n      steps: 'شروع اتصال', st1: 'نصب برنامه', st2: 'افزودن لینک', st3: 'اتصال', apps: 'برنامه‌های مناسب دستگاه شما', dl: 'دانلود', add: 'افزودن به برنامه', manual: 'یا دستی اضافه کنید', subLink: 'لینک اشتراک', cfgLink: 'کانفیگ تکی', copy: 'کپی', copied: 'کپی شد!', share: 'اشتراک‌گذاری', qr: 'با گوشی اسکن کنید',\n      more: 'جزئیات فنی', proto: 'پروتکل', devLim: 'محدودیت دستگاه', exp: 'انقضا', gone: 'گم شده در فضا', goneS: 'این اشتراک وجود ندارد یا حذف شده است.', live: 'زنده · خودکار به‌روز می‌شود', winN: 'افزودن دستی: لینک را کپی کنید و از «افزودن از کلیپ‌بورد» استفاده کنید.', lang: 'English', days: 'روز' }\n  };\n  var lang = localStorage.getItem('nx_lang') || 'fa';\n  var D = function (k) { return DICT[lang][k] || k; };\n  var RM = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;\n  var root = document.getElementById('app');\n  var data = null, R = {}, plat = detect(), qrKind = 'sub', timers = [];\n  var origin = location.origin, subUrl = origin + '/sub/' + UUID;\n\n  function detect() { var u = navigator.userAgent || ''; return /android/i.test(u) ? 'android' : /iphone|ipad|ipod/i.test(u) ? 'ios' : /windows/i.test(u) ? 'windows' : /mac/i.test(u) ? 'mac' : 'android'; }\n  function h(tag, a) { var e = document.createElement(tag); if (a) for (var k in a) { var v = a[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null || c === false) continue; (Array.isArray(c) ? c : [c]).forEach(function (x) { e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); }); } return e; }\n  function iso(s) { return '\\u2066' + s + '\\u2069'; }\n  function fmtB(b) { b = Math.max(0, Number(b) || 0); var r; if (b < 1024) r = Math.round(b) + ' B'; else if (b < 1048576) r = (b / 1024).toFixed(1) + ' KB'; else if (b < 1073741824) r = (b / 1048576).toFixed(1) + ' MB'; else r = (b / 1073741824).toFixed(2) + ' GB'; return iso(r); }\n  function pad(n) { return (n < 10 ? '0' : '') + n; }\n  function fmtLeft(sec) { sec = Math.max(0, Math.floor(sec)); var d = Math.floor(sec / 86400), hh = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (d ? iso(String(d)) + ' ' + D('days') + ' · ' : '') + iso(pad(hh) + ':' + pad(m) + ':' + pad(s)); }\n  function ease(t) { return 1 - Math.pow(1 - t, 4); }\n  function countTo(el, to, fmt, dur) {\n    var from = el._v == null ? 0 : el._v; el._v = to;\n    if (RM || from === to) { el.textContent = fmt(to); return; }\n    var t0 = performance.now(); (function step(now) { var p = Math.min(1, (now - t0) / (dur || 1400)); el.textContent = fmt(from + (to - from) * ease(p)); if (p < 1 && el.isConnected) requestAnimationFrame(step); })(t0);\n  }\n  /* confetti burst in galaxy colours */\n  function confetti(x, y) {\n    if (RM) return; var c = h('canvas', { class: 'fx' }); c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);\n    var g = c.getContext('2d'), P = [], cols = ['#22d3ee', '#8b5cf6', '#f472b6', '#fbbf24', '#ffffff'];\n    for (var i = 0; i < 70; i++) { var a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 6; P.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 3, r: 1.5 + Math.random() * 3, c: cols[i % 5], l: 1 }); }\n    (function f() { g.clearRect(0, 0, c.width, c.height); var alive = 0; P.forEach(function (p) { p.x += p.vx; p.y += p.vy; p.vy += 0.18; p.vx *= 0.99; p.l -= 0.014; if (p.l > 0) { alive++; g.globalAlpha = p.l; g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.3); g.fill(); } }); if (alive) requestAnimationFrame(f); else c.remove(); })();\n  }\n  function copy(text, ev, btn) {\n    function ok() { if (btn) { var o = btn._o || (btn._o = btn.textContent); btn.textContent = '✓ ' + D('copied'); setTimeout(function () { btn.textContent = o; }, 1600); } if (ev) confetti(ev.clientX, ev.clientY); }\n    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, fb); else fb();\n    function fb() { var a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = text; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); ok(); } catch (e) {} a.remove(); }\n  }\n  function tilt(el) {\n    if (RM || !window.matchMedia('(hover:hover)').matches) return;\n    el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; el.style.transform = 'perspective(900px) rotateX(' + (-y * 7) + 'deg) rotateY(' + (x * 9) + 'deg)'; });\n    el.addEventListener('pointerleave', function () { el.style.transform = ''; });\n  }\n  var APPS = {\n    android: [['v2rayNG', 'https://github.com/2dust/v2rayNG/releases/latest', function (u, n) { return 'v2rayng://install-sub?url=' + encodeURIComponent(u) + '&name=' + encodeURIComponent(n); }], ['Hiddify', 'https://github.com/hiddify/hiddify-app/releases/latest', function (u, n) { return 'hiddify://import/' + u + '#' + encodeURIComponent(n); }]],\n    ios: [['Streisand', 'https://apps.apple.com/app/streisand/id6450534064', function (u) { return 'streisand://import/' + u; }], ['V2Box', 'https://apps.apple.com/app/v2box-v2ray-client/id6446814690', function (u, n) { return 'v2box://install-sub?url=' + encodeURIComponent(u) + '&name=' + encodeURIComponent(n); }]],\n    windows: [['v2rayN', 'https://github.com/2dust/v2rayN/releases/latest', null], ['Hiddify', 'https://github.com/hiddify/hiddify-app/releases/latest', function (u, n) { return 'hiddify://import/' + u + '#' + encodeURIComponent(n); }]],\n    mac: [['Hiddify', 'https://github.com/hiddify/hiddify-app/releases/latest', function (u, n) { return 'hiddify://import/' + u + '#' + encodeURIComponent(n); }], ['V2Box', 'https://apps.apple.com/app/v2box-v2ray-client/id6446814690', function (u, n) { return 'v2box://install-sub?url=' + encodeURIComponent(u) + '&name=' + encodeURIComponent(n); }]]\n  };\n  var PICON = { android: '🤖', ios: '🍎', windows: '🪟', mac: '💻' }, PNAME = { android: 'Android', ios: 'iOS', windows: 'Windows', mac: 'macOS' };\n\n  function clearTimers() { timers.forEach(clearInterval); timers = []; }\n  function build() {\n    clearTimers(); root.textContent = ''; R = {};\n    document.documentElement.lang = lang; document.documentElement.dir = document.body.dir = lang === 'fa' ? 'rtl' : 'ltr';\n    var sp = h('div', { class: 'sp' }); var d = 0;\n    function rv(el) { el.classList.add('rv'); el.style.setProperty('--d', d++); return el; }\n    sp.appendChild(rv(h('div', { class: 'pubhead' }, h('div', { class: 'brandrow' }, h('span', { class: 'logo', html: NxUI.logo(46) }), h('h1', { class: 'wordmark', text: 'NOXEN' })), h('div', { class: 'tagline', text: 'signal · through · everything' }))));\n    if (!data || data.state === 'notfound') {\n      sp.appendChild(rv(h('div', { class: 'card lost' }, h('div', { class: 'planet', html: NxUI.logo(96) }), h('h2', { text: D('gone') }), h('p', { class: 'mut', text: D('goneS') }), h('button', { class: 'btn sm', text: DICT[lang].lang, onclick: toggleLang }))));\n      root.appendChild(sp); return;\n    }\n    // greeting + chips\n    R.name = h('div', { class: 'name', text: data.name });\n    R.chipState = h('span', { class: 'chip' }, h('i', { class: 'dot' }), h('span'));\n    R.chipOnline = h('span', { class: 'chip idle' }, h('i', { class: 'dot' }), h('span'));\n    R.chipDev = h('span', { class: 'chip' });\n    sp.appendChild(rv(h('div', { class: 'greet' }, h('small', { text: D('hello') }), R.name, h('div', { class: 'chips' }, R.chipState, R.chipOnline, R.chipDev), h('button', { class: 'btn sm', style: 'margin-top:8px', text: DICT[lang].lang, onclick: toggleLang }))));\n    // alert slot\n    R.alert = h('div'); sp.appendChild(R.alert);\n    // gauge\n    var C = 2 * Math.PI * 100; R.C = C;\n    var ticks = ''; for (var i = 0; i < 72; i++) { var a = i * 5 * Math.PI / 180, r1 = i % 6 === 0 ? 112 : 116, r2 = 121; ticks += '<line x1=\"' + (125 + Math.cos(a) * r1) + '\" y1=\"' + (125 + Math.sin(a) * r1) + '\" x2=\"' + (125 + Math.cos(a) * r2) + '\" y2=\"' + (125 + Math.sin(a) * r2) + '\" stroke=\"rgba(190,170,255,' + (i % 6 === 0 ? .5 : .22) + ')\" stroke-width=\"' + (i % 6 === 0 ? 1.6 : 1) + '\"/>'; }\n    var defs = '<defs><linearGradient id=\"nxo\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#22d3ee\"/><stop offset=\".55\" stop-color=\"#8b5cf6\"/><stop offset=\"1\" stop-color=\"#f472b6\"/></linearGradient><linearGradient id=\"nxw\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#fbbf24\"/><stop offset=\"1\" stop-color=\"#fb7185\"/></linearGradient></defs>';\n    var svgs = '<svg class=\"ticks\" viewBox=\"0 0 250 250\">' + ticks + '</svg>' +\n      '<svg class=\"arc\" viewBox=\"0 0 250 250\">' + defs + '<circle cx=\"125\" cy=\"125\" r=\"100\" fill=\"none\" stroke=\"rgba(160,140,255,.16)\" stroke-width=\"11\"/>' +\n      '<circle class=\"prog\" cx=\"125\" cy=\"125\" r=\"100\" fill=\"none\" stroke=\"url(#nxo)\" stroke-width=\"11\" stroke-linecap=\"round\" stroke-dasharray=\"' + C + '\" stroke-dashoffset=\"' + C + '\"/></svg>';\n    R.pct = h('div', { class: 'pct', text: '0%' }); R.lbl = h('div', { class: 'lbl', text: D('usage') });\n    R.gauge = h('div', { class: 'gauge' }, h('div', { html: svgs, style: 'display:contents' }),\n      h('div', { class: 'orbit', style: 'inset:-16px;--t:16s;--c:#22d3ee' }, h('i')), h('div', { class: 'orbit', style: 'inset:-34px;--t:26s;--c:#f472b6;animation-direction:reverse' }, h('i')), h('div', { class: 'orbit', style: 'inset:-52px;--t:38s;--c:#fbbf24' }, h('i')),\n      h('div', { class: 'core' }, h('div', { class: 'planet', html: NxUI.logo(34) }), R.pct, R.lbl));\n    R.prog = R.gauge.querySelector('.prog');\n    sp.appendChild(rv(R.gauge));\n    // tiles\n    R.tUsed = h('b', { text: '0' }); R.tTotal = h('b', { text: '-' }); R.tLeft = h('b', { text: '-' }); R.tTime = h('b', { text: '-' });\n    var tiles = h('div', { class: 'tiles' }, [[D('used'), R.tUsed], [D('total'), R.tTotal], [D('left'), R.tLeft], [D('time'), R.tTime]].map(function (x, i) { var t = h('div', { class: 'tile', style: '--d:' + i }, h('span', { text: x[0] }), x[1]); tilt(t); return t; }));\n    sp.appendChild(rv(tiles));\n    R.pbar = h('i'); R.capL = h('span'); R.capR = h('span');\n    R.expBox = h('div', { class: 'card', style: 'padding:12px 14px' }, h('div', { class: 'cap' }, R.capL, R.capR), h('div', { class: 'pbar' }, R.pbar));\n    sp.appendChild(rv(R.expBox));\n    // connect section\n    var connect = h('div'); R.connect = connect; sp.appendChild(connect);\n    // footer\n    sp.appendChild(rv(h('div', { class: 'foot' }, h('a', { class: 'btn sm', id: 'sup', text: '💬 ' + D('support'), target: '_blank', rel: 'noopener', style: 'display:none' }), h('span', { class: 'live' }, h('i'), D('live')))));\n    root.appendChild(sp); R.sup = sp.querySelector('#sup'); R.sp = sp; R.d = d;\n    var step = 0; timers.push(setInterval(function () { var st = sp.querySelectorAll('.step'); if (!st.length) return; st.forEach(function (s, i) { s.classList.toggle('on', i === step % 3); }); step++; }, 2200));\n    timers.push(setInterval(tick, 1000));\n    buildConnect(); update(true);\n  }\n  function buildConnect() {\n    var c = R.connect; c.textContent = ''; var d = R.d, n = 0;\n    function rv(el) { el.classList.add('rv'); el.style.setProperty('--d', d + (n++)); return el; }\n    if (!data.config) return;\n    c.appendChild(rv(h('div', { class: 'sec', text: D('steps') })));\n    c.appendChild(rv(h('div', { class: 'steps' }, [['1', D('st1')], ['2', D('st2')], ['3', D('st3')]].map(function (s) { return h('div', { class: 'step' }, h('em', { text: s[0] }), s[1]); }))));\n    var tabs = h('div', { class: 'plats' }), list = h('div');\n    function draw() {\n      tabs.textContent = ''; Object.keys(APPS).forEach(function (k) { tabs.appendChild(h('button', { class: 'tab plat' + (k === plat ? ' on' : ''), text: PICON[k] + ' ' + PNAME[k], onclick: function () { plat = k; draw(); } })); });\n      list.textContent = ''; APPS[plat].forEach(function (a) { var dp = a[2] ? a[2](subUrl, data.name) : null; list.appendChild(h('div', { class: 'app' }, h('span', { class: 'an', text: a[0] }), h('div', { class: 'am' }, h('a', { class: 'btn sm', href: a[1], target: '_blank', rel: 'noopener', text: '⬇ ' + D('dl') }), dp ? h('a', { class: 'btn pri sm shine', href: dp, text: '＋ ' + D('add') }) : null))); });\n      if (plat === 'windows') list.appendChild(h('div', { class: 'mut', text: D('winN') }));\n    }\n    draw(); c.appendChild(rv(h('div', { class: 'sec', text: D('apps') }))); c.appendChild(rv(tabs)); c.appendChild(rv(list));\n    // manual: link + qr\n    var inp = h('input', { readonly: 'readonly', value: subUrl, onclick: function () { this.select(); } });\n    var cpy = h('button', { class: 'btn pri', text: D('copy'), onclick: function (e) { copy(subUrl, e, cpy); } });\n    var shr = navigator.share ? h('button', { class: 'btn', text: '↗', title: D('share'), onclick: function () { navigator.share({ title: 'NOXEN · ' + data.name, url: subUrl }).catch(function () {}); } }) : null;\n    var cfgBtn = h('button', { class: 'btn sm', style: 'margin-top:8px', text: '⧉ ' + D('cfgLink'), onclick: function (e) { copy(data.config, e, cfgBtn); } });\n    var qrHost = h('div', { style: 'text-align:center' });\n    function drawQr() { qrHost.textContent = ''; var wrap = h('div', { class: 'qrw' }); var q = h('div', { class: 'qr' }); try { q.innerHTML = NxQR.svg(qrKind === 'sub' ? subUrl : data.config, { size: 220 }); } catch (e) { q.textContent = e.message; } wrap.appendChild(q); qrHost.appendChild(wrap); }\n    var seg = h('div', { class: 'seg' }); ['sub', 'cfg'].forEach(function (k) { seg.appendChild(h('button', { class: qrKind === k ? 'on' : '', text: k === 'sub' ? D('subLink') : D('cfgLink'), onclick: function () { qrKind = k; seg.querySelectorAll('button').forEach(function (b) { b.classList.remove('on'); }); this.classList.add('on'); drawQr(); } })); });\n    drawQr();\n    c.appendChild(rv(h('div', { class: 'sec', text: D('manual') })));\n    c.appendChild(rv(h('div', { class: 'card' }, h('div', { class: 'urlbox' }, inp, cpy, shr), cfgBtn, h('div', { style: 'text-align:center;margin-top:14px' }, h('div', { class: 'mut', text: D('qr') }), seg, qrHost))));\n    // technical details\n    var kv = h('div', { class: 'kvs' }); R.kv = kv;\n    c.appendChild(rv(h('details', { class: 'more card' }, h('summary', { text: D('more') }), kv)));\n  }\n  function setRing(pct, unl, bad) {\n    var off = R.C * (1 - (unl ? 1 : Math.min(1, Math.max(0, pct))));\n    R.prog.setAttribute('stroke', bad ? 'url(#nxw)' : 'url(#nxo)');\n    requestAnimationFrame(function () { R.prog.setAttribute('stroke-dashoffset', off); });\n    R.gauge.classList.toggle('crit', !!bad);\n  }\n  function tick() {\n    if (!R.tTime || !data || data.expire_ts == null) return;\n    var left = data.expire_ts - Date.now() / 1000; R.tTime.textContent = left > 0 ? fmtLeft(left) : fmtLeft(0);\n  }\n  function update(first) {\n    if (!data || data.state === 'notfound' || !R.prog) return;\n    var unl = !(data.limit > 0), pct = unl ? 0 : data.used / data.limit, act = data.state === 'active';\n    var low = act && !unl && pct >= 0.85, left = data.expire_ts != null ? data.expire_ts - Date.now() / 1000 : null, soon = act && left != null && left < 3 * 86400;\n    // chips\n    var cls = { active: 'ok', disabled: 'idle', expired: 'bad', depleted: 'bad' }[data.state] || 'idle';\n    R.chipState.className = 'chip ' + cls; R.chipState.lastChild.textContent = D('s_' + data.state);\n    R.chipOnline.className = 'chip ' + (data.online && act ? 'ok' : 'idle'); R.chipOnline.lastChild.textContent = data.online && act ? D('online') : D('idle');\n    R.chipDev.textContent = '📱 ' + D('devices') + ' ' + iso(data.devices + (data.ip_limit > 0 ? '/' + data.ip_limit : ''));\n    // gauge + counters\n    R.lbl.textContent = unl ? D('nolimit') : D('usage');\n    if (unl) { R.pct.textContent = '∞'; R.pct._v = null; } else countTo(R.pct, Math.round(pct * 100), function (v) { return Math.round(v) + '%'; }, 1800);\n    setRing(pct, unl && act, !act || pct >= 0.9);\n    countTo(R.tUsed, data.used, fmtB, 1500);\n    if (unl) { R.tTotal.textContent = D('unlimited'); R.tLeft.textContent = D('unlimited'); } else { countTo(R.tTotal, data.limit, fmtB, 1500); countTo(R.tLeft, Math.max(0, data.limit - data.used), fmtB, 1500); }\n    if (data.expire_ts != null) { tick(); var el = data.period ? Math.min(1, Math.max(0, 1 - (left || 0) / data.period)) : 0; R.pbar.style.width = (el * 100) + '%'; R.capL.textContent = D('exp'); R.capR.textContent = new Date(data.expire_ts * 1000).toLocaleDateString(lang === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium' }); R.expBox.style.display = ''; }\n    else { R.tTime.textContent = D('never'); R.expBox.style.display = 'none'; }\n    // alert banner\n    R.alert.textContent = '';\n    var al = !act ? { k: data.state === 'disabled' ? 'off' : 'bad', i: data.state === 'expired' ? '⏳' : data.state === 'depleted' ? '🔋' : '⏸', t: D('a_' + data.state), s: D('a_' + data.state + 'S') } : low ? { k: 'warn', i: '⚡', t: D('a_low'), s: D('a_lowS') } : soon ? { k: 'warn', i: '⏳', t: D('a_soon'), s: D('a_soonS') } : null;\n    if (al) R.alert.appendChild(h('div', { class: 'al ' + al.k }, h('span', { class: 'ic', text: al.i }), h('div', { class: 'tx' }, h('b', { text: al.t }), al.s)));\n    if (data.support) { R.sup.href = data.support; R.sup.style.display = ''; }\n    if (R.kv) { R.kv.textContent = ''; [[D('proto'), data.protocol], [D('devLim'), data.ip_limit > 0 ? String(data.ip_limit) : D('unlimited')], [D('exp'), data.expire_ts != null ? new Date(data.expire_ts * 1000).toLocaleString(lang === 'fa' ? 'fa-IR' : undefined) : D('never')]].forEach(function (r) { R.kv.appendChild(h('span', { text: r[0] })); R.kv.appendChild(h('b', { text: String(r[1]) })); }); }\n  }\n  function toggleLang() { lang = lang === 'fa' ? 'en' : 'fa'; localStorage.setItem('nx_lang', lang); build(); }\n  function load() {\n    fetch('/api/sub-info/' + UUID, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { state: 'notfound' }; }).then(function (j) {\n      var firstLoad = !data, stateChanged = data && (data.state !== j.state || !!data.config !== !!j.config || data.config !== j.config);\n      data = j; if (firstLoad || stateChanged) build(); else update();\n    }).catch(function () { if (!data) { data = { state: 'notfound' }; build(); } });\n  }\n  document.documentElement.dir = document.body.dir = lang === 'fa' ? 'rtl' : 'ltr';\n  if (window.NxFX) NxFX.splash();\n  load(); setInterval(function () { if (!document.hidden) load(); }, 12000);\n})();\n</script></body></html>","groupPage":"<!doctype html>\n<!-- NOXEN · signal through everything · hello, curious human (or machine) -->\n<html lang=\"fa\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex,nofollow\"><meta name=\"theme-color\" content=\"#03020a\"><title>NOXEN · Group</title><link rel=\"icon\" href=\"/favicon.ico\" sizes=\"any\"><link rel=\"apple-touch-icon\" href=\"/_nx/logo.png\"><link rel=\"stylesheet\" href=\"/_nx/ui.css\"></head><body><canvas id=\"galaxy\"></canvas><div id=\"app\"></div><script src=\"/_nx/galaxy.js\"></script><script src=\"/_nx/fx.js\"></script><script src=\"/_nx/qr.js\"></script><script>(function () {\n  'use strict';\n  var KEY = '__KEY__';\n  var DICT = {\n    en: { total: 'Total used', conns: 'Connected', unlimited: 'Unlimited', never: 'No expiry', copy: 'Copy config', copySub: 'Copy group subscription', copyOne: 'Copy sub link', copied: 'Copied', qr: 'QR', pw: 'This group is password protected', unlock: 'Unlock', wrong: 'Wrong password', ph: 'Password',\n      s_active: 'Active', s_disabled: 'Disabled', s_expired: 'Expired', s_depleted: 'Data used up', ips: 'IP limit', exp: 'Expires', used: 'Used', lang: 'فارسی', gone: 'Group not found', nolinks: 'No configs in this group yet.' },\n    fa: { total: 'کل مصرف', conns: 'متصل', unlimited: 'نامحدود', never: 'بدون انقضا', copy: 'کپی کانفیگ', copySub: 'کپی ساب گروه', copyOne: 'کپی لینک ساب', copied: 'کپی شد', qr: 'QR', pw: 'این گروه رمزدار است', unlock: 'باز کردن', wrong: 'رمز اشتباه است', ph: 'رمز',\n      s_active: 'فعال', s_disabled: 'غیرفعال', s_expired: 'منقضی', s_depleted: 'حجم تمام شد', ips: 'محدودیت آی‌پی', exp: 'انقضا', used: 'مصرف', lang: 'English', gone: 'گروه پیدا نشد', nolinks: 'هنوز کانفیگی در این گروه نیست.' }\n  };\n  var lang = localStorage.getItem('nx_lang') || 'fa';\n  var D = function (k) { return DICT[lang][k] || k; };\n  var root = document.getElementById('app'); var data = null; var pw = ''; var wrong = false; var qrOpen = {};\n  function fmtB(b) { b = Number(b) || 0; var r; if (b < 1024) r = b + ' B'; else if (b < 1048576) r = (b / 1024).toFixed(1) + ' KB'; else if (b < 1073741824) r = (b / 1048576).toFixed(2) + ' MB'; else r = (b / 1073741824).toFixed(2) + ' GB'; return '\\u2066' + r + '\\u2069'; }\n  function h(tag, attrs) { var e = document.createElement(tag); if (attrs) for (var k in attrs) { var v = attrs[k]; if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null) continue; (Array.isArray(c) ? c : [c]).forEach(function (x) { e.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); }); } return e; }\n  function toast(t) { var e = h('div', { class: 'toast', text: t }); document.body.appendChild(e); setTimeout(function () { e.remove(); }, 1800); }\n  function copy(t) { if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(function () { toast(D('copied')); }); else { var a = h('textarea', { style: 'position:fixed;opacity:0' }); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); toast(D('copied')); } catch (e) {} a.remove(); } }\n  function brandHead() { return h('div', { class: 'pubhead' }, h('div', { class: 'brandrow' }, h('span', { class: 'logo', html: NxUI.logo(46) }), h('h1', { class: 'wordmark', text: 'NOXEN' })), h('div', { class: 'tagline', text: 'signal · through · everything' })); }\n  function fmtDate(s) { if (!s) return D('never'); var d = new Date(s); return isNaN(d) ? '-' : d.toLocaleString(lang === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium' }); }\n  function render() {\n    document.documentElement.lang = lang; document.documentElement.dir = document.body.dir = lang === 'fa' ? 'rtl' : 'ltr';\n    var keep = document.activeElement && document.activeElement.id === 'pw'; root.textContent = '';\n    var wrap = h('div', { class: 'wrap' });\n    wrap.appendChild(brandHead());\n    if (!data) { root.appendChild(wrap); return; }\n    if (data.ok === false) { wrap.appendChild(h('div', { class: 'card hero' }, h('h2', { text: D('gone') }))); root.appendChild(wrap); return; }\n    wrap.appendChild(h('div', { class: 'top' }, h('h1', { text: data.name }), h('button', { class: 'btn', text: D('lang'), onclick: function () { lang = lang === 'fa' ? 'en' : 'fa'; localStorage.setItem('nx_lang', lang); render(); } })));\n    if (data.locked) {\n      var inp = h('input', { id: 'pw', type: 'password', placeholder: D('ph'), autocomplete: 'off', onkeydown: function (e) { if (e.key === 'Enter') go(); } });\n      function go() { pw = inp.value; wrong = true; load(); }\n      wrap.appendChild(h('div', { class: 'card hero' }, h('p', { text: D('pw') }), inp, wrong && pw ? h('p', { class: 'mut', style: 'color:#ff9aa6', text: D('wrong') }) : null, h('button', { class: 'btn pri', style: 'margin-top:10px', text: D('unlock'), onclick: go })));\n      root.appendChild(wrap); if (keep) inp.focus(); return;\n    }\n    var subUrl = location.origin + data.sub_path + (pw ? '?pw=' + encodeURIComponent(pw) : '');\n    wrap.appendChild(h('div', { class: 'card' }, data.desc ? h('p', { text: data.desc }) : null, h('div', { class: 'kv' }, h('div', null, h('span', { text: D('total') }), h('b', { text: fmtB(data.total_used) })), h('div', null, h('span', { text: D('conns') }), h('b', { text: String(data.active_connections) }))), h('button', { class: 'btn pri', text: D('copySub'), onclick: function () { copy(subUrl); } })));\n    if (!data.links.length) wrap.appendChild(h('div', { class: 'mut', text: D('nolinks') }));\n    data.links.forEach(function (l) {\n      var unl = !(l.limit > 0), pct = unl ? 0 : Math.min(100, l.used / l.limit * 100);\n      var card = h('div', { class: 'card' },\n        h('div', { class: 'row' }, h('b', { text: l.label }), h('span', { class: 'badge b-' + l.state, text: D('s_' + l.state) }), h('span', { class: 'tag', text: l.protocol }), h('span', { class: 'sp' }), h('span', { class: 'mut', text: D('ips') + ': ' + (l.ip_limit || '∞') })),\n        h('div', { class: 'bar' }, h('i', { class: pct > 85 ? 'hi' : '', style: 'width:' + pct + '%' })),\n        h('div', { class: 'row mut' }, h('span', { text: D('used') + ': ' + fmtB(l.used) + ' / ' + (unl ? D('unlimited') : fmtB(l.limit)) }), h('span', { class: 'sp' }), h('span', { text: D('exp') + ': ' + fmtDate(l.expires_at) })));\n      if (l.vless_link) {\n        card.appendChild(h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn sm', text: D('copy'), onclick: function () { copy(l.vless_link); } }), h('button', { class: 'btn sm', text: D('copyOne'), onclick: function () { copy(location.origin + l.sub_path); } }), h('button', { class: 'btn sm', text: D('qr'), onclick: function () { qrOpen[l.uuid] = !qrOpen[l.uuid]; render(); } })));\n        if (qrOpen[l.uuid]) { var q = h('div', { class: 'qr', style: 'margin-top:10px' }); try { q.innerHTML = NxQR.svg(l.vless_link, { size: 240 }); } catch (e) { q.textContent = e.message; } card.appendChild(q); }\n      }\n      wrap.appendChild(card);\n    });\n    root.appendChild(wrap);\n  }\n  function load() { fetch('/api/public/sub/' + KEY + (pw ? '?pw=' + encodeURIComponent(pw) : ''), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { data = j; if (!j.locked) wrong = false; render(); }).catch(function () { data = { ok: false }; render(); }); }\n  if (window.NxFX) NxFX.splash();\n  load(); setInterval(function () { if (!document.hidden && data && !data.locked) load(); }, 15000);\n})();\n</script></body></html>"};
// ===== NOXEN DURABLE BACKUP (added): survives host restarts that wipe the local disk =====
// Mirrors noxen.json / state.json / auth.json / traffic.json to a private GitHub Gist, AES-256-GCM encrypted.
// Enable with ONE env var: GITHUB_TOKEN (classic token with the "gist" scope). Optional: BACKUP_KEY, BACKUP_GIST_ID.
// ======================= GOVERNOR: keeps the VPS healthy and shares bandwidth fairly =======================
// One bandwidth bucket per customer. A control loop (every 500 ms) measures how stressed the server is (event-loop delay, CPU, memory) and
// lowers / raises a global ceiling; the ceiling is shared max-min fairly: light users are never slowed, heavy users split what is left.
// When the load drops the ceiling rises again, a little at a time. Optional: the real line speed of the VPS (NX_GOV_LINE_MBPS) and a per-user
// speed cap (per config "speed_mbps", or NX_GOV_USER_MBPS for everybody).
const NxGov = (() => {
  const osm = require('os');
  const envN = (k, d) => { const v = parseFloat(process.env[k]); return Number.isFinite(v) && v >= 0 ? v : d; };
  const MB = 1048576;
  const S = {
    enabled: !/^(0|off|false|no)$/i.test(String(process.env.NX_GOV || '')), line: envN('NX_GOV_LINE_MBPS', 0) * MB / 8, userCap: envN('NX_GOV_USER_MBPS', 0) * MB / 8,
    targetLag: envN('NX_GOV_LAG_MS', 80), cpuHigh: Math.min(1, envN('NX_GOV_CPU', 90) / 100), memHigh: 0.8,
    cap: Infinity, eff: Infinity, share: Infinity, k: 1, relief: 0, reliefCap: 0, reliefBase: 0, pressure: 0, lag: 0, cpu: 0, sysCpu: 0, mem: 0, thr: 0, active: 0, rate: 0, shed: false, shedSince: 0, floor: 512 * 1024, t0: Date.now(), cores: Math.max(1, (osm.cpus() || []).length)
  };
  const buckets = new Map(); // uuid -> { tokens, t, rate, burst, bytes, obs, idle }
  let limitOf = () => 0; let dir = '';
  const hist = []; // last 150 samples for the charts
  const now = () => Number(process.hrtime.bigint() / 1000000n);
  function bucket(u) {
    let b = buckets.get(u);
    if (!b) { // a new customer is limited from the very first byte (a fast link can move 100 MB before the next control tick)
      let rate = Infinity; const lim = limitOf(u) || S.userCap; if (lim > 0) rate = lim;
      if (S.enabled && S.eff !== Infinity && S.share !== Infinity) rate = Math.min(rate, Math.max(S.share, 256 * 1024));
      b = { tokens: 64 * 1024, t: now(), rate, burst: rate === Infinity ? 256 * 1024 : Math.max(48 * 1024, Math.min(2 * MB, rate * 0.3)), bytes: 0, obs: 0, idle: 0, thr: false }; buckets.set(u, b);
    }
    return b;
  }
  /** Called for every chunk that passes: returns how many ms the caller should wait before moving more data for this customer (0 = go). */
  function wait(u, n) {
    if (!S.enabled && !S.relief) return 0;
    const b = bucket(u); b.bytes += n;
    if (b.rate === Infinity) { b.thr = false; return 0; }
    const t = now(); const dt = t - b.t; b.t = t;
    b.tokens = Math.min(b.burst, b.tokens + dt * b.rate / 1000) - n;
    if (b.tokens >= 0) { b.thr = false; return 0; }
    b.thr = true;
    return Math.min(1500, Math.ceil(-b.tokens / b.rate * 1000));
  }
  /** New tunnels are refused only while the server is badly overloaded for several seconds (existing tunnels keep working, slower). */
  let forceOff = false;
  const admit = () => forceOff || !(S.enabled && S.shed);
  let lastLag = now(); let lagE = 0; let lastCpu = process.cpuUsage(); let lastCpuT = now(); let lastSys = null; let thrE = 0; let tick = 0;
  function sysCpu() {
    const c = osm.cpus(); let idle = 0; let tot = 0;
    for (const x of c) { for (const k in x.times) tot += x.times[k]; idle += x.times.idle; }
    const r = lastSys ? 1 - (idle - lastSys.idle) / Math.max(1, tot - lastSys.tot) : 0; lastSys = { idle, tot }; return Math.max(0, Math.min(1, r));
  }
  function loop() {
    const t = now(); const el = Math.max(1, t - lastCpuT);
    const lag = Math.max(0, t - lastLag - 500); lastLag = t; lagE = lagE * 0.6 + lag * 0.4;
    const cu = process.cpuUsage(lastCpu); const proc = (cu.user + cu.system) / 1000 / el; lastCpu = process.cpuUsage(); lastCpuT = t;
    const sys = sysCpu(); let mem = 0; try { mem = NxMem.stats().ratio || 0; } catch (_) {}
    S.lag = lagE; S.cpu = proc / S.cores; S.sysCpu = sys; S.mem = mem;
    const pRaw = Math.max(lagE / S.targetLag, sys / S.cpuHigh, mem / S.memHigh);
    S.pressure = S.pressure * 0.5 + pRaw * 0.5;
    // observed rates and activity
    let total = 0; const act = [];
    for (const [u, b] of buckets) {
      b.obs = b.obs * 0.5 + (b.bytes / el * 1000) * 0.5; total += b.bytes; b.bytes = 0;
      if (b.obs > 8 * 1024) { act.push([u, b]); b.idle = 0; } else if (++b.idle > 240 && b.rate === Infinity) buckets.delete(u);
    }
    const thr = total / el * 1000; thrE = thrE * 0.5 + thr * 0.5; S.rate = thrE; S.active = act.length;
    if (forceOff) { S.shed = false; S.cap = Infinity; for (const [u, b] of buckets) { const lim = limitOf(u) || S.userCap; b.rate = lim > 0 ? lim : Infinity; b.burst = lim > 0 ? Math.max(48 * 1024, Math.min(2 * MB, lim * 0.3)) : 256 * 1024; } if (++tick % 2 === 0) { hist.push({ t: Date.now(), p: +S.pressure.toFixed(2), lag: Math.round(lagE), cpu: +sys.toFixed(2), mem: +mem.toFixed(2), rate: Math.round(thrE), cap: 0, users: act.length }); if (hist.length > 150) hist.shift(); } return; } // measured for the charts, never acted on
    if (!S.enabled && !S.relief) { S.cap = Infinity; for (const [, b] of buckets) { b.rate = Infinity; } return; }
    // global ceiling: AIMD on the pressure
    const floor = Math.max(S.floor, act.length * 96 * 1024);
    if (S.pressure > 1.05) {
      const f = S.pressure > 1.6 ? 0.7 : 0.88;
      S.cap = Math.max(floor, (S.cap === Infinity ? thrE : S.cap) * f);
    } else if (S.cap !== Infinity && S.pressure < 0.75) {
      S.cap = S.cap * 1.07 + 96 * 1024;
      if (S.cap > Math.max(thrE * 3, 8 * MB)) S.cap = Infinity; // load is gone: release
    }
    let cap = S.cap; if (S.line > 0) cap = Math.min(cap, S.line * 0.95);
    if (S.relief) cap = Math.min(cap, S.reliefCap);
    // overload: refuse NEW tunnels after 5 s at pressure > 2.2, allow them again below 1.3
    // on shared hosts (Wispbyte, Bot-Hosting) the CPU figure is the whole machine, other users included: never pause for it
    const hot = S.pressure > 2.2 || mem > 0.92; // the whole machine's CPU also counts other programs: slow down for it, never refuse customers
    const was = S.shed;
    if (hot) { if (!S.shedSince) S.shedSince = t; if (t - S.shedSince > 8000) S.shed = true; } else { S.shedSince = 0; if (S.pressure < 1.3 && sys < 0.85 && mem < 0.85) S.shed = false; }
    if (S.shed !== was) Logger.warn(S.shed ? '[LOAD] server overloaded: pausing NEW connections (existing ones stay connected)' : '[LOAD] load is back to normal: accepting new connections again');
    if (S.shed && t - S.shedSince > 180000 && process.uptime() > 600) { try { NxMem.restart('CPU/lag overload did not clear in 3 minutes'); } catch (_) {} }
    // max-min fair shares
    let heavy = act.slice(); let share = Infinity;
    if (cap !== Infinity && act.length) {
      let rest = cap; let n = heavy.length;
      for (let it = 0; it < 5 && n > 0; it++) {
        share = rest / n; const nh = []; let used = 0;
        for (const [u, b] of act) { if (b.obs < share * 0.85) used += b.obs; else nh.push([u, b]); }
        const r2 = cap - used; const n2 = nh.length;
        if (n2 === n && Math.abs(r2 - rest) < 1024) { heavy = nh; break; }
        heavy = nh; rest = r2; n = n2;
      }
      if (heavy.length) share = Math.max(32 * 1024, rest / heavy.length);
      // closed loop: pauses overshoot a little, so measure what really flows and nudge the shares until the whole ceiling is used
      if (S.thr > 0) { if (thrE < cap * 0.94) S.k = Math.min(1.7, S.k * 1.05); else if (thrE > cap * 1.03) S.k = Math.max(0.6, S.k * 0.94); }
      if (share !== Infinity) share *= S.k;
    } else S.k = 1;
    S.eff = cap; S.share = share;
    let thrUsers = 0;
    const heavySet = new Set(heavy.map((x) => x[0]));
    for (const [u, b] of buckets) {
      let rate = Infinity;
      if (cap !== Infinity) rate = heavySet.has(u) ? share : (act.length ? Math.max(share, b.obs * 1.6, 256 * 1024) : Infinity);
      const lim = limitOf(u) || S.userCap; if (lim > 0) rate = Math.min(rate, lim);
      b.rate = rate; b.burst = rate === Infinity ? 256 * 1024 : Math.max(48 * 1024, Math.min(2 * MB, rate * 0.3));
      if (rate !== Infinity && b.obs > 8 * 1024 && heavySet.has(u)) thrUsers++;
    }
    S.thr = thrUsers;
    if (++tick % 2 === 0) { hist.push({ t: Date.now(), p: +S.pressure.toFixed(2), lag: Math.round(lagE), cpu: +sys.toFixed(2), mem: +mem.toFixed(2), rate: Math.round(thrE), cap: S.cap === Infinity ? 0 : Math.round(S.cap), users: act.length }); if (hist.length > 150) hist.shift(); }
  }
  /** Emergency slowdown asked for by the guard: 1..3 = 50% / 30% / 15% of the traffic flowing when it began; 0 = over (speed comes back gradually). */
  function relief(stage) {
    if (!stage || forceOff) { if (S.relief && S.enabled && !forceOff) S.cap = Math.min(S.cap, S.reliefCap); S.relief = 0; return; }
    if (!S.relief) S.reliefBase = Math.max(S.rate, 2 * MB);
    S.relief = stage; S.reliefCap = Math.max(S.floor, S.reliefBase * [0.5, 0.3, 0.15][Math.min(3, stage) - 1]);
    const share = S.reliefCap / Math.max(1, S.active);
    for (const [, b] of buckets) if (b.obs > 8 * 1024) { b.rate = Math.min(b.rate, share); b.burst = Math.max(48 * 1024, Math.min(2 * MB, b.rate * 0.3)); b.tokens = Math.min(b.tokens, b.burst); b.t = now(); }
  }
  let timer = null;
  function start() { if (timer) return; lastSys = null; sysCpu(); timer = setInterval(loop, 500); if (timer.unref) timer.unref(); }
  function init(o) {
    try { if (!NxMem.protection()) forceOff = true; } catch (_) {}
    o = o || {}; dir = o.dir || ''; if (typeof o.limitOf === 'function') limitOf = o.limitOf;
    try { const j = JSON.parse(fs.readFileSync(path.join(dir, 'governor.json'), 'utf8')); if (j && typeof j === 'object') settings(j, true); } catch (_) {}
    start();
  }
  function settings(j, quiet) {
    if (j.enabled !== undefined) S.enabled = !!j.enabled;
    if (j.line_mbps !== undefined) S.line = Math.max(0, Math.min(100000, Number(j.line_mbps) || 0)) * MB / 8;
    if (j.user_mbps !== undefined) S.userCap = Math.max(0, Math.min(100000, Number(j.user_mbps) || 0)) * MB / 8;
    if (j.target_lag_ms !== undefined) S.targetLag = Math.max(10, Math.min(2000, Number(j.target_lag_ms) || 80));
    if (j.cpu_pct !== undefined) S.cpuHigh = Math.max(0.3, Math.min(1, (Number(j.cpu_pct) || 90) / 100));
    if (!quiet && dir) { try { fs.writeFileSync(path.join(dir, 'governor.json'), JSON.stringify(view().settings), { mode: 0o600 }); } catch (_) {} }
  }
  function view() {
    const top = []; for (const [u, b] of buckets) if (b.obs > 8 * 1024) top.push({ uuid: u, kbps: Math.round(b.obs * 8 / 1000), limited: b.rate !== Infinity && b.thr, cap_kbps: b.rate === Infinity ? 0 : Math.round(b.rate * 8 / 1000) });
    top.sort((a, b) => b.kbps - a.kbps);
    return {
      settings: { enabled: S.enabled, line_mbps: +(S.line * 8 / MB).toFixed(1), user_mbps: +(S.userCap * 8 / MB).toFixed(1), target_lag_ms: S.targetLag, cpu_pct: Math.round(S.cpuHigh * 100) },
      state: { pressure: +S.pressure.toFixed(2), lag_ms: Math.round(S.lag), proc_cpu: +S.cpu.toFixed(2), sys_cpu: +S.sysCpu.toFixed(2), mem: +S.mem.toFixed(2), cap_mbps: S.cap === Infinity ? 0 : +(S.cap * 8 / MB).toFixed(1), ceiling_mbps: S.eff === Infinity ? 0 : +(S.eff * 8 / MB).toFixed(1), share_mbps: S.share === Infinity ? 0 : +(S.share * 8 / MB).toFixed(2), boost: +S.k.toFixed(2), rate_mbps: +(S.rate * 8 / MB).toFixed(2), active_users: S.active, throttled_users: S.thr, refusing_new: !!(S.enabled && S.shed), cores: S.cores },
      top: top.slice(0, 20), history: hist.slice()
    };
  }
  return { wait, admit, init, settings, view, relief, state: S, setForceOff: (on) => { forceOff = !!on; if (on) { S.shed = false; S.shedSince = 0; S.cap = Infinity; S.eff = Infinity; S.share = Infinity; S.k = 1; } } };
})();

// PERF watch: tells you in the log when the whole server was frozen (garbage collection, CPU overload): every tunnel stalls during such a freeze.
(function nxLagWatch() {
  let last = Date.now(), lastLog = 0;
  const t = setInterval(() => {
    const now = Date.now(); const lag = now - last - 500; last = now;
    if (lag > 400 && now - lastLog > 10000) { lastLog = now; Logger.warn('[PERF] the server was frozen for ' + lag + ' ms (garbage collection or CPU overload); heap ' + Math.round(process.memoryUsage().heapUsed / 1048576) + ' MB'); }
  }, 500);
  if (t.unref) t.unref();
})();
const BkDurable = (() => {
  const FILES = ['noxen.json', 'state.json', 'auth.json', 'traffic.json', 'cluster.json', 'exits.json'];
  const CORE = ['noxen.json', 'state.json', 'auth.json', 'cluster.json', 'exits.json'];
  const DESC = 'noxen-gate-backup';
  const GIST_FILE = 'noxen-backup.enc';
  const GIST_PREV = 'noxen-backup.prev.enc'; // an older (>= 30 min) generation, so one bad upload can never be the only copy
  const api = () => String(process.env.BACKUP_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
  const token = () => String(process.env.GITHUB_TOKEN || process.env.BACKUP_GITHUB_TOKEN || '').trim();
  const enabled = () => !!token();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let gistId = String(process.env.BACKUP_GIST_ID || '').trim();
  let dir = null; let timer = null; let lastHash = ''; let busy = false; let ready = false; let ticks = 0; let lastOk = null;
  let anchorContent = null; let lastPrevAt = 0; let lastCount = -1; let lastRemoteRaw = null;
  const warned = {};
  const warnOnce = (k, m) => { if (!warned[k]) { warned[k] = 1; Logger.warn(m); } };

  const aesKey = () => crypto.scryptSync(String(process.env.BACKUP_KEY || token()), 'noxen-backup-v1', 32);
  function encrypt(plain) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
  }
  function decrypt(text) {
    const o = JSON.parse(text);
    const d = crypto.createDecipheriv('aes-256-gcm', aesKey(), Buffer.from(o.iv, 'base64'));
    d.setAuthTag(Buffer.from(o.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(o.data, 'base64')), d.final()]).toString('utf8');
  }
  const headers = () => ({ Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github+json', 'User-Agent': 'panel', 'X-GitHub-Api-Version': '2022-11-28' });
  const http = (cfg) => axios(Object.assign({ headers: headers(), timeout: 20000, maxBodyLength: Infinity, maxContentLength: Infinity }, cfg));

  async function findGist(create) {
    if (gistId) return gistId;
    for (let page = 1; page <= 5; page++) {
      const r = await http({ method: 'get', url: `${api()}/gists?per_page=100&page=${page}` });
      const list = Array.isArray(r.data) ? r.data : [];
      const g = list.find((x) => x && x.description === DESC);
      if (g) { gistId = g.id; return gistId; }
      if (list.length < 100) break;
    }
    if (!create) return '';
    const r = await http({ method: 'post', url: `${api()}/gists`, data: { description: DESC, public: false, files: { [GIST_FILE]: { content: encrypt(JSON.stringify({ v: 1, saved_at: new Date().toISOString(), files: {} })) } } } });
    gistId = r.data.id;
    Logger.info('Backup: created private gist ' + gistId + ' (optional: set BACKUP_GIST_ID to skip the lookup)');
    return gistId;
  }
  async function download(id) {
    const r = await http({ method: 'get', url: `${api()}/gists/${id}` });
    let present = false; let lastErr = null;
    for (const name of [GIST_FILE, GIST_PREV]) {
      const f = r.data && r.data.files && r.data.files[name];
      if (!f) continue;
      present = true;
      try {
        let content = f.content;
        if (f.truncated || content == null) content = (await http({ method: 'get', url: f.raw_url, responseType: 'text', transformResponse: (x) => x })).data;
        const snap = JSON.parse(decrypt(String(content)));
        if (snap && snap.files) {
          if (name === GIST_PREV) Logger.warn('Backup: the main copy was unreadable - using the previous generation');
          lastRemoteRaw = String(content); lastCount = linkCount(snap.files['noxen.json'] || '');
          return snap;
        }
      } catch (e) { lastErr = e; }
    }
    if (present) throw lastErr || new Error('backup present but unreadable'); // keep uploads paused: never overwrite a copy we cannot read
    return null;
  }
  function snapshot() {
    const files = {};
    for (const n of FILES) { try { files[n] = fs.readFileSync(path.join(dir, n), 'utf8'); } catch (_) { /* missing */ } }
    return files;
  }
  const coreHash = (files) => crypto.createHash('sha256').update(JSON.stringify(CORE.map((n) => files[n] || ''))).digest('hex');
  const linkCount = (txt) => { try { return Object.keys(JSON.parse(txt).links || {}).length; } catch (_) { return 0; } };

  /** Call BEFORE anything reads the data directory. Fills in the files only when this host started with an empty disk. */
  async function restore(dataDir) {
    dir = dataDir;
    if (!enabled()) {
      Logger.warn('Backup is OFF: set the GITHUB_TOKEN secret (classic token, scope "gist") so customer data survives host restarts.');
      return false;
    }
    const localExists = fs.existsSync(path.join(dir, 'noxen.json'));
    for (let attempt = 1; attempt <= 5 && !ready; attempt++) {
      try {
        const id = await findGist(false);
        if (id && localExists) { try { await download(id); anchorContent = lastRemoteRaw; } catch (_) { /* unreadable remote: the local disk stays authoritative */ } }
        if (!id || localExists) { ready = true; break; } // no backup yet, or this disk is already authoritative
        const snap = await download(id);
        if (!snap) { ready = true; break; }
        let n = 0;
        for (const name of FILES) {
          const target = path.join(dir, name);
          if (snap.files[name] != null && !fs.existsSync(target)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(target, snap.files[name], { encoding: 'utf8', mode: name === 'auth.json' ? 0o600 : 0o644 }); n++; }
        }
        ready = true; anchorContent = lastRemoteRaw;
        Logger.info(`Backup: restored ${n} file(s) from the private gist (${linkCount(snap.files['noxen.json'] || '')} configs, saved ${snap.saved_at || '?'})`);
      } catch (e) {
        const s = e && e.response ? ' (HTTP ' + e.response.status + ')' : '';
        Logger.warn(`Backup: restore attempt ${attempt}/5 failed: ${e.message}${s}`);
        if (attempt < 5) await sleep(attempt * 2000);
      }
    }
    if (!ready) Logger.error('Backup: could NOT reach or decrypt the backup. Uploads are paused so the good copy is not overwritten. Fix GITHUB_TOKEN/BACKUP_KEY and restart.');
    return ready;
  }

  /** Upload the current files. force=true uploads even if nothing in noxen/state/auth changed. */
  async function push(force) {
    if (!enabled() || !dir || busy) return false;
    if (!ready) { warnOnce('notready', 'Backup: paused (restore was not confirmed).'); return false; }
    busy = true;
    try {
      const files = snapshot();
      if (!files['noxen.json']) return false;
      const h = coreHash(files);
      if (!force && h === lastHash) return false;
      const id = await findGist(true);
      const content = encrypt(JSON.stringify({ v: 1, saved_at: new Date().toISOString(), files }));
      const upload = { [GIST_FILE]: { content } };
      const nowCount = linkCount(files['noxen.json']);
      if (lastCount >= 5 && nowCount < lastCount * 0.5) warnOnce('shrink' + nowCount, `Backup: config count dropped from ${lastCount} to ${nowCount}. The previous generation in the gist is kept (>= 30 min old).`);
      // rotate: the previous-generation file always holds a state that is at least 30 minutes old
      if (anchorContent && Date.now() - lastPrevAt > 30 * 60000) { upload[GIST_PREV] = { content: anchorContent }; anchorContent = content; lastPrevAt = Date.now(); }
      else if (!anchorContent) { anchorContent = content; lastPrevAt = Date.now(); }
      await http({ method: 'patch', url: `${api()}/gists/${id}`, data: { files: upload } });
      lastCount = nowCount; lastHash = h; lastOk = new Date().toISOString(); delete warned.push;
      return true;
    } catch (e) {
      warnOnce('push', 'Backup upload failed: ' + e.message + (e.response ? ' (HTTP ' + e.response.status + ')' : '') + ' - will retry');
      return false;
    } finally { busy = false; }
  }
  function start() {
    if (!enabled() || timer) return;
    const tick = () => { ticks++; push(ticks % 20 === 0).catch(() => {}); };
    setTimeout(() => push(true).catch(() => {}), 5000).unref();
    timer = setInterval(tick, 30000); if (timer.unref) timer.unref();
  }
  const flush = (ms) => (enabled() ? Promise.race([push(true), sleep(ms || 4000)]) : Promise.resolve());
  return { restore, push, start, flush, status: () => ({ enabled: enabled(), ready, lastOk, gist: gistId || null }), _t: { encrypt, decrypt } };
})();

// ===== NOXEN GEO (added): country of the server's public IP, shown in every config name =====
const BkGeo = (() => {
  let info = null; let timer = null;
  const flagOf = (cc) => (/^[A-Za-z]{2}$/.test(cc || '') ? String.fromCodePoint(...String(cc).toUpperCase().split('').map((c) => 127397 + c.charCodeAt(0))) : '');
  const nameOf = (cc, fallback) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(String(cc).toUpperCase()) || fallback || cc; } catch (_) { return fallback || cc; } };
  const providers = [
    async () => { const d = (await axios.get('https://freeipapi.com/api/json', { timeout: 4000 })).data || {}; return { cc: d.countryCode, name: d.countryName, ip: d.ipAddress }; },
    async () => { const d = (await axios.get('https://ipwho.is/', { timeout: 4000 })).data || {}; return { cc: d.country_code, name: d.country, ip: d.ip }; },
    async () => { const t = String((await axios.get('https://1.1.1.1/cdn-cgi/trace', { timeout: 4000 })).data || ''); const m = t.match(/loc=([A-Z]{2})/); const ip = t.match(/ip=([^\s]+)/); return { cc: m && m[1], name: '', ip: ip && ip[1] }; }
  ];
  async function refresh() {
    const forced = String(process.env.NODE_COUNTRY || '').trim();
    if (/^[A-Za-z]{2}$/.test(forced)) { info = { cc: forced.toUpperCase(), name: nameOf(forced, forced), flag: flagOf(forced), ip: '' }; return info; }
    for (const p of providers) {
      try { const r = await p(); if (r && /^[A-Za-z]{2}$/.test(r.cc || '')) { info = { cc: r.cc.toUpperCase(), name: nameOf(r.cc, r.name), flag: flagOf(r.cc), ip: r.ip || '' }; Logger.info(`Geo: server IP ${info.ip || '?'} -> ${info.flag} ${info.name}`); return info; } } catch (_) { /* next provider */ }
    }
    return info;
  }
  function init() {
    if (/^(0|false|off|no)$/i.test(String(process.env.GEO_TAG || ''))) return;
    const loop = () => refresh().then((r) => { timer = setTimeout(loop, r ? 6 * 3600e3 : 10 * 60e3); if (timer.unref) timer.unref(); }).catch(() => {});
    loop();
  }
  const tag = () => (info && !/^(0|false|off|no)$/i.test(String(process.env.GEO_TAG || '')) ? `${info.flag} ${info.name} - ` : '');
  return { init, tag, refresh, get: () => info };
})();

const BkNoxen = (() => {
  const dns = require('dns');
  const dgram = require('dgram');

  const PROTOCOLS = ['vless-ws', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one', 'vless-tcp', 'trojan-tcp', 'socks5', 'vless-grpc', 'vless-httpupgrade', 'trojan-ws', 'trojan-grpc', 'trojan-httpupgrade', 'vless-reality', 'reality-xhttp', 'reality-grpc', 'hysteria2', 'tuic', 'shadowsocks', 'vmess', 'wireguard', 'multi'];
  const FINGERPRINTS = ['chrome', 'firefox', 'safari', 'ios', 'android', 'edge', '360', 'qq', 'random', 'randomized'];
  const DEFAULT_FP = 'chrome';
  const ALPN_DEFAULT = { 'vless-ws': 'http/1.1', 'xhttp-packet-up': 'h2,http/1.1', 'xhttp-stream-up': 'h2,http/1.1', 'xhttp-stream-one': 'h2,http/1.1', 'vless-tcp': 'http/1.1', 'trojan-tcp': 'http/1.1', 'socks5': 'http/1.1', 'vless-grpc': 'h2', 'trojan-grpc': 'h2', 'vless-httpupgrade': 'http/1.1', 'trojan-httpupgrade': 'http/1.1', 'trojan-ws': 'http/1.1', 'multi': 'http/1.1' };
  const TLS_PORTS = new Set([443, 2053, 2083, 2087, 2096, 8443]);
  const UNITS = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
  const XH_BASE = '/xhttp-siz10';
  const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
  const RESP_HDR = Buffer.from([0, 0]);
  const MAX_WS_FRAME = 32 * 1024 * 1024;
  const ALLOW_PRIVATE = /^(1|true|yes|on)$/i.test(String((process.env.PANEL_ALLOW_PRIVATE || process.env.NOXEN_ALLOW_PRIVATE) || ''));
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SID_RE = /^[A-Za-z0-9_.~-]{1,128}$/;
  // NOXEN hardening: hard caps so one customer (or a flood) can never exhaust the server.
  const MAX_CONNS = Math.max(50, parseInt((process.env.PANEL_MAX_CONNS || process.env.NOXEN_MAX_CONNS) || '', 10) || 3000);
  const MAX_CONNS_PER_CONFIG = Math.max(1, parseInt((process.env.PANEL_MAX_CONNS_PER_CONFIG || process.env.NOXEN_MAX_CONNS_PER_CONFIG) || '', 10) || 300);
  const TRUST_PROXY_ENV = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  const BACKUP_KEEP = 48; // hourly local snapshots of noxen.json that are kept

  let file = null; let dirty = false; let saveTimer = null; let started = false; let cfg = { publicPort: 8080 };
  const st = { links: {}, subs: {}, plans: {} };
  const conns = new Map();
  const sessions = new Map();
  const activity = [];
  const errorsLog = [];
  const hourly = new Map();
  const counters = { bytes: 0, requests: 0, errors: 0, started: Date.now() };
  const warned = {};

  const nowMs = () => Date.now();
  const nowIso = () => new Date().toISOString();
  function log(kind, message, level = 'info') { activity.push({ kind, level, message, time: nowIso() }); if (activity.length > 200) activity.shift(); }
  const recent = new Map();
  /** log at most once per 30s per key so scanners cannot flood the activity list */
  function logOnce(key, kind, message, level) {
    const t = Date.now(); if ((recent.get(key) || 0) > t - 30000) return;
    recent.set(key, t); if (recent.size > 500) recent.clear(); log(kind, message, level);
  }
  const whyDenied = (l) => (!l ? 'unknown UUID' : statusOf(l) !== 'active' ? statusOf(l) : (locOk(l) ? 'unknown' : 'not available at this location'));
  function noteError(msg) { counters.errors++; errorsLog.push({ error: String(msg).slice(0, 200), time: nowIso() }); if (errorsLog.length > 50) errorsLog.shift(); }

  // ---------- persistence ----------
  function newLink(over) {
    return Object.assign({
      label: '', limit_bytes: 0, used_bytes: 0, created_at: nowIso(), active: true, expires_at: null, note: '',
      is_default: false, sub_id: null, protocol: 'vless-ws', protocols: ['vless-ws'], fingerprint: DEFAULT_FP, alpn: '', port: 0, tls: 'auto', ip_limit: 0, speed_mbps: 0, reset_days: 0, last_reset: 0, locs: [], plan_id: null, multiplier: 1, up_bytes: 0, down_bytes: 0
    }, over || {});
  }
  /** NOXEN plans: a saved preset (duration, data, protocol, locations, IP limit...) that new configs copy in one step. */
  const clampMult = (v) => { const n = Number(v); return (Number.isFinite(n) && n >= 0.1 && n <= 100) ? Math.round(n * 100) / 100 : 1; };
  function normalizePlan(p) {
    p = (p && typeof p === 'object') ? p : {};
    const port = parseInt(p.port, 10);
    return {
      name: String(p.name || 'Plan').trim().slice(0, 60) || 'Plan',
      desc: String(p.desc || '').slice(0, 200),
      limit_bytes: Math.max(0, Math.floor(Number(p.limit_bytes) || 0)),
      expires_days: Math.min(36500, Math.max(0, parseInt(p.expires_days, 10) || 0)),
      protocol: PROTOCOLS.includes(p.protocol) ? p.protocol : 'vless-ws',
      fingerprint: FINGERPRINTS.includes(p.fingerprint) ? p.fingerprint : DEFAULT_FP,
      alpn: cleanAlpn(p.alpn) || '',
      port: (port >= 1 && port <= 65535) ? port : 0,
      tls: ['auto', 'on', 'off'].includes(p.tls) ? p.tls : 'auto',
      ip_limit: Math.max(0, Math.min(100000, parseInt(p.ip_limit, 10) || 0)),
      multiplier: clampMult(p.multiplier),
      locs: cleanLocs(p.locs), exit: String(p.exit || ''),
      sub_id: p.sub_id ? String(p.sub_id) : null,
      note: String(p.note || '').slice(0, 200),
      created_at: p.created_at || nowIso()
    };
  }
  function normalizeLink(l) {
    const d = newLink({});
    for (const k of Object.keys(d)) if (l[k] === undefined || l[k] === null && k !== 'expires_at' && k !== 'sub_id') l[k] = d[k];
    l.limit_bytes = Math.max(0, Math.floor(Number(l.limit_bytes) || 0));
    l.used_bytes = Math.max(0, Math.floor(Number(l.used_bytes) || 0));
    l.ip_limit = Math.max(0, parseInt(l.ip_limit, 10) || 0);
    l.speed_mbps = Math.max(0, Math.min(100000, Number(l.speed_mbps) || 0));
    l.reset_days = Math.max(0, Math.min(3650, parseInt(l.reset_days, 10) || 0)); l.last_reset = Number(l.last_reset) || 0;
    l.multiplier = clampMult(l.multiplier);
    l.up_bytes = Math.max(0, Math.floor(Number(l.up_bytes) || 0));
    l.down_bytes = Math.max(0, Math.floor(Number(l.down_bytes) || 0));
    l.port = (parseInt(l.port, 10) >= 1 && parseInt(l.port, 10) <= 65535) ? parseInt(l.port, 10) : 0;
    if (!PROTOCOLS.includes(l.protocol)) l.protocol = 'vless-ws';
    { // several protocols per config: 'protocols' is the customer's own list; 'protocol' stays as the legacy single value ('multi' = more than one)
      let ps = Array.isArray(l.protocols) ? Array.from(new Set(l.protocols.map(String))).filter((p) => p !== 'multi' && PROTOCOLS.includes(p)) : [];
      if (!ps.length && l.protocol !== 'multi') ps = [l.protocol];
      l.protocols = ps; if (ps.length > 1) l.protocol = 'multi'; else if (ps.length === 1) l.protocol = ps[0];
    }
    if (!FINGERPRINTS.includes(l.fingerprint)) l.fingerprint = DEFAULT_FP;
    if (!['auto', 'on', 'off'].includes(l.tls)) l.tls = 'auto';
    l.active = l.active !== false;
    l.label = String(l.label || '').slice(0, 60);
    l.note = String(l.note || '').slice(0, 200);
    l.alpn = String(l.alpn || '').slice(0, 100);
    l.locs = cleanLocs(l.locs);
    l.exit = String(l.exit || '');
    return l;
  }
  let lastGoodText = ''; let lastBakAt = 0; let lastSnapKey = ''; let saveBlocked = false; let dataDirRef = null;
  const perCfg = new Map(); // uuid -> number of open tunnels

  function parseState(text) {
    const j = JSON.parse(text);
    if (!j || typeof j !== 'object' || !j.links || typeof j.links !== 'object' || Array.isArray(j.links)) throw new Error('not a state file');
    return j;
  }
  /** Crash-safe write: temp file -> fsync -> atomic rename -> fsync of the directory. A power cut leaves the old or the new file, never half of one. */
  function atomicWrite(target, data) {
    const tmp = target + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeFileSync(fd, data, 'utf8'); try { fs.fsyncSync(fd); } catch (_) { /* not supported everywhere */ } } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, target);
    try { const dfd = fs.openSync(path.dirname(target), 'r'); try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); } } catch (_) { /* directories cannot be fsynced on every platform */ }
  }
  const snapDir = () => path.join(dataDirRef, 'noxen-backups');
  function listSnaps() {
    try { return fs.readdirSync(snapDir()).filter((n) => /^noxen-\d{8}T\d{2}\.json$/.test(n)).sort().reverse().map((n) => path.join(snapDir(), n)); } catch (_) { return []; }
  }
  function hourlySnapshot(text) {
    try {
      const key = new Date().toISOString().replace(/[-:]/g, '').slice(0, 11); // 20261017T14
      if (key === lastSnapKey) return;
      fs.mkdirSync(snapDir(), { recursive: true });
      atomicWrite(path.join(snapDir(), `noxen-${key}.json`), text);
      lastSnapKey = key;
      for (const old of listSnaps().slice(BACKUP_KEEP)) { try { fs.unlinkSync(old); } catch (_) {} }
    } catch (_) { /* snapshots are a bonus, never fatal */ }
  }
  function load(dir) {
    dataDirRef = dir; file = path.join(dir, 'noxen.json'); saveBlocked = false;
    NxGov.init({ dir, limitOf: (u) => { const l = st.links[u]; return l && l.speed_mbps > 0 ? l.speed_mbps * 1048576 / 8 : 0; } });
    // newest-first fallbacks: live file, previous copy, hourly snapshots, emergency file written while the live file was unreadable
    const candidates = [file, file + '.bak'].concat(listSnaps(), [file + '.new']);
    let loaded = false; let existed = false; let from = '';
    for (const f of candidates) {
      let text;
      try { text = fs.readFileSync(f, 'utf8'); } catch (e) { if (e && e.code !== 'ENOENT') existed = true; continue; }
      existed = true;
      try {
        const j = parseState(text);
        st.links = j.links || {}; st.subs = j.subs || {}; st.plans = (j.plans && typeof j.plans === 'object' && !Array.isArray(j.plans)) ? j.plans : {}; st.orphans = (j.orphans && typeof j.orphans === 'object') ? j.orphans : {};
        lastGoodText = text; loaded = true; from = f; break;
      } catch (e) {
        Logger.error(`${path.basename(f)} is unreadable (${e.message})`);
        if (f === file) { try { fs.copyFileSync(file, file + '.corrupt-' + Date.now()); } catch (_) {} }
      }
    }
    if (loaded && from !== file) Logger.warn('Recovered customer configs from ' + from);
    if (!loaded && existed) { saveBlocked = true; Logger.error('noxen.json exists but NO readable copy was found. The damaged file is kept untouched; new changes are written to noxen.json.new until it is fixed.'); }
    for (const id of Object.keys(st.links)) {
      if (!UUID_RE.test(id)) { st.orphans[id] = st.links[id]; delete st.links[id]; continue; } // never delete customer rows: park them
      normalizeLink(st.links[id]);
    }
    for (const s of Object.values(st.subs)) { s.link_ids = Array.isArray(s.link_ids) ? s.link_ids.filter((x) => st.links[x]) : []; }
    for (const id of Object.keys(st.plans)) st.plans[id] = normalizePlan(st.plans[id]);
  }
  function save() {
    if (!file) return;
    try {
      const body = { v: 1, links: st.links, subs: st.subs, saved_at: nowIso() };
      if (st.orphans && Object.keys(st.orphans).length) body.orphans = st.orphans;
      if (st.plans && Object.keys(st.plans).length) body.plans = st.plans;
      const text = JSON.stringify(body);
      if (saveBlocked) { atomicWrite(file + '.new', text); dirty = false; return; }
      if (lastGoodText) atomicWrite(file + '.bak', lastGoodText); // .bak = the previous save (a state that parsed fine), at most one save behind
      atomicWrite(file, text);
      lastGoodText = text; dirty = false; delete warned.save;
      hourlySnapshot(text);
    } catch (err) {
      if (!warned.save) { warned.save = 1; Logger.warn('Could not save noxen.json: ' + err.message + ' (will retry)'); }
      dirty = true; if (!saveTimer) { saveTimer = setTimeout(() => { saveTimer = null; if (dirty) save(); }, 5000); if (saveTimer.unref) saveTimer.unref(); }
    }
  }
  function touch() {
    dirty = true;
    if (!saveTimer) { saveTimer = setTimeout(() => { saveTimer = null; if (dirty) save(); }, 5000); if (saveTimer.unref) saveTimer.unref(); }
  }

  // ---------- link rules ----------
  const expCache = new Map();
  const expMs = (s) => { let v = expCache.get(s); if (v === undefined) { v = Date.parse(s); if (expCache.size > 5000) expCache.clear(); expCache.set(s, v); } return v; };
  const isExpired = (l) => { if (!l.expires_at) return false; const t = expMs(l.expires_at); return Number.isFinite(t) && nowMs() > t; };
  const statusOf = (l) => (!l ? 'notfound' : !l.active ? 'disabled' : isExpired(l) ? 'expired' : (l.limit_bytes > 0 && l.used_bytes >= l.limit_bytes) ? 'depleted' : 'active');
  const allowed = (l) => statusOf(l) === 'active';
  function uniqueIps(uuid) { const s = new Set(); for (const c of conns.values()) if (c.uuid === uuid && c.ip && c.ip !== 'engine') s.add(c.ip); return s; }
  function ipAllowed(l, uuid, ip) {
    if (!l) return false;
    const lim = l.ip_limit | 0;
    if (lim <= 0) return true;
    const ips = uniqueIps(uuid);
    return ips.has(ip) || ips.size < lim;
  }
  /** n = real bytes moved; charge = what is counted against the config's quota (n x its multiplier). */
  function account(l, n, label, isUp, charge) {
    l.used_bytes += (charge === undefined ? n : charge); counters.bytes += n;
    if (isUp) l.up_bytes = (l.up_bytes || 0) + n; else l.down_bytes = (l.down_bytes || 0) + n; // real bytes by direction (upload = client to server)
    const hk = Math.floor(nowMs() / 3600000);
    hourly.set(hk, (hourly.get(hk) || 0) + n);
    if (hourly.size > 48) hourly.delete(hourly.keys().next().value);
    BkTraffic.add(label, isUp ? n : 0, isUp ? 0 : n);
  }
  /** Count n bytes for a config. Returns false when the chunk must NOT be forwarded. used_bytes can never pass limit_bytes. */
  function use(uuid, n, label, isUp) {
    const l = st.links[uuid];
    if (!l || statusOf(l) !== 'active') return false;
    const m = (l.multiplier > 0 && l.multiplier !== 1) ? l.multiplier : 1; // e.g. 2 = every real MB counts as 2 MB
    const c = m === 1 ? n : Math.max(1, Math.round(n * m));
    if (l.limit_bytes > 0) {
      const remaining = l.limit_bytes - l.used_bytes;
      if (c > remaining) {
        if (remaining > 0) account(l, m === 1 ? remaining : Math.floor(remaining / m), label, isUp, remaining);
        l.used_bytes = l.limit_bytes; // exactly at the limit, never above it
        logOnce(`dep|${uuid}`, 'limit', `«${l.label}» reached its data limit`, 'warn');
        touch(); save(); // persist the depleted state immediately
        return false;
      }
    }
    account(l, n, label, isUp, c);
    touch();
    return true;
  }
  const labelOf = (uuid) => (st.links[uuid] ? st.links[uuid].label : '?');
  const trustFlag = () => (/^(1|true|yes|on)$/.test(TRUST_PROXY_ENV) ? true : (/^(0|false|no|off)$/.test(TRUST_PROXY_ENV) ? false : null));
  const cleanIp = (v) => String(v || '').replace(/^::ffff:/i, '').slice(0, 64) || 'unknown';
  /** Forwarded-IP headers are only believed when the request really comes from a proxy (edge host, TRUST_PROXY=true, or a local/private peer).
   *  Otherwise a customer could send a random X-Forwarded-For per connection and bypass the simultaneous-IP limit. */
  function ipOf(req) {
    const h = req.headers || {};
    const sock = req.socket || {};
    const peer = cleanIp(sock._bkRealIp || sock.remoteAddress);
    const flag = trustFlag();
    const trusted = flag === null ? (edgeHost() || isPrivateIp(peer)) : flag;
    if (trusted) {
      if (h['cf-connecting-ip']) return cleanIp(String(h['cf-connecting-ip']).trim());
      if (h['x-forwarded-for']) return cleanIp(String(h['x-forwarded-for']).split(',')[0].trim());
      if (h['x-real-ip']) return cleanIp(String(h['x-real-ip']).trim());
    } else if (h['cf-connecting-ip'] || h['x-forwarded-for']) {
      logOnce(`trust|${peer}`, 'system', `Ignored forwarded-IP headers from untrusted peer ${peer}. If this server sits behind Cloudflare or a CDN, set TRUST_PROXY=true (an extra location: mark it as 'Website host / CDN' in the main panel).`, 'warn');
    }
    return peer;
  }

  // ---------- outbound dialing (blocks private / loopback targets by default) ----------
  function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
      const [a, b] = ip.split('.').map(Number);
      return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    if (net.isIPv6(ip)) {
      const x = ip.toLowerCase();
      if (x === '::1' || x === '::' || x.startsWith('fe80') || x.startsWith('fc') || x.startsWith('fd')) return true;
      const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
      return m ? isPrivateIp(m[1]) : false;
    }
    return true;
  }
  const dnsCache = new Map();
  const dnsPending = new Map();
  function safeLookup(hostname, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    opts = opts || {};
    const key = hostname + '|' + (opts.family || 0) + '|' + (opts.all ? 1 : 0);
    const hit = dnsCache.get(key);
    if (hit && Date.now() - hit.t < 60000) {
      process.nextTick(() => { if (hit.err) cb(hit.err); else cb(null, hit.address, hit.family); });
      return;
    }
    const waiters = dnsPending.get(key);
    if (waiters) { waiters.push(cb); return; }
    dnsPending.set(key, [cb]);
    dns.lookup(hostname, opts, (err, address, family) => {
      let res;
      if (err) res = { err, t: Date.now() - 55000 }; // failures are remembered for ~5 s
      else {
        const list = Array.isArray(address) ? address : [{ address, family }];
        if (!ALLOW_PRIVATE && list.some((a) => isPrivateIp(a.address))) res = { err: new Error('blocked private address'), t: Date.now() };
        else res = { address, family, t: Date.now() };
      }
      if (dnsCache.size > 2000) dnsCache.clear();
      dnsCache.set(key, res);
      const ws = dnsPending.get(key) || [];
      dnsPending.delete(key);
      for (const w of ws) { if (res.err) w(res.err); else w(null, res.address, res.family); }
    });
  }
  function dial(host, port) {
    if (!(port >= 1 && port <= 65535)) throw new Error('bad port');
    if (!host || host.length > 253) throw new Error('bad host');
    if (net.isIP(host) && !ALLOW_PRIVATE && isPrivateIp(host)) throw new Error('blocked private address');
    const s = net.connect({ host, port, lookup: safeLookup });
    s.setNoDelay(true); s.setKeepAlive(true, 15000); s.setTimeout(12000);
    s.once('connect', () => s.setTimeout(0));
    s.once('timeout', () => s.destroy(new Error('connect timeout')));
    return s;
  }

  // ---------- EXITS: send a config out through another provider (SOCKS5 / HTTP CONNECT). Fail closed: never falls back to a direct connection. ----------
  let exitMap = null;
  const exitFile = () => path.join(dataDirRef, 'exits.json');
  function exits() {
    if (!exitMap) { try { exitMap = JSON.parse(fs.readFileSync(exitFile(), 'utf8')) || {}; } catch (_) { exitMap = {}; } }
    return exitMap;
  }
  function exitSave() { try { fs.writeFileSync(exitFile() + '.tmp', JSON.stringify(exits()), { mode: 0o600 }); fs.renameSync(exitFile() + '.tmp', exitFile()); } catch (e) { Logger.warn('Could not save exits.json: ' + e.message); } }
  const exitReady = (x) => !!(x && x.seen && x.seen === x.cc);
  const exitTag = (l) => { const x = exits()[l.exit]; if (!x) return ''; const f = x.cc ? String.fromCodePoint(...x.cc.split('').map((c) => 127397 + c.charCodeAt(0))) + ' ' : ''; return f + x.name + ' - '; };
  /** A socket-like stream that reaches host:port through the exit. The host NAME is handed to the exit, so it is resolved there (no DNS here). */
  function tunnel(x, host, port) {
    if (!(port >= 1 && port <= 65535)) throw new Error('bad port');
    if (!host || host.length > 253) throw new Error('bad host');
    if ((net.isIP(host) && isPrivateIp(host)) || /(^|\.)(localhost|local|internal)\.?$/i.test(host)) throw new Error('blocked private address');
    let ready = false;
    const sock = x.type === 'https' ? tls.connect({ host: x.host, port: x.port, servername: net.isIP(x.host) ? undefined : x.host }) : net.connect({ host: x.host, port: x.port });
    const d = new (require('stream').Duplex)({
      allowHalfOpen: false,
      read() { if (ready) sock.resume(); },
      write(chunk, enc, cb) { const go = () => { if (sock.write(chunk)) cb(); else sock.once('drain', () => cb()); }; if (ready) go(); else d.once('connect', go); },
      final(cb) { const go = () => { sock.end(); cb(); }; if (ready) go(); else d.once('connect', go); },
      destroy(err, cb) { clearTimeout(timer); sock.destroy(); cb(err); }
    });
    d.setNoDelay = () => d; d.setKeepAlive = () => d;
    const timer = setTimeout(() => d.destroy(new Error('exit connect timeout')), 15000);
    sock.setNoDelay(true); sock.setKeepAlive(true, 15000);
    sock.on('error', (e) => d.destroy(new Error('exit: ' + e.message)));
    sock.on('close', () => { if (!ready) d.destroy(new Error('exit closed the connection')); });
    const take = (n) => new Promise((res) => { const t = () => { const b = sock.read(n); if (b === null) sock.once('readable', t); else res(b); }; t(); });
    const need = async (n) => { const b = await take(n); if (b.length !== n) throw new Error('exit sent a short reply'); return b; };
    async function socks() {
      const auth = !!x.user;
      sock.write(Buffer.from([5, 1, auth ? 2 : 0]));
      const m = await need(2);
      if (m[0] !== 5 || m[1] !== (auth ? 2 : 0)) throw new Error('exit refused the login method');
      if (auth) {
        const u = Buffer.from(x.user); const p = Buffer.from(x.pass || '');
        sock.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
        if ((await need(2))[1] !== 0) throw new Error('exit rejected the user / password');
      }
      let addr;
      if (net.isIPv4(host)) addr = Buffer.from([1].concat(host.split('.').map(Number)));
      else { const h = Buffer.from(net.isIPv6(host) ? new URL('http://[' + host + ']').hostname.slice(1, -1) : host); addr = Buffer.concat([Buffer.from([3, h.length]), h]); }
      sock.write(Buffer.concat([Buffer.from([5, 1, 0]), addr, Buffer.from([port >> 8, port & 255])]));
      const r = await need(4);
      if (r[1] !== 0) throw new Error('exit could not connect (code ' + r[1] + ')');
      await need(r[3] === 1 ? 6 : r[3] === 4 ? 18 : (await need(1))[0] + 2);
    }
    async function connectVerb() {
      const at = (net.isIPv6(host) ? '[' + host + ']' : host) + ':' + port;
      if (/[\s\/]/.test(at)) throw new Error('bad host');
      const auth = x.user ? 'Proxy-Authorization: Basic ' + Buffer.from(x.user + ':' + (x.pass || '')).toString('base64') + '\r\n' : '';
      sock.write('CONNECT ' + at + ' HTTP/1.1\r\nHost: ' + at + '\r\n' + auth + '\r\n');
      let head = '';
      while (!head.endsWith('\r\n\r\n')) { head += (await need(1)).toString('latin1'); if (head.length > 8192) throw new Error('exit reply too long'); }
      if (!/^HTTP\/1\.[01] 200/.test(head)) throw new Error('exit refused: ' + head.split('\r\n')[0]);
    }
    (x.type === 'socks5' ? socks() : connectVerb()).then(() => {
      if (d.destroyed) return;
      ready = true; clearTimeout(timer);
      sock.on('data', (b) => { if (!d.push(b)) sock.pause(); });
      sock.on('end', () => d.push(null));
      sock.on('close', () => d.destroy());
      d.emit('connect');
    }).catch((e) => d.destroy(e));
    return d;
  }
  /** Used for customer traffic: refuses unless the exit was checked and really is in the chosen country. */
  function dialExit(id, host, port) {
    const x = exits()[id];
    if (!x) throw new Error('exit no longer exists (blocked, no direct fallback)');
    if (!exitReady(x)) throw new Error('exit «' + x.name + '» is not verified in ' + (x.cc || '?') + ' (blocked)');
    return tunnel(x, host, port);
  }
  /** Ask Cloudflare, through the exit, which IP and country it sees. */
  function exitCheck(x) {
    return new Promise((resolve) => {
      let s = null; let body = ''; let done = false;
      const end = (r) => { if (done) return; done = true; clearTimeout(t); if (s) s.destroy(); x.checked_at = new Date().toISOString(); Object.assign(x, r); exitSave(); resolve(x); };
      const t = setTimeout(() => end({ error: 'timeout' }), 20000);
      try {
        const raw = tunnel(x, 'www.cloudflare.com', 443);
        raw.on('error', (e) => end({ error: e.message }));
        s = tls.connect({ socket: raw, servername: 'www.cloudflare.com' }, () => s.write('GET /cdn-cgi/trace HTTP/1.1\r\nHost: www.cloudflare.com\r\nConnection: close\r\n\r\n'));
        s.on('error', (e) => end({ error: e.message }));
        s.on('data', (c) => { body += c; if (body.length > 16384) end({ error: 'reply too long' }); });
        s.on('end', () => {
          const ip = (body.match(/^ip=(.+)$/m) || [])[1]; const loc = (body.match(/^loc=([A-Z0-9]{2})$/m) || [])[1];
          if (!ip || !loc) return end({ error: 'could not read the exit country' });
          if (!x.cc) x.cc = loc;
          end({ ip, seen: loc, error: '' });
        });
      } catch (e) { end({ error: e.message }); }
    });
  }
  // ---------- FREE COUNTRIES: the panel downloads warp-plus (Psiphon mode), runs one copy per country on loopback and restarts it when it stops working ----------
  const WARP = { ver: 'v1.2.6', x64: ['amd64', '380d2c8655b33db818adf407c706d52d14c2ab1764e702e91f356a7d7d9c3c98'], arm64: ['arm64', 'c0b430c117eaa33513fa012aca983303ee88a4bda0f935dc62ff016109e492f3'] };
  const FREE_CC = 'AT BE BG BR CA CH CZ DE DK EE ES FI FR GB HR HU IE IN IT JP LV NL NO PL PT RO RS SE SG SK UA US'.split(' ');
  const FREE_MAX = 8;
  const run = new Map(); // exit id -> { child, started, fails, next, log }
  const checking = new Set();
  let warpGetting = null;
  const warpBin = () => path.join(dataDirRef, 'bin', 'warp-plus');
  /** One file out of a zip (central directory -> local header -> raw deflate). */
  function unzipOne(buf, name) {
    let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('bad zip');
    let p = buf.readUInt32LE(e + 16);
    for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
      const nl = buf.readUInt16LE(p + 28); const off = buf.readUInt32LE(p + 42);
      if (buf.toString('utf8', p + 46, p + 46 + nl) === name) {
        const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
        const data = buf.subarray(start, start + buf.readUInt32LE(p + 20));
        return buf.readUInt16LE(p + 10) === 8 ? require('zlib').inflateRawSync(data) : data;
      }
      p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    }
    throw new Error('file not in zip');
  }
  function warpEnsure() {
    if (fs.existsSync(warpBin())) return Promise.resolve();
    if (!warpGetting) warpGetting = (async () => {
      const a = WARP[process.arch];
      if (process.platform !== 'linux' || !a) throw new Error('free countries need Linux x64 or arm64');
      const r = await fetch(`https://github.com/bepass-org/warp-plus/releases/download/${WARP.ver}/warp-plus_linux-${a[0]}.zip`, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('download failed: HTTP ' + r.status);
      const zip = Buffer.from(await r.arrayBuffer());
      if (crypto.createHash('sha256').update(zip).digest('hex') !== a[1]) throw new Error('download checksum mismatch (refused)');
      fs.mkdirSync(path.dirname(warpBin()), { recursive: true });
      fs.writeFileSync(warpBin() + '.tmp', unzipOne(zip, 'warp-plus'), { mode: 0o755 });
      fs.renameSync(warpBin() + '.tmp', warpBin());
    })().finally(() => { warpGetting = null; });
    return warpGetting;
  }
  function freeStart(id, x, r) {
    x.seen = ''; x.ip = ''; // blocked until the new process is verified
    const dir = path.join(dataDirRef, 'warp', x.cc); fs.mkdirSync(dir, { recursive: true });
    const child = require('child_process').spawn(warpBin(), ['-4', '--cfon', '--country', x.cc, '--bind', '127.0.0.1:' + x.port, '--cache-dir', dir], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH || '', HOME: dir, GOMEMLIMIT: '96MiB' } });
    r.child = child; r.started = Date.now(); r.fails = 0; r.log = '';
    const take = (d) => { r.log = (r.log + d).slice(-600); };
    child.stdout.on('data', take); child.stderr.on('data', take);
    const gone = (why) => { if (r.child !== child) return; r.child = null; x.seen = ''; x.error = why; r.next = Date.now() + 20000; };
    child.on('error', (e) => gone(e.message)); child.on('exit', (c) => gone('stopped (code ' + c + '), restarting: ' + r.log.trim().split('\n').pop()));
  }
  function freeStop(id) { const r = run.get(id); run.delete(id); if (r && r.child) r.child.kill('SIGKILL'); }
  process.on('exit', () => { for (const id of Array.from(run.keys())) freeStop(id); });
  function freeAdd(cc) {
    if (!FREE_CC.includes(cc)) throw new Error('no free server list for ' + cc);
    const all = Object.entries(exits());
    const have = all.find(([, x]) => x.managed && x.cc === cc); if (have) return have[0];
    if (all.filter(([, x]) => x.managed).length >= FREE_MAX) throw new Error('at most ' + FREE_MAX + ' free countries (memory)');
    let port = 40100; while (all.some(([, x]) => x.port === port)) port++;
    const id = 'x_' + crypto.randomBytes(5).toString('hex');
    exits()[id] = { name: new Intl.DisplayNames(['en'], { type: 'region' }).of(cc), cc, type: 'socks5', host: '127.0.0.1', port, user: '', pass: '', managed: true };
    exitSave(); return id;
  }
  /** install.sh --countries DE,US : added once; a country you delete in the panel stays deleted. */
  let seeded = false;
  function freeSeed() {
    seeded = true;
    const want = String(process.env.NX_FREE_COUNTRIES || '').toUpperCase().split(/[\s,]+/).filter((c) => FREE_CC.includes(c));
    const f = path.join(dataDirRef, 'exits-seeded.json');
    let done = []; try { done = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
    for (const c of want) if (!done.includes(c)) { try { freeAdd(c); done.push(c); } catch (e) { Logger.warn(e.message); } }
    if (want.length) fs.writeFileSync(f, JSON.stringify(done));
  }
  async function supervise() {
    if (!dataDirRef) return;
    if (!seeded) freeSeed();
    for (const [id, x] of Object.entries(exits())) {
      let r = run.get(id);
      if (!r) { r = { child: null, fails: 0, next: 0, log: '', checked: 0 }; run.set(id, r); }
      if (x.managed && !r.child) {
        if (Date.now() < r.next) continue;
        try { await warpEnsure(); if (exits()[id]) freeStart(id, x, r); } catch (e) { x.seen = ''; x.error = e.message; r.next = Date.now() + 60000; }
        r.checked = Date.now(); continue; // give it a few seconds before the first check
      }
      const every = exitReady(x) ? (x.managed ? 60000 : 300000) : 15000;
      if (checking.has(id) || Date.now() - (r.checked || 0) < every) continue;
      r.checked = Date.now(); checking.add(id);
      exitCheck(x).then(() => {
        r.fails = x.error || !exitReady(x) ? r.fails + 1 : 0;
        // stuck: restart it (a new process has 3 minutes to connect first)
        if (x.managed && r.child && r.fails >= 3 && Date.now() - r.started > 180000) r.child.kill('SIGKILL');
      }).catch(() => {}).finally(() => checking.delete(id));
    }
  }
  const exitTimer = setInterval(() => { supervise().catch((e) => Logger.warn('exits: ' + e.message)); }, 5000);
  if (exitTimer.unref) exitTimer.unref();

  // ---------- VLESS ----------
  function parseVless(buf) {
    if (buf.length < 18) return null;
    if (buf[0] !== 0) throw new Error('bad vless version');
    const h = buf.toString('hex', 1, 17);
    const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
    let pos = 17;
    pos += 1 + buf[pos];
    if (buf.length < pos + 4) return null;
    const cmd = buf[pos++];
    const port = buf.readUInt16BE(pos); pos += 2;
    const at = buf[pos++];
    let addr;
    if (at === 1) {
      if (buf.length < pos + 4) return null;
      addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4;
    } else if (at === 2) {
      if (buf.length < pos + 1) return null;
      const dl = buf[pos++];
      if (!dl || buf.length < pos + dl) return dl ? null : (() => { throw new Error('empty host'); })();
      addr = buf.toString('utf8', pos, pos + dl); pos += dl;
    } else if (at === 3) {
      if (buf.length < pos + 16) return null;
      const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16));
      addr = g.join(':'); pos += 16;
    } else throw new Error('bad address type ' + at);
    return { uuid, cmd, port, addr, rest: buf.subarray(pos) };
  }

  /** One tunnel session (WS connection or XHTTP session). Transport callbacks: down(buf)->bool, pause(), resume(), close(), touch(). */
  /** Central admission check for EVERY transport (WS, XHTTP, TCP): status, global/per-config caps, simultaneous-IP limit. '' = admitted. */
  function admission(o) {
    const l = st.links[o.uuid];
    if (!allowedHere(l)) return whyDenied(l);
    if (conns.size >= MAX_CONNS) return 'server connection cap reached';
    if (!NxGov.admit()) return 'server overloaded, retry in a moment';
    if ((perCfg.get(o.uuid) || 0) >= MAX_CONNS_PER_CONFIG) return 'too many connections for this config';
    if (!ipAllowed(l, o.uuid, o.ip)) return 'IP limit';
    return '';
  }
  function createRelay(o) {
    const why = admission(o);
    if (why) {
      logOnce(`adm|${o.ip}|${o.uuid}|${why}`, 'connection', `${o.ip} rejected: ${why}`, 'warn');
      setImmediate(() => { try { o.close(); } catch (_) {} }); // deferred: callers may still be initialising the variable that close() uses
      return { id: '', feed() {}, end() {}, uplinkEnd() {}, downDrain() {}, openPreset() {}, isOpen: () => false, active: () => false };
    }
    let closed = false; let target = null; let udp = null; let udpDest = null; let udpBuf = null; let udpTimer = null;
    let hdr = null; let first = !o.noRespHdr; let pending = null; let endTimer = null; let bpD = false; let bpU = false; let thrD = false; let thrU = false;
    const id = crypto.randomBytes(6).toString('base64url');
    conns.set(id, { uuid: o.uuid, ip: o.ip, transport: o.transport, connectedAt: nowIso(), bytes: 0, kill: () => end() });
    perCfg.set(o.uuid, (perCfg.get(o.uuid) || 0) + 1);
    counters.requests++;
    log('connection', `${o.ip} connected → «${labelOf(o.uuid)}» (${o.transport})`);

    function end() {
      if (closed) return;
      closed = true;
      conns.delete(id);
      { const k = (perCfg.get(o.uuid) || 1) - 1; if (k > 0) perCfg.set(o.uuid, k); else perCfg.delete(o.uuid); }
      if (udpTimer) clearTimeout(udpTimer);
      if (endTimer) clearTimeout(endTimer);
      if (target) { try { target.destroy(); } catch (_) {} }
      if (udp) { try { udp.close(); } catch (_) {} }
      try { o.close(); } catch (_) {}
    }
    function fail(msg) { noteError(msg); log('error', `«${labelOf(o.uuid)}» ${o.ip}: ${msg}`, 'warn'); end(); }
    function count(n, up) {
      if (!use(o.uuid, n, o.label, up)) { end(); return false; }
      const c = conns.get(id); if (c) c.bytes += n;
      if (o.touch) o.touch();
      return true;
    }
    function sendDown(buf) {
      if (closed || !buf.length || !count(buf.length, false)) return;
      const out = first ? Buffer.concat([RESP_HDR, buf]) : buf; first = false;
      if (o.down(out) === false && target) { bpD = true; target.pause(); }
      if (target && !thrD) { const w = NxGov.wait(o.uuid, buf.length); if (w > 3) { thrD = true; target.pause(); const tt = setTimeout(() => { thrD = false; if (!closed && !bpD && target && !target.destroyed) target.resume(); }, w); if (tt.unref) tt.unref(); } }
    }
    function openTcp(h) {
      const L = st.links[o.uuid];
      try { target = L && L.exit ? dialExit(L.exit, h.addr, h.port) : dial(h.addr, h.port); } catch (e) { return fail(e.message); }
      if (o.onConnect) target.once('connect', () => { try { o.onConnect(); } catch (_) {} });
      if (h.rest.length) target.write(h.rest);
      target.on('data', sendDown);
      target.on('drain', () => { bpU = false; if (o.resume && !thrU) o.resume(); });
      target.on('error', (e) => { if (!closed) noteError(`${h.addr}:${h.port} ${e.message}`); end(); });
      target.on('close', () => end());
    }
    function udpTick() { if (udpTimer) clearTimeout(udpTimer); udpTimer = setTimeout(() => end(), 60000); if (udpTimer.unref) udpTimer.unref(); }
    function udpIn(chunk) {
      udpBuf = udpBuf && udpBuf.length ? Buffer.concat([udpBuf, chunk]) : chunk;
      while (udpBuf.length >= 2) {
        const n = udpBuf.readUInt16BE(0);
        if (udpBuf.length < 2 + n) break;
        const pkt = udpBuf.subarray(2, 2 + n); udpBuf = udpBuf.subarray(2 + n);
        if (n) { try { udp.send(pkt, udpDest.port, udpDest.ip); } catch (_) {} }
      }
      udpTick();
    }
    function openUdp(h) {
      pending = [];
      safeLookup(h.addr, {}, (err, address, family) => {
        if (closed) return;
        if (err) return fail(err.message);
        udp = dgram.createSocket(family === 6 ? 'udp6' : 'udp4');
        udpDest = { ip: address, port: h.port };
        udp.on('message', (msg) => { if (!msg.length) return; const f = Buffer.allocUnsafe(2 + msg.length); f.writeUInt16BE(msg.length, 0); msg.copy(f, 2); sendDown(f); });
        udp.on('error', () => end());
        const q = pending; pending = null;
        if (h.rest.length) udpIn(h.rest);
        for (const c of q) udpIn(c);
        udpTick();
      });
    }
    function feed(chunk) {
      if (closed || !chunk.length) return;
      if (!count(chunk.length, true)) return;
      if (target) { if (target.write(chunk) === false && o.pause) { bpU = true; o.pause(); } if (!thrU && o.pause) { const w = NxGov.wait(o.uuid, chunk.length); if (w > 3) { thrU = true; o.pause(); const tt = setTimeout(() => { thrU = false; if (!closed && !bpU && o.resume) o.resume(); }, w); if (tt.unref) tt.unref(); } } return; }
      if (pending) { pending.push(chunk); return; }
      if (udpDest) { udpIn(chunk); return; }
      hdr = hdr ? Buffer.concat([hdr, chunk]) : chunk;
      let h;
      try { h = (o.proto === 'trojan' ? parseTrojan(hdr) : parseVless(hdr)); } catch (e) { return fail(e.message); }
      if (!h) { if (hdr.length > 8192) fail('tunnel header too long'); return; }
      hdr = null;
      if (h.uuid !== o.uuid) return fail('uuid mismatch');
      if (h.cmd === 1) openTcp(h); else if (h.cmd === 2 && st.links[o.uuid] && st.links[o.uuid].exit) {
        // UDP cannot use the exit, so it is never sent from this server. DNS is carried as DNS-over-TCP through the exit (same 2-byte framing).
        if (h.port !== 53) return end();
        openTcp(Object.assign({}, h, { addr: net.isIP(h.addr) && isPrivateIp(h.addr) ? '1.1.1.1' : h.addr }));
      } else if (h.cmd === 2) openUdp(h); else fail('unsupported vless command ' + h.cmd);
    }
    function uplinkEnd() {
      if (closed) return;
      if (target && !target.destroyed) { try { target.end(); } catch (_) {} } else if (!udp && !pending) { end(); return; }
      if (!endTimer) { endTimer = setTimeout(() => end(), 30000); if (endTimer.unref) endTimer.unref(); }
    }
    function openPreset(h) { if (!closed && !target) openTcp(h); } // SOCKS5: the destination was already negotiated
    return { id, feed, end, uplinkEnd, openPreset, downDrain: () => { bpD = false; if (target && !target.destroyed && !thrD) target.resume(); }, isOpen: () => !closed, active: () => !!(target || udp || pending) };
  }

  // ---------- WebSocket transport (minimal RFC 6455 server) ----------
  // Unmask a client frame. Big frames: copy into a fresh 4-byte-aligned buffer and XOR 32 bits at a time in place (several times faster than
  // per-word Buffer reads/writes); tiny frames: plain byte loop (cheaper than a dedicated allocation).
  const MASK_BUF = new Uint8Array(4); const MASK_W = new Uint32Array(MASK_BUF.buffer);
  function wsUnmask(src, s, len, maskOff) {
    if (len < 256) {
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = src[s + i] ^ src[maskOff + (i & 3)];
      return out;
    }
    const out = Buffer.allocUnsafeSlow(len);
    src.copy(out, 0, s, s + len);
    MASK_BUF[0] = src[maskOff]; MASK_BUF[1] = src[maskOff + 1]; MASK_BUF[2] = src[maskOff + 2]; MASK_BUF[3] = src[maskOff + 3];
    const m = MASK_W[0]; const words = len >>> 2; const w = new Uint32Array(out.buffer, out.byteOffset, words);
    for (let i = 0; i < words; i++) w[i] ^= m;
    for (let i = words << 2; i < len; i++) out[i] ^= MASK_BUF[i & 3];
    return out;
  }
  function rejectSocket(socket, code, text) {
    try { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch (_) {}
    setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 1500).unref();
  }
  function wsFrame(op, payload) {
    const n = payload.length; let h;
    if (n < 126) h = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }
    return [h, payload];
  }
  function wsSend(socket, op, payload) {
    if (socket.destroyed || !socket.writable) return true;
    const [h, p] = wsFrame(op, payload);
    socket.cork(); socket.write(h); const ok = p.length ? socket.write(p) : true; socket.uncork();
    return ok;
  }
  function serveWs(req, socket, head, uuid, ip, proto) {
    proto = proto === 'trojan' ? 'trojan' : 'vless';
    socket.setTimeout(0); socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    const key = req.headers['sec-websocket-key'];
    if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') return rejectSocket(socket, 400, 'Bad Request');
    let resp = 'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(key + WS_GUID).digest('base64') + '\r\n';
    const sub = String(req.headers['sec-websocket-protocol'] || '').split(',')[0].trim();
    if (sub && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(sub)) resp += 'Sec-WebSocket-Protocol: ' + sub + '\r\n';
    socket.write(resp + '\r\n');

    let closedWs = false;
    const relay = createRelay({
      uuid, ip, transport: proto + '-ws', label: proto === 'trojan' ? 'Trojan-WS' : 'VLESS-WS', proto, noRespHdr: proto === 'trojan',
      down: (b) => wsSend(socket, 2, b),
      pause: () => socket.pause(), resume: () => socket.resume(),
      close: () => {
        if (closedWs) return; closedWs = true;
        try { wsSend(socket, 8, Buffer.from([0x03, 0xe8])); socket.end(); } catch (_) {}
        setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 2000).unref();
      }
    });
    socket.on('drain', () => relay.downDrain());
    socket.on('error', () => relay.end());
    socket.on('end', () => relay.end()); // http sockets are half-open: a bare client FIN must tear the tunnel down
    socket.on('close', () => relay.end());

    let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    let frag = null; let fragSize = 0;
    let parts = []; let partsLen = 0; let need = 0; // collect chunks until the pending frame is complete (no repeated concat)
    function parse() {
      need = 0;
      while (buf.length >= 2 && relay.isOpen()) {
        const b0 = buf[0]; const b1 = buf[1];
        const fin = (b0 & 0x80) !== 0; const op = b0 & 0x0f; const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f; let off = 2;
        if (len === 126) { if (buf.length < 4) { need = 4; return; } len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) { need = 10; return; } if (buf.readUInt32BE(2) !== 0) return relay.end(); len = buf.readUInt32BE(6); off = 10; }
        if (!masked || len > MAX_WS_FRAME) return relay.end();
        if (buf.length < off + 4 + len) { need = off + 4 + len; return; }
        const s = off + 4;
        const payload = wsUnmask(buf, s, len, off);
        buf = buf.subarray(s + len);
        if (op === 8) { return relay.end(); }
        if (op === 9) { wsSend(socket, 10, payload); continue; }
        if (op === 10) continue;
        if (op === 0 || op === 1 || op === 2) {
          if (op !== 0) { frag = []; fragSize = 0; }
          if (!frag) return relay.end();
          frag.push(payload); fragSize += len;
          if (fragSize > MAX_WS_FRAME) return relay.end();
          if (fin) { const msg = frag.length === 1 ? frag[0] : Buffer.concat(frag); frag = null; relay.feed(msg); }
          continue;
        }
        return relay.end();
      }
      if (buf.length < 2) need = 2;
    }
    socket.on('data', (d) => {
      if (buf.length + partsLen + d.length < need) { parts.push(d); partsLen += d.length; return; }
      if (parts.length) { parts.push(d); buf = Buffer.concat([buf].concat(parts)); parts = []; partsLen = 0; }
      else buf = buf.length ? Buffer.concat([buf, d]) : d;
      parse();
    });
    if (buf.length) parse();
  }

  /** Returns true when the upgrade request belongs to a NOXEN config (path /ws/<uuid>). */
  function handleUpgrade(req, socket, head) {
    let p = String(req.url || '').split('?')[0];
    try { p = decodeURIComponent(p); } catch (_) {}
    const m = /^\/(ws|trws|hu|trhu)\/([0-9a-fA-F-]{36})\/?$/.exec(p);
    if (!m) return false;
    const kind = m[1]; const uuid = m[2].toLowerCase();
    const l = st.links[uuid];
    const ip = ipOf(req);
    if (!allowedHere(l)) { logOnce(`ws|${ip}|${uuid}`, 'connection', `${ip} WebSocket rejected: ${whyDenied(l)}${l ? ' («' + l.label + '»)' : ''}`, 'warn'); rejectSocket(socket, 403, 'Forbidden'); return true; }
    if (!ipAllowed(l, uuid, ip)) { logOnce(`wsip|${ip}|${uuid}`, 'connection', `${ip} → «${l.label}» rejected (IP limit)`, 'warn'); rejectSocket(socket, 403, 'Forbidden'); return true; }
    if (kind === 'ws' || kind === 'trws') serveWs(req, socket, head, uuid, ip, kind === 'trws' ? 'trojan' : 'vless');
    else serveHu(req, socket, head, uuid, ip, kind === 'trhu' ? 'trojan' : 'vless');
    return true;
  }

  // ---------- HTTPUpgrade transport (GET + Upgrade, then the raw VLESS / Trojan stream: no WebSocket framing at all) ----------
  function serveHu(req, socket, head, uuid, ip, proto) {
    socket.setTimeout(0); socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    const conn = String(req.headers.connection || '').toLowerCase(); const upg = String(req.headers.upgrade || '');
    if (!conn.includes('upgrade') || !upg || upg.length > 40 || /[\r\n]/.test(upg)) return rejectSocket(socket, 400, 'Bad Request');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: ' + upg + '\r\n\r\n');
    socket.allowHalfOpen = true; // a client FIN must not cut a download that is still coming
    const relay = createRelay({
      uuid, ip, transport: proto + '-httpupgrade', label: proto === 'trojan' ? 'Trojan-HU' : 'VLESS-HU', proto, noRespHdr: proto === 'trojan',
      down: (b) => (socket.destroyed || !socket.writable ? true : socket.write(b)),
      pause: () => socket.pause(), resume: () => socket.resume(),
      close: () => endSock(socket)
    });
    socket.on('drain', () => relay.downDrain());
    socket.on('data', (d) => relay.feed(d));
    socket.on('end', () => relay.uplinkEnd());
    socket.on('close', () => relay.end());
    socket.on('error', () => relay.end());
    if (head && head.length) relay.feed(Buffer.from(head));
  }

  // ---------- gRPC transport over HTTP/2 (Xray / V2Ray "gun" and "multi" modes) ----------
  // Each gRPC message = 5-byte header (flag, length) + protobuf Hunk { bytes data = 1 }. A MultiHunk (repeated data) has the same wire format.
  const GRPC_MAX_MSG = 4 * 1024 * 1024;
  function grpcFrame(data) {
    const n = data.length; const vl = n < 128 ? 1 : n < 16384 ? 2 : n < 2097152 ? 3 : 4;
    const out = Buffer.allocUnsafe(6 + vl + n); out[0] = 0; out.writeUInt32BE(1 + vl + n, 1); out[5] = 0x0a;
    let o = 6; let v = n; while (v >= 128) { out[o++] = (v & 127) | 128; v >>>= 7; } out[o++] = v;
    data.copy(out, o); return out;
  }
  /** Returns true when the stream was taken over (also when it was refused with a proper HTTP status). */
  function serveGrpc(stream, headers, proto, uuid) {
    const sess = stream.session; let real = ''; try { real = sess.socket && sess.socket._bkRealIp; } catch (_) {}
    const ip = ipOf({ headers: headers || {}, socket: { _bkRealIp: real, remoteAddress: (function () { try { return sess.socket.remoteAddress; } catch (_) { return ''; } })() } });
    const l = st.links[uuid];
    const deny = (code) => { try { stream.respond({ ':status': code }); stream.end(); } catch (_) { try { stream.close(); } catch (__) {} } return true; };
    if ((headers[':method'] || '') !== 'POST') return deny(404);
    if (!allowedHere(l)) { logOnce(`grpc|${ip}|${uuid}`, 'connection', `${ip} gRPC rejected: ${whyDenied(l)}${l ? ' («' + l.label + '»)' : ''}`, 'warn'); return deny(l ? 403 : 404); }
    if (!ipAllowed(l, uuid, ip)) { logOnce(`grpcip|${ip}|${uuid}`, 'connection', `${ip} → «${l.label}» rejected (IP limit)`, 'warn'); return deny(403); }
    if (ipBanned(ip)) return deny(403);
    try { stream.respond({ ':status': 200, 'content-type': 'application/grpc', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }, { waitForTrailers: true }); } catch (_) { return true; }
    stream.on('wantTrailers', () => { try { stream.sendTrailers({ 'grpc-status': '0' }); } catch (_) {} });
    let gone = false;
    const relay = createRelay({
      uuid, ip, transport: proto + '-grpc', label: proto === 'trojan' ? 'Trojan-gRPC' : 'VLESS-gRPC', proto, noRespHdr: proto === 'trojan',
      down: (b) => (gone || stream.destroyed || stream.closed ? true : stream.write(grpcFrame(b))),
      pause: () => stream.pause(), resume: () => stream.resume(),
      close: () => {
        if (gone) return; gone = true;
        try { if (!stream.destroyed) stream.end(); } catch (_) {}
        setTimeout(() => { try { if (!stream.closed) stream.close(); } catch (_) {} }, 2000).unref();
      }
    });
    stream.on('drain', () => relay.downDrain());
    stream.on('error', () => relay.end());
    stream.on('close', () => relay.end());
    stream.on('aborted', () => relay.end());
    let buf = Buffer.alloc(0);
    stream.on('end', () => relay.uplinkEnd());
    stream.on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= 5 && relay.isOpen()) {
        if (buf[0] !== 0) return relay.end(); // compressed messages are not used by tunnel clients
        const len = buf.readUInt32BE(1);
        if (len > GRPC_MAX_MSG) return relay.end();
        if (buf.length < 5 + len) break;
        const end = 5 + len; let pos = 5;
        while (pos < end) { // protobuf: field 1 (bytes) repeated; unknown length-delimited fields are skipped
          const tag = buf[pos++]; let n = 0; let shift = 0; let b;
          do { b = buf[pos++]; if (b === undefined) return relay.end(); n += (b & 127) * Math.pow(2, shift); shift += 7; } while (b & 128 && shift < 35);
          if ((tag & 7) !== 2 || pos + n > end) return relay.end();
          if (tag === 0x0a && n) relay.feed(buf.subarray(pos, pos + n));
          pos += n;
        }
        buf = buf.subarray(end);
      }
    });
    return true;
  }

  // ---------- raw TCP transports: VLESS-TCP / Trojan-TCP / SOCKS5 (user+password) ----------
  // Detected on the shared public port by the first bytes (and inside the TLS terminator after decryption), so they need no extra port.
  // Every byte goes through the same relay as WS/XHTTP: same data limit, expiry, IP limit and connection caps.
  const failBook = new Map(); // ip -> { n, reset, until }
  const ipBanned = (ip) => { const f = failBook.get(ip); return !!(f && f.until > nowMs()); };
  function noteAuthFail(ip) {
    const t = nowMs(); let f = failBook.get(ip);
    if (!f || f.reset < t) f = { n: 0, reset: t + 60000, until: 0 };
    f.n++; if (f.n >= 20) f.until = t + 5 * 60000; // 20 bad logins per minute -> 5 min cool-down
    failBook.set(ip, f); if (failBook.size > 5000) failBook.clear();
  }
  const uuidAt = (buf, off) => { const h = buf.toString('hex', off, off + 16); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };

  // Trojan password = the config UUID; the wire format carries sha224(password) as 56 hex characters.
  const trojanHashOf = new Map(); let trojanIdx = new Map(); let trojanIdxAt = 0;
  function trojanHash(uuid) {
    let h = trojanHashOf.get(uuid);
    if (!h) { h = crypto.createHash('sha224').update(uuid).digest('hex'); if (trojanHashOf.size > 20000) trojanHashOf.clear(); trojanHashOf.set(uuid, h); }
    return h;
  }
  function trojanLookup(hex) {
    let u = trojanIdx.get(hex);
    if (u) return st.links[u] ? u : null;
    const t = nowMs();
    if (t - trojanIdxAt < 2000) return null; // rebuilding is rate-limited so random hashes cannot burn CPU
    trojanIdxAt = t; trojanIdx = new Map();
    for (const id of Object.keys(st.links)) trojanIdx.set(trojanHash(id), id);
    u = trojanIdx.get(hex);
    return u && st.links[u] ? u : null;
  }
  /** Trojan request: sha224hex(56) CRLF cmd atyp addr port CRLF payload. Only CONNECT (cmd 1) is relayed. */
  function parseTrojan(buf) {
    if (buf.length < 62) return null;
    const hex = buf.toString('latin1', 0, 56);
    if (buf[56] !== 0x0d || buf[57] !== 0x0a || !/^[0-9a-f]{56}$/.test(hex)) throw new Error('bad trojan header');
    const uuid = trojanLookup(hex);
    if (!uuid) throw new Error('unknown trojan password');
    let pos = 58; const cmd = buf[pos++]; const at = buf[pos++]; let addr;
    if (at === 1) { if (buf.length < pos + 4 + 2 + 2) return null; addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4; }
    else if (at === 3) { if (buf.length < pos + 1) return null; const dl = buf[pos++]; if (!dl) throw new Error('empty host'); if (buf.length < pos + dl + 2 + 2) return null; addr = buf.toString('utf8', pos, pos + dl); pos += dl; }
    else if (at === 4) { if (buf.length < pos + 16 + 2 + 2) return null; const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16)); addr = g.join(':'); pos += 16; }
    else throw new Error('bad trojan address type ' + at);
    const port = buf.readUInt16BE(pos); pos += 2;
    if (buf[pos] !== 0x0d || buf[pos + 1] !== 0x0a) throw new Error('bad trojan header end');
    pos += 2;
    return { uuid, cmd, port, addr, rest: buf.subarray(pos) };
  }

  let socksCfgAt = 0; let socksCfgOn = false;
  const socksConfigured = () => { // true when at least one config uses the socks5 protocol (re-checked every 3 s)
    const t = nowMs(); if (t - socksCfgAt > 3000) { socksCfgAt = t; socksCfgOn = Object.values(st.links).some((l) => l.protocol === 'socks5' || (Array.isArray(l.protocols) && l.protocols.includes('socks5'))); } return socksCfgOn;
  };
  /** Looks at the first bytes of a connection. Returns { kind: 'vless'|'trojan'|'socks5', uuid? } or null (not ours). Unknown credentials return null on purpose. */
  function sniffTcp(chunk, o) {
    o = o || {};
    if (!chunk || chunk.length < 3) return null;
    if (chunk[0] === 0x00 && chunk.length >= 18) { const uuid = uuidAt(chunk, 1); return st.links[uuid] ? { kind: 'vless', uuid } : null; }
    if (chunk.length >= 58 && chunk[56] === 0x0d && chunk[57] === 0x0a) {
      const hex = chunk.toString('latin1', 0, 56);
      if (/^[0-9a-f]{56}$/.test(hex)) { const uuid = trojanLookup(hex); if (uuid) return { kind: 'trojan', uuid }; }
      return null;
    }
    if (chunk[0] === 0x05 && !o.socksTaken && socksConfigured() && chunk[1] >= 1 && chunk[1] <= 16 && chunk.length === 2 + chunk[1] && chunk.includes(0x02, 2)) return { kind: 'socks5' };
    return null;
  }
  function endSock(socket) {
    try { socket.end(); } catch (_) {}
    const t = setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 2000); if (t.unref) t.unref();
  }
  /** Take over a raw TCP (or already-decrypted TLS) socket whose first bytes were identified by sniffTcp. */
  function serveTcp(socket, first, hit, tlsWrapped) {
    const ip = cleanIp(socket._bkRealIp || socket.remoteAddress);
    socket.setTimeout(0); socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    socket.allowHalfOpen = true; // a client FIN must not cut the download that is still coming
    socket.on('error', () => {});
    if (ipBanned(ip)) { try { socket.destroy(); } catch (_) {} return; }
    if (hit.kind === 'socks5') return serveSocks(socket, first, ip, tlsWrapped);
    const vless = hit.kind === 'vless';
    const relay = createRelay({
      uuid: hit.uuid, ip, transport: hit.kind + '-tcp' + (tlsWrapped ? '-tls' : ''), label: vless ? 'VLESS-TCP' : 'Trojan-TCP', proto: hit.kind, noRespHdr: !vless,
      down: (b) => (socket.destroyed || !socket.writable ? true : socket.write(b)),
      pause: () => socket.pause(), resume: () => socket.resume(),
      close: () => endSock(socket)
    });
    socket.on('drain', () => relay.downDrain());
    socket.on('data', (d) => relay.feed(d));
    socket.on('end', () => relay.uplinkEnd());
    socket.on('close', () => relay.end());
    const hdrTimer = setTimeout(() => { if (relay.isOpen() && !relay.active()) relay.end(); }, 10000); // header never completed
    if (hdrTimer.unref) hdrTimer.unref();
    socket.once('close', () => clearTimeout(hdrTimer));
    relay.feed(first);
    socket.resume();
  }
  /** SOCKS5 with RFC 1929 user/password: username = config UUID, password = config UUID. CONNECT only. */
  function serveSocks(socket, first, ip, tlsWrapped, engine) {
    let state = 0; let buf = first; let uuid = ''; let relay = null; let connected = false;
    const kill = () => { try { socket.destroy(); } catch (_) {} };
    const timer = setTimeout(() => { if (!relay) kill(); }, 30000); if (timer.unref) timer.unref();
    socket.once('close', () => clearTimeout(timer));
    const reply = (rep) => { try { if (!socket.destroyed && socket.writable) socket.write(Buffer.from([5, rep, 0, 1, 0, 0, 0, 0, 0, 0])); } catch (_) {} };
    function start(addr, port, rest) {
      relay = createRelay({
        uuid, ip, transport: engine ? 'engine-tcp' : 'socks5-tcp' + (tlsWrapped ? '-tls' : ''), label: engine ? 'Engine' : 'SOCKS5-Auth', proto: 'socks5', noRespHdr: true,
        down: (b) => (socket.destroyed || !socket.writable ? true : socket.write(b)),
        pause: () => socket.pause(), resume: () => socket.resume(),
        onConnect: () => { connected = true; reply(0); },
        close: () => { if (!connected) reply(1); endSock(socket); }
      });
      socket.on('drain', () => relay.downDrain());
      socket.on('end', () => relay.uplinkEnd());
      socket.on('close', () => relay.end());
      relay.openPreset({ addr, port, cmd: 1, rest: Buffer.alloc(0) });
      if (rest.length) relay.feed(rest); // counted + limited like all other payload
    }
    function step() {
      for (;;) {
        if (state === 0) { // greeting: only "username/password" (0x02) is offered
          if (buf.length < 2) return;
          if (buf[0] !== 5) return kill();
          const n = buf[1]; if (buf.length < 2 + n) return;
          const ok = buf.subarray(2, 2 + n).includes(2); buf = buf.subarray(2 + n);
          if (!ok) { try { socket.write(Buffer.from([5, 0xff])); } catch (_) {} return endSock(socket); }
          socket.write(Buffer.from([5, 2])); state = 1; continue;
        }
        if (state === 1) { // RFC 1929
          if (buf.length < 2) return;
          if (buf[0] !== 1) return kill();
          const ul = buf[1]; if (buf.length < 3 + ul) return;
          const pl = buf[2 + ul]; if (buf.length < 3 + ul + pl) return;
          const user = buf.toString('utf8', 2, 2 + ul).toLowerCase(); const pass = buf.toString('utf8', 3 + ul, 3 + ul + pl).toLowerCase();
          buf = buf.subarray(3 + ul + pl);
          const l = UUID_RE.test(user) ? st.links[user] : null;
          if (!l || pass !== user || !allowedHere(l) || (!engine && !ipAllowed(l, user, ip))) {
            if (!l || pass !== user) noteAuthFail(ip);
            logOnce(`sk|${ip}|${user.slice(0, 36)}`, 'connection', `${ip} SOCKS5 login rejected: ${l && pass === user ? whyDenied(l) : 'bad credentials'}`, 'warn');
            try { socket.write(Buffer.from([1, 1])); } catch (_) {} return endSock(socket);
          }
          uuid = user; socket.write(Buffer.from([1, 0])); state = 2; continue;
        }
        if (state === 2) { // request
          if (buf.length < 5) return;
          if (buf[0] !== 5) return kill();
          const cmd = buf[1]; const at = buf[3]; let pos = 4; let addr;
          if (at === 1) { if (buf.length < pos + 6) return; addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4; }
          else if (at === 3) { const dl = buf[pos]; if (!dl) { reply(1); return endSock(socket); } if (buf.length < pos + 1 + dl + 2) return; addr = buf.toString('utf8', pos + 1, pos + 1 + dl); pos += 1 + dl; }
          else if (at === 4) { if (buf.length < pos + 18) return; const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16)); addr = g.join(':'); pos += 16; }
          else { reply(8); return endSock(socket); }
          const port = buf.readUInt16BE(pos); pos += 2;
          const rest = buf.subarray(pos); buf = Buffer.alloc(0);
          if (cmd !== 1) { reply(7); return endSock(socket); } // BIND / UDP ASSOCIATE are not offered
          state = 3; return start(addr, port, rest);
        }
        return;
      }
    }
    socket.on('data', (d) => {
      if (relay) return relay.feed(d);
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      if (buf.length > 2048) return kill();
      step();
    });
    step();
    socket.resume();
  }

  // ---------- XHTTP transport (packet-up / stream-up / stream-one) ----------
  const XH_HEADERS = { 'Content-Type': 'application/grpc', 'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no' };
  function xhFinish(res, code) { if (res.headersSent) { try { res.end(); } catch (_) {} return; } if (code === 404) { const b = Buffer.from(NX_NGINX_404); res.writeHead(404, { 'Content-Type': 'text/html', 'Content-Length': b.length, 'Server': 'nginx' }); res.end(b); return; } res.writeHead(code, { 'Content-Length': 0 }); res.end(); }
  function xhClose(s) {
    s.closed = true; sessions.delete(s.key);
    if (s.down) { const d = s.down; s.down = null; try { d.end(); } catch (_) {} }
    if (s.srcRes && s.srcRes !== s.down) { try { xhFinish(s.srcRes, 200); } catch (_) {} }
    if (s.src) { try { s.src.destroy(); } catch (_) {} }
  }
  function xhDown(s, b) {
    if (s.down && !s.down.destroyed) return s.down.write(b);
    s.downBuf.push(b); s.downBytes += b.length;
    return s.downBytes < 2 * 1024 * 1024;
  }
  function xhSession(uuid, sid, mode, ip) {
    const key = uuid + '/' + sid;
    let s = sessions.get(key);
    if (s) { s.last = nowMs(); return s; }
    const l = st.links[uuid];
    if (!allowedHere(l)) return { err: 403 };
    if (!ipAllowed(l, uuid, ip)) { logOnce(`xhip|${ip}|${uuid}`, 'connection', `${ip} → «${l.label}» rejected (IP limit)`, 'warn'); return { err: 403 }; }
    if (sessions.size >= 5000) return { err: 503 };
    s = { key, uuid, mode, ip, last: nowMs(), down: null, downBuf: [], downBytes: 0, src: null, srcRes: null, seqBuf: new Map(), nextSeq: 0, closed: false, relay: null };
    s.relay = createRelay({
      uuid, ip, transport: 'xhttp-' + mode, label: 'VLESS-XHTTP',
      down: (b) => xhDown(s, b),
      pause: () => { if (s.src) s.src.pause(); }, resume: () => { if (s.src) s.src.resume(); },
      close: () => xhClose(s), touch: () => { s.last = nowMs(); }
    });
    sessions.set(key, s);
    return s;
  }
  function xhAttachDown(s, res) {
    if (s.down && s.down !== res) { try { s.down.end(); } catch (_) {} }
    s.down = res;
    res.writeHead(200, XH_HEADERS);
    if (res.flushHeaders) res.flushHeaders();
    for (const b of s.downBuf) res.write(b);
    s.downBuf = []; s.downBytes = 0;
    res.on('drain', () => s.relay.downDrain());
    res.once('close', () => { if (s.down === res) { s.down = null; s.relay.end(); } });
    s.relay.downDrain();
  }
  function xhttpMiddleware(req, res, next) {
    const url = req.url || '';
    if (!url.startsWith(XH_BASE + '/')) return next();
    let p = url.split('?')[0];
    try { p = decodeURIComponent(p); } catch (_) {}
    const segs = p.slice(XH_BASE.length + 1).split('/');
    while (segs.length && segs[segs.length - 1] === '') segs.pop();
    const mode = segs[0]; const uuid = String(segs[1] || '').toLowerCase();
    const ip = ipOf(req);
    if (!['packet-up', 'stream-up', 'stream-one'].includes(mode) || !UUID_RE.test(uuid)) { logOnce(`xhp|${ip}`, 'connection', `${ip} XHTTP request with a bad path (mode/UUID)`, 'warn'); return xhFinish(res, 404); }
    if (!allowedHere(st.links[uuid])) { logOnce(`xh|${ip}|${uuid}`, 'connection', `${ip} XHTTP rejected: ${whyDenied(st.links[uuid])}${st.links[uuid] ? ' («' + st.links[uuid].label + '»)' : ''}`, 'warn'); return xhFinish(res, 403); }
    try { req.socket.setTimeout(0); req.socket.setNoDelay(true); req.socket.setKeepAlive(true, 15000); } catch (_) {}

    if (req.method === 'GET') {
      if (mode === 'stream-one' || segs.length < 3 || !SID_RE.test(segs[2])) return xhFinish(res, 404);
      const s = xhSession(uuid, segs[2], mode, ip);
      if (s.err) return xhFinish(res, s.err);
      if (s.closed) return xhFinish(res, 404);
      return xhAttachDown(s, res);
    }
    if (req.method !== 'POST') return xhFinish(res, 405);

    if (mode === 'stream-one') {
      const s = xhSession(uuid, crypto.randomBytes(9).toString('base64url'), mode, ip);
      if (s.err) return xhFinish(res, s.err);
      s.src = req;
      xhAttachDown(s, res);
      req.on('data', (c) => s.relay.feed(c));
      req.on('end', () => s.relay.uplinkEnd());
      req.on('error', () => s.relay.end());
      req.on('close', () => { if (!req.complete) s.relay.end(); });
      return undefined;
    }
    if (segs.length < 3 || !SID_RE.test(segs[2])) return xhFinish(res, 404);
    const s = xhSession(uuid, segs[2], mode, ip);
    if (s.err) return xhFinish(res, s.err);
    if (s.closed) return xhFinish(res, 404);

    if (mode === 'stream-up') {
      s.src = req; s.srcRes = res;
      req.on('data', (c) => s.relay.feed(c));
      req.on('end', () => { s.src = null; s.srcRes = null; s.relay.uplinkEnd(); xhFinish(res, 200); });
      req.on('error', () => s.relay.end());
      req.on('close', () => { if (!req.complete) s.relay.end(); });
      return undefined;
    }
    // packet-up: POST /<sid>/<seq>
    const seq = parseInt(segs[3], 10);
    if (!(seq >= 0)) return xhFinish(res, 400);
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 16 * 1024 * 1024) { s.relay.end(); req.destroy(); return; } chunks.push(c); });
    req.on('error', () => {});
    req.on('end', () => {
      if (s.closed) return xhFinish(res, 404);
      const body = Buffer.concat(chunks);
      if (body.length) {
        if (seq === s.nextSeq) {
          s.relay.feed(body); s.nextSeq++;
          while (s.seqBuf.has(s.nextSeq)) { const b = s.seqBuf.get(s.nextSeq); s.seqBuf.delete(s.nextSeq); s.relay.feed(b); s.nextSeq++; }
        } else if (seq > s.nextSeq) {
          if (s.seqBuf.size >= 256) { s.relay.end(); return xhFinish(res, 502); }
          s.seqBuf.set(seq, body);
        }
      }
      xhFinish(res, s.closed ? 403 : 200);
    });
    return undefined;
  }

  // ======================= NX ENGINE: per-customer Reality / Hysteria2 / TUIC / Shadowsocks / VMess / WireGuard =======================
  // sing-box runs these protocols with every customer as its own user. A customer's TCP traffic is handed back to this process through a
  // loopback SOCKS5 endpoint (username = password = the config UUID), so quota, expiry, disable and connection limits work exactly like for the
  // native protocols. UDP (QUIC, games) leaves directly (NX_ENGINE_UDP=block refuses it, so QUIC falls back to TCP and counts as well).
  const ENGINE_PROTOS = ['vless-reality', 'reality-xhttp', 'reality-grpc', 'hysteria2', 'tuic', 'shadowsocks', 'vmess', 'wireguard'];
  const NXE = { procs: { sb: null, xray: null }, hashes: { sb: '', xray: '' }, meterPort: 0, meter: null, state: null, busy: false, binWarnAt: { sb: 0, xray: 0 }, initDone: false };
  const nxeEnv = (k, d) => { const v = String(process.env[k] || '').trim(); return v || d; };
  const nxePort = (k, d) => { const n = parseInt(process.env[k], 10); return n >= 1 && n <= 65535 ? n : d; };
  const nxePorts = () => ({ reality: nxePort('NX_REALITY_PORT', 8443), hy2: nxePort('NX_HY2_PORT', 8444), tuic: nxePort('NX_TUIC_PORT', 8445), ss: nxePort('NX_SS_PORT', 8446), vmess: nxePort('NX_VMESS_PORT', 8447), wg: nxePort('NX_WG_PORT', 8448), rx: nxePort('NX_REALITY_XHTTP_PORT', 8449), rg: nxePort('NX_REALITY_GRPC_PORT', 8450) });
  const nxeFile = () => path.join(dataDirRef, 'engine.json');
  const nxeSave = () => { try { const f = nxeFile(); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(NXE.state), { mode: 0o600 }); fs.renameSync(tmp, f); } catch (e) { Logger.warn('engine state not saved: ' + e.message); } };
  const x25519 = () => { const kp = crypto.generateKeyPairSync('x25519'); return { priv: kp.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32), pub: kp.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32) }; };
  function nxeState() {
    if (NXE.state) return NXE.state;
    let s = {}; try { s = JSON.parse(fs.readFileSync(nxeFile(), 'utf8')); } catch (_) {}
    if (!s || typeof s !== 'object') s = {};
    let dirty = false;
    if (!s.reality || !s.reality.priv) { const k = x25519(); s.reality = { priv: k.priv.toString('base64url'), pub: k.pub.toString('base64url'), sid: crypto.randomBytes(8).toString('hex') }; dirty = true; }
    if (!s.ssKey) { s.ssKey = crypto.randomBytes(32).toString('base64'); dirty = true; }
    if (!s.obfs) { s.obfs = crypto.randomBytes(12).toString('hex'); dirty = true; }
    if (!s.wg || !s.wg.priv) { const k = x25519(); s.wg = { priv: k.priv.toString('base64'), pub: k.pub.toString('base64'), salt: crypto.randomBytes(16).toString('hex'), ips: {} }; dirty = true; }
    if (!s.wg.ips) s.wg.ips = {};
    NXE.state = s; if (dirty) nxeSave();
    return s;
  }
  /** WireGuard: every customer gets a stable key pair (derived from a secret salt + the UUID) and a stable tunnel address. */
  function nxeWgKeys(uuid) {
    const priv = crypto.createHash('sha256').update(nxeState().wg.salt + uuid).digest();
    const der = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), priv]);
    const pub = crypto.createPublicKey(crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })).export({ type: 'spki', format: 'der' }).subarray(-32);
    return { priv: priv.toString('base64'), pub: pub.toString('base64') };
  }
  function nxeWgIp(uuid) {
    const s = nxeState(); if (s.wg.ips[uuid]) return s.wg.ips[uuid];
    const used = new Set(Object.values(s.wg.ips)); let n = 2; while (used.has(n) || (n & 255) === 0 || (n & 255) === 255) n++;
    s.wg.ips[uuid] = n; nxeSave(); return n;
  }
  const nxeWgAddr = (n) => '10.77.' + (n >> 8) + '.' + (n & 255);
  const nxeSsUser = (uuid) => crypto.createHash('sha256').update('nx-ss|' + uuid).digest('base64'); // 32-byte user key (2022-blake3-aes-256-gcm)
  const nxeReality = () => { const t = nxeEnv('NX_REALITY_TARGET', 'www.microsoft.com:443'); const m = /^([^:]+)(?::(\d+))?$/.exec(t) || []; return { host: m[1] || 'www.microsoft.com', port: parseInt(m[2], 10) || 443, sni: m[1] || 'www.microsoft.com' }; };
  function nxeCerts() {
    const rc = nxRealCertFiles(); if (NX_REAL.on && rc.c && rc.k) return { cert: rc.c, key: rc.k };
    const cert = path.join(dataDirRef, 'cert', 'cert.pem'); const key = path.join(dataDirRef, 'cert', 'key.pem');
    ensureTlsCertificates(cert, key, process.env.DOMAIN || 'localhost');
    return { cert, key };
  }
  const nxeRealityOnXray = () => nxeEnv('NX_REALITY_ENGINE', 'xray').toLowerCase() !== 'singbox';
  const servedByXray = (p) => p === 'reality-xhttp' || p === 'reality-grpc' || (p === 'vless-reality' && nxeRealityOnXray());
  const nxeProtosOf = (u) => { const l = st.links[u]; const ps = (l.protocols && l.protocols.length ? l.protocols : [l.protocol]); return ps.filter((p) => ENGINE_PROTOS.includes(p)); };
  const nxeUsers = () => Object.keys(st.links).filter((u) => nxeProtosOf(u).length).sort();
  /** The sing-box configuration for the current customers (a customer may hold several of these protocols at once). */
  function nxeBuild(users) {
    const S = nxeState(); const P = nxePorts(); const f = nxeCerts();
    const listen = nxeEnv('NX_ENGINE_LISTEN', '0.0.0.0'); const block = /^(block|1|true|on)$/i.test(nxeEnv('NX_ENGINE_UDP', 'allow'));
    const tls = (alpn) => ({ enabled: true, certificate_path: f.cert, key_path: f.key, alpn, min_version: '1.2' });
    const out = [{ type: 'direct', tag: 'direct' }];
    const by = { 'vless-reality': [], hysteria2: [], tuic: [], shadowsocks: [], vmess: [] };
    const rules = []; const peers = []; const wgSrc = []; const authUsers = [];
    for (const uuid of users) {
      const protos = nxeProtosOf(uuid).filter((p) => !servedByXray(p)); const tag = 'u-' + uuid;
      out.push({ type: 'socks', tag, server: '127.0.0.1', server_port: NXE.meterPort, version: '5', username: uuid, password: uuid });
      let auth = false;
      for (const proto of protos) {
        if (proto === 'wireguard') {
          if (st.links[uuid].exit) continue; // raw IP tunnel: not offered through an exit, so nothing can slip out directly
          const addr = nxeWgAddr(nxeWgIp(uuid)); const k = nxeWgKeys(uuid);
          peers.push({ public_key: k.pub, allowed_ips: [addr + '/32'] }); wgSrc.push(addr + '/32');
          rules.push({ inbound: ['nx-wg'], source_ip_cidr: [addr + '/32'], network: 'tcp', outbound: tag });
          continue;
        }
        auth = true;
        if (proto === 'vless-reality') by[proto].push({ name: uuid, uuid, flow: 'xtls-rprx-vision' });
        else if (proto === 'vmess') by[proto].push({ name: uuid, uuid, alterId: 0 });
        else if (proto === 'shadowsocks') by[proto].push({ name: uuid, password: nxeSsUser(uuid) });
        else if (proto === 'hysteria2') by[proto].push({ name: uuid, password: uuid });
        else if (proto === 'tuic') by[proto].push({ name: uuid, uuid, password: uuid });
      }
      if (auth) { authUsers.push(uuid); rules.push({ auth_user: [uuid], network: 'tcp', outbound: tag }); }
    }
    // UDP: straight out (or only DNS when blocked)
    if (authUsers.length) { if (block) rules.push({ auth_user: authUsers, network: 'udp', port: [53], outbound: 'direct' }, { auth_user: authUsers, network: 'udp', action: 'reject' }); else rules.push({ auth_user: authUsers, network: 'udp', outbound: 'direct' }); }
    if (wgSrc.length) { if (block) rules.push({ inbound: ['nx-wg'], network: 'udp', port: [53], outbound: 'direct' }, { inbound: ['nx-wg'], network: 'udp', action: 'reject' }); else rules.push({ inbound: ['nx-wg'], network: 'udp', outbound: 'direct' }); }
    for (const uuid of users) if (st.links[uuid].exit) {
      rules.unshift({ auth_user: [uuid], network: 'udp', action: 'reject' });
      if (wgSrc.length) rules.unshift({ inbound: ['nx-wg'], source_ip_cidr: [nxeWgAddr(nxeWgIp(uuid)) + '/32'], network: 'udp', action: 'reject' });
    }
    const inbounds = [];
    if (by['vless-reality'].length) { const R = nxeReality(); inbounds.push({ type: 'vless', tag: 'nx-reality', listen, listen_port: P.reality, users: by['vless-reality'], tls: { enabled: true, server_name: R.sni, reality: { enabled: true, handshake: { server: R.host, server_port: R.port }, private_key: S.reality.priv, short_id: [S.reality.sid] } } }); }
    if (by.vmess.length) inbounds.push({ type: 'vmess', tag: 'nx-vmess', listen, listen_port: P.vmess, users: by.vmess, tls: tls(['http/1.1']), transport: { type: 'ws', path: '/vmess' } });
    if (by.shadowsocks.length) inbounds.push({ type: 'shadowsocks', tag: 'nx-ss', listen, listen_port: P.ss, method: '2022-blake3-aes-256-gcm', password: S.ssKey, users: by.shadowsocks });
    if (by.hysteria2.length) { const ib = { type: 'hysteria2', tag: 'nx-hy2', listen, listen_port: P.hy2, users: by.hysteria2, tls: tls(['h3']) }; if (nxeEnv('NX_HY2_OBFS', 'on') !== 'off') ib.obfs = { type: 'salamander', password: S.obfs }; inbounds.push(ib); }
    if (by.tuic.length) inbounds.push({ type: 'tuic', tag: 'nx-tuic', listen, listen_port: P.tuic, users: by.tuic, congestion_control: 'bbr', tls: tls(['h3']) });
    const tags = inbounds.map((i) => i.tag).concat(peers.length ? ['nx-wg'] : []);
    rules.push({ inbound: tags, action: 'reject' }); // anything not matched above is refused (never an open door)
    const cfg = { log: { level: 'warn', timestamp: true }, inbounds, outbounds: out, route: { rules, final: 'direct' } };
    if (peers.length) cfg.endpoints = [{ type: 'wireguard', tag: 'nx-wg', system: false, address: ['10.77.0.1/16'], private_key: S.wg.priv, listen_port: P.wg, mtu: 1280, peers }];
    return cfg;
  }
  /** REALITY is served by Xray (the reference implementation): Xray based apps (v2rayNG, v2rayN...) send handshakes that sing-box's older REALITY server cannot read.
   *  Three flavours: REALITY + TCP (Vision), REALITY + XHTTP, REALITY + gRPC. */
  function nxeBuildXray(users) {
    const S = nxeState(); const P = nxePorts(); const R = nxeReality(); const listen = nxeEnv('NX_ENGINE_LISTEN', '0.0.0.0');
    const block = /^(block|1|true|on)$/i.test(nxeEnv('NX_ENGINE_UDP', 'allow'));
    const outbounds = [{ tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' }]; const rules = [];
    const cl = { 'vless-reality': [], 'reality-xhttp': [], 'reality-grpc': [] };
    for (const uuid of users) {
      const protos = nxeProtosOf(uuid).filter(servedByXray);
      outbounds.push({ tag: 'u-' + uuid, protocol: 'socks', settings: { address: '127.0.0.1', port: NXE.meterPort, user: uuid, pass: uuid } });
      rules.push({ type: 'field', user: [uuid], network: 'tcp', outboundTag: 'u-' + uuid });
      for (const p of protos) cl[p].push(p === 'vless-reality' ? { id: uuid, email: uuid, flow: 'xtls-rprx-vision' } : { id: uuid, email: uuid });
    }
    if (block) rules.push({ type: 'field', network: 'udp', port: '53', outboundTag: 'direct' }, { type: 'field', network: 'udp', outboundTag: 'block' }); else rules.push({ type: 'field', network: 'udp', outboundTag: 'direct' });
    const exitUsers = users.filter((u) => st.links[u].exit && nxeProtosOf(u).some(servedByXray));
    if (exitUsers.length) rules.unshift({ type: 'field', user: exitUsers, network: 'udp', outboundTag: 'block' });
    const reality = { show: false, dest: R.host + ':' + R.port, serverNames: [R.sni], privateKey: S.reality.priv, shortIds: [S.reality.sid] };
    const inb = (tag, port, clients, net, extra) => ({ tag, listen, port, protocol: 'vless', settings: { clients, decryption: 'none' }, streamSettings: Object.assign({ network: net, security: 'reality', realitySettings: reality }, extra || {}) });
    const inbounds = [];
    if (cl['vless-reality'].length) inbounds.push(inb('nx-reality', P.reality, cl['vless-reality'], 'tcp'));
    if (cl['reality-xhttp'].length) inbounds.push(inb('nx-reality-xhttp', P.rx, cl['reality-xhttp'], 'xhttp', { xhttpSettings: { path: nxeRealityXhttpPath(), mode: 'auto' } }));
    if (cl['reality-grpc'].length) inbounds.push(inb('nx-reality-grpc', P.rg, cl['reality-grpc'], 'grpc', { grpcSettings: { serviceName: nxeRealityGrpcService() } }));
    return { log: { loglevel: 'warning' }, inbounds, outbounds, routing: { domainStrategy: 'AsIs', rules } };
  }
  const nxeRealityXhttpPath = () => '/' + nxeEnv('NX_REALITY_XHTTP_PATH', 'rx').replace(/^\/+/, '');
  const nxeRealityGrpcService = () => nxeEnv('NX_REALITY_GRPC_SERVICE', 'rg');
  /** Loopback SOCKS5 endpoint: the engine sends every customer's TCP flows here, where they are limited and counted like any other tunnel. */
  function nxeStartMeter() {
    return new Promise((resolve, reject) => {
      if (NXE.meter) return resolve();
      const srv = net.createServer({ allowHalfOpen: true, pauseOnConnect: true }, (sock) => {
        sock.on('error', () => {});
        sock.once('data', (d) => { sock.pause(); serveSocks(sock, d, 'engine', false, true); });
        sock.resume();
      });
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => { NXE.meter = srv; NXE.meterPort = srv.address().port; resolve(); });
    });
  }
  const nxeBinOf = (slot) => path.join(dataDirRef, 'bin', (slot === 'xray' ? 'xray' : 'sing-box') + (process.platform === 'win32' ? '.exe' : ''));
  async function nxeEnsureBinary(slot) {
    const bin = nxeBinOf(slot); try { if (fs.statSync(bin).size > 1024 * 1024) return true; } catch (_) {}
    if (NXE.binWarnAt[slot] && Date.now() - NXE.binWarnAt[slot] < 300000) return false;
    NXE.binWarnAt[slot] = Date.now();
    try {
      const paths = { dataDir: dataDirRef, binDir: path.join(dataDirRef, 'bin'), certDir: path.join(dataDirRef, 'cert'), singboxBin: nxeBinOf('sb'), xrayBin: nxeBinOf('xray') };
      const bm = new BinaryManager({ paths });
      Logger.info('Customers use the engine protocols: fetching ' + (slot === 'xray' ? 'Xray' : 'sing-box') + '...');
      const ok = slot === 'xray' ? await bm.ensureXray() : await bm.ensureSingBox(); if (ok) NXE.binWarnAt[slot] = 0; return !!ok;
    } catch (e) { Logger.warn((slot === 'xray' ? 'Xray' : 'sing-box') + ' engine is not available (' + e.message + '): Reality / Hysteria2 / TUIC / Shadowsocks / VMess / WireGuard need it.'); return false; }
  }
  function nxeStop(slot) {
    const p = NXE.procs[slot]; if (!p) return; NXE.procs[slot] = null;
    try { p.kill('SIGTERM'); } catch (_) {}
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch (_) {} }, 3000); if (t.unref) t.unref();
  }
  function nxeSpawn(slot, args) {
    const logFile = path.join(dataDirRef, 'engine-' + slot + '.log'); let fd = null; try { fd = fs.openSync(logFile, 'a'); } catch (_) {}
    const p = spawn(nxeBinOf(slot), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    NXE.procs[slot] = p;
    const onData = (b) => { if (fd !== null) { try { fs.writeSync(fd, b); } catch (_) {} } const t = b.toString('utf8').replace(/\x1b\[[0-9;]*m/g, ''); for (const line of t.split('\n')) if (/FATAL|ERROR|panic|failed/i.test(line) && !/REALITY: processed invalid connection/.test(line)) Logger.warn('[engine] ' + line.trim().slice(0, 240)); };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('error', (e) => Logger.warn('engine process error: ' + e.message));
    p.on('exit', (code, sig) => {
      if (fd !== null) { try { fs.closeSync(fd); } catch (_) {} }
      if (NXE.procs[slot] === p) NXE.procs[slot] = null; else return; // replaced / stopped on purpose
      Logger.warn((slot === 'xray' ? 'Xray' : 'sing-box') + ' (customer protocols) exited with code ' + code + (sig ? ' (' + sig + ')' : '') + ': restarting');
      NXE.hashes[slot] = ''; // the next sync starts it again
    });
  }
  async function nxeSlot(slot, users, build, check) {
    if (!users.length) { if (NXE.procs[slot]) { Logger.info('No customer uses ' + (slot === 'xray' ? 'Reality' : 'the sing-box protocols') + ' any more: stopping it.'); nxeStop(slot); } NXE.hashes[slot] = ''; return null; }
    if (!(await nxeEnsureBinary(slot))) return null;
    await nxeStartMeter();
    const cfg = build(users); const text = JSON.stringify(cfg); const h = crypto.createHash('sha256').update(text).digest('hex');
    if (h === NXE.hashes[slot] && NXE.procs[slot]) return null;
    const file = path.join(dataDirRef, 'engine-' + slot + '.run.json'); fs.writeFileSync(file, text, { mode: 0o600 });
    const chk = spawnSync(nxeBinOf(slot), check(file), { encoding: 'utf8', timeout: 20000 });
    if (chk.status !== 0) { Logger.error((slot === 'xray' ? 'Xray' : 'sing-box') + ' refused the customer-protocol configuration: ' + String(chk.stderr || chk.stdout || '').replace(/\x1b\[[0-9;]*m/g, '').trim().slice(0, 400)); NXE.hashes[slot] = h; return null; }
    if (NXE.procs[slot]) { nxeStop(slot); await new Promise((r) => setTimeout(r, 700)); }
    nxeSpawn(slot, slot === 'xray' ? ['run', '-c', file] : ['run', '-c', file]); NXE.hashes[slot] = h;
    return cfg;
  }
  async function nxeSync() {
    if (NXE.busy || process.env.NX_LEAN) return; NXE.busy = true;
    try {
      if (!dataDirRef) return;
      const all = nxeUsers(); const names = [];
      const sbCfg = await nxeSlot('sb', all.filter((u) => nxeProtosOf(u).some((p) => !servedByXray(p))), nxeBuild, (f) => ['check', '-c', f]);
      if (sbCfg) names.push(...inboundsOf(sbCfg));
      const xrCfg = await nxeSlot('xray', all.filter((u) => nxeProtosOf(u).some(servedByXray)), nxeBuildXray, (f) => ['run', '-test', '-c', f]);
      if (xrCfg) names.push(...(xrCfg.inbounds || []).map((i) => i.tag.replace(/^nx-/, '')));
      if (names.length) Logger.success('Engine protocols running for ' + all.length + ' customer(s): ' + names.join(', '));
    } catch (e) { Logger.warn('engine sync failed: ' + e.message); }
    finally { NXE.busy = false; }
  }
  const inboundsOf = (cfg) => (cfg.inbounds || []).map((i) => i.tag.replace(/^nx-/, '')).concat((cfg.endpoints || []).map(() => 'wireguard'));
  function nxeInit() {
    if (NXE.initDone) return; NXE.initDone = true;
    const t = setInterval(() => { nxeSync().catch(() => {}); }, 5000); if (t.unref) t.unref();
    const t2 = setTimeout(() => { nxeSync().catch(() => {}); }, 1500); if (t2.unref) t2.unref();
    process.on('exit', () => { for (const k of ['sb', 'xray']) { try { if (NXE.procs[k]) NXE.procs[k].kill('SIGTERM'); } catch (_) {} } });
  }
  /** Share links for the engine protocols. */
  function buildEngineLink(l, uuid, host, proto, ep, sni, fp) {
    ep = ep || {}; const S = nxeState(); const P = nxePorts(); const R = nxeReality(); const enc = encodeURIComponent;
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    const label = prefix + (l.exit ? exitTag(l) : ep.name ? ep.name + ' - ' : geo) + l.label; const name = enc(label);
    const pcs = nxPcs(ep); const insecure = !NX_REAL.on; const pin = pcs ? pcs.toUpperCase().match(/../g).join(':') : '';
    const s = sni || host; fp = fp || 'chrome';
    switch (proto) {
      case 'reality-xhttp': return `vless://${uuid}@${host}:${P.rx}?encryption=none&security=reality&sni=${enc(R.sni)}&fp=${enc(fp)}&pbk=${S.reality.pub}&sid=${S.reality.sid}&type=xhttp&mode=auto&path=${enc(nxeRealityXhttpPath())}#${name}`;
      case 'reality-grpc': return `vless://${uuid}@${host}:${P.rg}?encryption=none&security=reality&sni=${enc(R.sni)}&fp=${enc(fp)}&pbk=${S.reality.pub}&sid=${S.reality.sid}&type=grpc&serviceName=${enc(nxeRealityGrpcService())}&mode=gun#${name}`;
      case 'vless-reality': return `vless://${uuid}@${host}:${P.reality}?encryption=none&flow=xtls-rprx-vision&security=reality&sni=${enc(R.sni)}&fp=${enc(fp)}&pbk=${S.reality.pub}&sid=${S.reality.sid}&type=tcp&headerType=none#${name}`;
      case 'hysteria2': { const q = ['sni=' + enc(s)]; if (insecure) q.push('insecure=1'); if (insecure && pin) q.push('pinSHA256=' + pin); if (nxeEnv('NX_HY2_OBFS', 'on') !== 'off') q.push('obfs=salamander', 'obfs-password=' + S.obfs); return `hysteria2://${uuid}@${host}:${P.hy2}?${q.join('&')}#${name}`; }
      case 'tuic': return `tuic://${uuid}:${uuid}@${host}:${P.tuic}?congestion_control=bbr&udp_relay_mode=native&alpn=h3&sni=${enc(s)}${insecure ? '&allow_insecure=1' : ''}#${name}`;
      case 'shadowsocks': return `ss://${Buffer.from('2022-blake3-aes-256-gcm:' + S.ssKey + ':' + nxeSsUser(uuid)).toString('base64url')}@${host}:${P.ss}#${name}`;
      case 'vmess': { const o = { v: '2', ps: label, add: host, port: String(P.vmess), id: uuid, aid: '0', scy: 'auto', net: 'ws', type: 'none', host: s, path: '/vmess', tls: 'tls', sni: s, alpn: 'http/1.1', fp }; if (insecure) { o.insecure = '1'; if (pcs) o.pcs = pcs; } return 'vmess://' + Buffer.from(JSON.stringify(o)).toString('base64'); }
      case 'wireguard': { const k = nxeWgKeys(uuid); const addr = nxeWgAddr(nxeWgIp(uuid)); return `wireguard://${enc(k.priv)}@${host}:${P.wg}?address=${enc(addr + '/32')}&publickey=${enc(S.wg.pub)}&mtu=1280#${name}`; }
    }
    return '';
  }

  // ======================= SERVER HEALTH (feeds the "Server" tab) =======================
  const SYSN = { rx: 0, tx: 0, last: null, started: false };
  function nxSysSample() {
    try {
      const t = fs.readFileSync('/proc/net/dev', 'utf8'); let rx = 0; let tx = 0;
      for (const line of t.split('\n').slice(2)) { const m = /^\s*([^:\s]+):\s*(\d+)(?:\s+\d+){7}\s+(\d+)/.exec(line); if (!m || m[1] === 'lo' || /^(docker|veth|br-|virbr|tun|wg)/.test(m[1])) continue; rx += Number(m[2]); tx += Number(m[3]); }
      const n = Date.now(); if (SYSN.last) { const dt = (n - SYSN.last.t) / 1000; if (dt > 0.4) { SYSN.rx = Math.max(0, (rx - SYSN.last.rx) / dt); SYSN.tx = Math.max(0, (tx - SYSN.last.tx) / dt); } }
      SYSN.last = { t: n, rx, tx };
    } catch (_) {}
  }
  function nxSysInit() { if (SYSN.started) return; SYSN.started = true; nxSysSample(); const t = setInterval(nxSysSample, 2000); if (t.unref) t.unref(); }
  function nxSystem() {
    const os2 = require('os'); const g = NxGov.view(); const mu = process.memoryUsage();
    const label = (u) => { const l = st.links[u]; return l ? l.label : String(u).slice(0, 8); };
    const online = new Set(); for (const c of conns.values()) if (c.uuid) online.add(c.uuid);
    let guard = {}; try { guard = NxMem.stats(); } catch (_) {}
    return {
      system: { cpu: g.state.sys_cpu, cores: os2.cpus().length, load: os2.loadavg(), mem_total: os2.totalmem(), mem_free: os2.freemem(), rss: mu.rss, heap: mu.heapUsed, uptime_s: Math.round(os2.uptime()), proc_uptime_s: Math.round(process.uptime()), net_rx: SYSN.rx, net_tx: SYSN.tx, node: process.version, platform: os2.platform() + ' ' + os2.arch(), engines: { singbox: !!(NXE.procs && NXE.procs.sb), xray: !!(NXE.procs && NXE.procs.xray) } },
      connections: conns.size, online_users: online.size,
      governor: Object.assign({}, g, { top: g.top.map((x) => Object.assign({ label: label(x.uuid) }, x)) }),
      memory_guard: { level: guard.level || 0, ratio: guard.ratio || 0, shed: guard.shed || 0 }
    };
  }

  /** XHTTP request that arrived on an HTTP/2 stream (served directly by the same handler as HTTP/1 requests). */
  function serveXhttpH2(stream, headers) {
    if (!String(headers[':path'] || '').startsWith(XH_BASE + '/')) return false;
    const c = nxH2Compat(stream, headers);
    xhttpMiddleware(c.req, c.res, () => xhFinish(c.res, 404));
    return true;
  }

  // ---------- timers ----------
  function startTimers() {
    if (started) return; started = true;
    { const rt = setInterval(() => { try { const n = Date.now(); let any = false; for (const l of Object.values(st.links)) { if (l.reset_days > 0) { if (!l.last_reset) { l.last_reset = n; any = true; continue; } if (n - l.last_reset >= l.reset_days * 86400000) { l.used_bytes = 0; l.up_bytes = 0; l.down_bytes = 0; l.last_reset = n - ((n - l.last_reset) % (l.reset_days * 86400000)); any = true; Logger.info('Traffic of «' + l.label + '» reset (every ' + l.reset_days + ' days).'); } } } if (any) save(); } catch (_) {} }, 60000); if (rt.unref) rt.unref(); }
    nxeInit(); nxSysInit(); nxDetectPublicIp().catch(() => {}); { const t = setInterval(() => { nxDetectPublicIp().catch(() => {}); }, 3600000); if (t.unref) t.unref(); }
    const t = setInterval(() => {
      try {
        const t0 = nowMs();
        const byUuid = new Map();
        for (const c of Array.from(conns.values())) {
          const l = st.links[c.uuid];
          if (!allowedHere(l)) { c.kill(); continue; } // disabled / expired / data used up: cut live tunnels within 1 s
          if (l.ip_limit > 0) { let a = byUuid.get(c.uuid); if (!a) byUuid.set(c.uuid, a = []); a.push(c); }
        }
        for (const [uuid, list] of byUuid) { // too many simultaneous IPs: keep the oldest ones, cut the newest
          const lim = st.links[uuid].ip_limit; const firstSeen = new Map();
          for (const c of list) { const ts = Date.parse(c.connectedAt) || 0; if (!firstSeen.has(c.ip) || ts < firstSeen.get(c.ip)) firstSeen.set(c.ip, ts); }
          if (firstSeen.size <= lim) continue;
          const keep = new Set(Array.from(firstSeen.entries()).sort((a, b) => a[1] - b[1]).slice(0, lim).map((x) => x[0]));
          for (const c of list) if (!keep.has(c.ip)) c.kill();
        }
        for (const s of Array.from(sessions.values())) {
          const idle = t0 - s.last;
          if (idle > (s.relay.active() ? 15 * 60000 : 30000)) s.relay.end();
        }
      } catch (e) { noteError('sweeper: ' + e.message); }
    }, 1000);
    if (t.unref) t.unref();
  }

  // memory guard: what may be dropped when RAM runs low (everything here is rebuilt on demand)
  NxMem.onTrim((level) => {
    dnsCache.clear(); recent.clear(); expCache.clear();
    const keepAct = level >= 2 ? 20 : 100; if (activity.length > keepAct) activity.splice(0, activity.length - keepAct);
    if (errorsLog.length > 10) errorsLog.splice(0, errorsLog.length - 10);
    if (level >= 2) {
      const t0 = nowMs();
      for (const s of Array.from(sessions.values())) { try { if (t0 - s.last > (level >= 3 ? 2000 : s.relay.active() ? 120000 : 5000)) s.relay.end(); } catch (_) {} }
    }
    if (level >= 3) { // critical: free memory now by dropping the oldest 20% of live tunnels (clients reconnect on their own)
      const all = Array.from(conns.values()).sort((a, b) => (Date.parse(a.connectedAt) || 0) - (Date.parse(b.connectedAt) || 0));
      for (const c of all.slice(0, Math.max(1, Math.ceil(all.length * 0.2)))) { try { c.kill(); } catch (_) {} }
    }
  });

  // ---------- links ----------
  const edgeHost = () => (typeof bkOnEdgeHost === 'function' ? bkOnEdgeHost() : false);
  const envTls = () => (process.env.LINK_TLS !== undefined ? /^(1|true)$/i.test(String(process.env.LINK_TLS)) : null);
  function endpoint(l, px) {
    if (px && px.relay) return { port: 443, tls: true }; // via the Vercel relay: always HTTPS on 443
    const proxied = px === true || !!(px && px.https);
    const reqPort = (px && px.port) || 0;
    const dflt = parseInt(process.env.LINK_PORT || '', 10) || ((edgeHost() || proxied) ? 443 : (reqPort || cfg.publicPort));
    const port = l.port >= 1 && l.port <= 65535 ? l.port : dflt;
    let tls;
    if (l.tls === 'on') tls = true; else if (l.tls === 'off') tls = false;
    else { const e = envTls(); tls = (e !== null && port === dflt) ? e : TLS_PORTS.has(port); }
    return { port, tls };
  }
  const ALPN_TOKENS = ['h2', 'http/1.1', 'h3'];
  /** Canonical ALPN string (any ordered, duplicate-free mix of h2 / http/1.1 / h3), or '' when empty or invalid (typos like "htttp/1.1"). */
  function cleanAlpn(a) {
    const toks = String(a || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!toks.length || toks.some((t) => !ALPN_TOKENS.includes(t)) || new Set(toks).size !== toks.length) return '';
    return toks.join(',');
  }
  // ---------- multi-option subscriptions ----------
  // protocol "multi": the subscription lists every protocol on every endpoint. Endpoints = this server + extra entries from
  // <data dir>/endpoints.json or the PANEL_ENDPOINTS env var, e.g.
  //   [{"name":"🇩🇪 Germany","addr":"203.0.113.5","host":"de.example.com","port":443,"tls":"on"},
  //    {"name":"CDN clean IP","addr":"104.16.1.1","host":"mydomain.com","cdn":true}]
  // addr = IP/host to connect to, host = TLS SNI + Host header, cdn:true = only CDN-friendly transports (WS / XHTTP).
  const PSHORT = { 'vless-ws': 'WS', 'xhttp-packet-up': 'XHTTP', 'xhttp-stream-up': 'XHTTP-S', 'xhttp-stream-one': 'XHTTP-1', 'vless-tcp': 'TCP', 'trojan-tcp': 'Trojan', 'socks5': 'SOCKS5', 'vless-grpc': 'gRPC', 'vless-httpupgrade': 'HTTPUpgrade', 'trojan-ws': 'Trojan-WS', 'trojan-grpc': 'Trojan-gRPC', 'trojan-httpupgrade': 'Trojan-HU', 'vless-reality': 'Reality', 'hysteria2': 'Hy2', 'tuic': 'TUIC', 'shadowsocks': 'SS', 'vmess': 'VMess', 'wireguard': 'WG', 'reality-xhttp': 'Reality-XHTTP', 'reality-grpc': 'Reality-gRPC' };
  const WEB_PROTOS = ['vless-ws', 'vless-httpupgrade', 'vless-grpc', 'trojan-ws', 'trojan-grpc', 'trojan-httpupgrade', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one'];
  const MULTI_ALL = ['vless-ws', 'xhttp-packet-up', 'vless-tcp', 'trojan-tcp', 'vless-grpc', 'vless-httpupgrade', 'trojan-ws']; const MULTI_WEB = ['vless-ws', 'xhttp-packet-up'];
  let epCache = { key: '', list: [] };
  const hostOk = (s) => typeof s === 'string' && s.length > 0 && s.length <= 253 && /^[A-Za-z0-9.:_\-\[\]]+$/.test(s);
  function loadEndpoints() {
    let raw = String((process.env.PANEL_ENDPOINTS || process.env.NOXEN_ENDPOINTS) || ''); let key = 'env:' + raw;
    if (!raw && dataDirRef) { try { const f = path.join(dataDirRef, 'endpoints.json'); const mt = fs.statSync(f).mtimeMs; key = 'file:' + mt; if (epCache.key === key) return epCache.list; raw = fs.readFileSync(f, 'utf8'); } catch (_) { key = 'none'; } }
    if (epCache.key === key) return epCache.list;
    let list = [];
    try {
      const a = raw ? JSON.parse(raw) : [];
      for (const e of (Array.isArray(a) ? a : []).slice(0, 30)) {
        if (!e || !hostOk(e.addr || e.host)) continue;
        const o = { name: String(e.name || '').slice(0, 60), addr: e.addr && hostOk(e.addr) ? e.addr : '', host: e.host && hostOk(e.host) ? e.host : '', cdn: !!e.cdn };
        const p = parseInt(e.port, 10); if (p >= 1 && p <= 65535) o.port = p;
        if (e.tls === 'on' || e.tls === 'off') o.tls = e.tls;
        if (Array.isArray(e.protos)) o.protos = e.protos.filter((x) => PROTOCOLS.includes(x) && x !== 'multi' && x !== 'socks5');
        list.push(o);
      }
    } catch (err) { if (!warned.ep) { warned.ep = 1; Logger.warn('endpoints.json / PANEL_ENDPOINTS is not valid JSON: ' + err.message); } }
    epCache = { key, list }; return list;
  }
  /** SHA-256 of the self-signed certificate: lets Xray >= 26.2 clients (which refuse allowInsecure) trust it by pinning. */
  function nxPcs(ep) { try { if (ep && ep.isNode) return ep.pcs || ''; /* an extra location has its OWN certificate: its fingerprint comes from the location itself */ if (NX_REAL.on || !dataDirRef) return ''; return bkCertSha256(path.join(dataDirRef, 'cert', 'cert.pem')); } catch (_) { return ''; } }
  /** Trojan over WebSocket / gRPC / HTTPUpgrade (password = the config UUID). These always run over TLS. */
  function buildTrojanT(l, uuid, host, proto, port, fp, alpn, insecure, ep, sni) {
    ep = ep || {}; sni = sni || host;
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    const name = encodeURIComponent(prefix + (l.exit ? exitTag(l) : ep.name ? ep.name + ' - ' : geo) + l.label + (ep.proto ? ' [' + PSHORT[ep.proto] + ']' : ''));
    const q = ['security=tls'];
    if (proto === 'trojan-ws') q.push('type=ws', 'host=' + encodeURIComponent(sni), 'path=' + encodeURIComponent('/trws/' + uuid));
    else if (proto === 'trojan-httpupgrade') q.push('type=httpupgrade', 'host=' + encodeURIComponent(sni), 'path=' + encodeURIComponent('/trhu/' + uuid));
    else q.push('type=grpc', 'serviceName=' + encodeURIComponent('tg-' + uuid), 'mode=gun');
    q.push('sni=' + encodeURIComponent(sni), 'fp=' + encodeURIComponent(fp), 'alpn=' + encodeURIComponent(proto === 'trojan-grpc' ? 'h2' : alpn));
    if (insecure) { q.push('allowInsecure=1'); const pcs = nxPcs(ep); if (pcs) q.push('pcs=' + pcs); }
    return `trojan://${uuid}@${host}:${port}?${q.join('&')}#${name}`;
  }
  /** trojan:// and socks:// share links (password / credentials = the config UUID). */
  function buildTcpOther(l, uuid, host, proto, port, tls, fp, alpn, insecure, ep, sni) {
    ep = ep || {}; sni = sni || host;
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    const name = encodeURIComponent(prefix + (l.exit ? exitTag(l) : ep.name ? ep.name + ' - ' : geo) + l.label + (ep.proto ? ' [' + PSHORT[ep.proto] + ']' : ''));
    if (proto === 'trojan-tcp') {
      const q = [`security=${tls ? 'tls' : 'none'}`, 'type=tcp', 'headerType=none'];
      if (tls) { q.push('sni=' + encodeURIComponent(sni), 'fp=' + encodeURIComponent(fp), 'alpn=' + encodeURIComponent(alpn)); if (insecure) { q.push('allowInsecure=1'); const pcs = nxPcs(ep); if (pcs) q.push('pcs=' + pcs); } }
      return `trojan://${uuid}@${host}:${port}?${q.join('&')}#${name}`;
    }
    return `socks://${Buffer.from(uuid + ':' + uuid).toString('base64')}@${host}:${port}#${name}`;
  }
  function buildVless(l, uuid, host, px, ep) {
    ep = ep || {};
    let addr = ep.addr || host; const dom = nxDomain(); const sni = ep.host || ((dom && isIpLiteral(String(host).replace(/^\[|\]$/g, ''))) ? dom : host); // addr = where to connect (IP / clean IP / other server), sni = TLS name + WS host header
    const proxied = px === true || !!(px && px.https);
    let proto = PROTOCOLS.includes(l.protocol) ? l.protocol : 'vless-ws';
    if (proto === 'multi') proto = (l.protocols && l.protocols[0]) || 'vless-ws'; // single-link views (panel, QR) show the first link; the subscription carries all of them
    if (ep.proto && PROTOCOLS.includes(ep.proto)) proto = ep.proto;
    if (px && px.relay) proto = 'xhttp-packet-up'; // the same UUID works on every transport of this server
    const fp = FINGERPRINTS.includes(l.fingerprint) ? l.fingerprint : DEFAULT_FP;
    const alpn = cleanAlpn(l.alpn) || ALPN_DEFAULT[proto];
    let { port, tls } = endpoint(l, px);
    if (ep.port >= 1 && ep.port <= 65535) port = ep.port;
    if (ep.tls === 'on' || ep.tls === 'off') tls = ep.tls === 'on';
    // per-protocol endpoint override (ep.pe[proto] = { addr, port, tls }): one location can carry e.g. WS on domain:443 and raw TCP on its own IP:port
    const po = ep.pe && ep.pe[proto];
    if (po) {
      if (po.addr && hostOk(po.addr)) addr = (po.addr.indexOf(':') >= 0 && po.addr[0] !== '[') ? '[' + po.addr + ']' : po.addr;
      if (po.port >= 1 && po.port <= 65535) port = po.port;
      if (po.tls === 'on' || po.tls === 'off') tls = po.tls === 'on';
    }
    const params = { encryption: 'none', security: tls ? 'tls' : 'none' };
    let insecure = ep.insecure !== undefined ? !!ep.insecure : (!ep.secure && !edgeHost() && !proxied && !NX_REAL.on && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || '')));
    // a bare IP can never present a valid certificate: a protocol sent straight to an IP must not be strict about it
    if (po && po.insecure !== undefined) insecure = !!po.insecure;
    else if (po && po.addr && isIpLiteral(po.addr) && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || ''))) insecure = true;
    if (ENGINE_PROTOS.includes(proto)) return buildEngineLink(l, uuid, addr, proto, ep, sni, fp);
    if (/^trojan-(ws|grpc|httpupgrade)$/.test(proto)) return buildTrojanT(l, uuid, addr, proto, port, fp, alpn, insecure, ep, sni);
    if (proto === 'trojan-tcp' || proto === 'socks5') return buildTcpOther(l, uuid, addr, proto, port, tls, fp, alpn, insecure, ep, sni);
    if (proto === 'vless-grpc') { tls = true; Object.assign(params, { security: 'tls', type: 'grpc', serviceName: 'g-' + uuid, mode: 'gun' }); }
    else if (proto === 'vless-httpupgrade') Object.assign(params, { type: 'httpupgrade', host: sni, path: `/hu/${uuid}` });
    else if (proto === 'vless-tcp') {
      Object.assign(params, { type: 'tcp', headerType: 'none' });
    } else if (proto === 'vless-ws') {
      Object.assign(params, { type: 'ws', host: sni, path: `/ws/${uuid}` });
    } else {
      const mode = proto.replace('xhttp-', '');
      Object.assign(params, { type: 'xhttp', mode, host: sni, path: `${XH_BASE}/${mode}/${uuid}` });
    }
    if (tls) { Object.assign(params, { sni, fp, alpn }); if (insecure) { params.allowInsecure = '1'; const pcs = nxPcs(ep); if (pcs) params.pcs = pcs; } }
    const q = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    return `vless://${uuid}@${addr}:${port}?${q}#${encodeURIComponent(prefix + (l.exit ? exitTag(l) : ep.name ? ep.name + ' - ' : geo) + l.label + (ep.proto ? ' [' + PSHORT[ep.proto] + ']' : ''))}`;
  }
  const supportUrl = () => (typeof BK_CONFIG === 'object' && BK_CONFIG.channelUrl) || '';
  function userinfoHeader(links) {
    let used = 0; let total = 0; let unlimited = false; let exp = 0;
    for (const l of links) {
      used += l.used_bytes; if (l.limit_bytes > 0) total += l.limit_bytes; else unlimited = true;
      if (l.expires_at) { const t = Math.floor(Date.parse(l.expires_at) / 1000); if (t && (!exp || t < exp)) exp = t; }
    }
    return `upload=0; download=${used}; total=${unlimited ? 0 : total}` + (exp ? `; expire=${exp}` : '');
  }

  // ======================= CLUSTER · primary side =======================
  // "Locations" are extra servers that run newserver.js. THIS server stays the single source of truth for customers, quotas and usage.
  // Each node keeps an encrypted replica, meters traffic locally and reports it back in small batches. If this server is unreachable the
  // nodes keep serving from their replica and re-send every unreported byte once it is back: nothing is lost and nothing is counted twice.
  const NODE_ID_RE = /^n_[a-z0-9]{6,16}$/;
  const LOC_RE = /^[A-Za-z0-9_:.-]{1,60}$/;
  const EDGE_CAPS = ['vless-ws', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one'];
  const DIRECT_CAPS = EDGE_CAPS.concat(['vless-tcp', 'trojan-tcp', 'socks5']);
  const CL = { nodes: {}, file: null, timer: null, publicHost: '', primary: { protos: [], pe: {}, direct: {} } };
  // ---- per-location protocol selection + independent endpoints ----
  const LOC_PROTOS = DIRECT_CAPS.slice(); // every protocol a location may be asked to offer
  const TCP_PROTOS = ['vless-tcp', 'trojan-tcp', 'socks5']; // raw-TCP transports: cannot pass an HTTPS reverse proxy / CDN
  const cleanProtos = (v) => { const out = []; for (const x of (Array.isArray(v) ? v : [])) if (LOC_PROTOS.includes(x) && !out.includes(x)) out.push(x); return out; };
  const cleanHost = (v) => String(v || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '');
  /** { proto: { addr?, port?, tls? } } : each protocol of a location may use its own IP / port / TLS mode. */
  function cleanPe(v) {
    const out = {};
    if (!v || typeof v !== 'object') return out;
    for (const p of LOC_PROTOS) {
      const o = v[p]; if (!o || typeof o !== 'object') continue;
      const r = {}; const a = cleanHost(o.addr); if (a && hostOk(a)) r.addr = a;
      const pt = parseInt(o.port, 10); if (pt >= 1 && pt <= 65535) r.port = pt;
      if (o.tls === 'on' || o.tls === 'off') r.tls = o.tls;
      if (Object.keys(r).length) out[p] = r;
    }
    return out;
  }
  function cleanPrimary(v) {
    v = v && typeof v === 'object' ? v : {}; const d = v.direct && typeof v.direct === 'object' ? v.direct : {};
    const o = { protos: cleanProtos(v.protos), pe: cleanPe(v.pe), direct: {} };
    const a = cleanHost(d.addr); if (a && hostOk(a)) o.direct.addr = a;
    const pt = parseInt(d.port, 10); if (pt >= 1 && pt <= 65535) o.direct.port = pt;
    if (d.tls === 'on' || d.tls === 'off') o.direct.tls = d.tls;
    return o;
  }
  /** Port clients really use for a location. 0 / empty = automatic: the port the location reports it listens on (direct servers) or 443 / 80 (website hosts). */
  const nodePort = (n) => {
    if (n.port >= 1 && n.port <= 65535) return n.port;
    const rt = clRt.get(n.id); const lp = rt && rt.stats && rt.stats.port;
    if (lp >= 1 && lp <= 65535 && !(n.edge || n.cdn)) return lp;
    return n.tls === 'off' ? 80 : 443;
  };
  function nodeNames(n) {
  const h = String(n.host || '').trim(), a = String(n.addr || '').trim();
  const hIp = isIpLiteral(h), aIp = !!a && isIpLiteral(a);
  return { domain: !hIp ? h : ((a && !aIp) ? a : ''), ip: hIp ? h : (aIp ? a : '') };
}
/** A location that has BOTH a domain and an IP gives customers two links: one by domain, one by IP (the IP link keeps the domain as TLS name, so TLS works on both). */
const nodeSplits = (n) => { if (n.edge || n.cdn) return false; const nm = nodeNames(n); return !!(nm.domain && nm.ip); };
function nodeLoc(n, asIp) {
    const web = !!(n.edge || n.cdn);
    const pick = Array.isArray(n.protos) && n.protos.length ? n.protos : null; // explicit per-location protocol selection
    const secure = web && !isIpLiteral(String(n.host || '')); // a certificate can only be valid for a name, never for a bare IP
    const nm = nodeNames(n); const split = !web && !!(nm.domain && nm.ip);
    const ep = { name: (n.flag ? n.flag + ' ' : '') + n.name + (asIp ? ' · IP' : ''), addr: split ? (asIp ? nm.ip : nm.domain) : (n.addr || n.host), host: split ? nm.domain : n.host, port: n.port, tls: n.tls, cdn: !!n.cdn, secure, insecure: n.tls === 'on' && !secure && !(clRt.get(n.id) && clRt.get(n.id).real), isNode: true, pcs: (clRt.get(n.id) && clRt.get(n.id).pcs) || '', protos: pick || (web ? MULTI_WEB : MULTI_ALL) };
    if (n.pe && typeof n.pe === 'object' && Object.keys(n.pe).length) ep.pe = n.pe;
    return { id: asIp ? n.id + '~ip' : n.id, group: n.id, name: n.name + (asIp ? ' · IP' : ''), caps: pick || (web ? EDGE_CAPS : DIRECT_CAPS), ep };
  }
  /** Where raw-TCP protocols of THIS server really are: its public IP + the port it listens on (or what the admin typed in the Locations tab). */
  function directTarget() {
    const d = (CL.primary && CL.primary.direct) || {};
    let addr = d.addr || String(process.env.PRIMARY_DIRECT_ADDR || '').trim();
    if (!addr) { try { const g = BkGeo.get(); if (g && g.ip) addr = g.ip; } catch (_) {} }
    if (!addr || !hostOk(addr)) return null;
    const port = d.port || parseInt(process.env.PRIMARY_DIRECT_PORT || '', 10) || cfg.publicPort;
    return { addr, port, tls: d.tls || (TLS_PORTS.has(port) ? 'on' : 'off') };
  }
  /** The main server as location #1 : protocol list + per-protocol endpoints. px = how THIS request reached us (domain over HTTPS proxy, or plain IP:port). */
  function primaryLoc(px) {
    const pr = CL.primary || {}; const proxied = !!(px && px.https);
    const web = edgeHost() || (/^(1|true|yes|on)$/i.test(String(process.env.LINK_WEB_ONLY || '')) && proxied);
    const pick = pr.protos && pr.protos.length ? pr.protos : null;
    const ep = { protos: pick || (web ? MULTI_WEB : MULTI_ALL) };
    const pe = {};
    for (const [p, o] of Object.entries(pr.pe || {})) pe[p] = Object.assign({}, o);
    const explicitAddr = !!(pr.direct && pr.direct.addr);
    if (explicitAddr || (proxied && !edgeHost())) {
      const dt = directTarget();
      if (dt) for (const p of TCP_PROTOS) pe[p] = Object.assign({ addr: dt.addr, port: dt.port, tls: dt.tls }, pe[p] || {});
    }
    if (Object.keys(pe).length) ep.pe = pe;
    return { caps: pick || (web ? EDGE_CAPS : null), ep };
  }
  const clRt = new Map(); // nodeId -> runtime state (never persisted)
  let clGen = 0;
  const numOf = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; };
  const cleanLocs = (v) => { const out = []; for (const x of (Array.isArray(v) ? v : [])) { const s = String(x); if (LOC_RE.test(s) && !out.includes(s)) out.push(s); if (out.length >= 60) break; } return out; };
  const flagFrom = (v) => { v = String(v || '').trim(); if (/^[A-Za-z]{2}$/.test(v)) return String.fromCodePoint(...v.toUpperCase().split('').map((c) => 127397 + c.charCodeAt(0))); return v.slice(0, 8); };

  // ---- encrypted sync envelope (AES-256-GCM, key derived from the node token): confidential and tamper-proof even over plain HTTP ----
  const sealKey = (token) => crypto.createHash('sha256').update('noxen-sync-v1|' + token).digest();
  function seal(token, nodeId, dir, obj) {
    let raw = Buffer.from(JSON.stringify(obj), 'utf8'); let z = 0;
    if (raw.length > 1024) { raw = zlib.gzipSync(raw); z = 1; }
    const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', sealKey(token), iv);
    c.setAAD(Buffer.from(nodeId + '|' + dir));
    const ct = Buffer.concat([c.update(raw), c.final()]);
    return JSON.stringify({ n: nodeId, z, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), d: ct.toString('base64') });
  }
  function unseal(token, nodeId, dir, text) {
    const e = JSON.parse(text);
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey(token), Buffer.from(String(e.iv), 'base64'));
    d.setAAD(Buffer.from(nodeId + '|' + dir)); d.setAuthTag(Buffer.from(String(e.tag), 'base64'));
    let raw = Buffer.concat([d.update(Buffer.from(String(e.d), 'base64')), d.final()]);
    if (e.z) raw = zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 });
    return JSON.parse(raw.toString('utf8'));
  }

  function clNormalize(n) {
    n.name = String(n.name || 'Location').slice(0, 40); n.flag = String(n.flag || '').slice(0, 8);
    n.host = String(n.host || ''); n.addr = String(n.addr || '');
    const p = parseInt(n.port, 10); n.port = p >= 1 && p <= 65535 ? p : 0; // 0 = automatic (see nodePort)
    n.protos = cleanProtos(n.protos); n.pe = cleanPe(n.pe);
    n.tls = n.tls === 'off' ? 'off' : 'on';
    n.edge = !!n.edge; n.cdn = !!n.cdn; n.enabled = n.enabled !== false;
    n.created_at = n.created_at || nowIso();
    n.usage_total = numOf(n.usage_total);
    n.last_boot = String(n.last_boot || '').slice(0, 64); n.last_seq = Number.isFinite(Number(n.last_seq)) ? Math.floor(Number(n.last_seq)) : -1;
    return n;
  }
  function clLoad(dir) {
    CL.file = path.join(dir, 'cluster.json');
    for (const f of [CL.file, CL.file + '.bak']) {
      let text; try { text = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
      try {
        const j = JSON.parse(text);
        if (j && j.nodes && typeof j.nodes === 'object') { CL.nodes = j.nodes; CL.publicHost = String(j.public_host || ''); CL.primary = cleanPrimary(j.primary); break; }
      } catch (e) { Logger.error(path.basename(f) + ' is unreadable (' + e.message + ')'); }
    }
    for (const id of Object.keys(CL.nodes)) {
      const n = CL.nodes[id];
      if (!NODE_ID_RE.test(id) || !n || typeof n !== 'object' || !n.token) { delete CL.nodes[id]; continue; }
      n.id = id; clNormalize(n);
    }
    const c = Object.keys(CL.nodes).length;
    if (c) Logger.info(`Cluster: ${c} location(s) registered (${CL.file})`);
  }
  let clLast = '';
  function clSave() {
    if (!CL.file) return;
    try {
      const text = JSON.stringify({ v: 1, nodes: CL.nodes, public_host: CL.publicHost, primary: CL.primary, saved_at: nowIso() });
      if (clLast) atomicWrite(CL.file + '.bak', clLast);
      atomicWrite(CL.file, text); clLast = text;
    } catch (e) { if (!warned.clsave) { warned.clsave = 1; Logger.warn('Could not save cluster.json: ' + e.message); } }
  }
  function clTouch() { if (CL.timer) return; CL.timer = setTimeout(() => { CL.timer = null; clSave(); }, 5000); if (CL.timer.unref) CL.timer.unref(); }

  const nodeOnline = (n) => { const rt = clRt.get(n.id); return !!rt && nowMs() - rt.last_seen < Math.max(20000, (rt.sync_ms || 5000) * 4); };
  function nodeView(n) {
    const rt = clRt.get(n.id) || {}; const s = rt.stats || {};
    return {
      id: n.id, name: n.name, flag: n.flag, host: n.host, addr: n.addr, port: n.port, port_effective: nodePort(n), protos: n.protos || [], pe: n.pe || {}, ram_mb: n.ram_mb || s.ram || 0, mem_used: s.mem || 0, mem_budget: s.budget || 0, tls: n.tls, edge: n.edge, cdn: n.cdn, enabled: n.enabled, created_at: n.created_at,
      online: n.enabled && nodeOnline(n), last_seen: rt.last_seen ? new Date(rt.last_seen).toISOString() : null, ip: rt.ip || '',
      version: s.version || '', listen_port: s.port || 0, cpu: s.cpu || 0, lag_ms: s.lag_ms || 0, connections: s.conns || 0, unique_ips: s.ips || 0, links: s.links || 0, queue: s.queue || 0, uptime: s.uptime || 0, errors: s.errors || 0,
      usage_total: n.usage_total, sub_mirror: `${n.tls === 'off' ? 'http' : 'https'}://${n.host}${(n.tls === 'off' ? nodePort(n) === 80 : nodePort(n) === 443) ? '' : ':' + nodePort(n)}/sub/`
    };
  }
  const publicNodes = () => Object.values(CL.nodes).filter((n) => n.enabled).map((n) => ({ id: n.id, name: n.name, flag: n.flag, host: n.host, addr: n.addr, port: nodePort(n), tls: n.tls, edge: n.edge, cdn: n.cdn, protos: n.protos || [], pe: n.pe || {} }));
  function subsPublic() {
    const o = {};
    for (const [id, s] of Object.entries(st.subs)) o[id] = { name: s.name, desc: s.desc || '', uuid_key: s.uuid_key, link_ids: s.link_ids, created_at: s.created_at };
    return o;
  }
  /** What a node needs to know about one customer. Everything that changes the node's decisions is in here (it is also the change-detection signature). */
  const linkView = (l) => ({
    label: l.label, limit_bytes: l.limit_bytes, used_bytes: l.used_bytes, active: l.active, expires_at: l.expires_at, created_at: l.created_at,
    protocol: l.protocol, protocols: l.protocols || [], speed_mbps: l.speed_mbps || 0, reset_days: l.reset_days || 0, fingerprint: l.fingerprint, alpn: l.alpn, port: l.port, tls: l.tls, ip_limit: l.ip_limit, multiplier: l.multiplier || 1, locs: l.locs || [], is_default: !!l.is_default
  });

  /** Add the bytes a node reported. used_bytes can never pass limit_bytes (same rule as local traffic). */
  function applyUsage(node, usage) {
    let total = 0; let depleted = false;
    for (const [uuid, n0] of Object.entries(usage)) {
      const n = Math.floor(Number(n0));
      if (!(n > 0) || n > 1e13) continue;
      const l = st.links[uuid]; if (!l) continue;
      let add = n;
      if (l.limit_bytes > 0) { const rem = l.limit_bytes - l.used_bytes; if (add >= rem) { add = Math.max(0, rem); depleted = true; logOnce(`dep|${uuid}`, 'limit', `«${l.label}» reached its data limit`, 'warn'); } }
      l.used_bytes += add; total += n;
    }
    if (total > 0) {
      counters.bytes += total; node.usage_total += total;
      const hk = Math.floor(nowMs() / 3600000); hourly.set(hk, (hourly.get(hk) || 0) + total); if (hourly.size > 48) hourly.delete(hourly.keys().next().value);
      try { BkTraffic.add('Other', 0, total); } catch (_) {}
      touch(); if (depleted) save();
    }
  }
  function primaryInfo(req) {
    const px = viaHttps(req); const ep = endpoint({ port: 0, tls: 'auto' }, px);
    const proxied = !!px.https;
    const pl = primaryLoc(px);
    const webOnly = edgeHost() || (/^(1|true|yes|on)$/i.test(String(process.env.LINK_WEB_ONLY || '')) && proxied);
    const host = (ctxRef && ctxRef.getHostPassive(req)) || CL.publicHost || '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    return { host: process.env.PRIMARY_PUBLIC_HOST || CL.publicHost || host, port: ep.port, tls: ep.tls, geo, web_only: webOnly, protos: pl.ep.protos, pe: pl.ep.pe || {}, explicit: !!(CL.primary && CL.primary.protos && CL.primary.protos.length), insecure: !edgeHost() && !proxied && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || '')) };
  }
  const brandInfo = () => ({ prefix: (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) || '', name: (typeof BK_CONFIG === 'object' && BK_CONFIG.brand) || 'NOXEN', support: supportUrl() });

  /** One sync round-trip with a node. Pure function of (node, request body) -> response object. */
  function clSync(node, b, ip, req) {
    let rt = clRt.get(node.id);
    if (!rt) { rt = { confirmed: new Map(), staged: null, last_seen: 0, ip: '', stats: {}, sync_ms: 5000 }; clRt.set(node.id, rt); Logger.info(`Cluster: location «${node.name}» connected from ${ip}`); }
    else if (!nodeOnline(node)) Logger.info(`Cluster: location «${node.name}» is back online`);
    rt.last_seen = nowMs(); rt.ip = ip;
    if (!node.enabled) return { ok: true, ts: Date.now(), disabled: true };
    const s = b.stats && typeof b.stats === 'object' ? b.stats : {};
    rt.stats = { conns: numOf(s.conns), ips: numOf(s.ips), uptime: numOf(s.uptime), cpu: numOf(s.cpu), lag_ms: numOf(s.lag_ms), port: numOf(s.port), version: String(s.version || '').slice(0, 20), queue: numOf(s.queue), errors: numOf(s.errors), links: numOf(s.links), mem: numOf(s.mem), budget: numOf(s.budget), ram: numOf(s.ram) };
    rt.sync_ms = Math.min(60000, Math.max(1000, numOf(s.sync_ms) || 5000));
    rt.pcs = /^[0-9a-f]{64}$/i.test(String(s.pcs || '')) ? String(s.pcs).toLowerCase() : ''; rt.real = s.real === true; // this location's TLS certificate (SHA-256) and whether it is a real CA-signed one
    // 1) usage batch: applied exactly once per (boot, seq), acknowledged every time
    let ack = null;
    if (b.usage && typeof b.usage === 'object' && Number.isFinite(Number(b.seq))) {
      const boot = String(b.boot || '').slice(0, 64); const seq = Math.floor(Number(b.seq));
      if (boot !== node.last_boot || seq > node.last_seq) {
        applyUsage(node, b.usage); node.last_boot = boot; node.last_seq = seq;
        // durable first, acknowledge second: the location deletes its copy as soon as it sees the ack
        try { save(); } catch (_) {} try { clSave(); } catch (_) {}
      }
      ack = { boot, seq };
    }
    // 2) change detection, two-phase: a response that never arrived can never make the node miss an update
    if (b.full) { rt.confirmed = new Map(); rt.staged = null; }
    else if (rt.staged && Number(b.gen) === rt.staged.gen) rt.confirmed = rt.staged.map;
    rt.staged = null;
    const complete = rt.confirmed.size === 0;
    const links = {}; const next = new Map(rt.confirmed);
    for (const [id, l] of Object.entries(st.links)) {
      if (l.exit) continue; // exit configs live on the main server only
      const v = linkView(l); const sig = JSON.stringify(v);
      if (rt.confirmed.get(id) !== sig) links[id] = v;
      next.set(id, sig);
    }
    const deleted = [];
    for (const id of rt.confirmed.keys()) if (!st.links[id] || st.links[id].exit) { deleted.push(id); next.delete(id); }
    rt.staged = { gen: ++clGen, map: next };
    const subs = subsPublic(); const sh = crypto.createHash('sha1').update(JSON.stringify(subs)).digest('hex').slice(0, 16);
    const out = { ok: true, ts: Date.now(), gen: rt.staged.gen, complete, links, deleted, ack, nodes: publicNodes(), primary: primaryInfo(req), sh, brand: brandInfo(), ram: node.ram_mb || 0, guard: NxMem.protection() };
    if (b.sh !== sh) out.subs = subs;
    return out;
  }

  // ---- which locations a customer gets ----
  /** [{ id, ep, caps? }]  ep = endpoint overrides understood by buildVless(). */
  function locationList(px) {
    const pl = primaryLoc(px);
    const out = [{ id: 'primary', name: 'Primary', caps: pl.caps, ep: pl.ep }];
    { // domain configured + public IP known: also offer the same server by IP (TLS name stays the domain), a safety net when the domain is blocked or poisoned
      const dom = nxDomain(); const proxied = !!(px && px.https);
      if (dom && NX_PUB.ip && !edgeHost() && !proxied && !/^(0|false|no|off)$/i.test(String(process.env.LINK_IP_VARIANT || '')) && !(pl.ep.addr)) out.push({ id: 'primary-ip', group: 'primary', name: 'Primary (IP)', caps: pl.caps, ep: Object.assign({}, pl.ep, { addr: NX_PUB.ip, host: dom, name: 'IP' }) });
    }
    for (const n of Object.values(CL.nodes)) {
      if (!n.enabled) continue;
      const pn = Object.assign({}, n, { port: nodePort(n) });
      out.push(nodeLoc(pn)); if (nodeSplits(pn)) out.push(nodeLoc(pn, true));
    }
    loadEndpoints().forEach((e, i) => out.push({ id: 'static:' + i, name: e.name || ('Endpoint ' + (i + 1)), isStatic: true, ep: e }));
    return out;
  }
  function locationsFor(l, px) {
    const want = l.locs && l.locs.length ? new Set(l.locs) : null;
    const all = locationList(px);
    let out = all.filter((x) => (want ? (want.has(x.id) || (x.group && want.has(x.group))) : !x.isStatic || l.protocol === 'multi'));
    if (l.exit) out = all.filter((x) => x.id === 'primary' || x.group === 'primary');
    if (!out.length) out = [all[0]]; // every chosen location was removed: never leave a customer with an empty subscription
    return out;
  }
  const locOk = (l) => { if (l && l.exit) return true; const a = l && l.locs; return !a || !a.length || a.includes('primary'); };
  const allowedHere = (l) => allowed(l) && locOk(l);

  // ---- admin helpers for nodes ----
  function applyNode(n, body, isNew) {
    if (body.ram_mb !== undefined) { const r = Math.round(Number(body.ram_mb) || 0); if (r && (r < 128 || r > 1048576)) throw bad('RAM: at least 128 MB'); n.ram_mb = r; }
    if (isNew || body.name !== undefined) n.name = String(body.name || '').trim().slice(0, 40) || (isNew ? 'Location' : n.name);
    if (body.flag !== undefined) n.flag = flagFrom(body.flag);
    if (isNew || body.host !== undefined) {
      const h = String(body.host || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '');
      if (!hostOk(h)) throw bad('invalid host (use the domain or IP clients connect to, without https://)');
      n.host = h;
    }
    if (body.addr !== undefined) { const a = String(body.addr || '').trim(); if (a && !hostOk(a)) throw bad('invalid connect address'); n.addr = a; }
    if (body.port !== undefined) { const p = (body.port === '' || body.port === null || body.port === 0 || body.port === '0') ? 0 : parseInt(body.port, 10); if (p !== 0 && !(p >= 1 && p <= 65535)) throw bad('invalid port'); n.port = p; } // 0 = automatic
    if (body.protos !== undefined) { if (!Array.isArray(body.protos)) throw bad('invalid protocol list'); n.protos = cleanProtos(body.protos); }
    if (body.pe !== undefined) n.pe = cleanPe(body.pe);
    if (body.tls !== undefined) { if (!['on', 'off'].includes(body.tls)) throw bad('invalid tls mode'); n.tls = body.tls; }
    if (body.edge !== undefined) n.edge = !!body.edge;
    if (body.cdn !== undefined) n.cdn = !!body.cdn;
    if (body.enabled !== undefined) n.enabled = !!body.enabled;
  }
  /** CPU % and event-loop delay (99th percentile) since the last call: tells "the server is overloaded" apart from "the network is slow". */
  const { monitorEventLoopDelay } = require('perf_hooks');
  function makePerf() {
    const h = monitorEventLoopDelay({ resolution: 10 }); h.enable(); let c0 = process.cpuUsage(); let t0 = Date.now();
    return () => {
      const dt = Math.max(1, Date.now() - t0); const cu = process.cpuUsage(c0); c0 = process.cpuUsage(); t0 = Date.now();
      const lag = Math.max(0, Math.round(h.percentile(99) / 1e6) - 10); h.reset();
      return { cpu: Math.min(100, Math.round(((cu.user + cu.system) / 1000) / dt * 100)), lag_ms: lag };
    };
  }
  const mainPerf = makePerf();
  /** Plain-words verdict for the "Test" button: what is wrong between the world and this location. */
  function clDiagnose(n, o) {
    const addr = n.addr || n.host;
    if (o.error) {
      const e = String(o.error);
      if (e === 'ENOTFOUND' || e === 'EAI_AGAIN') return { good: false, text: `The domain ${n.addr ? addr : n.host} does not resolve. Create/fix its DNS record (A or AAAA) so it points to that server.` };
      if (e === 'ECONNREFUSED') return { good: false, text: `${addr} answers but nothing listens on port ${nodePort(n)}. Use the port this server really listens on (the port you opened the setup page on), or open that port in the firewall / host settings.` };
      if (e === 'ETIMEDOUT' || e === 'EHOSTUNREACH' || e === 'ENETUNREACH') return { good: false, text: `No answer from ${addr}:${nodePort(n)} within 8 seconds. A firewall or the host blocks this port, or the server is not reachable from the internet.` };
      if (/SSL|TLS|EPROTO|ECONNRESET|socket hang up/i.test(e)) return { good: false, text: `${addr}:${nodePort(n)} answers but the TLS setting does not match (${e}). In the panel set TLS to match how that address really works: a website host (Replit/Railway/CDN) usually needs TLS on with port 443; an open-port server works with TLS on or off if the port is the one it listens on.` };
      return { good: false, text: `Connection to ${addr}:${nodePort(n)} failed: ${e}` };
    }
    if (o.status === 200 && o.node === n.id) return { good: true, text: `OK: ${n.host}:${nodePort(n)} reaches this location (${o.ms} ms).${nodeOnline(n) ? '' : ' It has not synced with this main server recently though: check its logs.'}` };
    if (o.status === 200 && o.node) return { good: false, text: `That address reaches a DIFFERENT NOXEN location (${o.node}). Check the domain/port you entered for this one.` };
    return { good: false, text: `The address answers (HTTP ${o.status}) but it is not this location: another website or proxy answers there. For a website host make sure the domain points to the app and the app is running; for an open-port server check the port.` };
  }
  const newToken = () => crypto.randomBytes(24).toString('base64url');
  function primaryUrl(req) {
    const env = String(process.env.PUBLIC_BASE_URL || process.env.SUB_BASE_URL || (typeof BK_CONFIG === 'object' && BK_CONFIG.publicBaseUrl) || '').trim().replace(/\/+$/, '');
    if (env) return env;
    const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const px = viaHttps(req);
    return (px.https ? 'https://' : 'http://') + h;
  }
  const joinString = (req, n) => 'nx1.' + Buffer.from(JSON.stringify({ u: primaryUrl(req), i: n.id, t: n.token })).toString('base64url');

  function readRaw(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  // ---------- subscription extras: top "info" config + per-location links (same code runs in newserver.js) ----------
  const infoBrand = () => String(process.env.INFO_BRAND || (typeof BK_CONFIG === 'object' && BK_CONFIG.brand) || 'NOXEN') + '-VPN';
  function fakeUuid(seed) { const h = crypto.createHash('sha256').update('noxen-info|' + seed).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; }
  function fmtRemainBytes(b) {
    const g = b / 1073741824;
    if (g >= 1024) return (g / 1024).toFixed(2) + ' TB';
    if (g >= 1) return g.toFixed(2) + ' GB';
    const m = Math.floor(b / 1048576); return m + ' MB';
  }
  function fmtRemainTime(ms) {
    if (ms <= 0) return '0 Days';
    if (ms < 86400000) { const h = Math.max(1, Math.ceil(ms / 3600000)); return h + (h === 1 ? ' Hour' : ' Hours'); }
    const d = Math.ceil(ms / 86400000); return d + (d === 1 ? ' Day' : ' Days');
  }
  /** Customer-facing words: [time, data] or ['Disabled']. */
  function infoParts(l) {
    const stt = statusOf(l);
    if (stt === 'disabled') return ['Disabled'];
    const t = l.expires_at ? Date.parse(l.expires_at) : NaN;
    const timeTxt = stt === 'expired' ? 'Expired' : (Number.isFinite(t) ? fmtRemainTime(t - nowMs()) : 'Unlimited');
    const dataTxt = stt === 'depleted' ? '0 GB' : (l.limit_bytes > 0 ? fmtRemainBytes(Math.max(0, l.limit_bytes - l.used_bytes)) : 'Unlimited');
    return [timeTxt, dataTxt];
  }
  function aggregateLinks(links) {
    const act = links.filter((l) => statusOf(l) === 'active');
    if (!act.length) return links[0] || { active: false, limit_bytes: 0, used_bytes: 0, expires_at: null };
    let lim = 0; let used = 0; let unl = false; let exp = null;
    for (const l of act) {
      if (l.limit_bytes > 0) { lim += l.limit_bytes; used += l.used_bytes; } else unl = true;
      const t = l.expires_at ? Date.parse(l.expires_at) : NaN; if (Number.isFinite(t)) exp = exp === null ? t : Math.min(exp, t);
    }
    return { active: true, limit_bytes: unl ? 0 : lim, used_bytes: unl ? 0 : used, expires_at: exp === null ? null : new Date(exp).toISOString() };
  }
  /** The blank first config of a subscription: its NAME shows "NOXEN-VPN | 27 Days | 45.51 GB". It points at 0.0.0.0:1 so it can never carry traffic. */
  function infoLine(links, host, seed) {
    const agg = links.length === 1 ? links[0] : aggregateLinks(links);
    const name = [infoBrand()].concat(infoParts(agg)).join(' | ');
    return `vless://${fakeUuid(seed)}@0.0.0.0:1?type=ws&host=${encodeURIComponent(host || 'localhost')}&encryption=none&security=none&path=${encodeURIComponent('/info')}#${encodeURIComponent(name)}`;
  }
  /** Every share link of a customer: (protocols) x (locations they are allowed to use). */
  function allLinks(l, uuid, host, px) {
    if (px && px.relay) return [buildVless(l, uuid, host, px)];
    // Raw TCP cannot pass an HTTP-only website host / CDN. A request that merely arrived over HTTPS through a domain / reverse proxy no longer
    // hides the TCP protocols: they are pointed at the server's direct IP:port instead (see primaryLoc). LINK_WEB_ONLY=1 restores the old rule.
    const webOnly = edgeHost() || (/^(1|true|yes|on)$/i.test(String(process.env.LINK_WEB_ONLY || '')) && !!(px && px.https));
    const out = [];
    for (const loc of locationsFor(l, px)) {
      const ep = loc.ep;
      if (l.protocol !== 'multi') {
        if (loc.caps && !loc.caps.includes(l.protocol)) continue; // e.g. vless-tcp on an HTTP-only location
        out.push(buildVless(l, uuid, host, px, ep));
        continue;
      }
      const sel = Array.isArray(l.protocols) && l.protocols.length > 1 ? l.protocols : null; // the customer's own choice of protocols
      let protos;
      if (sel) {
        protos = sel.slice();
        if (ep.cdn || (webOnly && !ep.addr)) protos = protos.filter((x) => WEB_PROTOS.includes(x)); // an HTTP-only front cannot carry raw TCP / UDP protocols
        if (!/^primary/.test(loc.id)) protos = protos.filter((x) => (loc.caps ? loc.caps.includes(x) : DIRECT_CAPS.includes(x)) && (!ep.protos || !ep.protos.length || ep.protos.includes(x)));
      } else {
        protos = ep.protos && ep.protos.length ? ep.protos : ((ep.cdn || (webOnly && !ep.addr)) ? MULTI_WEB : MULTI_ALL);
        if (!/^primary/.test(loc.id) && !loc.isStatic) protos = protos.filter((x) => DIRECT_CAPS.includes(x)); // extra locations only offer what they can serve
      }
      for (const p of protos) out.push(buildVless(l, uuid, host, px, Object.assign({}, ep, { proto: p })));
    }
    if (!out.length) out.push(buildVless(l, uuid, host, px));
    return out;
  }
  function subBody(lines) { return Buffer.from(lines.join('\n')).toString('base64'); }

  function viaHttps(req) {
    const h = req.headers || {};
    const rk = (process.env.PANEL_RELAY_KEY || process.env.NOXEN_RELAY_KEY) || ''; const rv = String(h['x-noxen-relay'] || '');
    const relay = !!rv && (!rk || rv === rk);
    const https = relay || /^https$/i.test(String(h['x-forwarded-proto'] || '').split(',')[0].trim()) || /"scheme":"https"/i.test(String(h['cf-visitor'] || ''));
    let port = parseInt(String(h['x-forwarded-port'] || '').split(',')[0], 10) || 0;
    if (!port) {
      const m = /(?::(\d{1,5}))$/.exec(String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim());
      port = m ? parseInt(m[1], 10) : 0;
    }
    if (!port && !https) port = 80; // plain HTTP on the default port: Host carries no port
    return { https, port, relay };
  }

  // ---------- group passwords ----------
  function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
  function setPw(sub, pw) {
    pw = String(pw || '').trim().slice(0, 100);
    if (!pw) { sub.pw_salt = null; sub.pw_hash = null; return; }
    sub.pw_salt = crypto.randomBytes(12).toString('hex'); sub.pw_hash = hashPw(pw, sub.pw_salt);
  }
  function checkPw(sub, pw) {
    if (!sub.pw_hash) return true;
    const a = Buffer.from(hashPw(String(pw || ''), sub.pw_salt), 'hex'); const b = Buffer.from(sub.pw_hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  // ---------- HTTP helpers ----------
  function sendJson(res, code, obj) {
    res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
  }
  /** gzip text for browsers that accept it: the panel and its scripts shrink to about a quarter */
  function sendZipped(res, body) {
    const ok = body && body.length > 1400 && /\bgzip\b/.test(String((res.req && res.req.headers['accept-encoding']) || ''));
    if (!ok) return res.end(body);
    res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding');
    zlib.gzip(body, (e, z) => { if (e) { res.removeHeader('Content-Encoding'); res.end(body); } else res.end(z); });
  }
  function sendHtml(res, code, body) {
    res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex'); res.setHeader('Referrer-Policy', 'no-referrer');
    sendZipped(res, body);
  }
  function sendAsset(res, type, body) {
    res.statusCode = 200; res.setHeader('Content-Type', type); res.setHeader('Cache-Control', 'public, max-age=300'); if (/text|javascript/.test(type)) sendZipped(res, body); else res.end(body);
  }
  function readJson(req, limit = 262144) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (!n) return resolve({});
        try { const j = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(j && typeof j === 'object' ? j : {}); } catch (_) { reject(Object.assign(new Error('invalid JSON'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }
  const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
  function wantsHtml(req) {
    const q = req.query || {};
    if (q.raw || q.format === 'raw') return false;
    const ua = String((req.headers && req.headers['user-agent']) || '').toLowerCase();
    if (VPN_UA.some((h) => ua.includes(h))) return false;
    return String((req.headers && req.headers.accept) || '').toLowerCase().includes('text/html');
  }
  const VPN_UA = ['v2ray', 'hiddify', 'streisand', 'shadowrocket', 'clash', 'sing-box', 'singbox', 'nekobox', 'nekoray', 'v2box', 'happ', 'karing', 'foxray', 'quantumult', 'loon', 'surge', 'stash', 'mihomo', 'flclash', 'exclave', 'husi', 'anxray', 'v2rayn', 'v2rayu', 'winxray', 'oneclick', 'okhttp', 'go-http-client', 'curl', 'wget'];

  // ---------- input parsing ----------
  function parseLimit(body, cur) {
    if (body.limit_value === undefined) return cur;
    const v = Number(body.limit_value || 0);
    if (!Number.isFinite(v) || v < 0 || v > 1e9) throw bad('invalid data limit');
    const unit = String(body.limit_unit || 'GB').toUpperCase();
    if (!UNITS[unit]) throw bad('invalid data unit');
    return v <= 0 ? 0 : Math.floor(v * UNITS[unit]);
  }
  function parseDays(v) {
    const d = parseInt(v || 0, 10);
    if (!Number.isFinite(d) || d < 0 || d > 36500) throw bad('invalid expiry days');
    return d > 0 ? new Date(Date.now() + d * 86400000).toISOString() : null;
  }
  function applyFields(l, body, isNew) {
    if (isNew || body.label !== undefined) l.label = String(body.label || (isNew ? 'New config' : l.label)).trim().slice(0, 60) || 'New config';
    if (body.note !== undefined) l.note = String(body.note || '').trim().slice(0, 200);
    l.limit_bytes = parseLimit(body, l.limit_bytes);
    if (body.expires_days !== undefined) l.expires_at = parseDays(body.expires_days);
    if (body.protocol !== undefined) { if (!PROTOCOLS.includes(body.protocol)) throw bad('invalid protocol'); l.protocol = body.protocol; l.protocols = body.protocol === 'multi' ? [] : [body.protocol]; }
    if (body.protocols !== undefined) { const ps = Array.isArray(body.protocols) ? Array.from(new Set(body.protocols.map(String))) : []; if (!ps.length || ps.length > PROTOCOLS.length || ps.some((x) => x === 'multi' || !PROTOCOLS.includes(x))) throw bad('invalid protocols'); l.protocols = ps; l.protocol = ps.length > 1 ? 'multi' : ps[0]; }
    if (body.reset_days !== undefined) { const n = parseInt(body.reset_days || 0, 10); if (!Number.isFinite(n) || n < 0 || n > 3650) throw bad('invalid reset cycle'); l.reset_days = n; if (n > 0 && !l.last_reset) l.last_reset = Date.now(); }
    if (body.speed_mbps !== undefined) { const n = Number(body.speed_mbps || 0); if (!Number.isFinite(n) || n < 0 || n > 100000) throw bad('invalid speed limit'); l.speed_mbps = Math.round(n * 10) / 10; }
    if (body.fingerprint !== undefined) { const f = String(body.fingerprint || DEFAULT_FP).trim().toLowerCase(); if (!FINGERPRINTS.includes(f)) throw bad('invalid fingerprint'); l.fingerprint = f; }
    if (body.alpn !== undefined) {
      const a = String(body.alpn || '').trim().slice(0, 100);
      if (a && !cleanAlpn(a)) throw bad('invalid ALPN: pick one of the listed combinations of h2, http/1.1 and h3 (or leave it on Default)');
      l.alpn = a ? cleanAlpn(a) : '';
    }
    if (body.port !== undefined) {
      const raw = body.port === '' || body.port === null ? 0 : parseInt(body.port, 10);
      if (!Number.isFinite(raw) || raw < 0 || raw > 65535) throw bad('invalid port');
      l.port = raw;
    }
    if (body.tls !== undefined) { if (!['auto', 'on', 'off'].includes(body.tls)) throw bad('invalid tls mode'); l.tls = body.tls; }
    if (body.ip_limit !== undefined) { const n = parseInt(body.ip_limit || 0, 10); if (!Number.isFinite(n) || n < 0 || n > 100000) throw bad('invalid IP limit'); l.ip_limit = n; }
    if (body.multiplier !== undefined) { const n = Number(body.multiplier || 1); if (!Number.isFinite(n) || n < 0.1 || n > 100) throw bad('multiplier must be between 0.1 and 100'); l.multiplier = Math.round(n * 100) / 100; }
    if (body.active !== undefined) l.active = !!body.active;
    if (body.locs !== undefined) l.locs = cleanLocs(body.locs); // [] = every location
    if (body.exit !== undefined) l.exit = cleanExit(body.exit);
    if (body.reset_usage) { l.used_bytes = 0; l.up_bytes = 0; l.down_bytes = 0; }
  }
  function cleanExit(v) { const id = String(v || ''); if (id && !exits()[id]) throw bad('exit not found', 404); return id; }
  /** Strict plan parsing for the API (throws a 400 on bad input). */
  function planFromBody(body, cur) {
    const p = Object.assign({}, cur || normalizePlan({}));
    if (!cur || body.name !== undefined) { const nm = String(body.name || '').trim().slice(0, 60); if (!nm) throw bad('plan name required'); p.name = nm; }
    if (body.desc !== undefined) p.desc = String(body.desc || '').trim().slice(0, 200);
    if (body.note !== undefined) p.note = String(body.note || '').trim().slice(0, 200);
    p.limit_bytes = parseLimit(body, p.limit_bytes);
    if (body.expires_days !== undefined) { const d = parseInt(body.expires_days || 0, 10); if (!Number.isFinite(d) || d < 0 || d > 36500) throw bad('invalid expiry days'); p.expires_days = d; }
    if (body.protocol !== undefined) { if (!PROTOCOLS.includes(body.protocol)) throw bad('invalid protocol'); p.protocol = body.protocol; }
    if (body.fingerprint !== undefined) { const f = String(body.fingerprint || DEFAULT_FP).trim().toLowerCase(); if (!FINGERPRINTS.includes(f)) throw bad('invalid fingerprint'); p.fingerprint = f; }
    if (body.alpn !== undefined) { const a = String(body.alpn || '').trim().slice(0, 100); if (a && !cleanAlpn(a)) throw bad('invalid ALPN'); p.alpn = a ? cleanAlpn(a) : ''; }
    if (body.port !== undefined) { const raw = body.port === '' || body.port === null ? 0 : parseInt(body.port, 10); if (!Number.isFinite(raw) || raw < 0 || raw > 65535) throw bad('invalid port'); p.port = raw; }
    if (body.tls !== undefined) { if (!['auto', 'on', 'off'].includes(body.tls)) throw bad('invalid tls mode'); p.tls = body.tls; }
    if (body.ip_limit !== undefined) { const n = parseInt(body.ip_limit || 0, 10); if (!Number.isFinite(n) || n < 0 || n > 100000) throw bad('invalid IP limit'); p.ip_limit = n; }
    if (body.multiplier !== undefined) { const n = Number(body.multiplier || 1); if (!Number.isFinite(n) || n < 0.1 || n > 100) throw bad('multiplier must be between 0.1 and 100'); p.multiplier = Math.round(n * 100) / 100; }
    if (body.locs !== undefined) p.locs = cleanLocs(body.locs);
    if (body.exit !== undefined) p.exit = cleanExit(body.exit);
    if (body.sub_id !== undefined) { if (body.sub_id && !st.subs[String(body.sub_id)]) throw bad('group not found', 404); p.sub_id = body.sub_id ? String(body.sub_id) : null; }
    return normalizePlan(p);
  }
  /** Copy a plan's settings into a config. renew = also reset usage, re-enable, and extend from the later of now / current expiry. */
  function applyPlan(l, pl, planId, renew) {
    l.limit_bytes = pl.limit_bytes;
    if (pl.expires_days > 0) {
      let base = Date.now();
      if (renew && l.expires_at) { const t = Date.parse(l.expires_at); if (Number.isFinite(t) && t > base) base = t; }
      l.expires_at = new Date(base + pl.expires_days * 86400000).toISOString();
    } else l.expires_at = null;
    l.protocol = pl.protocol; l.fingerprint = pl.fingerprint; l.alpn = pl.alpn; l.port = pl.port; l.tls = pl.tls; l.ip_limit = pl.ip_limit; l.multiplier = pl.multiplier || 1;
    l.locs = cleanLocs(pl.locs); l.exit = pl.exit || '';
    if (pl.note && !l.note) l.note = pl.note;
    l.plan_id = planId;
    if (renew) { l.used_bytes = 0; l.up_bytes = 0; l.down_bytes = 0; l.active = true; }
  }
  function moveToGroup(uuid, subId) {
    const l = st.links[uuid]; if (!l) return;
    if (subId && !st.subs[subId]) throw bad('group not found', 404);
    for (const s of Object.values(st.subs)) s.link_ids = s.link_ids.filter((x) => x !== uuid);
    l.sub_id = subId || null;
    if (subId && !st.subs[subId].link_ids.includes(uuid)) st.subs[subId].link_ids.push(uuid);
  }

  // ---------- routes ----------
  let ctxRef = null;
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function install(app, ctx) {
    ctxRef = ctx;
    const panelPath = ctx.panelPath;
    const A = `/${panelPath}/api/nx`;
    const needSession = (req, res, next) => (ctx.hasSession(req) ? next() : sendJson(res, 401, { ok: false, error: 'login required' }));
    const csrf = (req, res, next) => (req.get('x-bk-req') === '1' ? next() : sendJson(res, 403, { ok: false, error: 'forbidden' }));
    const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { if (!res.headersSent) sendJson(res, e.status || 500, { ok: false, error: e.message || 'error' }); } };
    const hostPublic = (req) => ctx.getHostPassive(req);
    // ----- cluster: node sync endpoint (AES-GCM sealed with the node token; called by newserver.js, never by browsers) -----
    app.post(['/api/v1/events', '/_cluster/v1/sync'], wrap(async (req, res) => {
      const ip = ipOf(req);
      if (ipBanned(ip)) { res.statusCode = 429; return res.end(); }
      const raw = await readRaw(req, 16 * 1024 * 1024);
      let env = null; try { env = JSON.parse(raw); } catch (_) { env = null; }
      const node = env && typeof env.n === 'string' ? CL.nodes[env.n] : null;
      let body = null;
      if (node) { try { body = unseal(node.token, node.id, 'q', raw); } catch (_) { body = null; } }
      if (!node || !body || Math.abs(Date.now() - Number(body.ts)) > 5 * 60000) {
        noteAuthFail(ip);
        logOnce(`cl|${ip}`, 'system', `Rejected a cluster request from ${ip} (unknown location, wrong token, or the node's clock is off by more than 5 minutes)`, 'warn');
        return sendJson(res, 401, { ok: false, error: 'unauthorized' });
      }
      const out = clSync(node, body, ip, req);
      res.statusCode = 200; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
      res.end(seal(node.token, node.id, 'r', out));
    }));

    // ----- exits (admin) -----
    const exitView = (id, x) => ({ id, name: x.name, cc: x.cc, type: x.type, host: x.host, port: x.port, seen: x.seen || '', ip: x.ip || '', error: x.error || '', ready: exitReady(x), managed: !!x.managed, used: Object.values(st.links).filter((l) => l.exit === id).length });
    app.get(`${A}/exits`, needSession, wrap(async (req, res) => sendJson(res, 200, { ok: true, exits: Object.entries(exits()).map(([id, x]) => exitView(id, x)) })));
    app.post(`${A}/exits`, needSession, csrf, wrap(async (req, res) => {
      const b = await readJson(req);
      if (b.free) {
        let fid; try { fid = freeAdd(String(b.free).toUpperCase()); } catch (e) { throw bad(e.message); }
        return sendJson(res, 200, { ok: true, exit: exitView(fid, exits()[fid]) });
      }
      const x = { name: String(b.name || '').trim().slice(0, 40), cc: String(b.cc || '').trim().toUpperCase(), type: String(b.type || 'socks5'), host: String(b.host || '').trim(), port: parseInt(b.port, 10), user: String(b.user || ''), pass: String(b.pass || '') };
      if (!x.name) throw bad('name required');
      if (x.cc && !/^[A-Z]{2}$/.test(x.cc)) throw bad('country must be a 2-letter code');
      if (!['socks5', 'http', 'https'].includes(x.type)) throw bad('invalid type');
      if (!x.host || x.host.length > 253 || /[\s\/]/.test(x.host)) throw bad('invalid host');
      if (!(x.port >= 1 && x.port <= 65535)) throw bad('invalid port');
      if (Buffer.byteLength(x.user) > 255 || Buffer.byteLength(x.pass) > 255) throw bad('user / password too long');
      if (Object.keys(exits()).length >= 100) throw bad('too many exits');
      const id = 'x_' + crypto.randomBytes(5).toString('hex');
      exits()[id] = x; exitSave();
      await exitCheck(x);
      sendJson(res, 200, { ok: true, exit: exitView(id, x) });
    }));
    app.post(`${A}/exits/:id/check`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const x = exits()[id]; if (!x) throw bad('exit not found', 404);
      await exitCheck(x); sendJson(res, 200, { ok: true, exit: exitView(id, x) });
    }));
    app.delete(`${A}/exits/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); if (!exits()[id]) throw bad('exit not found', 404);
      if (Object.values(st.links).some((l) => l.exit === id) || Object.values(st.plans).some((p) => p.exit === id)) throw bad('this exit is still used by a config or plan');
      delete exits()[id]; freeStop(id); exitSave(); sendJson(res, 200, { ok: true });
    }));

    // ----- cluster: locations (admin) -----
    const learnPublicHost = (req) => {
      if (process.env.PRIMARY_PUBLIC_HOST) return;
      const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().replace(/:\d+$/, '').toLowerCase();
      if (h && h !== 'localhost' && !/^(127\.|0\.|10\.|192\.168\.)/.test(h) && CL.publicHost !== h) { CL.publicHost = h; clTouch(); }
    };
    app.get(`${A}/nodes`, needSession, wrap(async (req, res) => {
      learnPublicHost(req);
      const nodes = Object.values(CL.nodes).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).map(nodeView);
      sendJson(res, 200, { ok: true, nodes, primary_perf: mainPerf(), primary_url: primaryUrl(req), primary_host: process.env.PRIMARY_PUBLIC_HOST || CL.publicHost || '',
        primary: { protos: (CL.primary && CL.primary.protos) || [], pe: (CL.primary && CL.primary.pe) || {}, direct: (CL.primary && CL.primary.direct) || {}, detected_ip: (() => { try { const g = BkGeo.get(); return (g && g.ip) || ''; } catch (_) { return ''; } })(), public_port: cfg.publicPort } });
    }));
    app.get(`${A}/nodes/:id/check`, needSession, wrap(async (req, res) => {
      const n = CL.nodes[String(req.params.id || '')]; if (!n) throw bad('location not found', 404);
      const mod = n.tls === 'off' ? http : https;
      const out = await new Promise((resolve) => {
        const t0 = Date.now(); let done = false;
        const fin = (o) => { if (!done) { done = true; resolve(Object.assign({ ms: Date.now() - t0 }, o)); } };
        const r = mod.request({ host: n.addr || n.host, servername: isIpLiteral(n.host) ? undefined : n.host, port: nodePort(n), path: '/healthz', method: 'GET', timeout: 8000, rejectUnauthorized: false, headers: { Host: n.host, 'User-Agent': 'panel-check' } }, (resp) => {
          let b = ''; resp.on('data', (d) => { if (b.length < 2000) b += d; });
          resp.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (_) {} fin({ status: resp.statusCode, node: j && j.node }); });
        });
        r.on('timeout', () => { r.destroy(); fin({ error: 'ETIMEDOUT' }); });
        r.on('error', (e) => fin({ error: e.code || e.message }));
        r.end();
      });
      sendJson(res, 200, Object.assign({ ok: true }, clDiagnose(n, out)));
    }));
    app.get(`${A}/nodes/:id/join`, needSession, wrap(async (req, res) => {
      const n = CL.nodes[String(req.params.id || '')]; if (!n) throw bad('location not found', 404);
      sendJson(res, 200, { ok: true, join: joinString(req, n), primary_url: primaryUrl(req), node_id: n.id, token: n.token });
    }));
    app.post(`${A}/nodes`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      if (Object.keys(CL.nodes).length >= 50) throw bad('too many locations');
      const n = clNormalize({ id: 'n_' + crypto.randomBytes(5).toString('hex'), token: newToken(), tls: 'on', port: 0 });
      applyNode(n, body, true);
      if (Object.values(CL.nodes).some((x) => x.host === n.host && nodePort(x) === nodePort(n))) throw bad('a location with this host and port already exists');
      CL.nodes[n.id] = n; clSave();
      log('system', `Location «${n.name}» added`, 'ok');
      sendJson(res, 200, { ok: true, node: nodeView(n), join: joinString(req, n) });
    }));
    app.patch(`${A}/nodes/:id`, needSession, csrf, wrap(async (req, res) => {
      const n = CL.nodes[String(req.params.id || '')]; if (!n) throw bad('location not found', 404);
      const body = await readJson(req);
      applyNode(n, body, false);
      let join = null;
      if (body.rotate_token) { n.token = newToken(); n.last_boot = ''; n.last_seq = -1; clRt.delete(n.id); join = joinString(req, n); log('system', `Token of location «${n.name}» rotated`, 'warn'); }
      clSave();
      sendJson(res, 200, { ok: true, node: nodeView(n), join });
    }));
    app.delete(`${A}/nodes/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const n = CL.nodes[id]; if (!n) throw bad('location not found', 404);
      delete CL.nodes[id]; clRt.delete(id);
      for (const l of Object.values(st.links)) if (l.locs && l.locs.includes(id)) l.locs = l.locs.filter((x) => x !== id);
      touch(); save(); clSave();
      log('system', `Location «${n.name}» removed`, 'warn');
      sendJson(res, 200, { ok: true });
    }));

    app.patch(`${A}/primary`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      if (body.protos !== undefined && !Array.isArray(body.protos)) throw bad('invalid protocol list');
      const cur = CL.primary || cleanPrimary({});
      CL.primary = cleanPrimary({ protos: body.protos !== undefined ? body.protos : cur.protos, pe: body.pe !== undefined ? body.pe : cur.pe, direct: body.direct !== undefined ? body.direct : cur.direct });
      clSave();
      log('system', 'Main server (location #1) protocol / direct-endpoint settings updated', 'ok');
      sendJson(res, 200, { ok: true, primary: CL.primary });
    }));

    // ----- cluster: turn THIS main server into an extra location of another main server -----
    app.post(`${A}/convert`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      if (String(body.confirm || '').trim() !== 'CONVERT') throw bad('type CONVERT to confirm');
      if (Object.keys(CL.nodes).length) throw bad('this server still has locations attached: delete them first, otherwise they would lose their main server');
      let join;
      try { join = nxParseJoin(body.join); const addr = nxNormAddr(body.addr); if (addr) join.u = addr; if (CL.nodes[join.i]) throw new Error('this JOIN value belongs to a location of THIS server, not of another one'); await nxProbe(join); } catch (e) { throw bad(e.message); }
      nxWriteRole({ role: 'node', join, converted_at: new Date().toISOString() });
      log('system', 'Converting this server into an extra location of ' + join.u, 'warn');
      sendJson(res, 200, { ok: true, url: join.u });
      setTimeout(() => { try { process.kill(process.pid, 'SIGTERM'); } catch (_) { process.exit(0); } }, 900); // clean shutdown (saves everything); the host restarts it as a location
    }));


    app.use(xhttpMiddleware);

    // shared static assets (no secrets)
    app.get('/_nx/qr.js', (req, res) => sendAsset(res, 'application/javascript; charset=utf-8', NX_ASSETS.qr));
    app.get('/_nx/ui.css', (req, res) => sendAsset(res, 'text/css; charset=utf-8', NX_ASSETS.css));
    app.get('/_nx/galaxy.js', (req, res) => sendAsset(res, 'application/javascript; charset=utf-8', NX_ASSETS.galaxy));
    app.get('/_nx/fx.js', (req, res) => sendAsset(res, 'application/javascript; charset=utf-8', NX_ASSETS.fx));
    const logoPng = Buffer.from(NX_ASSETS.logoPng, 'base64'); const logoIco = Buffer.from(NX_ASSETS.ico, 'base64');
    app.get('/_nx/logo.png', (req, res) => sendAsset(res, 'image/png', logoPng));
    app.get(['/favicon.ico', '/_nx/favicon.ico'], (req, res) => sendAsset(res, 'image/x-icon', logoIco));

    // ----- public: single config subscription -----
    function subInfo(uuid, l, host, req) {
      const stt = statusOf(l);
      const out = { state: stt, name: l ? l.label : '', used: l ? l.used_bytes : 0, limit: l ? l.limit_bytes : 0, remaining: null, expire_ts: null, period: null, config: '', sub_path: `/sub/${uuid}` };
      if (!l) return out;
      if (l.expires_at) {
        const t = Date.parse(l.expires_at);
        if (Number.isFinite(t)) {
          out.remaining = Math.max(0, (t - nowMs()) / 1000); out.expire_ts = Math.floor(t / 1000);
          const c = Date.parse(l.created_at); out.period = Number.isFinite(c) ? Math.max(1, (t - c) / 1000) : null;
        }
      }
      out.protocol = l.protocol; out.ip_limit = l.ip_limit; out.devices = uniqueIps(uuid).size;
      out.online = out.devices > 0; out.support = supportUrl(); out.created_ts = Math.floor(Date.parse(l.created_at) / 1000) || null;
      if (stt === 'active') out.config = buildVless(l, uuid, host, viaHttps(req));
      return out;
    }
    app.get('/sub/:uuid', (req, res) => {
      const uuid = String(req.params.uuid || '').toLowerCase();
      const l = UUID_RE.test(uuid) ? st.links[uuid] : null;
      if (wantsHtml(req)) return sendHtml(res, l ? 200 : 404, NX_ASSETS.subPage.replace('__UUID__', l ? uuid : ''));
      if (!l) { res.statusCode = 404; res.setHeader('Content-Type', 'text/html'); return res.end(NX_NGINX_404); }
      const host = hostPublic(req);
      // the info config is ALWAYS first. Expired / used-up / disabled customers still get it (their app shows WHY it stopped) but no real links.
      const lines = [infoLine([l], host, uuid)];
      if (allowed(l)) lines.push(...allLinks(l, uuid, host, viaHttps(req)));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('profile-title', encodeURIComponent(l.label));
      res.setHeader('support-url', supportUrl());
      res.setHeader('profile-update-interval', '1');
      res.setHeader('subscription-userinfo', userinfoHeader([l]));
      res.setHeader('Cache-Control', 'no-store');
      return res.end(subBody(lines));
    });
    app.get('/api/sub-info/:uuid', (req, res) => {
      const uuid = String(req.params.uuid || '').toLowerCase();
      const l = UUID_RE.test(uuid) ? st.links[uuid] : null;
      if (!l) return sendJson(res, 404, { ok: false, error: 'not found' });
      return sendJson(res, 200, subInfo(uuid, l, hostPublic(req), req));
    });

    // ----- public: group subscription -----
    const findGroup = (key) => { for (const [id, s] of Object.entries(st.subs)) if (s.uuid_key === key) return [id, s]; return null; };
    app.get('/sub-group/:key', (req, res) => {
      const g = findGroup(String(req.params.key || ''));
      if (!g) { res.statusCode = 404; res.setHeader('Content-Type', 'text/html'); return res.end(NX_NGINX_404); }
      const s = g[1];
      if (!checkPw(s, (req.query || {}).pw)) { res.statusCode = 403; return res.end('wrong password'); }
      const host = hostPublic(req);
      const all = s.link_ids.map((id) => [id, st.links[id]]).filter(([, l]) => l);
      const ls = all.filter(([, l]) => allowed(l));
      const lines = [infoLine(all.map(([, l]) => l), host, s.uuid_key)].concat(ls.flatMap(([id, l]) => allLinks(l, id, host, viaHttps(req))));
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('profile-title', encodeURIComponent(s.name));
      res.setHeader('support-url', supportUrl());
      res.setHeader('profile-update-interval', '1');
      res.setHeader('subscription-userinfo', userinfoHeader(ls.map(([, l]) => l)));
      res.setHeader('Cache-Control', 'no-store');
      return res.end(subBody(lines));
    });
    app.get('/p/:key', (req, res) => {
      const g = findGroup(String(req.params.key || ''));
      if (!g) return sendHtml(res, 404, '<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;padding:40px;background:#0b1220;color:#e6edf7"><h2>Group not found</h2>');
      return sendHtml(res, 200, NX_ASSETS.groupPage.replace('__KEY__', g[1].uuid_key));
    });
    app.get('/api/public/sub/:key', (req, res) => {
      const g = findGroup(String(req.params.key || ''));
      if (!g) return sendJson(res, 404, { ok: false, error: 'not found' });
      const s = g[1];
      if (!checkPw(s, (req.query || {}).pw)) return sendJson(res, 200, { locked: true, name: s.name });
      const host = hostPublic(req);
      const links = [];
      const cs2 = connStats();
      let used = 0; let conn = 0;
      for (const id of s.link_ids) {
        const l = st.links[id]; if (!l) continue;
        const c = cs2.count.get(id) || 0; conn += c; used += l.used_bytes;
        links.push({ uuid: id, label: l.label, state: statusOf(l), protocol: l.protocol, used: l.used_bytes, limit: l.limit_bytes, expires_at: l.expires_at, ip_limit: l.ip_limit, connections: c, vless_link: allowed(l) ? buildVless(l, id, host, viaHttps(req)) : '', sub_path: `/sub/${id}` });
      }
      return sendJson(res, 200, { locked: false, name: s.name, desc: s.desc || '', sub_path: `/sub-group/${s.uuid_key}`, has_password: !!s.pw_hash, active_connections: conn, total_used: used, links });
    });

    // ----- admin: subscription of everything -----
    app.get('/sub-all', (req, res, next) => (ctx.authMiddleware ? ctx.authMiddleware(req, res, next) : next()), (req, res) => {
      const host = ctx.getHostPassive(req);
      const lines = Object.entries(st.links).filter(([, l]) => allowed(l)).flatMap(([id, l]) => allLinks(l, id, host, viaHttps(req)));
      res.statusCode = 200; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(Buffer.from(lines.join('\n')).toString('base64'));
    });

    // ----- admin UI -----
    app.get([`/${panelPath}/configs`, `/${panelPath}/admin`], (req, res) => sendAdmin(req, res));

    // ----- admin API -----
    const connStats = () => {
      const count = new Map(); const ips = new Map();
      for (const c of conns.values()) {
        count.set(c.uuid, (count.get(c.uuid) || 0) + 1);
        let s = ips.get(c.uuid); if (!s) { s = new Set(); ips.set(c.uuid, s); }
        if (c.ip) s.add(c.ip);
      }
      return { count, ips };
    };
    const linkView = (id, l, host, px, cs) => (cs = cs || connStats(), {
      uuid: id, ...l, status: statusOf(l), connections: cs.count.get(id) || 0,
      connected_ips: (cs.ips.get(id) || new Set()).size, vless_link: buildVless(l, id, host, px), sub_path: `/sub/${id}`, port_effective: endpoint(l, px).port, tls_effective: endpoint(l, px).tls
    });
    const subView = (id, s) => {
      const ls = s.link_ids.map((x) => st.links[x]).filter(Boolean);
      return { sub_id: id, name: s.name, desc: s.desc || '', uuid_key: s.uuid_key, created_at: s.created_at, link_ids: s.link_ids, has_password: !!s.pw_hash, links_count: ls.length, active_count: ls.filter(allowed).length, total_used: ls.reduce((a, l) => a + l.used_bytes, 0), total_up: ls.reduce((a, l) => a + (l.up_bytes || 0), 0), total_down: ls.reduce((a, l) => a + (l.down_bytes || 0), 0), public_path: `/p/${s.uuid_key}`, sub_path: `/sub-group/${s.uuid_key}` };
    };
    app.get(`${A}/overview`, needSession, wrap(async (req, res) => {
      const host = ctx.getHost(req);
      const cs = connStats(); const pxv = viaHttps(req);
      const links = Object.entries(st.links).map(([id, l]) => linkView(id, l, host, pxv, cs)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      const subs = Object.entries(st.subs).map(([id, s]) => subView(id, s)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      const ls = Object.values(st.links);
      const hours = []; const hNow = Math.floor(nowMs() / 3600000);
      for (let i = 23; i >= 0; i--) hours.push({ t: (hNow - i) * 3600000, bytes: hourly.get(hNow - i) || 0 });
      sendJson(res, 200, {
        ok: true, host,
        stats: { active_connections: conns.size, unique_ips: new Set(Array.from(conns.values()).map((c) => c.ip)).size, total_bytes: counters.bytes, total_requests: counters.requests, total_errors: counters.errors, uptime: Math.floor((nowMs() - counters.started) / 1000), links_count: ls.length, active_links: ls.filter(allowed).length, expired_links: ls.filter(isExpired).length, subs_count: Object.keys(st.subs).length, recent_errors: errorsLog.slice(-10) },
        hourly: hours, links, subs, plans: Object.entries(st.plans).map(([id, pl]) => planView(id, pl)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), protocols: PROTOCOLS, fingerprints: FINGERPRINTS
      });
    }));
    app.get(`${A}/system`, needSession, wrap(async (req, res) => { sendJson(res, 200, Object.assign({ ok: true }, nxSystem())); }));
    // one switch for every protection: memory/CPU guard + automatic protection
    const nxProtOn = () => NxMem.protection() && NxGov.view().settings.enabled;
    app.get(`${A}/protection`, needSession, wrap(async (req, res) => { sendJson(res, 200, { ok: true, on: nxProtOn() }); }));
    app.post(`${A}/protection`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      const on = body.on === true;
      const f = path.join(dataDirRef, 'settings.json'); let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
      o.NX_MEM_OFF = on ? '' : '1'; fs.writeFileSync(f, JSON.stringify(o), { mode: 0o600 });
      process.env.NX_MEM_OFF = o.NX_MEM_OFF; NxMem.setProtection(on); NxGov.setForceOff(!on); NxGov.settings({ enabled: on });
      sendJson(res, 200, { ok: true, on: nxProtOn() });
    }));
    app.patch(`${A}/governor`, needSession, csrf, wrap(async (req, res) => { NxGov.settings(await readJson(req)); sendJson(res, 200, Object.assign({ ok: true }, nxSystem())); }));
    app.get(`${A}/connections`, needSession, wrap(async (req, res) => {
      const g = new Map();
      for (const c of conns.values()) {
        let e = g.get(c.ip);
        if (!e) { e = { ip: c.ip, sessions: 0, bytes: 0, labels: new Set(), transports: new Set(), first: c.connectedAt, last: c.connectedAt }; g.set(c.ip, e); }
        e.sessions++; e.bytes += c.bytes; e.labels.add(labelOf(c.uuid)); e.transports.add(c.transport);
        if (c.connectedAt < e.first) e.first = c.connectedAt; if (c.connectedAt > e.last) e.last = c.connectedAt;
      }
      const list = Array.from(g.values()).map((e) => ({ ip: e.ip, sessions: e.sessions, bytes: e.bytes, labels: Array.from(e.labels), transports: Array.from(e.transports), connected_at: e.first, last_connected_at: e.last })).sort((a, b) => (a.last_connected_at < b.last_connected_at ? 1 : -1));
      sendJson(res, 200, { ok: true, connections: list, count: list.length, raw_count: conns.size });
    }));
    app.get(`${A}/activity`, needSession, wrap(async (req, res) => sendJson(res, 200, { ok: true, logs: activity.slice(-150).reverse() })));

    app.post(`${A}/links`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      const planId = body.plan_id ? String(body.plan_id) : '';
      const plan = planId ? st.plans[planId] : null;
      if (planId && !plan) throw bad('plan not found', 404);
      let names = [null];
      if (plan) {
        names = (Array.isArray(body.names) ? body.names : String(body.names || body.label || '').split(/\r?\n/)).map((x) => String(x || '').trim().slice(0, 60)).filter(Boolean).slice(0, 100);
        if (!names.length) throw bad('type at least one name');
      }
      if (Object.keys(st.links).length + names.length > 5000) throw bad('too many configs');
      const made = [];
      for (const nm of names) {
        const l = newLink({});
        if (plan) { applyPlan(l, plan, planId, false); l.label = nm; if (body.note !== undefined && String(body.note).trim()) l.note = String(body.note).trim().slice(0, 200); }
        else applyFields(l, body, true);
        const id = crypto.randomUUID();
        st.links[id] = l;
        const gid = plan ? (body.sub_id || plan.sub_id) : body.sub_id;
        if (gid) { if (plan && !st.subs[String(gid)]) { /* the plan's group was deleted: skip */ } else moveToGroup(id, String(gid)); }
        made.push([id, l]);
      }
      touch(); save();
      log('link', made.length > 1 ? `${made.length} configs created from plan «${plan.name}»` : `Config «${made[0][1].label}» created`, 'ok');
      const hostNow = ctx.getHost(req); const pxNow = viaHttps(req);
      const views = made.map(([id, l]) => linkView(id, l, hostNow, pxNow));
      sendJson(res, 200, { ok: true, link: views[0], links: views });
    }));
    app.patch(`${A}/links/:uuid`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.uuid || '').toLowerCase();
      const l = st.links[id]; if (!l) throw bad('config not found', 404);
      const body = await readJson(req);
      const wasActive = l.active; const wasExit = l.exit;
      applyFields(l, body, false);
      if (body.plan_id !== undefined) {
        if (body.plan_id) {
          const pid = String(body.plan_id); const pl = st.plans[pid]; if (!pl) throw bad('plan not found', 404);
          applyPlan(l, pl, pid, !!body.renew);
          if (pl.sub_id && st.subs[pl.sub_id]) moveToGroup(id, pl.sub_id);
          log('link', `Config «${l.label}» ${body.renew ? 'renewed with' : 'moved to'} plan «${pl.name}»`, 'ok');
        } else l.plan_id = null;
      }
      if (body.sub_id !== undefined) moveToGroup(id, body.sub_id ? String(body.sub_id) : null);
      if (body.reset_usage) log('link', `Usage of «${l.label}» reset`, 'info');
      else if (body.active !== undefined && body.active !== wasActive) log('link', `Config «${l.label}» ${l.active ? 'enabled' : 'disabled'}`, l.active ? 'ok' : 'warn');
      else log('link', `Config «${l.label}» edited`, 'info');
      touch(); save();
      for (const c of Array.from(conns.values())) if (c.uuid === id && (!allowedHere(l) || l.exit !== wasExit)) c.kill();
      sendJson(res, 200, { ok: true, link: linkView(id, l, ctx.getHost(req), viaHttps(req)) });
    }));
    app.delete(`${A}/links/:uuid`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.uuid || '').toLowerCase();
      const l = st.links[id]; if (!l) throw bad('config not found', 404);
      if (l.is_default) throw bad('the default config cannot be deleted (disable it instead)');
      for (const s of Object.values(st.subs)) s.link_ids = s.link_ids.filter((x) => x !== id);
      delete st.links[id];
      for (const c of Array.from(conns.values())) if (c.uuid === id) c.kill();
      touch(); save();
      log('link', `Config «${l.label}» deleted`, 'err');
      sendJson(res, 200, { ok: true });
    }));

    app.post(`${A}/links/bulk`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req, 512 * 1024);
      const ids = Array.isArray(body.uuids) ? body.uuids.map((x) => String(x).toLowerCase()).filter((id) => st.links[id] && !st.links[id].is_default) : [];
      if (!ids.length) throw bad('no configs selected');
      if (ids.length > 2000) throw bad('too many at once (2000 max)');
      const act = String(body.action || '');
      let done = 0;
      for (const id of ids) {
        const l = st.links[id];
        if (act === 'enable' || act === 'disable') { l.active = act === 'enable'; }
        else if (act === 'reset_usage') { l.used_bytes = 0; l.up_bytes = 0; l.down_bytes = 0; }
        else if (act === 'extend_days') { const d = Math.max(1, Math.min(3650, parseInt(body.days, 10) || 30)); const base = l.expires_at && new Date(l.expires_at) > new Date() ? new Date(l.expires_at) : new Date(); l.expires_at = new Date(base.getTime() + d * 86400000).toISOString(); }
        else if (act === 'delete') { for (const sub of Object.values(st.subs)) sub.link_ids = sub.link_ids.filter((x) => x !== id); delete st.links[id]; for (const c of Array.from(conns.values())) if (c.uuid === id) c.kill(); continue; }
        else throw bad('unknown bulk action');
        for (const c of Array.from(conns.values())) if (c.uuid === id && !allowedHere(l)) c.kill();
        done++;
      }
      touch(); save();
      log('link', `Bulk ${act}: ${ids.length} config(s)`, act === 'delete' || act === 'disable' ? 'warn' : 'ok');
      sendJson(res, 200, { ok: true, count: ids.length });
    }));
    const planView = (id, pl) => Object.assign({ plan_id: id }, pl, { links_count: Object.values(st.links).filter((l) => l.plan_id === id).length });
    app.post(`${A}/plans`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      if (Object.keys(st.plans).length >= 200) throw bad('too many plans');
      const pl = planFromBody(body, null); const id = crypto.randomBytes(8).toString('hex');
      st.plans[id] = pl; touch(); save(); log('plan', `Plan «${pl.name}» created`, 'ok');
      sendJson(res, 200, { ok: true, plan: planView(id, pl) });
    }));
    app.patch(`${A}/plans/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const cur = st.plans[id]; if (!cur) throw bad('plan not found', 404);
      const pl = planFromBody(await readJson(req), cur); st.plans[id] = pl; touch(); save(); log('plan', `Plan «${pl.name}» edited`, 'info');
      sendJson(res, 200, { ok: true, plan: planView(id, pl) });
    }));
    app.delete(`${A}/plans/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const pl = st.plans[id]; if (!pl) throw bad('plan not found', 404);
      for (const l of Object.values(st.links)) if (l.plan_id === id) l.plan_id = null; // configs keep their current settings
      delete st.plans[id]; touch(); save(); log('plan', `Plan «${pl.name}» deleted`, 'warn');
      sendJson(res, 200, { ok: true });
    }));
    // ----- duplicate (copy) configs, groups and plans -----
    const copyName = (base, i) => { base = String(base || '').replace(/ \(copy( \d+)?\)$/, ''); return (base + (i <= 1 ? ' (copy)' : ' (copy ' + i + ')')).slice(0, 60); };
    function cloneLink(o) {
      const l = newLink(JSON.parse(JSON.stringify(o)));
      l.used_bytes = 0; l.up_bytes = 0; l.down_bytes = 0; l.is_default = false; l.sub_id = null; l.created_at = nowIso();
      const pl = o.plan_id ? st.plans[o.plan_id] : null; if (pl) applyPlan(l, pl, o.plan_id, false); // plan-based copies get a fresh duration
      return l;
    }
    app.post(`${A}/links/:uuid/duplicate`, needSession, csrf, wrap(async (req, res) => {
      const src = st.links[String(req.params.uuid || '')]; if (!src) throw bad('config not found', 404);
      const body = await readJson(req); const count = Math.max(1, Math.min(50, parseInt(body.count, 10) || 1));
      if (Object.keys(st.links).length + count > 5000) throw bad('too many configs');
      const custom = String(body.label || '').trim().slice(0, 56); const made = [];
      for (let i = 1; i <= count; i++) {
        const l = cloneLink(src);
        l.label = custom ? (count === 1 ? custom : (custom + ' ' + i)) : copyName(src.label, i);
        const id = crypto.randomUUID(); st.links[id] = l;
        if (src.sub_id && st.subs[src.sub_id]) moveToGroup(id, src.sub_id);
        made.push([id, l]);
      }
      touch(); save(); log('link', `Config «${src.label}» duplicated x${count}`, 'ok');
      const hostNow = ctx.getHost(req); const pxNow = viaHttps(req);
      sendJson(res, 200, { ok: true, links: made.map(([id, l]) => linkView(id, l, hostNow, pxNow)) });
    }));
    app.post(`${A}/subs/:id/duplicate`, needSession, csrf, wrap(async (req, res) => {
      const src = st.subs[String(req.params.id || '')]; if (!src) throw bad('group not found', 404);
      const body = await readJson(req); const withConfigs = body.with_configs !== false;
      if (Object.keys(st.subs).length >= 1000) throw bad('too many groups');
      const ids = withConfigs ? src.link_ids.filter((x) => st.links[x]) : [];
      if (Object.keys(st.links).length + ids.length > 5000) throw bad('too many configs');
      const nid = crypto.randomUUID();
      const s = { name: (String(body.name || '').trim().slice(0, 60) || copyName(src.name, 1)), desc: src.desc || '', uuid_key: crypto.randomBytes(16).toString('base64url'), created_at: nowIso(), link_ids: [], pw_salt: src.pw_salt || null, pw_hash: src.pw_hash || null };
      st.subs[nid] = s;
      for (const lid of ids) { const l = cloneLink(st.links[lid]); l.label = st.links[lid].label; const id = crypto.randomUUID(); st.links[id] = l; moveToGroup(id, nid); }
      touch(); save(); log('sub', `Group «${src.name}» duplicated${withConfigs ? ' with ' + ids.length + ' configs' : ''}`, 'ok');
      sendJson(res, 200, { ok: true, sub: subView(nid, s) });
    }));
    app.post(`${A}/plans/:id/duplicate`, needSession, csrf, wrap(async (req, res) => {
      const src = st.plans[String(req.params.id || '')]; if (!src) throw bad('plan not found', 404);
      if (Object.keys(st.plans).length >= 200) throw bad('too many plans');
      const pl = normalizePlan(Object.assign({}, src, { name: copyName(src.name, 1), created_at: nowIso() })); const id = crypto.randomBytes(8).toString('hex');
      st.plans[id] = pl; touch(); save(); log('plan', `Plan «${src.name}» duplicated`, 'ok');
      sendJson(res, 200, { ok: true, plan: planView(id, pl) });
    }));
    app.post(`${A}/subs`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req);
      if (Object.keys(st.subs).length >= 1000) throw bad('too many groups');
      const id = crypto.randomUUID();
      const s = { name: String(body.name || 'New group').trim().slice(0, 60) || 'New group', desc: String(body.desc || '').trim().slice(0, 200), uuid_key: crypto.randomBytes(16).toString('base64url'), created_at: nowIso(), link_ids: [], pw_salt: null, pw_hash: null };
      setPw(s, body.password);
      st.subs[id] = s;
      if (Array.isArray(body.link_ids)) for (const x of body.link_ids) if (st.links[String(x)]) moveToGroup(String(x), id);
      touch(); save(); log('sub', `Group «${s.name}» created`, 'ok');
      sendJson(res, 200, { ok: true, sub: subView(id, s) });
    }));
    app.patch(`${A}/subs/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const s = st.subs[id]; if (!s) throw bad('group not found', 404);
      const body = await readJson(req);
      if (body.name !== undefined) s.name = String(body.name || '').trim().slice(0, 60) || s.name;
      if (body.desc !== undefined) s.desc = String(body.desc || '').trim().slice(0, 200);
      if (body.password !== undefined) setPw(s, body.password);
      if (Array.isArray(body.link_ids)) {
        const want = new Set(body.link_ids.map(String).filter((x) => st.links[x]));
        for (const x of s.link_ids.slice()) if (!want.has(x)) moveToGroup(x, null);
        for (const x of want) moveToGroup(x, id);
      }
      touch(); save();
      sendJson(res, 200, { ok: true, sub: subView(id, s) });
    }));
    app.delete(`${A}/subs/:id`, needSession, csrf, wrap(async (req, res) => {
      const id = String(req.params.id || ''); const s = st.subs[id]; if (!s) throw bad('group not found', 404);
      for (const l of Object.values(st.links)) if (l.sub_id === id) l.sub_id = null;
      for (const pl of Object.values(st.plans)) if (pl.sub_id === id) pl.sub_id = null;
      delete st.subs[id]; touch(); save(); log('sub', `Group «${s.name}» deleted`, 'warn');
      sendJson(res, 200, { ok: true });
    }));

    // Import configs/groups exported from a NOXEN (Python) deployment (x4g_state.json) or from this panel
    app.post(`${A}/import`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req, 4 * 1024 * 1024);
      const inLinks = body.links && typeof body.links === 'object' ? body.links : {};
      let nl = 0; let ns = 0;
      for (const [id0, raw] of Object.entries(inLinks)) {
        const id = String(id0).toLowerCase();
        if (!UUID_RE.test(id) || !raw || typeof raw !== 'object' || st.links[id]) continue;
        const l = newLink({}); Object.assign(l, raw, { is_default: false, sub_id: null }); normalizeLink(l);
        if (l.expires_at && !Number.isFinite(Date.parse(l.expires_at))) l.expires_at = null;
        st.links[id] = l; nl++;
      }
      const inSubs = body.subs && typeof body.subs === 'object' ? body.subs : {};
      for (const [id0, raw] of Object.entries(inSubs)) {
        if (!raw || typeof raw !== 'object') continue;
        const id = UUID_RE.test(String(id0)) && !st.subs[id0] ? String(id0) : crypto.randomUUID();
        const s = { name: String(raw.name || 'Group').slice(0, 60), desc: String(raw.desc || '').slice(0, 200), uuid_key: /^[A-Za-z0-9_-]{10,64}$/.test(String(raw.uuid_key || '')) && !findGroup(raw.uuid_key) ? raw.uuid_key : crypto.randomBytes(16).toString('base64url'), created_at: nowIso(), link_ids: [], pw_salt: null, pw_hash: null };
        st.subs[id] = s; ns++;
        for (const x of Array.isArray(raw.link_ids) ? raw.link_ids : []) { const k = String(x).toLowerCase(); if (st.links[k] && !st.links[k].sub_id) moveToGroup(k, id); }
      }
      for (const [id, pl] of Object.entries(body.plans && typeof body.plans === 'object' ? body.plans : {})) if (/^[\w-]{1,64}$/.test(id) && id !== '__proto__' && !st.plans[id] && pl && typeof pl === 'object') st.plans[id] = normalizePlan(pl);
      touch(); save(); log('system', `Imported ${nl} configs and ${ns} groups`, 'ok');
      sendJson(res, 200, { ok: true, imported_links: nl, imported_subs: ns });
    }));
    app.get(`${A}/full-backup`, needSession, wrap(async (req, res) => {
      save(); clSave();
      const files = {};
      for (const n of NX_BACKUP_FILES) { try { files[n] = fs.readFileSync(path.join(dataDirRef, n), 'utf8'); } catch (_) {} }
      res.setHeader('Content-Disposition', 'attachment; filename="noxen-full-backup.json"');
      sendJson(res, 200, { kind: 'noxen-full-backup', v: 1, saved_at: nowIso(), files });
    }));
    app.post(`${A}/restore`, needSession, csrf, wrap(async (req, res) => {
      const body = await readJson(req, 32 * 1024 * 1024);
      let ok = false;
      try { ok = body.kind === 'noxen-full-backup' && typeof JSON.parse(body.files['noxen.json']).links === 'object'; } catch (_) {}
      if (!ok) throw bad('not a NOXEN full backup file');
      fs.writeFileSync(path.join(dataDirRef, 'restore-pending.json'), JSON.stringify(body), { mode: 0o600 });
      sendJson(res, 200, { ok: true });
      setTimeout(() => process.exit(1), 800); // applied at the next start, before anything reads the data
    }));
    nxVersionRoute(app);
    app.get(`${A}/export`, needSession, wrap(async (req, res) => {
      res.setHeader('Content-Disposition', 'attachment; filename="export.json"');
      const subs = {}; for (const [id, s] of Object.entries(st.subs)) subs[id] = { name: s.name, desc: s.desc, uuid_key: s.uuid_key, link_ids: s.link_ids };
      sendJson(res, 200, { links: st.links, subs, plans: st.plans });
    }));
  }

  /** The NOXEN panel (session required, otherwise bounce to the login page). */
  function sendAdmin(req, res) {
    if (!ctxRef || !ctxRef.hasSession(req)) { res.statusCode = 302; res.setHeader('Location', `/${ctxRef ? ctxRef.panelPath : ''}/login`); return res.end(); }
    return sendHtml(res, 200, NX_ASSETS.adminPage.replace('__BASE__', () => '/' + ctxRef.panelPath));
  }
  /** Galaxy-styled login / first-time-setup page (same form fields as before: setup_key, password, confirm). */
  function loginPage(o) {
    const site = (typeof BK_CONFIG === 'object' && BK_CONFIG.channelUrl) || '';
    const field = (name, fa, en, attrs) => `<label class="f"><span>${fa} <small>· ${en}</small></span><div class="pw"><input id="nx-${name}" name="${name}" type="password" ${attrs} dir="ltr" spellcheck="false"><button type="button" data-for="nx-${name}" aria-label="show / hide">👁</button></div></label>`;
    const msg = o.msg ? `<div class="alert" role="alert">${String(o.msg).split(' / ').map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : '';
    const js = 'document.querySelectorAll(".pw button").forEach(function(b){b.addEventListener("click",function(){var i=document.getElementById(b.getAttribute("data-for"));if(i)i.type=i.type==="password"?"text":"password";});});'
      + 'var f=document.getElementById("bk-form");if(f)f.addEventListener("submit",function(e){if(f._go||!f.checkValidity())return;e.preventDefault();f._go=1;document.body.classList.add("leaving");if(window.NxUI)NxUI.warp(950);setTimeout(function(){f.submit();},640);});'
      + 'var th=document.getElementById("nx-themes");if(th&&window.NxFX){Object.keys(NxFX.themes).forEach(function(k){var b=document.createElement("button");b.type="button";b.className="dot-theme"+(NxFX.theme()===k?" on":"");b.title=k;b.style.setProperty("--a",NxFX.themes[k][0]);b.style.setProperty("--b",NxFX.themes[k][1]);b.onclick=function(){NxFX.theme(k);th.querySelectorAll(".dot-theme").forEach(function(x){x.classList.toggle("on",x===b);});};th.appendChild(b);});}';
    return '<!doctype html>\n<!-- NOXEN · signal through everything · hello, curious human (or machine) -->\n<html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=5"><meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#03020a">'
      + `<title>${o.setup ? 'ساخت رمز' : 'ورود'} | NOXEN</title><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/_nx/logo.png"><link rel="stylesheet" href="/_nx/ui.css"></head><body>`
      + '<canvas id="galaxy"></canvas><main class="lg-wrap"><div class="lg-brand"><div class="logo" id="nx-logo"></div><h1 class="wordmark">NOXEN</h1><div class="tagline">signal · through · everything</div></div>'
      + `<form id="bk-form" class="card lg-card" method="post" action="/${esc(o.panelPath)}/login" autocomplete="on">`
      + `<h2>${o.setup ? 'ساخت رمز پنل' : 'ورود به پنل'}<small>${o.setup ? 'Create your panel password' : 'Sign in to your gateway'}</small></h2>`
      + `<p class="mut">${o.setup ? '<span class="bl">اولین ورود: یک رمز برای پنل بسازید (حداقل ۸ کاراکتر).</span><span class="bl en">First visit: choose a panel password (min 8 characters).</span>' : '<span class="bl">رمز پنل را وارد کنید.</span><span class="bl en">Enter your panel password.</span>'}</p>`
      + msg
      + (o.needKey ? field('setup_key', 'کلید راه‌اندازی', 'SETUP KEY', 'autocomplete="off" required placeholder="SETUP_KEY"') : '')
      + field('password', o.setup ? 'رمز جدید' : 'رمز', o.setup ? 'NEW PASSWORD' : 'PASSWORD', `minlength="${o.setup ? 8 : 1}" autocomplete="${o.setup ? 'new-password' : 'current-password'}" required autofocus`)
      + (o.setup ? field('confirm', 'تکرار رمز', 'CONFIRM PASSWORD', 'minlength="8" autocomplete="new-password" required') : '')
      + `<button type="submit" class="btn pri">${o.setup ? 'ساخت رمز و ورود · Create &amp; enter' : 'ورود · Sign in'}</button></form>`
      + `<div class="themes" id="nx-themes"></div><div class="lg-foot"><a href="${esc(site)}" target="_blank" rel="noopener">${esc(String(site).replace(/^https?:\/\//, ''))}</a><span>© NOXEN</span></div></main>`
      + '<script src="/_nx/galaxy.js"></script><script src="/_nx/fx.js"></script><script>var l=document.getElementById("nx-logo");if(l&&window.NxUI)l.innerHTML=NxUI.logo(84);' + js + '</script></body></html>';
  }

  return {
    sendAdmin, loginPage,
    init(dataDir, defaultUuid, config) {
      cfg = Object.assign(cfg, config || {});
      load(dataDir);
      clLoad(dataDir);
      if (defaultUuid && UUID_RE.test(defaultUuid)) {
        const id = String(defaultUuid).toLowerCase();
        if (!st.links[id] && !Object.values(st.links).some((l) => l.is_default)) {
          st.links[id] = newLink({ label: 'Default config', is_default: true });
          save();
        }
      }
      startTimers();
      process.once('exit', () => { try { if (dirty) save(); } catch (_) {} });
      if (typeof bkOnEdgeHost === 'function' && bkOnEdgeHost()) Logger.warn('vless-tcp / trojan-tcp / socks5 configs need a directly reachable TCP port. HTTP-only hosts (Replit, Railway) cannot carry them; use vless-ws or xhttp there.');
      Logger.info(`NOXEN manager: ${Object.keys(st.links).length} configs, ${Object.keys(st.subs).length} groups (${file})`);
    },
    install, handleUpgrade, serveGrpc, serveXhttpH2, save, sniffTcp, serveTcp,
    // exposed for tests
    _t: { cluster: { clNormalize, applyNode, nodeLoc, primaryLoc, nodePort, directTarget, cleanPe, cleanProtos, cleanPrimary, clSync, CL, clRt, seal, unseal, locationsFor, locationList, infoLine, infoParts, applyUsage, linkView, allowedHere }, allLinks, loadEndpoints, st, conns, sessions, perCfg, parseVless, parseTrojan, trojanHash, buildVless, statusOf, ipAllowed, use, normalizeLink, newLink, isPrivateIp, endpoint, ipOf, load, save, admission }
  };
})();


// ===== BK_TRAFFIC_APPLIED: per-config traffic meter (bytes counted in the Node proxy layer) =====
const BkTraffic = (() => {
  const KEYS = ['VLESS-WS', 'VMess-WS', 'Trojan-WS', 'VLESS-XHTTP', 'VLESS-HTTPUpgrade', 'VMess-HTTPUpgrade', 'Trojan-HTTPUpgrade', 'VLESS-gRPC', 'Shadowsocks-WS', 'VLESS-TCP', 'Trojan-TCP', 'SOCKS5-Auth', 'Other'];
  const GIB = 1024 * 1024 * 1024;
  const utcDay = (d = new Date()) => d.toISOString().slice(0, 10);
  const utcMonth = (d = new Date()) => d.toISOString().slice(0, 7);
  let file = null; let st = null; let dirty = false; let lastSave = 0; let writable = false;
  const live = { up: 0, down: 0 }; let samples = [];
  const active = {};
  const warned = {};
  const fresh = () => ({ v: 1, since: new Date().toISOString(), allTime: {}, day: { key: utcDay(), per: {} }, month: { key: utcMonth(), per: {}, baseBytes: 0 } });
  const norm = (label) => (KEYS.includes(label) ? label : 'Other');
  const bump = (bucket, k, up, down) => { const e = bucket[k] || (bucket[k] = { up: 0, down: 0 }); e.up += up; e.down += down; };
  const sum = (per) => { let up = 0; let down = 0; for (const k of Object.keys(per || {})) { up += per[k].up || 0; down += per[k].down || 0; } return { up, down, total: up + down }; };
  const limitBytes = () => { const g = parseFloat(process.env.TRAFFIC_LIMIT_GB || ''); return isFinite(g) && g > 0 ? g * GIB : 0; };
  function roll() {
    if (!st) return;
    const d = utcDay(); const m = utcMonth();
    if (st.day.key !== d) { st.day = { key: d, per: {} }; dirty = true; }
    if (st.month.key !== m) { st.month = { key: m, per: {}, baseBytes: 0 }; dirty = true; for (const k of Object.keys(warned)) delete warned[k]; }
  }
  function save() {
    if (!file || !st) return;
    try {
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(st), 'utf8');
      fs.renameSync(tmp, file);
      dirty = false; lastSave = Date.now(); writable = true;
    } catch (err) { writable = false; if (!warned.save) { warned.save = 1; Logger.warn('Could not save traffic.json: ' + err.message); } }
  }
  function checkLimit() {
    const lim = limitBytes(); if (!lim) return;
    const used = sum(st.month.per).total + (st.month.baseBytes || 0);
    const pct = used / lim * 100;
    if (pct >= 100 && !warned.p100) { warned.p100 = 1; warned.p80 = 1; Logger.warn(`Traffic: 100% of TRAFFIC_LIMIT_GB used this month (estimate). Check Replit -> Account -> Usage.`); }
    else if (pct >= 80 && !warned.p80) { warned.p80 = 1; Logger.warn(`Traffic: 80% of TRAFFIC_LIMIT_GB used this month (estimate).`); }
  }
  function tick() {
    const now = Date.now();
    samples.push({ t: now, up: live.up, down: live.down });
    if (samples.length > 6) samples.shift();
    roll();
    if (dirty && now - lastSave > 30000) { save(); checkLimit(); }
  }
  return {
    KEYS,
    init(dataDir) {
      file = path.join(dataDir, 'traffic.json');
      try { st = JSON.parse(fs.readFileSync(file, 'utf8')); if (!st || st.v !== 1) st = fresh(); } catch (_) { st = fresh(); }
      st.allTime = st.allTime || {}; st.day = st.day || { key: utcDay(), per: {} }; st.month = st.month || { key: utcMonth(), per: {}, baseBytes: 0 };
      roll(); save();
      const t = setInterval(tick, 1000); if (t.unref) t.unref();
      process.once('exit', () => { try { save(); } catch (_) {} });
      const lim = limitBytes();
      Logger.info(`Traffic meter: ${file}${lim ? ` (limit ${(lim / GIB).toFixed(2)} GiB/month)` : ''}`);
    },
    add(label, up, down) {
      if (!st || (!up && !down)) return;
      const k = norm(label);
      bump(st.allTime, k, up, down); bump(st.day.per, k, up, down); bump(st.month.per, k, up, down);
      live.up += up; live.down += down; dirty = true;
    },
    /** Count bytes of a proxied duplex pair: client->backend = upload, backend->client = download. */
    meter(label, client, backend) {
      const k = norm(label);
      active[k] = (active[k] || 0) + 1;
      let done = false;
      const end = () => { if (!done) { done = true; active[k] = Math.max(0, (active[k] || 1) - 1); } };
      client.on('data', (b) => this.add(k, b.length, 0));
      backend.on('data', (b) => this.add(k, 0, b.length));
      client.once('close', end); backend.once('close', end);
    },
    open(label) { const k = norm(label); active[k] = (active[k] || 0) + 1; let done = false; return () => { if (!done) { done = true; active[k] = Math.max(0, (active[k] || 1) - 1); } }; },
    save,
    reset() { st = fresh(); for (const k of Object.keys(warned)) delete warned[k]; save(); },
    setMonthUsedGB(gb) { roll(); st.month.baseBytes = Math.round(gb * GIB) - sum(st.month.per).total; dirty = true; save(); checkLimit(); },
    snapshot() {
      if (!st) return { ok: false, error: 'not started' };
      roll();
      let upBps = 0; let downBps = 0;
      if (samples.length >= 2) { const a = samples[0]; const b = samples[samples.length - 1]; const dt = (b.t - a.t) / 1000; if (dt > 0) { upBps = (b.up - a.up) / dt; downBps = (b.down - a.down) / dt; } }
      const month = sum(st.month.per); const base = st.month.baseBytes || 0;
      const lim = limitBytes(); const used = month.total + base;
      const n = new Date(); const next = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1));
      return {
        ok: true, keys: KEYS, now: n.toISOString(), since: st.since, persisted: writable, file: path.basename(file || ''),
        day: { key: st.day.key, per: st.day.per, ...sum(st.day.per) },
        month: { key: st.month.key, per: st.month.per, ...month, baseBytes: base, used, resetsAt: next.toISOString() },
        allTime: { per: st.allTime, ...sum(st.allTime) },
        live: { upBps, downBps }, active: { ...active },
        limit: lim ? { bytes: lim, used, remaining: Math.max(0, lim - used), pct: used / lim * 100, level: used >= lim ? 'over' : (used >= lim * 0.8 ? 'warn' : 'ok') } : null
      };
    }
  };
})();

class TcpRouter {
  constructor(config, targetPorts, expressServer, expressApp) {
    this.config = config;
    this.ports = targetPorts;
    this.httpServer = expressServer;
    this.expressApp = expressApp || (expressServer && expressServer.listeners('request')[0]);
    this.server = null;
    this.httpsServer = null;
    this.internalHttpsPort = null;
    this._realIps = new Map(); // local port of the loopback hop -> real client address (the TLS terminator only sees 127.0.0.1)
  }

  pipeToBackend(clientSocket, firstChunk, targetPort, label) {
    clientSocket.setTimeout(0);
    clientSocket.setKeepAlive(true, 10000);
    clientSocket.setNoDelay(true);

    const backend = net.connect(targetPort, '127.0.0.1', () => {
      if (label === 'Internal-HTTPS') {
        try { const lp = backend.localPort; this._realIps.set(lp, clientSocket.remoteAddress || ''); backend.once('close', () => this._realIps.delete(lp)); } catch (_) {}
      }
      backend.setTimeout(0);
      backend.setKeepAlive(true, 10000);
      backend.setNoDelay(true);
      backend.write(firstChunk);
      if (label !== 'Internal-HTTPS') { // decrypted WS / HTTPUpgrade / XHTTP traffic is metered inside the HTTPS server
        BkTraffic.add(label, firstChunk ? firstChunk.length : 0, 0);
        BkTraffic.meter(label, clientSocket, backend);
      }
      clientSocket.pipe(backend);
      backend.pipe(clientSocket);
      clientSocket.resume();
    });

    backend.on('error', (err) => {
      const now = Date.now();
      if (!this._lastWarns) this._lastWarns = {};
      if (!this._lastWarns[label] || now - this._lastWarns[label] > 15000) {
        Logger.warn(`TCP Router: ${label} backend on :${targetPort} unreachable (${err.message})`);
        this._lastWarns[label] = now;
      }
      try { clientSocket.destroy(); } catch {}
    });

    clientSocket.on('error', () => {
      try { backend.destroy(); } catch {}
    });
    clientSocket.on('close', () => { try { backend.destroy(); } catch {} });
    backend.on('close', () => {
      try { if (!clientSocket.destroyed) clientSocket.end(); } catch {}
      const t = setTimeout(() => { try { clientSocket.destroy(); } catch {} }, 10000);
      if (t.unref) t.unref();
    });
  }

  attachUpgradeHandlers(server) {
    server.on('upgrade', (req, socket, head) => {
      socket.setTimeout(0);
      socket.setKeepAlive(true, 10000);
      socket.setNoDelay(true);

      let url = req.url || '';
      try { url = decodeURIComponent(url.split('?')[0]); } catch (_) { url = url.split('?')[0]; }
      // BK_PROTOCOLS_APPLIED: exact path routing (longest path first, so ".../vmess-hu" never matches ".../vmess").
      if (BkNoxen.handleUpgrade(req, socket, head)) return; // BK_NOXEN_APPLIED
      const pp = this.config.panelPath;
      const routes = [
        [BK_PATHS.vlessWs, `/${pp}-ws`, this.ports.vlessWs, 'VLESS-WS'],
        [BK_PATHS.vmessWs, `/${pp}-vmess`, this.ports.vmessWs, 'VMess-WS'],
        [BK_PATHS.trojanWs, `/${pp}-trojan`, this.ports.trojanWs, 'Trojan-WS'],
        [BK_PATHS.vlessHu, `/${pp}-hu`, this.ports.vlessHu, 'VLESS-HTTPUpgrade'],
        [BK_PATHS.vmessHu, `/${pp}-vmess-hu`, this.ports.vmessHu, 'VMess-HTTPUpgrade'],
        [BK_PATHS.trojanHu, `/${pp}-trojan-hu`, this.ports.trojanHu, 'Trojan-HTTPUpgrade'],
        [BK_PATHS.xhttp, `/${pp}-xh`, this.config.xhttpPort, 'VLESS-XHTTP'],
        [BK_PATHS.ssWs, `/${pp}-ss`, this.config.ssWsPort, 'Shadowsocks-WS']
      ];
      const hit = (p) => url === p || url.startsWith(p + '/');

      let destPort = null;
      let label = 'Unknown Upgrade';
      for (const [branded, legacy, port, lbl] of routes) {
        if (hit(branded) || hit(legacy)) { if (port) { destPort = port; label = lbl; } break; }
      }

      this._upgradeCount = (this._upgradeCount || 0) + 1;
      if (this._upgradeCount <= 20 || !destPort) {
        Logger.info(`WS upgrade #${this._upgradeCount} ${label} path=${url.slice(0, 80)} host=${req.headers.host || '-'}${destPort ? ' -> :' + destPort : ' -> 404 (no route)'}`);
      }

      if (!destPort) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const backend = net.connect(destPort, '127.0.0.1', () => {
        backend.setTimeout(0);
        backend.setKeepAlive(true, 10000);
        backend.setNoDelay(true);

        let headersStr = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
          headersStr += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
        }
        headersStr += '\r\n';

        backend.write(headersStr);
        if (head && head.length > 0) {
          backend.write(head);
        }

        BkTraffic.add(label, head && head.length ? head.length : 0, 0);
        BkTraffic.meter(label, socket, backend);
        socket.pipe(backend);
        backend.pipe(socket);
      });

      let bkConnected = false;
      backend.once('connect', () => { bkConnected = true; });
      backend.on('error', (err) => {
        if (!bkConnected) {
          const now = Date.now();
          if (!this._lastUpErr || now - this._lastUpErr > 15000) {
            this._lastUpErr = now;
            Logger.error(`${label} backend :${destPort} unreachable (${err.message}) - is sing-box running? See sing-box.log`);
          }
          try { socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch {}
        }
        try { socket.destroy(); } catch {}
      });

      socket.on('error', () => {
        try { backend.destroy(); } catch {}
      });
      socket.on('close', () => { try { backend.destroy(); } catch {} });
      backend.on('close', () => { try { socket.destroy(); } catch {} });
    });
  }

  async setupInternalHttps() {
    // BK_PROTOCOLS_APPLIED: one internal TLS terminator for everything TLS on the shared port:
    //   ALPN http/1.1 -> Express panel / subscription + WS / HTTPUpgrade / XHTTP upgrades (as before)
    //   ALPN h2       -> per-stream router: gRPC service path -> sing-box VLESS-gRPC (h2c), anything else -> panel
    // (Xray clients with a uTLS fingerprint offer "h2,http/1.1" for gRPC exactly like a browser, so the choice
    //  has to be made per HTTP/2 stream, not from the ClientHello.)
    try {
      const certs = nxLoadRealCert(true) || ensureTlsCertificates(this.config.paths.certPath, this.config.paths.keyPath, this.config.domain || 'localhost');
      if (!certs || !certs.cert || !certs.key) return;
      if (NX_REAL.on) Logger.item('TLS certificate', 'real certificate from TLS_CERT_FILE (re-read automatically on renewal)');

      const handler = this.expressApp || (this.httpServer && this.httpServer.listeners('request')[0]);
      this.h1Server = http.createServer(handler);
      this.h1Server.keepAliveTimeout = 120000;
      this.h1Server.headersTimeout = 125000;
      this.h1Server.requestTimeout = 0;
      this.h1Server.timeout = 0;
      this.attachUpgradeHandlers(this.h1Server);

      const grpcBackend = true; // native gRPC (BkNoxen.serveGrpc) + the engine's gRPC: HTTP/2 is always offered on TLS
      this._setupH2Router();

      this.httpsServer = tls.createServer({
        handshakeTimeout: 30000,
        ...nxTlsOptions(certs),
        ALPNProtocols: grpcBackend ? ['h2', 'http/1.1'] : ['http/1.1']
      }, (sock) => {
        sock.on('error', () => {});
        try { const real = this._realIps.get(sock.remotePort); if (real) sock._bkRealIp = real; } catch (_) {}
        if (sock.alpnProtocol === 'h2' && this.h2Server) { this.h2Server.emit('connection', sock); return; }
        // Decrypted bytes: VLESS-TCP / Trojan-TCP / SOCKS5 identify themselves in the first packet, everything else is HTTP as before.
        let settled = false;
        const toHttp = (chunk) => { sock.pause(); if (chunk && chunk.length) sock.unshift(chunk); this.h1Server.emit('connection', sock); sock.resume(); };
        const onData = (chunk) => {
          if (settled) return; settled = true; clearTimeout(wait); sock.removeListener('data', onData);
          let hit = null; try { hit = BkNoxen.sniffTcp(chunk, { socksTaken: false }); } catch (_) {}
          if (hit) { sock.pause(); BkNoxen.serveTcp(sock, chunk, hit, true); } else toHttp(chunk);
        };
        const wait = setTimeout(() => { if (settled) return; settled = true; sock.removeListener('data', onData); toHttp(null); }, 15000);
        if (wait.unref) wait.unref();
        sock.on('data', onData);
      });
      this.httpsServer.on('tlsClientError', () => {});
      if (nxRealCertFiles().c) { // pick up renewed certificates without a restart
        const t = setInterval(() => { const r = nxLoadRealCert(false); if (r) { try { this.httpsServer.setSecureContext(nxTlsOptions(r)); Logger.info('TLS certificate reloaded.'); } catch (e) { Logger.warn('TLS certificate reload failed: ' + e.message); } } }, Math.max(2, Number(process.env.TLS_RELOAD_SEC) || 3600) * 1000);
        if (t.unref) t.unref();
      }

      await new Promise((resolve) => {
        this.httpsServer.listen(0, '127.0.0.1', () => {
          this.internalHttpsPort = this.httpsServer.address().port;
          Logger.item('Internal HTTPS Port', this.internalHttpsPort);
          resolve();
        });
        this.httpsServer.on('error', (err) => {
          Logger.warn(`Internal HTTPS server failed to start: ${err.message}`);
          resolve();
        });
      });
    } catch (err) {
      Logger.warn(`Internal HTTPS setup error: ${err.message}`);
    }
  }

  _setupH2Router() {
    const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'host', 'http2-settings', 'te']);
    const grpcPrefix = '/' + BK_PATHS.grpcService + '/';
    const big = { initialWindowSize: 4 * 1024 * 1024, maxFrameSize: 64 * 1024 };
    this.h2Server = http2.createServer({ settings: big, maxSessionMemory: 256 });
    this.h2Server.on('session', (session) => {
      session.on('error', () => {});
      try { session.setLocalWindowSize(16 * 1024 * 1024); } catch (_) {}
      session.on('close', () => { if (session._bkBackend) { try { session._bkBackend.close(); } catch (_) {} } });
    });
    const backendFor = (session) => {
      let be = session._bkBackend;
      if (be && !be.closed && !be.destroyed) return be;
      be = http2.connect(`http://127.0.0.1:${this.ports.vlessGrpc}`, { settings: big });
      be.on('error', () => {});
      be.on('connect', () => { try { be.setLocalWindowSize(16 * 1024 * 1024); } catch (_) {} });
      session._bkBackend = be;
      return be;
    };
    this.h2Server.on('stream', (stream, headers) => {
      stream.on('error', () => {});
      const p = String(headers[':path'] || '/');
      const fwd = {};
      for (const k of Object.keys(headers)) if (!k.startsWith(':') && !HOP.has(k)) fwd[k] = headers[k];

      { // native per-customer gRPC (VLESS / Trojan): /g-<uuid>/Tun, /tg-<uuid>/Tun (and TunMulti)
        const gm = /^\/(g|tg)-([0-9a-fA-F-]{36})\/(Tun|TunMulti)$/.exec(p);
        if (gm && BkNoxen.serveGrpc(stream, headers, gm[1] === 'tg' ? 'trojan' : 'vless', gm[2].toLowerCase())) return;
      }
      if (BkNoxen.serveXhttpH2(stream, headers)) return; // XHTTP: served right here, no extra hop
      if (this.ports.vlessGrpc && p.startsWith(grpcPrefix)) {
        let up;
        try {
          up = backendFor(stream.session).request({ ...fwd, ':method': headers[':method'] || 'POST', ':path': p, ':scheme': 'http', ':authority': headers[':authority'] || '127.0.0.1', te: 'trailers' }, { endStream: false });
        } catch (_) { try { stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR); } catch (__) {} return; }
        let trailers = null;
        up.on('error', () => { try { stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR); } catch (_) {} });
        up.on('response', (rh) => {
          const out = { ':status': rh[':status'] || 200 };
          for (const k of Object.keys(rh)) if (!k.startsWith(':') && !HOP.has(k)) out[k] = rh[k];
          try { stream.respond(out, { waitForTrailers: true }); } catch (_) { return; }
          BkTraffic.meter('VLESS-gRPC', stream, up);
          up.pipe(stream);
        });
        up.on('trailers', (t) => { trailers = t; });
        stream.on('wantTrailers', () => {
          const t = {};
          if (trailers) for (const k of Object.keys(trailers)) if (!k.startsWith(':')) t[k] = trailers[k];
          if (!Object.keys(t).length) t['grpc-status'] = '0';
          try { stream.sendTrailers(t); } catch (_) {}
        });
        stream.pipe(up);
        stream.on('close', () => { if (!up.closed) { try { up.close(); } catch (_) {} } });
        up.on('close', () => { if (!stream.closed && !stream.headersSent) { try { stream.close(); } catch (_) {} } });
        return;
      }

      // A browser (or other HTTP/2 client) that is not gRPC: relay the request to the panel over HTTP/1.1.
      fwd.host = headers[':authority'] || 'localhost';
      fwd['x-forwarded-proto'] = 'https';
      const rq = http.request({ host: '127.0.0.1', port: this.config.publicPort, method: headers[':method'] || 'GET', path: p, headers: fwd, agent: false });
      rq.on('response', (r) => {
        const out = { ':status': r.statusCode };
        for (const [k, v] of Object.entries(r.headers)) if (!HOP.has(k)) out[k] = v;
        try { stream.respond(out); } catch (_) { r.destroy(); return; }
        r.pipe(stream);
      });
      rq.on('error', () => { try { if (!stream.headersSent) stream.respond({ ':status': 502 }); stream.end(); } catch (_) {} });
      stream.pipe(rq);
    });
  }

  async start() {
    this.httpServer.keepAliveTimeout = 120000;
    this.httpServer.headersTimeout = 125000;
    this.attachUpgradeHandlers(this.httpServer);

    await this.setupInternalHttps();

    this.server = net.createServer((socket) => {
      if (NxMem.shedSocket(socket)) return; // memory guard
      socket.setTimeout(0);
      socket.setKeepAlive(true, 10000);
      socket.setNoDelay(true);

      // BK_PROTOCOLS_APPLIED: a TLS ClientHello (esp. with post-quantum key shares, ~1.8 KB) often arrives split
      // over several TCP segments; wait for the whole first record so SNI / ALPN routing sees every extension.
      let pending = null;
      let waitTimer = null;
      let idleTimer = setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 20000);
      socket.once('close', () => { clearTimeout(idleTimer); if (waitTimer) clearTimeout(waitTimer); });
      const onFirstData = (data) => {
        if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
        pending = pending ? Buffer.concat([pending, data]) : data;
        const needMore = (pending[0] === 0x16 && pending[1] === 0x03 && pending.length >= 5 && pending.length < Math.min(pending.readUInt16BE(3) + 5, 16389))
          || (pending.length < 16 && 'PRI * HTTP/2.0\r\n'.startsWith(pending.toString('latin1')));
        if (needMore) {
          if (!waitTimer) waitTimer = setTimeout(() => { socket.removeListener('data', onFirstData); socket.pause(); route(pending); }, 1500);
          return;
        }
        if (waitTimer) clearTimeout(waitTimer);
        socket.removeListener('data', onFirstData);
        socket.pause();
        route(pending);
      };
      socket.on('data', onFirstData);
      const route = (chunk) => {

        // 0. NOXEN raw TCP transports (VLESS-TCP / Trojan-TCP / SOCKS5 with per-config limits)
        {
          let hit = null;
          try { hit = BkNoxen.sniffTcp(chunk, { socksTaken: !!(this.config.enable.socks && this.ports.socks) }); } catch (_) {}
          if (hit) { BkNoxen.serveTcp(socket, chunk, hit, false); return; }
        }

        // 1. SOCKS5 check (byte 0x05)
        if (this.config.enable.socks && this.ports.socks && chunk.length >= 2 && chunk[0] === 0x05) {
          this.pipeToBackend(socket, chunk, this.ports.socks, 'SOCKS5');
          return;
        }

        // 2. TLS ClientHello check (0x16 0x03)
        if (chunk.length >= 3 && chunk[0] === 0x16 && chunk[1] === 0x03) {
          const { sni, alpn } = parseClientHello(chunk);
          let target = null;

          // Priority 1: Reality target SNI
          if (this.config.enable.reality && this.ports.reality && sni === this.config.reality.target) {
            target = { port: this.ports.reality, label: 'REALITY' };
          }
          // Priority 2: ShadowTLS SNI (if explicitly enabled)
          else if (this.config.enable.shadowTlsVless && this.ports.shadowTls && sni === this.config.shadowTls.sni) {
            target = { port: this.ports.shadowTls, label: 'ShadowTLS-VLESS' };
          }
          // Priority 3: gRPC over TLS. gRPC clients offer ONLY "h2"; browsers / WS / HTTPUpgrade clients offer
          // "http/1.1" (often together with h2), so they still reach the internal HTTPS server below.
          // (BK_PROTOCOLS_APPLIED: previously any ClientHello containing h2 - e.g. every browser - went to gRPC.)
          else if (alpn && alpn.includes('h2') && !alpn.includes('http/1.1') && this.config.enable.vlessGrpcTls && this.ports.vlessGrpcTls) {
            target = { port: this.ports.vlessGrpcTls, label: 'VLESS-gRPC' };
          }
          else if (alpn && alpn.includes('h2') && !alpn.includes('http/1.1') && this.config.enable.trojanGrpcTls && this.ports.trojanGrpcTls) {
            target = { port: this.ports.trojanGrpcTls, label: 'Trojan-gRPC-TLS' };
          }
          // Priority 4: Internal HTTPS server (handles VLESS-WS-TLS, VMess-WS-TLS, HTTPS Sub, NOXEN Panel)
          else if (this.internalHttpsPort) {
            target = { port: this.internalHttpsPort, label: 'Internal-HTTPS' };
          }
          // Priority 5: Fallback to vlessWsTls if singbox port is open
          else if (this.config.enable.vlessWsTls && this.ports.vlessWsTls) {
            target = { port: this.ports.vlessWsTls, label: 'VLESS-WS-TLS' };
          }
          // Priority 6: Reality decoy fallback
          else if (this.config.enable.reality && this.ports.reality) {
            target = { port: this.ports.reality, label: 'REALITY-Decoy' };
          }

          if (target) {
            this.pipeToBackend(socket, chunk, target.port, target.label);
            return;
          }
        }

        // 3. HTTP Proxy check (CONNECT or absolute URL)
        if (this.config.enable.httpProxy && this.ports.httpProxy) {
          const headerSnippet = chunk.toString('latin1', 0, Math.min(chunk.length, 256));
          if (/^CONNECT /i.test(headerSnippet) || /^(GET|POST|HEAD) https?:\/\//i.test(headerSnippet)) {
            this.pipeToBackend(socket, chunk, this.ports.httpProxy, 'HTTP-Proxy');
            return;
          }
        }

        // 4. gRPC check (HTTP/2 cleartext connection preface)
        if (this.config.enable.vlessGrpc && this.ports.vlessGrpc && chunk.length >= 16) {
          if (chunk.toString('latin1', 0, 16) === 'PRI * HTTP/2.0\r\n') {
            this.pipeToBackend(socket, chunk, this.ports.vlessGrpc, 'VLESS-gRPC');
            return;
          }
        }

        // 5. Shadowsocks check: raw encrypted stream doesn't look like standard HTTP verbs
        const firstWords = chunk.toString('latin1', 0, Math.min(chunk.length, 8));
        const isHttpVerb = /^(GET|POST|PUT|HEAD|OPTIONS|DELETE|PATCH|TRACE) /i.test(firstWords);

        if (!isHttpVerb && this.config.enable.shadowsocks && this.ports.shadowsocks) {
          this.pipeToBackend(socket, chunk, this.ports.shadowsocks, 'Shadowsocks');
          return;
        }

        // 6. Fallback: Hand off to internal HTTP server (Express panel & WS upgrades)
        socket.unshift(chunk);
        this.httpServer.emit('connection', socket);
        socket.resume();
      };

      socket.on('error', () => {});
    });

    return new Promise((resolve, reject) => {
      this.server.listen(this.config.publicPort, '0.0.0.0', () => {
        Logger.success(`Public TCP multiplexer listening on 0.0.0.0:${this.config.publicPort}`);
        resolve(this.server);
      });
      this.server.on('error', reject);
    });
  }

  stop() {
    if (this.server) {
      try { this.server.close(); } catch {}
    }
    if (this.httpsServer) {
      try { this.httpsServer.close(); } catch {}
    }
  }
}

// --- Module: lib/boot.js ---
/** Event-loop lag warnings, hourly memory line, optional RSS_LIMIT_MB self-restart (host restarts the process). */
function bkStartWatchdog(shutdown) {
  const limitMb = parseInt(process.env.RSS_LIMIT_MB || '0', 10) || 0;
  let last = Date.now(); let lagWarn = 0; let n = 0;
  const mb = (x) => Math.round(x / 1048576) + 'MB';
  const t = setInterval(() => {
    const now = Date.now(); const lag = now - last - 5000; last = now;
    if (lag > 1000 && now - lagWarn > 60000) { lagWarn = now; Logger.warn(`Event loop lag ${lag}ms: the process is CPU-saturated.`); }
    const m = process.memoryUsage();
    if (++n % 720 === 0) Logger.info(`Health: rss=${mb(m.rss)} heap=${mb(m.heapUsed)} uptime=${Math.round(process.uptime() / 3600)}h`);
    if (limitMb && m.rss > limitMb * 1048576) { Logger.error(`RSS ${mb(m.rss)} is over RSS_LIMIT_MB=${limitMb}: restarting.`); shutdown(); }
  }, 5000);
  if (t.unref) t.unref();
}

async function resolvePublicHost(config, savedHost) {
  if (config.forceHost) return config.forceHost;
  const explicitDomain = normalizeHost(process.env.DOMAIN || process.env.SB_DOMAIN || '');
  if (savedHost && !explicitDomain && !bkIsPlatformHost(savedHost)) { Logger.info(`Using public domain saved from an earlier panel visit: ${savedHost}`); return savedHost; }
  if (config.domain) return config.domain;
  if (savedHost && !savedHost.endsWith('.replit.dev')) { Logger.info(`Using public domain saved from an earlier panel visit: ${savedHost}`); return savedHost; }
  if (bkOnReplit()) {
    if (!process.env.REPLIT_DEPLOYMENT) {
      Logger.warn('Running in the Replit editor: the *.replit.dev URL is private and cannot be used for configs.');
      Logger.warn('Publish the app (Reserved VM or Autoscale) and open https://<name>.replit.app/noxen (or your Worker address).');
    } else {
      Logger.warn('No public domain found in REPLIT_DOMAINS: links use the domain you open the panel with (saved automatically).');
    }
  } else if (bkOnEdgeHost() && !bkOnRailway()) {
    Logger.warn(`No public domain found for ${bkPlatformName()}: links use the domain you open the panel with (saved automatically). You can also set DOMAIN.`);
  } else if (bkOnRailway()) {
    Logger.warn('No public domain yet: Railway -> Settings -> Networking -> Generate Domain (port 8080 / the port Railway suggests).');
    Logger.warn('No redeploy or variable needed: links use the domain you open the panel with (it is saved automatically).');
  }
  if (process.env.CFIP) return process.env.CFIP;
  if (process.env.DOMAIN || process.env.SB_DOMAIN) return process.env.DOMAIN || process.env.SB_DOMAIN;
  if (bkOnPterodactyl()) {
    // Wispbyte / Bot-Hosting / other panel hosts: clients connect straight to the allocated IP:PORT
    const ptIp = bkPublicIpv4(process.env.SERVER_IP);
    if (ptIp) { Logger.info(`${bkPlatformName()}: using the allocated address ${ptIp}:${process.env.SERVER_PORT || config.publicPort}`); return ptIp; }
    Logger.warn(`${bkPlatformName()}: no public SERVER_IP found, using the detected outside IP. If your host gave you a domain, set the DOMAIN variable. Open port ${config.publicPort} in the host's Network tab.`);
  }

  try {
    const res = await axios.get('https://api.ipify.org?format=text', { timeout: 3500 });
    if (res.data && typeof res.data === 'string' && res.data.trim()) {
      return res.data.trim();
    }
  } catch {}

  try {
    const res = await axios.get('https://ifconfig.me/ip', { timeout: 3500 });
    if (res.data && typeof res.data === 'string' && res.data.trim()) {
      return res.data.trim();
    }
  } catch {}

  try {
    const res = await axios.get('https://1.1.1.1/cdn-cgi/trace', { timeout: 3500 });
    if (res.data && typeof res.data === 'string') {
      const match = res.data.match(/ip=([^\r\n]+)/);
      if (match && match[1]) return match[1].trim();
    }
  } catch {}

  return '127.0.0.1';
}

const NX_BACKUP_FILES = ['noxen.json', 'cluster.json', 'auth.json', 'exits.json', 'exits-seeded.json', 'state.json', 'settings.json', 'traffic.json', 'governor.json', 'endpoints.json', 'engine.json', 'cert/cert.pem', 'cert/key.pem'];
function nxApplyRestore(dir) {
  const pending = path.join(dir, 'restore-pending.json');
  if (!fs.existsSync(pending)) return;
  try {
    const b = JSON.parse(fs.readFileSync(pending, 'utf8'));
    const keep = path.join(dir, `pre-restore-${Date.now()}`);
    for (const n of NX_BACKUP_FILES) {
      if (typeof b.files[n] !== 'string') continue; // only known names are ever written
      const target = path.join(dir, n);
      if (fs.existsSync(target)) { fs.mkdirSync(path.dirname(path.join(keep, n)), { recursive: true }); fs.copyFileSync(target, path.join(keep, n)); }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, b.files[n], { mode: 0o600 });
    }
    fs.unlinkSync(pending);
    Logger.warn(`Full backup from ${b.saved_at} restored. The previous files are in ${keep}`);
  } catch (e) { Logger.error('Restore failed: ' + e.message); try { fs.renameSync(pending, pending + '.failed'); } catch (_) {} }
}

function nxVersionRoute(app) {
  app.get('/version', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ build: NX_BUILD, started_at: new Date(Date.now() - process.uptime() * 1000).toISOString(), uptime_s: Math.round(process.uptime()) }); });
}
async function startGate(userConfig = {}) {
  // 1. Banner & notices
  Logger.banner();
  Logger.renewNotice();

  // 2. Build configuration
  const config = buildConfig(userConfig);
  Logger.section('Configuration');
  Logger.item('Public Port', config.publicPort);
  Logger.item('NOXEN Path', `/${config.panelPath}`);
  Logger.item('Data Directory', config.paths.dataDir);
  {
    const dInfo = resolveDataDir.info || { source: 'unknown' };
    const onRw = !!(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_SERVICE_ID || process.env.RAILWAY_PUBLIC_DOMAIN);
    const vol = process.env.RAILWAY_VOLUME_MOUNT_PATH;
    Logger.info(`Data directory: ${config.paths.dataDir} (${dInfo.source})`);
    if (bkOnReplit() && !process.env.BK_DATA_DIR) {
      Logger.warn('Replit: the published app filesystem resets on every Publish (and on Autoscale restarts).');
      Logger.warn('To keep the same configs/password, add Secrets UUID, NOXEN_PASSWORD and SUB_TOKEN (all optional).');
    } else if (onRw && !vol) {
      Logger.warn('No Railway Volume attached: panel password, UUID and configs are reset on every redeploy.');
      Logger.warn('Fix (no variables needed): right-click the service -> Attach Volume (any mount path, e.g. /data).');
    } else if (onRw && vol && path.resolve(config.paths.dataDir) !== path.resolve(vol) && !path.resolve(config.paths.dataDir).startsWith(path.resolve(vol) + path.sep)) {
      Logger.warn(`Data directory is outside the attached volume (${vol}); remove BK_DATA_DIR or point it inside the volume to keep data.`);
    }
  }

  Logger.info('Role: MAIN SERVER - add locations from the panel (Locations tab); each one runs this same file');
  nxApplyRestore(config.paths.dataDir);
  await BkDurable.restore(config.paths.dataDir); // NOXEN: refill an emptied disk from the encrypted backup
  BkTraffic.init(config.paths.dataDir);

  // 3. Persistent state
  const stateMgr = new StateManager(config.paths, config);
  const state = stateMgr.loadOrCreate();
  BkNoxen.init(config.paths.dataDir, state.uuid, { publicPort: config.publicPort }); // BK_NOXEN_APPLIED
  BkDurable.start(); BkGeo.init();
  Logger.item('UUID', bkMask(state.uuid) + (process.env.UUID || process.env.SB_UUID ? ' (from env)' : ' (saved/generated; set UUID to pin it)'));

  // 4. Resolve host / IP
  const resolvedHost = await resolvePublicHost(config, state.publicHost || '');
  stateMgr.setPublicIp(resolvedHost);
  Logger.item('Resolved Host', resolvedHost);

  // 5. Allocate dynamic internal ports
  const allocatedPorts = {};
  if (config.enable.vlessWs) allocatedPorts.vlessWs = await allocatePorts();
  if (config.enable.vlessWsTls) allocatedPorts.vlessWsTls = await allocatePorts();
  if (config.enable.vmessWs || config.enable.vmessWsTls) allocatedPorts.vmessWs = await allocatePorts();
  if (config.enable.trojanGrpcTls) allocatedPorts.trojanGrpcTls = await allocatePorts();
  if (config.enable.vlessHttpUpgrade) allocatedPorts.vlessHu = await allocatePorts();
  if (config.enable.vlessGrpc || config.enable.vlessGrpcTls) allocatedPorts.vlessGrpc = await allocatePorts();
  if (config.enable.vlessGrpcTls) allocatedPorts.vlessGrpcTls = await allocatePorts();
  if (config.enable.vmessHttpUpgrade) allocatedPorts.vmessHu = await allocatePorts();
  if (config.enable.trojanHttpUpgrade) allocatedPorts.trojanHu = await allocatePorts();
  if (config.enable.ssWs) allocatedPorts.ssWs = await allocatePorts();
  if (config.enable.trojanWs) allocatedPorts.trojanWs = await allocatePorts();
  if (config.enable.reality) allocatedPorts.reality = await allocatePorts();
  if (config.enable.shadowTlsVless) allocatedPorts.shadowTls = await allocatePorts();
  if (config.enable.shadowsocks) allocatedPorts.shadowsocks = await allocatePorts();
  if (config.enable.socks) allocatedPorts.socks = await allocatePorts();
  if (config.enable.httpProxy) allocatedPorts.httpProxy = await allocatePorts();
  if (config.enable.vlessXhttp) allocatedPorts.xray = await allocatePorts();

  // 6. Manage Binaries
  Logger.section('Engines & Binaries');
  const binManager = new BinaryManager(config);

  const hasSingBox = await binManager.ensureSingBox();
  let hasXray = false;
  if (config.enable.vlessXhttp || config.enable.ssWs) {
    hasXray = await binManager.ensureXray();
  }
  let hasCloudflared = false;
  if (config.enable.argo) {
    hasCloudflared = await binManager.ensureCloudflared();
  }

  // 7. Start Engine Instances
  let singboxInstance = null;
  if (process.env.NX_LEAN) {
    Logger.warn('Small server: light mode. WS, XHTTP, HTTPUpgrade and TCP links work; Reality, Hysteria2, TUIC, WireGuard and similar are off.');
    hasXray = false;
  } else if (hasSingBox) {
    singboxInstance = new SingBoxEngine(config, stateMgr, allocatedPorts);
    singboxInstance.start();
  } else {
    Logger.warn('sing-box binary could not be started. (Mock/offline mode active).');
  }

  let xrayInstance = null;
  config.xhttpPort = null;
  config.ssWsPort = null;
  if (hasXray && (allocatedPorts.xray || allocatedPorts.ssWs)) {
    xrayInstance = new XrayEngine(config, stateMgr, { xhttp: allocatedPorts.xray, ssWs: allocatedPorts.ssWs });
    if (xrayInstance.start()) {
      config.xhttpPort = allocatedPorts.xray || null;
      config.ssWsPort = allocatedPorts.ssWs || null;
    } else {
      Logger.warn('Xray-core did not start; VLESS-XHTTP / Shadowsocks-WS links hidden.');
    }
  } else if (config.enable.vlessXhttp || config.enable.ssWs) {
    Logger.warn('VLESS-XHTTP / Shadowsocks-WS enabled but Xray-core is not available; their links are hidden.');
  }

  let argoInstance = null;
  let argoDomain = null;
  if (hasCloudflared && config.enable.argo) {
    argoInstance = new ArgoTunnel(config, config.publicPort);
    argoDomain = await argoInstance.start();
  }

  // 8. Generate share links & subscriptions
  const linkGen = new LinkGenerator(config, stateMgr.state, resolvedHost);
  const compatNodes = linkGen.getAllNodes({ compat: 'v2ray', argoDomain, allowLocalHostLinks: config.allowLocalHostLinks });
  const allNodes = linkGen.getAllNodes({ compat: 'full', argoDomain, allowLocalHostLinks: true });
  const links = compatNodes.map(n => n.uri);
  const clashYaml = linkGen.buildClashMetaYaml(allNodes);
  const singboxJson = linkGen.buildSingBoxClientJson(allNodes);

  stateMgr.setLinks(links, clashYaml, singboxJson);

  // 9. NOXEN Panel & TCP multiplexer
  const engineStatusGetter = () => ({
    singbox: !!(singboxInstance && singboxInstance.process && !singboxInstance.process.killed),
    xray: !!(xrayInstance && xrayInstance.process && !xrayInstance.process.killed),
    argo: !!(argoInstance && argoInstance.process && !argoInstance.process.killed)
  });

  const { server: expressServer, app: expressApp } = createHttpPanel(config, stateMgr, engineStatusGetter, () => resolvedHost);
  const tcpRouter = new TcpRouter(config, allocatedPorts, expressServer, expressApp);
  await tcpRouter.start();

  // 10. Summary
  const panelUrl = (config.forceHttps || bkOnEdgeHost()) && !isIpLiteral(resolvedHost)
    ? `https://${resolvedHost}/${config.panelPath}`
    : `http://${resolvedHost}:${config.publicPort}/${config.panelPath}`;
  Logger.item('Link host / SNI', `${linkGen.host} / ${linkGen.tlsOpt.sni} (port ${linkGen.port}, fp=${linkGen.tlsOpt.fp || 'none'}, alpn=${linkGen.tlsOpt.alpn.join(',') || 'none'})`);
  Logger.section('NOXEN Active');
  Logger.item('Host', bkPlatformName());
  Logger.item('NOXEN Panel', panelUrl);
  if (Logger.quiet) console.log('NOXEN: ' + panelUrl);
  
  // Graceful shutdown
  const shutdown = () => {
    Logger.info('Stopping NOXEN...');
    if (singboxInstance) singboxInstance.stop();
    if (xrayInstance) xrayInstance.stop();
    if (argoInstance) argoInstance.stop();
    if (tcpRouter) tcpRouter.stop();
    try { BkTraffic.save(); } catch (_) {}
    try { BkNoxen.save(); } catch (_) {}
    BkDurable.flush(4000).catch(() => {}).then(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (e) => { Logger.error('uncaughtException: ' + ((e && e.stack) || e)); });
  process.on('unhandledRejection', (e) => { Logger.error('unhandledRejection: ' + ((e && e.stack) || e)); });
  bkStartWatchdog(shutdown);
  NxMem.start(); // memory guard (no-op if already started)

  return {
    config,
    state: stateMgr.state,
    nodes: compatNodes,
    allNodes,
    panelUrl,
    allocatedPorts,
    tcpRouter,
    singboxInstance,
    xrayInstance,
    argoInstance,
    shutdown
  };
}

// ======================= EXTRA LOCATION ROLE =======================
function runNode(opts) {
const http = require('http');
const net = require('net');
const dns = require('dns');
const dgram = require('dgram');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { monitorEventLoopDelay } = require('perf_hooks');
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '16';

const VERSION = '1.0.0';
const BK_CONFIG = { brand: 'NOXEN', nodePrefix: 'NOXEN - ', channelUrl: '' };
const T0 = Date.now();

// ---------------- configuration (from the setup page, no environment variables) ----------------
const J = opts.join || { u: '', i: '', t: '' };
const PRIMARY = String(J.u).replace(/\/+$/, ''); const NODE_ID = String(J.i); const TOKEN = String(J.t);
const PORT = opts.port;
const SYNC_MS = 3000;
const DATA_DIR = path.resolve(opts.dataDir);
const NODE_EDGE = !!(process.env.REPLIT_DEPLOYMENT || process.env.REPL_ID || process.env.RAILWAY_PUBLIC_DOMAIN || process.env.RAILWAY_ENVIRONMENT || process.env.RENDER || process.env.FLY_APP_NAME || process.env.KOYEB_APP_NAME || process.env.DYNO);
const cfg = { publicPort: PORT };
let NODE_PCS = ''; let NODE_REAL = false;
NxGov.init({ dir: (opts && opts.dataDir) || '', limitOf: (u) => { try { const l = st.links[u]; return l && l.speed_mbps > 0 ? l.speed_mbps * 1048576 / 8 : 0; } catch (_) { return 0; } } });

const Logger = {
  ts: () => new Date().toISOString().replace('T', ' ').slice(0, 19),
  info: (m) => console.log(`[${Logger.ts()}] ${m}`),
  warn: (m) => console.warn(`[${Logger.ts()}] WARN  ${m}`),
  error: (m) => console.error(`[${Logger.ts()}] ERROR ${m}`)
};
const VERBOSE = /^(1|true|yes|on)$/i.test(String(process.env.VERBOSE || ''));

// ---------------- constants shared with the primary ----------------
const PROTOCOLS = ['vless-ws', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one', 'vless-tcp', 'trojan-tcp', 'socks5', 'vless-grpc', 'vless-httpupgrade', 'trojan-ws', 'trojan-grpc', 'trojan-httpupgrade', 'vless-reality', 'reality-xhttp', 'reality-grpc', 'hysteria2', 'tuic', 'shadowsocks', 'vmess', 'wireguard', 'multi'];
const FINGERPRINTS = ['chrome', 'firefox', 'safari', 'ios', 'android', 'edge', '360', 'qq', 'random', 'randomized'];
const DEFAULT_FP = 'chrome';
const ALPN_DEFAULT = { 'vless-ws': 'http/1.1', 'xhttp-packet-up': 'h2,http/1.1', 'xhttp-stream-up': 'h2,http/1.1', 'xhttp-stream-one': 'h2,http/1.1', 'vless-tcp': 'http/1.1', 'trojan-tcp': 'http/1.1', 'socks5': 'http/1.1', 'multi': 'http/1.1' };
const TLS_PORTS = new Set([443, 2053, 2083, 2087, 2096, 8443]);
const XH_BASE = '/xhttp-siz10';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const RESP_HDR = Buffer.from([0, 0]);
const MAX_WS_FRAME = 32 * 1024 * 1024;
const ALLOW_PRIVATE = /^(1|true|yes|on)$/i.test(String((process.env.PANEL_ALLOW_PRIVATE || process.env.NOXEN_ALLOW_PRIVATE) || ''));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SID_RE = /^[A-Za-z0-9_.~-]{1,128}$/;
const MAX_CONNS = Math.max(50, parseInt((process.env.PANEL_MAX_CONNS || process.env.NOXEN_MAX_CONNS) || '', 10) || 3000);
const MAX_CONNS_PER_CONFIG = Math.max(1, parseInt((process.env.PANEL_MAX_CONNS_PER_CONFIG || process.env.NOXEN_MAX_CONNS_PER_CONFIG) || '', 10) || 300);
const TRUST_PROXY_ENV = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
const PSHORT = { 'vless-ws': 'WS', 'xhttp-packet-up': 'XHTTP', 'xhttp-stream-up': 'XHTTP-S', 'xhttp-stream-one': 'XHTTP-1', 'vless-tcp': 'TCP', 'trojan-tcp': 'Trojan', 'socks5': 'SOCKS5', 'vless-grpc': 'gRPC', 'vless-httpupgrade': 'HTTPUpgrade', 'trojan-ws': 'Trojan-WS', 'trojan-grpc': 'Trojan-gRPC', 'trojan-httpupgrade': 'Trojan-HU', 'vless-reality': 'Reality', 'hysteria2': 'Hy2', 'tuic': 'TUIC', 'shadowsocks': 'SS', 'vmess': 'VMess', 'wireguard': 'WG', 'reality-xhttp': 'Reality-XHTTP', 'reality-grpc': 'Reality-gRPC' };
const MULTI_ALL = ['vless-ws', 'xhttp-packet-up', 'vless-tcp', 'trojan-tcp']; const MULTI_WEB = ['vless-ws', 'xhttp-packet-up'];
const EDGE_CAPS = ['vless-ws', 'xhttp-packet-up', 'xhttp-stream-up', 'xhttp-stream-one'];
const DIRECT_CAPS = EDGE_CAPS.concat(['vless-tcp', 'trojan-tcp', 'socks5']);
const hostOk = (s) => typeof s === 'string' && s.length > 0 && s.length <= 253 && /^[A-Za-z0-9.:_\-\[\]]+$/.test(s);
let SELF_EDGE = false; // set from the main panel: this location is a website host / CDN
const edgeHost = () => NODE_EDGE || SELF_EDGE;
const envTls = () => (process.env.LINK_TLS !== undefined ? /^(1|true)$/i.test(String(process.env.LINK_TLS)) : null);

// ---------------- state ----------------
let started = false; // sweeper timer flag
const st = { links: {} }; // replica: same shape as the primary's noxen.json "links"
const conns = new Map();
const sessions = new Map();
const activity = [];
const errorsLog = [];
const counters = { bytes: 0, requests: 0, errors: 0, started: Date.now() };
const perCfg = new Map();
const warned = {};
const nowMs = () => Date.now() + (AG.skew || 0);
const nowIso = () => new Date(nowMs()).toISOString();
function log(kind, message, level = 'info') {
  activity.push({ kind, level, message, time: nowIso() }); if (activity.length > 200) activity.shift();
  if (level === 'warn' || level === 'err' || VERBOSE) Logger[level === 'err' ? 'error' : level === 'warn' ? 'warn' : 'info'](message);
}
const recent = new Map();
function logOnce(key, kind, message, level) {
  const t = Date.now(); if ((recent.get(key) || 0) > t - 30000) return;
  recent.set(key, t); if (recent.size > 500) recent.clear(); log(kind, message, level);
}
function noteError(msg) { counters.errors++; errorsLog.push({ error: String(msg).slice(0, 200), time: nowIso() }); if (errorsLog.length > 50) errorsLog.shift(); }

const AG = {
  boot: crypto.randomBytes(8).toString('hex'), seq: 0, inflight: null, pending: {}, pendingBytes: 0, gen: 0, needFull: true, sh: '',
  subs: {}, nodes: [], primary: null, brand: {}, lastOk: 0, lastTry: 0, fails: 0, timer: null, busy: false, disabled: false, skew: 0, dirtyPending: false, dirtyReplica: false
};
// the primary's country flag is shown in its config names
const BkGeo = { tag: () => (AG.primary && AG.primary.geo) || '' };

// ---------------- this location's rules ----------------
const locOk = (l) => { const a = l && l.locs; return !a || !a.length || a.includes(NODE_ID); };
const whyDenied = (l) => (!l ? 'unknown UUID' : AG.disabled ? 'location disabled' : statusOf(l) !== 'active' ? statusOf(l) : (locOk(l) ? 'unknown' : 'not available at this location'));

  // ---------- link rules ----------
  const expCache = new Map();
  const expMs = (s) => { let v = expCache.get(s); if (v === undefined) { v = Date.parse(s); if (expCache.size > 5000) expCache.clear(); expCache.set(s, v); } return v; };
  const isExpired = (l) => { if (!l.expires_at) return false; const t = expMs(l.expires_at); return Number.isFinite(t) && nowMs() > t; };
  const statusOf = (l) => (!l ? 'notfound' : !l.active ? 'disabled' : isExpired(l) ? 'expired' : (l.limit_bytes > 0 && l.used_bytes >= l.limit_bytes) ? 'depleted' : 'active');
  const allowed = (l) => statusOf(l) === 'active';
  function uniqueIps(uuid) { const s = new Set(); for (const c of conns.values()) if (c.uuid === uuid && c.ip) s.add(c.ip); return s; }
  function ipAllowed(l, uuid, ip) {
    if (!l) return false;
    const lim = l.ip_limit | 0;
    if (lim <= 0) return true;
    const ips = uniqueIps(uuid);
    return ips.has(ip) || ips.size < lim;
  }


const allowedHere = (l) => !AG.disabled && allowed(l) && locOk(l);
function subBody(lines) { return Buffer.from(lines.join('\n')).toString('base64'); }

  const labelOf = (uuid) => (st.links[uuid] ? st.links[uuid].label : '?');
  const trustFlag = () => (/^(1|true|yes|on)$/.test(TRUST_PROXY_ENV) ? true : (/^(0|false|no|off)$/.test(TRUST_PROXY_ENV) ? false : null));
  const cleanIp = (v) => String(v || '').replace(/^::ffff:/i, '').slice(0, 64) || 'unknown';
  /** Forwarded-IP headers are only believed when the request really comes from a proxy (edge host, TRUST_PROXY=true, or a local/private peer).
   *  Otherwise a customer could send a random X-Forwarded-For per connection and bypass the simultaneous-IP limit. */
  function ipOf(req) {
    const h = req.headers || {};
    const sock = req.socket || {};
    const peer = cleanIp(sock._bkRealIp || sock.remoteAddress);
    const flag = trustFlag();
    const trusted = flag === null ? (edgeHost() || isPrivateIp(peer)) : flag;
    if (trusted) {
      if (h['cf-connecting-ip']) return cleanIp(String(h['cf-connecting-ip']).trim());
      if (h['x-forwarded-for']) return cleanIp(String(h['x-forwarded-for']).split(',')[0].trim());
      if (h['x-real-ip']) return cleanIp(String(h['x-real-ip']).trim());
    } else if (h['cf-connecting-ip'] || h['x-forwarded-for']) {
      logOnce(`trust|${peer}`, 'system', `Ignored forwarded-IP headers from untrusted peer ${peer}. If this server sits behind Cloudflare or a CDN, set TRUST_PROXY=true (an extra location: mark it as 'Website host / CDN' in the main panel).`, 'warn');
    }
    return peer;
  }


  // ---------- outbound dialing (blocks private / loopback targets by default) ----------
  function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
      const [a, b] = ip.split('.').map(Number);
      return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    if (net.isIPv6(ip)) {
      const x = ip.toLowerCase();
      if (x === '::1' || x === '::' || x.startsWith('fe80') || x.startsWith('fc') || x.startsWith('fd')) return true;
      const m = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
      return m ? isPrivateIp(m[1]) : false;
    }
    return true;
  }
  const dnsCache = new Map();
  const dnsPending = new Map();
  function safeLookup(hostname, opts, cb) {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    opts = opts || {};
    const key = hostname + '|' + (opts.family || 0) + '|' + (opts.all ? 1 : 0);
    const hit = dnsCache.get(key);
    if (hit && Date.now() - hit.t < 60000) {
      process.nextTick(() => { if (hit.err) cb(hit.err); else cb(null, hit.address, hit.family); });
      return;
    }
    const waiters = dnsPending.get(key);
    if (waiters) { waiters.push(cb); return; }
    dnsPending.set(key, [cb]);
    dns.lookup(hostname, opts, (err, address, family) => {
      let res;
      if (err) res = { err, t: Date.now() - 55000 }; // failures are remembered for ~5 s
      else {
        const list = Array.isArray(address) ? address : [{ address, family }];
        if (!ALLOW_PRIVATE && list.some((a) => isPrivateIp(a.address))) res = { err: new Error('blocked private address'), t: Date.now() };
        else res = { address, family, t: Date.now() };
      }
      if (dnsCache.size > 2000) dnsCache.clear();
      dnsCache.set(key, res);
      const ws = dnsPending.get(key) || [];
      dnsPending.delete(key);
      for (const w of ws) { if (res.err) w(res.err); else w(null, res.address, res.family); }
    });
  }
  function dial(host, port) {
    if (!(port >= 1 && port <= 65535)) throw new Error('bad port');
    if (!host || host.length > 253) throw new Error('bad host');
    if (net.isIP(host) && !ALLOW_PRIVATE && isPrivateIp(host)) throw new Error('blocked private address');
    const s = net.connect({ host, port, lookup: safeLookup });
    s.setNoDelay(true); s.setKeepAlive(true, 15000); s.setTimeout(12000);
    s.once('connect', () => s.setTimeout(0));
    s.once('timeout', () => s.destroy(new Error('connect timeout')));
    return s;
  }


  // ---------- VLESS ----------
  function parseVless(buf) {
    if (buf.length < 18) return null;
    if (buf[0] !== 0) throw new Error('bad vless version');
    const h = buf.toString('hex', 1, 17);
    const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
    let pos = 17;
    pos += 1 + buf[pos];
    if (buf.length < pos + 4) return null;
    const cmd = buf[pos++];
    const port = buf.readUInt16BE(pos); pos += 2;
    const at = buf[pos++];
    let addr;
    if (at === 1) {
      if (buf.length < pos + 4) return null;
      addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4;
    } else if (at === 2) {
      if (buf.length < pos + 1) return null;
      const dl = buf[pos++];
      if (!dl || buf.length < pos + dl) return dl ? null : (() => { throw new Error('empty host'); })();
      addr = buf.toString('utf8', pos, pos + dl); pos += dl;
    } else if (at === 3) {
      if (buf.length < pos + 16) return null;
      const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16));
      addr = g.join(':'); pos += 16;
    } else throw new Error('bad address type ' + at);
    return { uuid, cmd, port, addr, rest: buf.subarray(pos) };
  }

  /** One tunnel session (WS connection or XHTTP session). Transport callbacks: down(buf)->bool, pause(), resume(), close(), touch(). */
  /** Central admission check for EVERY transport (WS, XHTTP, TCP): status, global/per-config caps, simultaneous-IP limit. '' = admitted. */
  function admission(o) {
    const l = st.links[o.uuid];
    if (!allowedHere(l)) return whyDenied(l);
    if (conns.size >= MAX_CONNS) return 'server connection cap reached';
    if (!NxGov.admit()) return 'server overloaded, retry in a moment';
    if ((perCfg.get(o.uuid) || 0) >= MAX_CONNS_PER_CONFIG) return 'too many connections for this config';
    if (!ipAllowed(l, o.uuid, o.ip)) return 'IP limit';
    return '';
  }
  function createRelay(o) {
    const why = admission(o);
    if (why) {
      logOnce(`adm|${o.ip}|${o.uuid}|${why}`, 'connection', `${o.ip} rejected: ${why}`, 'warn');
      setImmediate(() => { try { o.close(); } catch (_) {} }); // deferred: callers may still be initialising the variable that close() uses
      return { id: '', feed() {}, end() {}, uplinkEnd() {}, downDrain() {}, openPreset() {}, isOpen: () => false, active: () => false };
    }
    let closed = false; let target = null; let udp = null; let udpDest = null; let udpBuf = null; let udpTimer = null;
    let hdr = null; let first = !o.noRespHdr; let pending = null; let endTimer = null; let bpD = false; let bpU = false; let thrD = false; let thrU = false;
    const id = crypto.randomBytes(6).toString('base64url');
    conns.set(id, { uuid: o.uuid, ip: o.ip, transport: o.transport, connectedAt: nowIso(), bytes: 0, kill: () => end() });
    perCfg.set(o.uuid, (perCfg.get(o.uuid) || 0) + 1);
    counters.requests++;
    log('connection', `${o.ip} connected → «${labelOf(o.uuid)}» (${o.transport})`);

    function end() {
      if (closed) return;
      closed = true;
      conns.delete(id);
      { const k = (perCfg.get(o.uuid) || 1) - 1; if (k > 0) perCfg.set(o.uuid, k); else perCfg.delete(o.uuid); }
      if (udpTimer) clearTimeout(udpTimer);
      if (endTimer) clearTimeout(endTimer);
      if (target) { try { target.destroy(); } catch (_) {} }
      if (udp) { try { udp.close(); } catch (_) {} }
      try { o.close(); } catch (_) {}
    }
    function fail(msg) { noteError(msg); log('error', `«${labelOf(o.uuid)}» ${o.ip}: ${msg}`, 'warn'); end(); }
    function count(n, up) {
      if (!use(o.uuid, n, o.label, up)) { end(); return false; }
      const c = conns.get(id); if (c) c.bytes += n;
      if (o.touch) o.touch();
      return true;
    }
    function sendDown(buf) {
      if (closed || !buf.length || !count(buf.length, false)) return;
      const out = first ? Buffer.concat([RESP_HDR, buf]) : buf; first = false;
      if (o.down(out) === false && target) { bpD = true; target.pause(); }
      if (target && !thrD) { const w = NxGov.wait(o.uuid, buf.length); if (w > 3) { thrD = true; target.pause(); const tt = setTimeout(() => { thrD = false; if (!closed && !bpD && target && !target.destroyed) target.resume(); }, w); if (tt.unref) tt.unref(); } }
    }
    function openTcp(h) {
      try { target = dial(h.addr, h.port); } catch (e) { return fail(e.message); }
      if (o.onConnect) target.once('connect', () => { try { o.onConnect(); } catch (_) {} });
      if (h.rest.length) target.write(h.rest);
      target.on('data', sendDown);
      target.on('drain', () => { bpU = false; if (o.resume && !thrU) o.resume(); });
      target.on('error', (e) => { if (!closed) noteError(`${h.addr}:${h.port} ${e.message}`); end(); });
      target.on('close', () => end());
    }
    function udpTick() { if (udpTimer) clearTimeout(udpTimer); udpTimer = setTimeout(() => end(), 60000); if (udpTimer.unref) udpTimer.unref(); }
    function udpIn(chunk) {
      udpBuf = udpBuf && udpBuf.length ? Buffer.concat([udpBuf, chunk]) : chunk;
      while (udpBuf.length >= 2) {
        const n = udpBuf.readUInt16BE(0);
        if (udpBuf.length < 2 + n) break;
        const pkt = udpBuf.subarray(2, 2 + n); udpBuf = udpBuf.subarray(2 + n);
        if (n) { try { udp.send(pkt, udpDest.port, udpDest.ip); } catch (_) {} }
      }
      udpTick();
    }
    function openUdp(h) {
      pending = [];
      safeLookup(h.addr, {}, (err, address, family) => {
        if (closed) return;
        if (err) return fail(err.message);
        udp = dgram.createSocket(family === 6 ? 'udp6' : 'udp4');
        udpDest = { ip: address, port: h.port };
        udp.on('message', (msg) => { if (!msg.length) return; const f = Buffer.allocUnsafe(2 + msg.length); f.writeUInt16BE(msg.length, 0); msg.copy(f, 2); sendDown(f); });
        udp.on('error', () => end());
        const q = pending; pending = null;
        if (h.rest.length) udpIn(h.rest);
        for (const c of q) udpIn(c);
        udpTick();
      });
    }
    function feed(chunk) {
      if (closed || !chunk.length) return;
      if (!count(chunk.length, true)) return;
      if (target) { if (target.write(chunk) === false && o.pause) { bpU = true; o.pause(); } if (!thrU && o.pause) { const w = NxGov.wait(o.uuid, chunk.length); if (w > 3) { thrU = true; o.pause(); const tt = setTimeout(() => { thrU = false; if (!closed && !bpU && o.resume) o.resume(); }, w); if (tt.unref) tt.unref(); } } return; }
      if (pending) { pending.push(chunk); return; }
      if (udpDest) { udpIn(chunk); return; }
      hdr = hdr ? Buffer.concat([hdr, chunk]) : chunk;
      let h;
      try { h = (o.proto === 'trojan' ? parseTrojan(hdr) : parseVless(hdr)); } catch (e) { return fail(e.message); }
      if (!h) { if (hdr.length > 8192) fail('tunnel header too long'); return; }
      hdr = null;
      if (h.uuid !== o.uuid) return fail('uuid mismatch');
      if (h.cmd === 1) openTcp(h); else if (h.cmd === 2) openUdp(h); else fail('unsupported vless command ' + h.cmd);
    }
    function uplinkEnd() {
      if (closed) return;
      if (target && !target.destroyed) { try { target.end(); } catch (_) {} } else if (!udp && !pending) { end(); return; }
      if (!endTimer) { endTimer = setTimeout(() => end(), 30000); if (endTimer.unref) endTimer.unref(); }
    }
    function openPreset(h) { if (!closed && !target) openTcp(h); } // SOCKS5: the destination was already negotiated
    return { id, feed, end, uplinkEnd, openPreset, downDrain: () => { bpD = false; if (target && !target.destroyed && !thrD) target.resume(); }, isOpen: () => !closed, active: () => !!(target || udp || pending) };
  }


  // ---------- WebSocket transport (minimal RFC 6455 server) ----------
  // Unmask a client frame. Big frames: copy into a fresh 4-byte-aligned buffer and XOR 32 bits at a time in place (several times faster than
  // per-word Buffer reads/writes); tiny frames: plain byte loop (cheaper than a dedicated allocation).
  const MASK_BUF = new Uint8Array(4); const MASK_W = new Uint32Array(MASK_BUF.buffer);
  function wsUnmask(src, s, len, maskOff) {
    if (len < 256) {
      const out = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) out[i] = src[s + i] ^ src[maskOff + (i & 3)];
      return out;
    }
    const out = Buffer.allocUnsafeSlow(len);
    src.copy(out, 0, s, s + len);
    MASK_BUF[0] = src[maskOff]; MASK_BUF[1] = src[maskOff + 1]; MASK_BUF[2] = src[maskOff + 2]; MASK_BUF[3] = src[maskOff + 3];
    const m = MASK_W[0]; const words = len >>> 2; const w = new Uint32Array(out.buffer, out.byteOffset, words);
    for (let i = 0; i < words; i++) w[i] ^= m;
    for (let i = words << 2; i < len; i++) out[i] ^= MASK_BUF[i & 3];
    return out;
  }
  function rejectSocket(socket, code, text) {
    try { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch (_) {}
    setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 1500).unref();
  }
  function wsFrame(op, payload) {
    const n = payload.length; let h;
    if (n < 126) h = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x80 | op; h[1] = 126; h.writeUInt16BE(n, 2); }
    else { h = Buffer.alloc(10); h[0] = 0x80 | op; h[1] = 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(n, 6); }
    return [h, payload];
  }
  function wsSend(socket, op, payload) {
    if (socket.destroyed || !socket.writable) return true;
    const [h, p] = wsFrame(op, payload);
    socket.cork(); socket.write(h); const ok = p.length ? socket.write(p) : true; socket.uncork();
    return ok;
  }
  function serveWs(req, socket, head, uuid, ip) {
    socket.setTimeout(0); socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    const key = req.headers['sec-websocket-key'];
    if (!key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') return rejectSocket(socket, 400, 'Bad Request');
    let resp = 'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(key + WS_GUID).digest('base64') + '\r\n';
    const sub = String(req.headers['sec-websocket-protocol'] || '').split(',')[0].trim();
    if (sub && /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(sub)) resp += 'Sec-WebSocket-Protocol: ' + sub + '\r\n';
    socket.write(resp + '\r\n');

    let closedWs = false;
    const relay = createRelay({
      uuid, ip, transport: 'vless-ws', label: 'VLESS-WS',
      down: (b) => wsSend(socket, 2, b),
      pause: () => socket.pause(), resume: () => socket.resume(),
      close: () => {
        if (closedWs) return; closedWs = true;
        try { wsSend(socket, 8, Buffer.from([0x03, 0xe8])); socket.end(); } catch (_) {}
        setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 2000).unref();
      }
    });
    socket.on('drain', () => relay.downDrain());
    socket.on('error', () => relay.end());
    socket.on('end', () => relay.end()); // http sockets are half-open: a bare client FIN must tear the tunnel down
    socket.on('close', () => relay.end());

    let buf = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    let frag = null; let fragSize = 0;
    let parts = []; let partsLen = 0; let need = 0; // collect chunks until the pending frame is complete (no repeated concat)
    function parse() {
      need = 0;
      while (buf.length >= 2 && relay.isOpen()) {
        const b0 = buf[0]; const b1 = buf[1];
        const fin = (b0 & 0x80) !== 0; const op = b0 & 0x0f; const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f; let off = 2;
        if (len === 126) { if (buf.length < 4) { need = 4; return; } len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) { need = 10; return; } if (buf.readUInt32BE(2) !== 0) return relay.end(); len = buf.readUInt32BE(6); off = 10; }
        if (!masked || len > MAX_WS_FRAME) return relay.end();
        if (buf.length < off + 4 + len) { need = off + 4 + len; return; }
        const s = off + 4;
        const payload = wsUnmask(buf, s, len, off);
        buf = buf.subarray(s + len);
        if (op === 8) { return relay.end(); }
        if (op === 9) { wsSend(socket, 10, payload); continue; }
        if (op === 10) continue;
        if (op === 0 || op === 1 || op === 2) {
          if (op !== 0) { frag = []; fragSize = 0; }
          if (!frag) return relay.end();
          frag.push(payload); fragSize += len;
          if (fragSize > MAX_WS_FRAME) return relay.end();
          if (fin) { const msg = frag.length === 1 ? frag[0] : Buffer.concat(frag); frag = null; relay.feed(msg); }
          continue;
        }
        return relay.end();
      }
      if (buf.length < 2) need = 2;
    }
    socket.on('data', (d) => {
      if (buf.length + partsLen + d.length < need) { parts.push(d); partsLen += d.length; return; }
      if (parts.length) { parts.push(d); buf = Buffer.concat([buf].concat(parts)); parts = []; partsLen = 0; }
      else buf = buf.length ? Buffer.concat([buf, d]) : d;
      parse();
    });
    if (buf.length) parse();
  }

  /** Returns true when the upgrade request belongs to a NOXEN config (path /ws/<uuid>). */
  function handleUpgrade(req, socket, head) {
    let p = String(req.url || '').split('?')[0];
    try { p = decodeURIComponent(p); } catch (_) {}
    const m = /^\/ws\/([0-9a-fA-F-]{36})\/?$/.exec(p);
    if (!m) return false;
    const uuid = m[1].toLowerCase();
    const l = st.links[uuid];
    const ip = ipOf(req);
    if (!allowedHere(l)) { logOnce(`ws|${ip}|${uuid}`, 'connection', `${ip} WebSocket rejected: ${whyDenied(l)}${l ? ' («' + l.label + '»)' : ''}`, 'warn'); rejectSocket(socket, 403, 'Forbidden'); return true; }
    if (!ipAllowed(l, uuid, ip)) { logOnce(`wsip|${ip}|${uuid}`, 'connection', `${ip} → «${l.label}» rejected (IP limit)`, 'warn'); rejectSocket(socket, 403, 'Forbidden'); return true; }
    serveWs(req, socket, head, uuid, ip);
    return true;
  }


  // ---------- raw TCP transports: VLESS-TCP / Trojan-TCP / SOCKS5 (user+password) ----------
  // Detected on the shared public port by the first bytes (and inside the TLS terminator after decryption), so they need no extra port.
  // Every byte goes through the same relay as WS/XHTTP: same data limit, expiry, IP limit and connection caps.
  const failBook = new Map(); // ip -> { n, reset, until }
  const ipBanned = (ip) => { const f = failBook.get(ip); return !!(f && f.until > nowMs()); };
  function noteAuthFail(ip) {
    const t = nowMs(); let f = failBook.get(ip);
    if (!f || f.reset < t) f = { n: 0, reset: t + 60000, until: 0 };
    f.n++; if (f.n >= 20) f.until = t + 5 * 60000; // 20 bad logins per minute -> 5 min cool-down
    failBook.set(ip, f); if (failBook.size > 5000) failBook.clear();
  }
  const uuidAt = (buf, off) => { const h = buf.toString('hex', off, off + 16); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };

  // Trojan password = the config UUID; the wire format carries sha224(password) as 56 hex characters.
  const trojanHashOf = new Map(); let trojanIdx = new Map(); let trojanIdxAt = 0;
  function trojanHash(uuid) {
    let h = trojanHashOf.get(uuid);
    if (!h) { h = crypto.createHash('sha224').update(uuid).digest('hex'); if (trojanHashOf.size > 20000) trojanHashOf.clear(); trojanHashOf.set(uuid, h); }
    return h;
  }
  function trojanLookup(hex) {
    let u = trojanIdx.get(hex);
    if (u) return st.links[u] ? u : null;
    const t = nowMs();
    if (t - trojanIdxAt < 2000) return null; // rebuilding is rate-limited so random hashes cannot burn CPU
    trojanIdxAt = t; trojanIdx = new Map();
    for (const id of Object.keys(st.links)) trojanIdx.set(trojanHash(id), id);
    u = trojanIdx.get(hex);
    return u && st.links[u] ? u : null;
  }
  /** Trojan request: sha224hex(56) CRLF cmd atyp addr port CRLF payload. Only CONNECT (cmd 1) is relayed. */
  function parseTrojan(buf) {
    if (buf.length < 62) return null;
    const hex = buf.toString('latin1', 0, 56);
    if (buf[56] !== 0x0d || buf[57] !== 0x0a || !/^[0-9a-f]{56}$/.test(hex)) throw new Error('bad trojan header');
    const uuid = trojanLookup(hex);
    if (!uuid) throw new Error('unknown trojan password');
    let pos = 58; const cmd = buf[pos++]; const at = buf[pos++]; let addr;
    if (at === 1) { if (buf.length < pos + 4 + 2 + 2) return null; addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4; }
    else if (at === 3) { if (buf.length < pos + 1) return null; const dl = buf[pos++]; if (!dl) throw new Error('empty host'); if (buf.length < pos + dl + 2 + 2) return null; addr = buf.toString('utf8', pos, pos + dl); pos += dl; }
    else if (at === 4) { if (buf.length < pos + 16 + 2 + 2) return null; const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16)); addr = g.join(':'); pos += 16; }
    else throw new Error('bad trojan address type ' + at);
    const port = buf.readUInt16BE(pos); pos += 2;
    if (buf[pos] !== 0x0d || buf[pos + 1] !== 0x0a) throw new Error('bad trojan header end');
    pos += 2;
    return { uuid, cmd, port, addr, rest: buf.subarray(pos) };
  }

  let socksCfgAt = 0; let socksCfgOn = false;
  const socksConfigured = () => { // true when at least one config uses the socks5 protocol (re-checked every 3 s)
    const t = nowMs(); if (t - socksCfgAt > 3000) { socksCfgAt = t; socksCfgOn = Object.values(st.links).some((l) => l.protocol === 'socks5' || (Array.isArray(l.protocols) && l.protocols.includes('socks5'))); } return socksCfgOn;
  };
  /** Looks at the first bytes of a connection. Returns { kind: 'vless'|'trojan'|'socks5', uuid? } or null (not ours). Unknown credentials return null on purpose. */
  function sniffTcp(chunk, o) {
    o = o || {};
    if (!chunk || chunk.length < 3) return null;
    if (chunk[0] === 0x00 && chunk.length >= 18) { const uuid = uuidAt(chunk, 1); return st.links[uuid] ? { kind: 'vless', uuid } : null; }
    if (chunk.length >= 58 && chunk[56] === 0x0d && chunk[57] === 0x0a) {
      const hex = chunk.toString('latin1', 0, 56);
      if (/^[0-9a-f]{56}$/.test(hex)) { const uuid = trojanLookup(hex); if (uuid) return { kind: 'trojan', uuid }; }
      return null;
    }
    if (chunk[0] === 0x05 && !o.socksTaken && socksConfigured() && chunk[1] >= 1 && chunk[1] <= 16 && chunk.length === 2 + chunk[1] && chunk.includes(0x02, 2)) return { kind: 'socks5' };
    return null;
  }
  function endSock(socket) {
    try { socket.end(); } catch (_) {}
    const t = setTimeout(() => { try { socket.destroy(); } catch (_) {} }, 2000); if (t.unref) t.unref();
  }
  /** Take over a raw TCP (or already-decrypted TLS) socket whose first bytes were identified by sniffTcp. */
  function serveTcp(socket, first, hit, tlsWrapped) {
    const ip = cleanIp(socket._bkRealIp || socket.remoteAddress);
    socket.setTimeout(0); socket.setNoDelay(true); socket.setKeepAlive(true, 15000);
    socket.allowHalfOpen = true; // a client FIN must not cut the download that is still coming
    socket.on('error', () => {});
    if (ipBanned(ip)) { try { socket.destroy(); } catch (_) {} return; }
    if (hit.kind === 'socks5') return serveSocks(socket, first, ip, tlsWrapped);
    const vless = hit.kind === 'vless';
    const relay = createRelay({
      uuid: hit.uuid, ip, transport: hit.kind + '-tcp' + (tlsWrapped ? '-tls' : ''), label: vless ? 'VLESS-TCP' : 'Trojan-TCP', proto: hit.kind, noRespHdr: !vless,
      down: (b) => (socket.destroyed || !socket.writable ? true : socket.write(b)),
      pause: () => socket.pause(), resume: () => socket.resume(),
      close: () => endSock(socket)
    });
    socket.on('drain', () => relay.downDrain());
    socket.on('data', (d) => relay.feed(d));
    socket.on('end', () => relay.uplinkEnd());
    socket.on('close', () => relay.end());
    const hdrTimer = setTimeout(() => { if (relay.isOpen() && !relay.active()) relay.end(); }, 10000); // header never completed
    if (hdrTimer.unref) hdrTimer.unref();
    socket.once('close', () => clearTimeout(hdrTimer));
    relay.feed(first);
    socket.resume();
  }
  /** SOCKS5 with RFC 1929 user/password: username = config UUID, password = config UUID. CONNECT only. */
  function serveSocks(socket, first, ip, tlsWrapped) {
    let state = 0; let buf = first; let uuid = ''; let relay = null; let connected = false;
    const kill = () => { try { socket.destroy(); } catch (_) {} };
    const timer = setTimeout(() => { if (!relay) kill(); }, 30000); if (timer.unref) timer.unref();
    socket.once('close', () => clearTimeout(timer));
    const reply = (rep) => { try { if (!socket.destroyed && socket.writable) socket.write(Buffer.from([5, rep, 0, 1, 0, 0, 0, 0, 0, 0])); } catch (_) {} };
    function start(addr, port, rest) {
      relay = createRelay({
        uuid, ip, transport: 'socks5-tcp' + (tlsWrapped ? '-tls' : ''), label: 'SOCKS5-Auth', proto: 'socks5', noRespHdr: true,
        down: (b) => (socket.destroyed || !socket.writable ? true : socket.write(b)),
        pause: () => socket.pause(), resume: () => socket.resume(),
        onConnect: () => { connected = true; reply(0); },
        close: () => { if (!connected) reply(1); endSock(socket); }
      });
      socket.on('drain', () => relay.downDrain());
      socket.on('end', () => relay.uplinkEnd());
      socket.on('close', () => relay.end());
      relay.openPreset({ addr, port, cmd: 1, rest: Buffer.alloc(0) });
      if (rest.length) relay.feed(rest); // counted + limited like all other payload
    }
    function step() {
      for (;;) {
        if (state === 0) { // greeting: only "username/password" (0x02) is offered
          if (buf.length < 2) return;
          if (buf[0] !== 5) return kill();
          const n = buf[1]; if (buf.length < 2 + n) return;
          const ok = buf.subarray(2, 2 + n).includes(2); buf = buf.subarray(2 + n);
          if (!ok) { try { socket.write(Buffer.from([5, 0xff])); } catch (_) {} return endSock(socket); }
          socket.write(Buffer.from([5, 2])); state = 1; continue;
        }
        if (state === 1) { // RFC 1929
          if (buf.length < 2) return;
          if (buf[0] !== 1) return kill();
          const ul = buf[1]; if (buf.length < 3 + ul) return;
          const pl = buf[2 + ul]; if (buf.length < 3 + ul + pl) return;
          const user = buf.toString('utf8', 2, 2 + ul).toLowerCase(); const pass = buf.toString('utf8', 3 + ul, 3 + ul + pl).toLowerCase();
          buf = buf.subarray(3 + ul + pl);
          const l = UUID_RE.test(user) ? st.links[user] : null;
          if (!l || pass !== user || !allowedHere(l) || !ipAllowed(l, user, ip)) {
            if (!l || pass !== user) noteAuthFail(ip);
            logOnce(`sk|${ip}|${user.slice(0, 36)}`, 'connection', `${ip} SOCKS5 login rejected: ${l && pass === user ? whyDenied(l) : 'bad credentials'}`, 'warn');
            try { socket.write(Buffer.from([1, 1])); } catch (_) {} return endSock(socket);
          }
          uuid = user; socket.write(Buffer.from([1, 0])); state = 2; continue;
        }
        if (state === 2) { // request
          if (buf.length < 5) return;
          if (buf[0] !== 5) return kill();
          const cmd = buf[1]; const at = buf[3]; let pos = 4; let addr;
          if (at === 1) { if (buf.length < pos + 6) return; addr = `${buf[pos]}.${buf[pos + 1]}.${buf[pos + 2]}.${buf[pos + 3]}`; pos += 4; }
          else if (at === 3) { const dl = buf[pos]; if (!dl) { reply(1); return endSock(socket); } if (buf.length < pos + 1 + dl + 2) return; addr = buf.toString('utf8', pos + 1, pos + 1 + dl); pos += 1 + dl; }
          else if (at === 4) { if (buf.length < pos + 18) return; const g = []; for (let i = 0; i < 16; i += 2) g.push(buf.readUInt16BE(pos + i).toString(16)); addr = g.join(':'); pos += 16; }
          else { reply(8); return endSock(socket); }
          const port = buf.readUInt16BE(pos); pos += 2;
          const rest = buf.subarray(pos); buf = Buffer.alloc(0);
          if (cmd !== 1) { reply(7); return endSock(socket); } // BIND / UDP ASSOCIATE are not offered
          state = 3; return start(addr, port, rest);
        }
        return;
      }
    }
    socket.on('data', (d) => {
      if (relay) return relay.feed(d);
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      if (buf.length > 2048) return kill();
      step();
    });
    step();
    socket.resume();
  }


  // ---------- XHTTP transport (packet-up / stream-up / stream-one) ----------
  const XH_HEADERS = { 'Content-Type': 'application/grpc', 'Cache-Control': 'no-cache, no-store', 'X-Accel-Buffering': 'no' };
  function xhFinish(res, code) { if (res.headersSent) { try { res.end(); } catch (_) {} return; } if (code === 404) { const b = Buffer.from(NX_NGINX_404); res.writeHead(404, { 'Content-Type': 'text/html', 'Content-Length': b.length, 'Server': 'nginx' }); res.end(b); return; } res.writeHead(code, { 'Content-Length': 0 }); res.end(); }
  function xhClose(s) {
    s.closed = true; sessions.delete(s.key);
    if (s.down) { const d = s.down; s.down = null; try { d.end(); } catch (_) {} }
    if (s.srcRes && s.srcRes !== s.down) { try { xhFinish(s.srcRes, 200); } catch (_) {} }
    if (s.src) { try { s.src.destroy(); } catch (_) {} }
  }
  function xhDown(s, b) {
    if (s.down && !s.down.destroyed) return s.down.write(b);
    s.downBuf.push(b); s.downBytes += b.length;
    return s.downBytes < 2 * 1024 * 1024;
  }
  function xhSession(uuid, sid, mode, ip) {
    const key = uuid + '/' + sid;
    let s = sessions.get(key);
    if (s) { s.last = nowMs(); return s; }
    const l = st.links[uuid];
    if (!allowedHere(l)) return { err: 403 };
    if (!ipAllowed(l, uuid, ip)) { logOnce(`xhip|${ip}|${uuid}`, 'connection', `${ip} → «${l.label}» rejected (IP limit)`, 'warn'); return { err: 403 }; }
    if (sessions.size >= 5000) return { err: 503 };
    s = { key, uuid, mode, ip, last: nowMs(), down: null, downBuf: [], downBytes: 0, src: null, srcRes: null, seqBuf: new Map(), nextSeq: 0, closed: false, relay: null };
    s.relay = createRelay({
      uuid, ip, transport: 'xhttp-' + mode, label: 'VLESS-XHTTP',
      down: (b) => xhDown(s, b),
      pause: () => { if (s.src) s.src.pause(); }, resume: () => { if (s.src) s.src.resume(); },
      close: () => xhClose(s), touch: () => { s.last = nowMs(); }
    });
    sessions.set(key, s);
    return s;
  }
  function xhAttachDown(s, res) {
    if (s.down && s.down !== res) { try { s.down.end(); } catch (_) {} }
    s.down = res;
    res.writeHead(200, XH_HEADERS);
    if (res.flushHeaders) res.flushHeaders();
    for (const b of s.downBuf) res.write(b);
    s.downBuf = []; s.downBytes = 0;
    res.on('drain', () => s.relay.downDrain());
    res.once('close', () => { if (s.down === res) { s.down = null; s.relay.end(); } });
    s.relay.downDrain();
  }
  function xhttpMiddleware(req, res, next) {
    const url = req.url || '';
    if (!url.startsWith(XH_BASE + '/')) return next();
    let p = url.split('?')[0];
    try { p = decodeURIComponent(p); } catch (_) {}
    const segs = p.slice(XH_BASE.length + 1).split('/');
    while (segs.length && segs[segs.length - 1] === '') segs.pop();
    const mode = segs[0]; const uuid = String(segs[1] || '').toLowerCase();
    const ip = ipOf(req);
    if (!['packet-up', 'stream-up', 'stream-one'].includes(mode) || !UUID_RE.test(uuid)) { logOnce(`xhp|${ip}`, 'connection', `${ip} XHTTP request with a bad path (mode/UUID)`, 'warn'); return xhFinish(res, 404); }
    if (!allowedHere(st.links[uuid])) { logOnce(`xh|${ip}|${uuid}`, 'connection', `${ip} XHTTP rejected: ${whyDenied(st.links[uuid])}${st.links[uuid] ? ' («' + st.links[uuid].label + '»)' : ''}`, 'warn'); return xhFinish(res, 403); }
    try { req.socket.setTimeout(0); req.socket.setNoDelay(true); req.socket.setKeepAlive(true, 15000); } catch (_) {}

    if (req.method === 'GET') {
      if (mode === 'stream-one' || segs.length < 3 || !SID_RE.test(segs[2])) return xhFinish(res, 404);
      const s = xhSession(uuid, segs[2], mode, ip);
      if (s.err) return xhFinish(res, s.err);
      if (s.closed) return xhFinish(res, 404);
      return xhAttachDown(s, res);
    }
    if (req.method !== 'POST') return xhFinish(res, 405);

    if (mode === 'stream-one') {
      const s = xhSession(uuid, crypto.randomBytes(9).toString('base64url'), mode, ip);
      if (s.err) return xhFinish(res, s.err);
      s.src = req;
      xhAttachDown(s, res);
      req.on('data', (c) => s.relay.feed(c));
      req.on('end', () => s.relay.uplinkEnd());
      req.on('error', () => s.relay.end());
      req.on('close', () => { if (!req.complete) s.relay.end(); });
      return undefined;
    }
    if (segs.length < 3 || !SID_RE.test(segs[2])) return xhFinish(res, 404);
    const s = xhSession(uuid, segs[2], mode, ip);
    if (s.err) return xhFinish(res, s.err);
    if (s.closed) return xhFinish(res, 404);

    if (mode === 'stream-up') {
      s.src = req; s.srcRes = res;
      req.on('data', (c) => s.relay.feed(c));
      req.on('end', () => { s.src = null; s.srcRes = null; s.relay.uplinkEnd(); xhFinish(res, 200); });
      req.on('error', () => s.relay.end());
      req.on('close', () => { if (!req.complete) s.relay.end(); });
      return undefined;
    }
    // packet-up: POST /<sid>/<seq>
    const seq = parseInt(segs[3], 10);
    if (!(seq >= 0)) return xhFinish(res, 400);
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 16 * 1024 * 1024) { s.relay.end(); req.destroy(); return; } chunks.push(c); });
    req.on('error', () => {});
    req.on('end', () => {
      if (s.closed) return xhFinish(res, 404);
      const body = Buffer.concat(chunks);
      if (body.length) {
        if (seq === s.nextSeq) {
          s.relay.feed(body); s.nextSeq++;
          while (s.seqBuf.has(s.nextSeq)) { const b = s.seqBuf.get(s.nextSeq); s.seqBuf.delete(s.nextSeq); s.relay.feed(b); s.nextSeq++; }
        } else if (seq > s.nextSeq) {
          if (s.seqBuf.size >= 256) { s.relay.end(); return xhFinish(res, 502); }
          s.seqBuf.set(seq, body);
        }
      }
      xhFinish(res, s.closed ? 403 : 200);
    });
    return undefined;
  }


  // ---------- timers ----------
  function startTimers() {
    if (started) return; started = true;
    const t = setInterval(() => {
      try {
        const t0 = nowMs();
        const byUuid = new Map();
        for (const c of Array.from(conns.values())) {
          const l = st.links[c.uuid];
          if (!allowedHere(l)) { c.kill(); continue; } // disabled / expired / data used up: cut live tunnels within 1 s
          if (l.ip_limit > 0) { let a = byUuid.get(c.uuid); if (!a) byUuid.set(c.uuid, a = []); a.push(c); }
        }
        for (const [uuid, list] of byUuid) { // too many simultaneous IPs: keep the oldest ones, cut the newest
          const lim = st.links[uuid].ip_limit; const firstSeen = new Map();
          for (const c of list) { const ts = Date.parse(c.connectedAt) || 0; if (!firstSeen.has(c.ip) || ts < firstSeen.get(c.ip)) firstSeen.set(c.ip, ts); }
          if (firstSeen.size <= lim) continue;
          const keep = new Set(Array.from(firstSeen.entries()).sort((a, b) => a[1] - b[1]).slice(0, lim).map((x) => x[0]));
          for (const c of list) if (!keep.has(c.ip)) c.kill();
        }
        for (const s of Array.from(sessions.values())) {
          const idle = t0 - s.last;
          if (idle > (s.relay.active() ? 15 * 60000 : 30000)) s.relay.end();
        }
      } catch (e) { noteError('sweeper: ' + e.message); }
    }, 1000);
    if (t.unref) t.unref();
  }

  // memory guard: what may be dropped when RAM runs low (everything here is rebuilt on demand)
  NxMem.onTrim((level) => {
    dnsCache.clear(); recent.clear(); expCache.clear();
    const keepAct = level >= 2 ? 20 : 100; if (activity.length > keepAct) activity.splice(0, activity.length - keepAct);
    if (errorsLog.length > 10) errorsLog.splice(0, errorsLog.length - 10);
    if (level >= 2) {
      const t0 = nowMs();
      for (const s of Array.from(sessions.values())) { try { if (t0 - s.last > (level >= 3 ? 2000 : s.relay.active() ? 120000 : 5000)) s.relay.end(); } catch (_) {} }
    }
    if (level >= 3) { // critical: free memory now by dropping the oldest 20% of live tunnels (clients reconnect on their own)
      const all = Array.from(conns.values()).sort((a, b) => (Date.parse(a.connectedAt) || 0) - (Date.parse(b.connectedAt) || 0));
      for (const c of all.slice(0, Math.max(1, Math.ceil(all.length * 0.2)))) { try { c.kill(); } catch (_) {} }
    }
  });


  function endpoint(l, px) {
    if (px && px.relay) return { port: 443, tls: true }; // via the Vercel relay: always HTTPS on 443
    const proxied = px === true || !!(px && px.https);
    const reqPort = (px && px.port) || 0;
    const dflt = parseInt(process.env.LINK_PORT || '', 10) || ((edgeHost() || proxied) ? 443 : (reqPort || cfg.publicPort));
    const port = l.port >= 1 && l.port <= 65535 ? l.port : dflt;
    let tls;
    if (l.tls === 'on') tls = true; else if (l.tls === 'off') tls = false;
    else { const e = envTls(); tls = (e !== null && port === dflt) ? e : TLS_PORTS.has(port); }
    return { port, tls };
  }

  const ALPN_TOKENS = ['h2', 'http/1.1', 'h3'];
  /** Canonical ALPN string (any ordered, duplicate-free mix of h2 / http/1.1 / h3), or '' when empty or invalid (typos like "htttp/1.1"). */
  function cleanAlpn(a) {
    const toks = String(a || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!toks.length || toks.some((t) => !ALPN_TOKENS.includes(t)) || new Set(toks).size !== toks.length) return '';
    return toks.join(',');
  }

  /** trojan:// and socks:// share links (password / credentials = the config UUID). */
  function buildTcpOther(l, uuid, host, proto, port, tls, fp, alpn, insecure, ep, sni) {
    ep = ep || {}; sni = sni || host;
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    const name = encodeURIComponent(prefix + (ep.name ? ep.name + ' - ' : geo) + l.label + (ep.proto ? ' [' + PSHORT[ep.proto] + ']' : ''));
    if (proto === 'trojan-tcp') {
      const q = [`security=${tls ? 'tls' : 'none'}`, 'type=tcp', 'headerType=none'];
      if (tls) { q.push('sni=' + encodeURIComponent(sni), 'fp=' + encodeURIComponent(fp), 'alpn=' + encodeURIComponent(alpn)); if (insecure) q.push('allowInsecure=1'); }
      return `trojan://${uuid}@${host}:${port}?${q.join('&')}#${name}`;
    }
    return `socks://${Buffer.from(uuid + ':' + uuid).toString('base64')}@${host}:${port}#${name}`;
  }
  function buildVless(l, uuid, host, px, ep) {
    ep = ep || {};
    let addr = ep.addr || host; const sni = ep.host || host; // addr = where to connect (IP / clean IP / other server), sni = TLS name + WS host header
    const proxied = px === true || !!(px && px.https);
    let proto = PROTOCOLS.includes(l.protocol) ? l.protocol : 'vless-ws';
    if (proto === 'multi') proto = 'vless-ws'; // single-link views (panel, QR) show the WS link; the subscription carries all of them
    if (ep.proto && PROTOCOLS.includes(ep.proto)) proto = ep.proto;
    if (px && px.relay) proto = 'xhttp-packet-up'; // the same UUID works on every transport of this server
    const fp = FINGERPRINTS.includes(l.fingerprint) ? l.fingerprint : DEFAULT_FP;
    const alpn = cleanAlpn(l.alpn) || ALPN_DEFAULT[proto];
    let { port, tls } = endpoint(l, px);
    if (ep.port >= 1 && ep.port <= 65535) port = ep.port;
    if (ep.tls === 'on' || ep.tls === 'off') tls = ep.tls === 'on';
    // per-protocol endpoint override (ep.pe[proto] = { addr, port, tls }): one location can carry e.g. WS on domain:443 and raw TCP on its own IP:port
    const po = ep.pe && ep.pe[proto];
    if (po) {
      if (po.addr && hostOk(po.addr)) addr = (po.addr.indexOf(':') >= 0 && po.addr[0] !== '[') ? '[' + po.addr + ']' : po.addr;
      if (po.port >= 1 && po.port <= 65535) port = po.port;
      if (po.tls === 'on' || po.tls === 'off') tls = po.tls === 'on';
    }
    const params = { encryption: 'none', security: tls ? 'tls' : 'none' };
    let insecure = ep.insecure !== undefined ? !!ep.insecure : (!ep.secure && !edgeHost() && !proxied && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || '')));
    // a bare IP can never present a valid certificate: a protocol sent straight to an IP must not be strict about it
    if (po && po.insecure !== undefined) insecure = !!po.insecure;
    else if (po && po.addr && isIpLiteral(po.addr) && !/^(0|false|no|off)$/i.test(String(process.env.LINK_ALLOW_INSECURE || ''))) insecure = true;
    if (proto === 'trojan-tcp' || proto === 'socks5') return buildTcpOther(l, uuid, addr, proto, port, tls, fp, alpn, insecure, ep, sni);
    if (proto === 'vless-tcp') {
      Object.assign(params, { type: 'tcp', headerType: 'none' });
    } else if (proto === 'vless-ws') {
      Object.assign(params, { type: 'ws', host: sni, path: `/ws/${uuid}` });
    } else {
      const mode = proto.replace('xhttp-', '');
      Object.assign(params, { type: 'xhttp', mode, host: sni, path: `${XH_BASE}/${mode}/${uuid}` });
    }
    if (tls) { Object.assign(params, { sni, fp, alpn }); if (insecure) params.allowInsecure = '1'; }
    const q = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
    const prefix = (typeof BK_CONFIG === 'object' && BK_CONFIG.nodePrefix) ? BK_CONFIG.nodePrefix : '';
    let geo = ''; try { geo = BkGeo.tag(); } catch (_) {}
    return `vless://${uuid}@${addr}:${port}?${q}#${encodeURIComponent(prefix + (ep.name ? ep.name + ' - ' : geo) + l.label + (ep.proto ? ' [' + PSHORT[ep.proto] + ']' : ''))}`;
  }

  function userinfoHeader(links) {
    let used = 0; let total = 0; let unlimited = false; let exp = 0;
    for (const l of links) {
      used += l.used_bytes; if (l.limit_bytes > 0) total += l.limit_bytes; else unlimited = true;
      if (l.expires_at) { const t = Math.floor(Date.parse(l.expires_at) / 1000); if (t && (!exp || t < exp)) exp = t; }
    }
    return `upload=0; download=${used}; total=${unlimited ? 0 : total}` + (exp ? `; expire=${exp}` : '');
  }


  // ---- encrypted sync envelope (AES-256-GCM, key derived from the node token): confidential and tamper-proof even over plain HTTP ----
  const sealKey = (token) => crypto.createHash('sha256').update('noxen-sync-v1|' + token).digest();
  function seal(token, nodeId, dir, obj) {
    let raw = Buffer.from(JSON.stringify(obj), 'utf8'); let z = 0;
    if (raw.length > 1024) { raw = zlib.gzipSync(raw); z = 1; }
    const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', sealKey(token), iv);
    c.setAAD(Buffer.from(nodeId + '|' + dir));
    const ct = Buffer.concat([c.update(raw), c.final()]);
    return JSON.stringify({ n: nodeId, z, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), d: ct.toString('base64') });
  }
  function unseal(token, nodeId, dir, text) {
    const e = JSON.parse(text);
    const d = crypto.createDecipheriv('aes-256-gcm', sealKey(token), Buffer.from(String(e.iv), 'base64'));
    d.setAAD(Buffer.from(nodeId + '|' + dir)); d.setAuthTag(Buffer.from(String(e.tag), 'base64'));
    let raw = Buffer.concat([d.update(Buffer.from(String(e.d), 'base64')), d.final()]);
    if (e.z) raw = zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 });
    return JSON.parse(raw.toString('utf8'));
  }


  const infoBrand = () => String(process.env.INFO_BRAND || (typeof BK_CONFIG === 'object' && BK_CONFIG.brand) || 'NOXEN') + '-VPN';
  function fakeUuid(seed) { const h = crypto.createHash('sha256').update('noxen-info|' + seed).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; }
  function fmtRemainBytes(b) {
    const g = b / 1073741824;
    if (g >= 1024) return (g / 1024).toFixed(2) + ' TB';
    if (g >= 1) return g.toFixed(2) + ' GB';
    const m = Math.floor(b / 1048576); return m + ' MB';
  }
  function fmtRemainTime(ms) {
    if (ms <= 0) return '0 Days';
    if (ms < 86400000) { const h = Math.max(1, Math.ceil(ms / 3600000)); return h + (h === 1 ? ' Hour' : ' Hours'); }
    const d = Math.ceil(ms / 86400000); return d + (d === 1 ? ' Day' : ' Days');
  }
  /** Customer-facing words: [time, data] or ['Disabled']. */
  function infoParts(l) {
    const stt = statusOf(l);
    if (stt === 'disabled') return ['Disabled'];
    const t = l.expires_at ? Date.parse(l.expires_at) : NaN;
    const timeTxt = stt === 'expired' ? 'Expired' : (Number.isFinite(t) ? fmtRemainTime(t - nowMs()) : 'Unlimited');
    const dataTxt = stt === 'depleted' ? '0 GB' : (l.limit_bytes > 0 ? fmtRemainBytes(Math.max(0, l.limit_bytes - l.used_bytes)) : 'Unlimited');
    return [timeTxt, dataTxt];
  }
  function aggregateLinks(links) {
    const act = links.filter((l) => statusOf(l) === 'active');
    if (!act.length) return links[0] || { active: false, limit_bytes: 0, used_bytes: 0, expires_at: null };
    let lim = 0; let used = 0; let unl = false; let exp = null;
    for (const l of act) {
      if (l.limit_bytes > 0) { lim += l.limit_bytes; used += l.used_bytes; } else unl = true;
      const t = l.expires_at ? Date.parse(l.expires_at) : NaN; if (Number.isFinite(t)) exp = exp === null ? t : Math.min(exp, t);
    }
    return { active: true, limit_bytes: unl ? 0 : lim, used_bytes: unl ? 0 : used, expires_at: exp === null ? null : new Date(exp).toISOString() };
  }
  /** The blank first config of a subscription: its NAME shows "NOXEN-VPN | 27 Days | 45.51 GB". It points at 0.0.0.0:1 so it can never carry traffic. */
  function infoLine(links, host, seed) {
    const agg = links.length === 1 ? links[0] : aggregateLinks(links);
    const name = [infoBrand()].concat(infoParts(agg)).join(' | ');
    return `vless://${fakeUuid(seed)}@0.0.0.0:1?type=ws&host=${encodeURIComponent(host || 'localhost')}&encryption=none&security=none&path=${encodeURIComponent('/info')}#${encodeURIComponent(name)}`;
  }
  /** Every share link of a customer: (protocols) x (locations they are allowed to use). */
  function allLinks(l, uuid, host, px) {
    if (px && px.relay) return [buildVless(l, uuid, host, px)];
    // Raw TCP cannot pass an HTTP-only website host / CDN. A request that merely arrived over HTTPS through a domain / reverse proxy no longer
    // hides the TCP protocols: they are pointed at the server's direct IP:port instead (see primaryLoc). LINK_WEB_ONLY=1 restores the old rule.
    const webOnly = edgeHost() || (/^(1|true|yes|on)$/i.test(String(process.env.LINK_WEB_ONLY || '')) && !!(px && px.https));
    const out = [];
    for (const loc of locationsFor(l, px)) {
      const ep = loc.ep;
      if (l.protocol !== 'multi') {
        if (loc.caps && !loc.caps.includes(l.protocol)) continue; // e.g. vless-tcp on an HTTP-only location
        out.push(buildVless(l, uuid, host, px, ep));
        continue;
      }
      const protos = ep.protos && ep.protos.length ? ep.protos : ((ep.cdn || (webOnly && !ep.addr)) ? MULTI_WEB : MULTI_ALL);
      for (const p of protos) out.push(buildVless(l, uuid, host, px, Object.assign({}, ep, { proto: p })));
    }
    if (!out.length) out.push(buildVless(l, uuid, host, px));
    return out;
  }


// ====================================================================
//  QUOTA METERING (local, reported to the primary)
// ====================================================================
/** Customer bytes are counted locally; the primary receives them in batches. used_bytes = primary's total + what is not yet reported. */
function account(uuid, l, n, charge) {
  const c = charge === undefined ? n : charge; // charge = n x the config's multiplier
  l.used_bytes += c; counters.bytes += n;
  AG.pending[uuid] = (AG.pending[uuid] || 0) + c; AG.pendingBytes += c; AG.dirtyPending = true;
}
const HOT_BYTES = 150 * 1024 * 1024;
function use(uuid, n, label, isUp) {
  const l = st.links[uuid];
  if (!l || !allowedHere(l)) return false;
  const m = (l.multiplier > 0 && l.multiplier !== 1) ? l.multiplier : 1;
  const c = m === 1 ? n : Math.max(1, Math.round(n * m));
  if (l.limit_bytes > 0) {
    const remaining = l.limit_bytes - l.used_bytes;
    if (c > remaining) {
      if (remaining > 0) account(uuid, l, m === 1 ? remaining : Math.floor(remaining / m), remaining);
      l.used_bytes = l.limit_bytes; // exactly at the limit, never above it
      logOnce(`dep|${uuid}`, 'limit', `«${l.label}» reached its data limit`, 'warn');
      nudge(true);
      return false;
    }
    account(uuid, l, n, c);
    // close to the limit: tell the primary at once so other locations stop in time
    if (l.limit_bytes - l.used_bytes < Math.max(HOT_BYTES, l.limit_bytes * 0.02)) nudge(false);
    return true;
  }
  account(uuid, l, n, c);
  if (AG.pendingBytes > 64 * 1024 * 1024) nudge(false);
  return true;
}

// ====================================================================
//  LOCATIONS (for the subscription mirror)
// ====================================================================
function nodeNames(n) {
  const h = String(n.host || '').trim(), a = String(n.addr || '').trim();
  const hIp = isIpLiteral(h), aIp = !!a && isIpLiteral(a);
  return { domain: !hIp ? h : ((a && !aIp) ? a : ''), ip: hIp ? h : (aIp ? a : '') };
}
/** A location that has BOTH a domain and an IP gives customers two links: one by domain, one by IP (the IP link keeps the domain as TLS name, so TLS works on both). */
const nodeSplits = (n) => { if (n.edge || n.cdn) return false; const nm = nodeNames(n); return !!(nm.domain && nm.ip); };
function nodeLoc(n, asIp) {
  const web = !!(n.edge || n.cdn);
  const pick = Array.isArray(n.protos) && n.protos.length ? n.protos : null; // explicit per-location protocol selection
  const secure = web && !isIpLiteral(String(n.host || '')); // a certificate can only be valid for a name, never for a bare IP
  const nm = nodeNames(n); const split = !web && !!(nm.domain && nm.ip);
    const ep = { name: (n.flag ? n.flag + ' ' : '') + n.name + (asIp ? ' · IP' : ''), addr: split ? (asIp ? nm.ip : nm.domain) : (n.addr || n.host), host: split ? nm.domain : n.host, port: n.port, tls: n.tls, cdn: !!n.cdn, secure, insecure: n.tls === 'on' && !secure, protos: pick || (web ? MULTI_WEB : MULTI_ALL) };
  if (n.pe && typeof n.pe === 'object' && Object.keys(n.pe).length) ep.pe = n.pe;
  return { id: asIp ? n.id + '~ip' : n.id, group: n.id, name: n.name + (asIp ? ' · IP' : ''), caps: pick || (web ? EDGE_CAPS : DIRECT_CAPS), ep };
}
function locationList() {
  const out = []; const p = AG.primary;
  if (p && p.host) {
    const ppl = Array.isArray(p.protos) && p.protos.length ? p.protos : (p.web_only ? MULTI_WEB : MULTI_ALL);
    out.push({ id: 'primary', caps: p.explicit ? ppl : (p.web_only ? EDGE_CAPS : null),
      ep: { name: '', addr: p.host, host: p.host, port: p.port, tls: p.tls ? 'on' : 'off', secure: !p.insecure, insecure: !!p.insecure, protos: ppl, pe: (p.pe && typeof p.pe === 'object' && Object.keys(p.pe).length) ? p.pe : undefined } });
  }
  for (const n of AG.nodes) { out.push(nodeLoc(n)); if (nodeSplits(n)) out.push(nodeLoc(n, true)); }
  return out;
}
function locationsFor(l) {
  const want = l.locs && l.locs.length ? new Set(l.locs) : null;
  const all = locationList();
  let out = all.filter((x) => (want ? (want.has(x.id) || (x.group && want.has(x.group))) : true));
  if (!out.length) out = all.slice(0, 1);
  return out;
}

// ====================================================================
//  CLUSTER AGENT  (talks to the primary)
// ====================================================================
const unacked = (id) => ((AG.inflight && AG.inflight.usage[id]) || 0) + (AG.pending[id] || 0);
function normalizeLinkLocal(id, v) {
  let l = st.links[id]; if (!l) l = st.links[id] = {};
  l.label = String(v.label || '').slice(0, 60); l.limit_bytes = Math.max(0, Math.floor(Number(v.limit_bytes) || 0));
  l.active = v.active !== false; l.expires_at = v.expires_at || null; l.created_at = v.created_at || nowIso();
  l.protocol = PROTOCOLS.includes(v.protocol) ? v.protocol : 'vless-ws'; l.fingerprint = FINGERPRINTS.includes(v.fingerprint) ? v.fingerprint : DEFAULT_FP;
  l.alpn = String(v.alpn || ''); l.port = Math.max(0, parseInt(v.port, 10) || 0); l.tls = ['auto', 'on', 'off'].includes(v.tls) ? v.tls : 'auto';
  l.speed_mbps = Math.max(0, Math.min(100000, Number(v.speed_mbps) || 0));
  l.ip_limit = Math.max(0, parseInt(v.ip_limit, 10) || 0); l.locs = Array.isArray(v.locs) ? v.locs.map(String).slice(0, 60) : [];
  l.multiplier = (Number(v.multiplier) >= 0.1 && Number(v.multiplier) <= 100) ? Number(v.multiplier) : 1;
  l.note = ''; l.is_default = !!v.is_default; l.sub_id = null;
  l._base = Math.max(0, Math.floor(Number(v.used_bytes) || 0));
  l.used_bytes = l._base + unacked(id);
  if (l.limit_bytes > 0 && l.used_bytes > l.limit_bytes) l.used_bytes = l.limit_bytes;
  return l;
}
function recomputeUsed() { for (const [id, l] of Object.entries(st.links)) { l.used_bytes = (l._base || 0) + unacked(id); if (l.limit_bytes > 0 && l.used_bytes > l.limit_bytes) l.used_bytes = l.limit_bytes; } }
function archiveReplica(why) {
  try { const f = path.join(DATA_DIR, `replica-archive-${Date.now()}.json`); fs.writeFileSync(f, JSON.stringify({ why, saved_at: new Date().toISOString(), links: st.links, subs: AG.subs }), { mode: 0o600 }); Logger.warn(`Replica archived to ${f} (${why})`); } catch (_) {}
}
function applySync(r) {
  AG.lastOk = Date.now(); AG.fails = 0;
  if (r.ts) { const sk = r.ts - Date.now(); AG.skew = Math.abs(sk) > 2000 ? sk : 0; if (Math.abs(sk) > 60000) logOnce('skew', 'system', `Clock differs from the primary by ${Math.round(sk / 1000)} s - expiry uses the primary's time`, 'warn'); }
  if (r.disabled) { if (!AG.disabled) log('system', 'This location was DISABLED in the primary panel: refusing all traffic', 'warn'); AG.disabled = true; return; }
  if (AG.disabled) log('system', 'Location enabled again', 'ok');
  AG.disabled = false;
  if (r.ack && r.ack.boot === AG.boot && AG.inflight && r.ack.seq >= AG.inflight.seq) { AG.inflight = null; AG.dirtyPending = true; }
  const incoming = r.links || {};
  if (r.complete) {
    const oldN = Object.keys(st.links).length; const newN = Object.keys(incoming).length;
    if (oldN >= 5 && newN < oldN * 0.5) archiveReplica(`primary sent ${newN} customers, replica had ${oldN}`);
    // an EMPTY list (a fresh server has just its one default config) from the main server (wiped or damaged data) must never cut every customer off
    if (newN <= 1 && oldN >= 5) logOnce('empty', 'system', 'The primary sent an empty list: keeping the stored customers', 'warn');
    else for (const id of Object.keys(st.links)) if (!(id in incoming)) delete st.links[id];
  }
  for (const [id, v] of Object.entries(incoming)) if (UUID_RE.test(id)) normalizeLinkLocal(id, v);
  for (const id of (r.deleted || [])) delete st.links[id];
  AG.gen = Number(r.gen) || 0; AG.needFull = false;
  if (Array.isArray(r.nodes)) { AG.nodes = r.nodes; const me = r.nodes.find((n) => n.id === NODE_ID); SELF_EDGE = !!(me && (me.edge || me.cdn)); }
  if (r.primary) AG.primary = r.primary;
  if (r.brand) { AG.brand = r.brand; if (r.brand.prefix) BK_CONFIG.nodePrefix = r.brand.prefix; if (r.brand.name) BK_CONFIG.brand = r.brand.name; if (r.brand.support) BK_CONFIG.channelUrl = r.brand.support; }
  if (r.subs) AG.subs = r.subs;
  if (r.sh) AG.sh = r.sh;
    if (typeof r.guard === 'boolean' && r.guard !== NxMem.protection()) { // same ON/OFF choice as the main server, applied live
      NxMem.setProtection(r.guard); NxGov.setForceOff(!r.guard);
      try { const f = path.join(NX_CFG.paths.dataDir, 'settings.json'); let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {} o.NX_MEM_OFF = r.guard ? '' : '1'; fs.writeFileSync(f, JSON.stringify(o), { mode: 0o600 }); } catch (_) {}
    }
    if (r.ram && r.ram !== NxMem.ram()) {
      NxMem.setRam(r.ram);
      try { const f = path.join(NX_CFG.paths.dataDir, 'settings.json'); let o = {}; try { o = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {} o.RAM_MB = String(r.ram); fs.writeFileSync(f, JSON.stringify(o), { mode: 0o600 }); } catch (_) {}
    }
  recomputeUsed();
  const meta = JSON.stringify([AG.nodes, AG.primary, AG.brand, AG.sh]);
  if (r.complete || Object.keys(incoming).length || (r.deleted || []).length || meta !== AG.meta) { AG.meta = meta; AG.dirtyReplica = true; }
  if (r.complete || (r.deleted || []).length) { savePending(); saveReplica(); }
}
const perfSample = (() => {
  const h = monitorEventLoopDelay({ resolution: 10 }); h.enable(); let c0 = process.cpuUsage(); let t0 = Date.now();
  return () => {
    const dt = Math.max(1, Date.now() - t0); const cu = process.cpuUsage(c0); c0 = process.cpuUsage(); t0 = Date.now();
    const lag = Math.max(0, Math.round(h.percentile(99) / 1e6) - 10); h.reset();
    return { cpu: Math.min(100, Math.round(((cu.user + cu.system) / 1000) / dt * 100)), lag_ms: lag };
  };
})();
const agentStats = () => {
  const ips = new Set(); for (const c of conns.values()) if (c.ip) ips.add(c.ip);
  let q = AG.pendingBytes; if (AG.inflight) for (const v of Object.values(AG.inflight.usage)) q += v;
  return Object.assign(perfSample(), { pcs: NODE_PCS, real: NODE_REAL, port: PORT, conns: conns.size, ips: ips.size, uptime: Math.floor((Date.now() - T0) / 1000), version: VERSION, queue: q, errors: counters.errors, links: Object.keys(st.links).length, sync_ms: SYNC_MS });
};
async function syncOnce() {
  if (AG.busy) return;
  AG.busy = true; AG.lastTry = Date.now();
  let ok = false;
  try {
    if (!AG.inflight && Object.keys(AG.pending).length) { AG.inflight = { seq: ++AG.seq, usage: AG.pending }; AG.pending = {}; AG.pendingBytes = 0; AG.dirtyPending = true; savePending(); }
    const body = { ts: Date.now(), boot: AG.boot, gen: AG.gen, full: AG.needFull, sh: AG.sh, stats: Object.assign(agentStats(), { mem: Math.round(process.memoryUsage().rss / 1048576), budget: NxMem.budget(), ram: NxMem.ram() }) };
    if (AG.inflight) { body.seq = AG.inflight.seq; body.usage = AG.inflight.usage; }
    const res = await nxWebFetch(PRIMARY, { method: 'POST', headers: NX_WEB_HEADERS, body: seal(TOKEN, NODE_ID, 'q', body), signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    if (res.status === 401) throw new Error('the primary rejected this location (wrong JOIN value, location deleted, or clock off by >5 min)');
    if (!res.ok) throw new Error('primary answered HTTP ' + res.status);
    const r = unseal(TOKEN, NODE_ID, 'r', text);
    if (Math.abs(Date.now() - Number(r.ts)) > 10 * 60000) throw new Error('stale response from primary');
    const wasDown = AG.down; AG.down = false;
    if (wasDown) log('system', 'Primary reachable again - usage re-synchronised', 'ok');
    applySync(r); ok = true;
  } catch (e) {
    AG.fails++;
    if (!AG.down && AG.fails >= 2) { AG.down = true; Logger.warn(`Primary unreachable (${e.message}). Serving from the replica; unreported usage is kept and will be sent later.`); }
    else if (AG.fails === 1 || AG.fails % 12 === 0) Logger.warn('Sync failed: ' + e.message);
  } finally { AG.busy = false; }
  const more = ok && (AG.inflight || Object.keys(AG.pending).length) && !AG.disabled;
  schedule(more ? 300 : (ok ? SYNC_MS * (0.9 + Math.random() * 0.2) : Math.min(10000, SYNC_MS * Math.pow(2, Math.min(AG.fails, 2)))));
}
function schedule(ms) { if (AG.timer) clearTimeout(AG.timer); AG.timer = setTimeout(() => { AG.timer = null; syncOnce().catch(() => {}); }, ms); }
let lastNudge = 0;
function nudge(now) {
  if (AG.busy) return;
  const t = Date.now(); if (t - lastNudge < (now ? 300 : 1500)) return; lastNudge = t;
  schedule(now ? 50 : 250);
}

// ---------------- persistence ----------------
function wfile(name, obj) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const f = path.join(DATA_DIR, name); const tmp = f + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600); try { fs.writeFileSync(fd, JSON.stringify(obj)); try { fs.fsyncSync(fd); } catch (_) {} } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, f); return true;
  } catch (e) { if (!warned.disk) { warned.disk = 1; Logger.warn('Cannot write to ' + DATA_DIR + ' (' + e.message + '). Replica will not survive a restart - set DATA_DIR to a writable/persistent folder.'); } return false; }
}
function savePending() { if (!AG.dirtyPending) return; if (wfile('pending.json', { v: 1, boot: AG.boot, seq: AG.seq, inflight: AG.inflight, pending: AG.pending })) AG.dirtyPending = false; }
function saveReplica() { if (!AG.dirtyReplica) return; if (wfile('replica.json', { v: 1, saved_at: new Date().toISOString(), links: st.links, subs: AG.subs, nodes: AG.nodes, primary: AG.primary, brand: AG.brand, sh: AG.sh })) AG.dirtyReplica = false; }
function readJsonFile(name) { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8')); } catch (_) { return null; } }
function loadCache() {
  const p = readJsonFile('pending.json');
  if (p && p.v === 1) { AG.boot = String(p.boot || AG.boot); AG.seq = Number(p.seq) || 0; AG.inflight = p.inflight && p.inflight.usage ? p.inflight : null; AG.pending = p.pending && typeof p.pending === 'object' ? p.pending : {}; AG.pendingBytes = Object.values(AG.pending).reduce((a, b) => a + (Number(b) || 0), 0); }
  const r = readJsonFile('replica.json');
  if (r && r.v === 1 && r.links) {
    for (const [id, l] of Object.entries(r.links)) if (UUID_RE.test(id)) { st.links[id] = l; l.used_bytes = (l._base || 0) + unacked(id); }
    AG.subs = r.subs || {}; AG.nodes = r.nodes || []; AG.primary = r.primary || null; AG.brand = r.brand || {}; AG.sh = r.sh || '';
    SELF_EDGE = AG.nodes.some((n) => n.id === NODE_ID && (n.edge || n.cdn));
    if (AG.brand.prefix) BK_CONFIG.nodePrefix = AG.brand.prefix; if (AG.brand.name) BK_CONFIG.brand = AG.brand.name;
    Logger.info(`Replica loaded from disk: ${Object.keys(st.links).length} customers (saved ${r.saved_at || '?'}). Serving them even if the primary is unreachable.`);
  }
}

// ====================================================================
//  HTTP SERVER
// ====================================================================
const NOT_FOUND = '<html>\r\n<head><title>404 Not Found</title></head>\r\n<body>\r\n<center><h1>404 Not Found</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n';
// every normal page of a location answers 200 (health checkers of hosts treat 404 as "down"); only unknown subscriptions stay 404 on purpose
const OK_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Welcome</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0820;color:#cfc9ff;font-family:system-ui,sans-serif}div{text-align:center}h1{font-weight:600}</style></head><body><div><h1>Welcome</h1><p>The service is running.</p></div></body></html>';
function okPage(req, res) {
  if (res.headersSent) return;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(OK_PAGE), 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : OK_PAGE);
}
function notFound(res) { if (res.headersSent) return; res.writeHead(404, { 'Content-Type': 'text/html', 'Content-Length': Buffer.byteLength(NOT_FOUND) }); res.end(NOT_FOUND); }
const supportUrl = () => BK_CONFIG.channelUrl || '';
function subMirror(req, res, uuid) {
  const l = st.links[uuid];
  if (!l) return notFound(res);
  const p = AG.primary;
  if (!p || !p.host) { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('replica not ready'); }
  const lines = [infoLine([l], p.host, uuid)];
  if (allowed(l)) lines.push(...allLinks(l, uuid, p.host, { https: true, port: 443, relay: false }));
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8', 'profile-title': encodeURIComponent(l.label), 'support-url': supportUrl(), 'profile-update-interval': '1',
    'subscription-userinfo': userinfoHeader([l]), 'Cache-Control': 'no-store'
  });
  res.end(subBody(lines));
}
function onRequest(req, res) {
  const url = String(req.url || '').split('?')[0];
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: true, node: NODE_ID, primary_ok: AG.fails === 0, disabled: AG.disabled, conns: conns.size, rss_mb: Math.round(process.memoryUsage().rss / 1048576), uptime_s: Math.floor((Date.now() - T0) / 1000) })); }
  const m = /^\/sub\/([0-9a-fA-F-]{36})\/?$/.exec(url);
  if (m && req.method === 'GET') return subMirror(req, res, m[1].toLowerCase());
  xhttpMiddleware(req, res, () => okPage(req, res));
}
function startServer() {
  const httpServer = http.createServer(onRequest);
  httpServer.keepAliveTimeout = 65000; httpServer.headersTimeout = 70000; httpServer.requestTimeout = 0;
  httpServer.on('upgrade', (req, socket, head) => { socket.on('error', () => {}); if (!handleUpgrade(req, socket, head)) { try { socket.destroy(); } catch (_) {} } });
  httpServer.on('clientError', (e, sock) => { try { sock.destroy(); } catch (_) {} });
  // TLS on the same port (self-signed, like the main server): clients of an open-port server use it with allowInsecure
  let tlsServer = null; let tlsPort = 0; const realIps = new Map(); // TLS is terminated by an internal listener; the real client IP rides along
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const certs = nxLoadRealCert(true) || ensureTlsCertificates(path.join(DATA_DIR, 'tls-cert.pem'), path.join(DATA_DIR, 'tls-key.pem'), 'localhost');
    if (certs && certs.cert && certs.key) {
      const setPcs = (c) => { try { NODE_PCS = crypto.createHash('sha256').update(new crypto.X509Certificate(c).raw).digest('hex'); } catch (_) {} NODE_REAL = NX_REAL.on; };
      setPcs(certs.cert);
      const h2Server = http2.createServer({ settings: NX_H2_SETTINGS, maxSessionMemory: 128 });
      h2Server.on('session', (session) => { session.on('error', () => {}); try { session.setLocalWindowSize(16 * 1024 * 1024); } catch (_) {} });
      h2Server.on('stream', (stream, headers) => { stream.on('error', () => {}); const c = nxH2Compat(stream, headers); onRequest(c.req, c.res); });
      tlsServer = tls.createServer({ handshakeTimeout: 30000, ...nxTlsOptions(certs), ALPNProtocols: ['h2', 'http/1.1'] }, (sock) => {
        sock.on('error', () => {});
        if (sock.alpnProtocol === 'h2') { try { const real = realIps.get(sock.remotePort); if (real) sock._bkRealIp = real; } catch (_) {} h2Server.emit('connection', sock); return; }
        try { const real = realIps.get(sock.remotePort); if (real) sock._bkRealIp = real; } catch (_) {}
        let settled = false;
        const toHttp = (chunk) => { sock.pause(); if (chunk && chunk.length) sock.unshift(chunk); httpServer.emit('connection', sock); sock.resume(); };
        const onData = (chunk) => {
          if (settled) return; settled = true; clearTimeout(wait); sock.removeListener('data', onData);
          let hit = null; try { hit = sniffTcp(chunk, { socksTaken: false }); } catch (_) {}
          if (hit) { sock.pause(); serveTcp(sock, chunk, hit, true); } else toHttp(chunk);
        };
        const wait = setTimeout(() => { if (settled) return; settled = true; sock.removeListener('data', onData); toHttp(null); }, 15000);
        if (wait.unref) wait.unref();
        sock.on('data', onData);
      });
      tlsServer.on('tlsClientError', () => {});
      if (process.env.TLS_CERT_FILE) { const t = setInterval(() => { const r = nxLoadRealCert(false); if (r) { try { tlsServer.setSecureContext(nxTlsOptions(r)); setPcs(r.cert); Logger.info('TLS certificate reloaded.'); } catch (e) { Logger.warn('TLS certificate reload failed: ' + e.message); } } }, Math.max(2, Number(process.env.TLS_RELOAD_SEC) || 3600) * 1000); if (t.unref) t.unref(); }
      tlsServer.listen(0, '127.0.0.1', () => { tlsPort = tlsServer.address().port; });
    }
  } catch (e) { Logger.warn('TLS on the node port is unavailable: ' + e.message); }
  // one port for everything: TLS, raw VLESS / Trojan / SOCKS5 (recognised by their first bytes) and HTTP
  const front = net.createServer({ pauseOnConnect: true }, (sock) => {
    sock.on('error', () => {});
    if (NxMem.shedSocket(sock)) return; // memory guard
    sock.setNoDelay(true);
    sock.once('data', (chunk) => {
      if (tlsServer && tlsPort && chunk[0] === 0x16) {
        sock.pause();
        const up = net.connect(tlsPort, '127.0.0.1');
        up.setNoDelay(true);
        up.on('error', () => { try { sock.destroy(); } catch (_) {} });
        sock.on('close', () => { try { up.destroy(); } catch (_) {} });
        up.on('close', () => { realIps.delete(up.localPort); try { sock.destroy(); } catch (_) {} });
        up.on('connect', () => { realIps.set(up.localPort, sock.remoteAddress); up.write(chunk); sock.pipe(up); up.pipe(sock); });
        return;
      }
      let hit = null; try { hit = sniffTcp(chunk, { socksTaken: false }); } catch (_) {}
      if (hit) { sock.pause(); serveTcp(sock, chunk, hit, false); return; }
      sock.pause(); sock.unshift(chunk); httpServer.emit('connection', sock); sock.resume();
    });
    sock.resume();
  });
  front.on('error', (e) => { Logger.error('Cannot listen on port ' + PORT + ': ' + e.message); process.exit(1); });
  front.listen(PORT, '0.0.0.0', () => Logger.info(`NOXEN node listening on :${PORT}  (${NODE_EDGE ? 'behind an HTTP proxy' : 'direct'})`));
  return front;
}

// ====================================================================
//  CLI + main
// ====================================================================
function cmdExport() {
  const r = readJsonFile('replica.json'); const p = readJsonFile('pending.json') || {};
  if (!r || !r.links) { console.error('No replica found in ' + DATA_DIR + ' (has this node ever synced?)'); process.exit(1); }
  const extra = {}; for (const [k, v] of Object.entries(p.pending || {})) extra[k] = (extra[k] || 0) + (Number(v) || 0);
  if (p.inflight && p.inflight.usage) for (const [k, v] of Object.entries(p.inflight.usage)) extra[k] = (extra[k] || 0) + (Number(v) || 0);
  const links = {};
  for (const [id, l] of Object.entries(r.links)) {
    const c = Object.assign({}, l); delete c._base;
    c.used_bytes = (l._base || 0) + (extra[id] || 0); if (c.limit_bytes > 0 && c.used_bytes > c.limit_bytes) c.used_bytes = c.limit_bytes;
    c.sub_id = null; links[id] = c;
  }
  const subs = {};
  for (const [id, s] of Object.entries(r.subs || {})) { subs[id] = Object.assign({ pw_salt: null, pw_hash: null }, s); const ids = (s.link_ids || []).filter((x) => links[x]); subs[id].link_ids = ids; for (const x of ids) links[x].sub_id = id; }
  process.stdout.write(JSON.stringify({ v: 1, links, subs, saved_at: new Date().toISOString(), recovered_from: NODE_ID, replica_saved_at: r.saved_at }) + '\n');
  console.error(`Exported ${Object.keys(links).length} customers. Put this file as noxen.json in the data directory of a NEW main server (server.js) before its first start (group passwords are not replicated).`);
}
function cmdStatus() {
  const r = readJsonFile('replica.json'); const p = readJsonFile('pending.json') || {};
  const pend = Object.values(p.pending || {}).reduce((a, b) => a + (Number(b) || 0), 0) + Object.values((p.inflight && p.inflight.usage) || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  console.log(JSON.stringify({ node: NODE_ID, data_dir: DATA_DIR, customers: r ? Object.keys(r.links || {}).length : 0, replica_saved_at: r ? r.saved_at : null, unreported_bytes: pend }, null, 2));
}

if (opts.cmd === 'export') { cmdExport(); return; }
if (opts.cmd === 'status') { cmdStatus(); return; }
if (/^http:\/\//i.test(PRIMARY)) Logger.warn('The primary URL is plain http://. Sync data is encrypted end-to-end, but use https:// when you can.');

loadCache();
startServer();
startTimers();
setTimeout(() => syncOnce().catch(() => {}), 200);
const diskTimer = setInterval(() => { savePending(); saveReplica(); }, 3000); if (diskTimer.unref) diskTimer.unref();
// ---- staying alive ----
// 1) many website hosts put an app to sleep after ~15-30 min without INCOMING requests: ask our own public address now and then
function selfPing() {
  const me = AG.nodes.find((n) => n.id === NODE_ID); if (!me || !me.host) return;
  const mod = me.tls === 'off' ? http : https;
  try {
    const rq = mod.request({ host: me.addr || me.host, servername: me.host, port: me.port, path: '/healthz', method: 'GET', timeout: 10000, rejectUnauthorized: false, headers: { Host: me.host, 'User-Agent': 'panel-keepalive' } }, (r) => { r.resume(); });
    rq.on('timeout', () => rq.destroy()); rq.on('error', () => {}); rq.end();
  } catch (_) { /* best effort */ }
}
const pingTimer = setInterval(selfPing, 4 * 60 * 1000); if (pingTimer.unref) pingTimer.unref();
// 2) if the sync loop ever stalls, restart it
const watchdog = setInterval(() => {
  const t = Date.now();
  if (AG.busy && t - AG.lastTry > 60000) AG.busy = false;
  if (!AG.busy && t - AG.lastTry > 60000) { Logger.warn('Sync loop was idle for over a minute: restarting it'); syncOnce().catch(() => {}); }
}, 20000); if (watchdog.unref) watchdog.unref();
// 3) a heartbeat line, so the logs show whether the process (or the host) restarted
const beat = setInterval(() => Logger.info(`alive: ${conns.size} connections, ${Object.keys(st.links).length} customers, main server ${AG.fails === 0 ? 'ok' : 'UNREACHABLE'}, ${Math.round(process.memoryUsage().rss / 1048576)} MB, up ${Math.round((Date.now() - T0) / 60000)} min`), 10 * 60 * 1000); if (beat.unref) beat.unref();
function shutdown() { Logger.info('Stopping...'); try { AG.dirtyPending = true; savePending(); AG.dirtyReplica = true; saveReplica(); } catch (_) {} process.exit(0); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => { Logger.error('uncaughtException: ' + ((e && e.stack) || e)); });
process.on('unhandledRejection', (e) => { Logger.error('unhandledRejection: ' + ((e && e.stack) || e)); });

}

// ======================= ALL-IN-ONE BOOTSTRAP =======================
// One file, no environment variables. First start opens a setup page: pick "Main server" or "Extra location".
// The choice is stored in <data dir>/role.json and used on every later start.
let NX_CFG = null; // resolved config (data dir, port, panel path)
const NX_ROLE_FILE = () => path.join(NX_CFG.paths.dataDir, 'role.json');
function nxReadRole() {
  try { const r = JSON.parse(fs.readFileSync(NX_ROLE_FILE(), 'utf8')); if (r && (r.role === 'primary' || (r.role === 'node' && r.join && r.join.u && r.join.i && r.join.t))) return r; } catch (_) { /* none yet */ }
  return null;
}
function nxWriteRole(r) {
  fs.mkdirSync(NX_CFG.paths.dataDir, { recursive: true });
  const f = NX_ROLE_FILE(); const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(Object.assign({ v: 1, saved_at: new Date().toISOString() }, r)), { mode: 0o600 }); fs.renameSync(tmp, f);
}
function nxParseJoin(text) {
  const t = String(text || '').trim().replace(/^JOIN\s*=\s*/i, '').replace(/^["']|["']$/g, '').trim();
  let o;
  try { o = JSON.parse(Buffer.from(t.replace(/^nx1\./, ''), 'base64url').toString('utf8')); } catch (_) { o = null; }
  if (!o || !o.u || !o.i || !o.t || !/^https?:\/\//i.test(String(o.u))) throw new Error('This is not a valid JOIN value. Copy it again from the main panel (Locations tab).');
  return { u: String(o.u).replace(/\/+$/, ''), i: String(o.i), t: String(o.t) };
}
// same AES-GCM envelope as the primary uses (needed to test a JOIN value before saving it)
const nxKey = (token) => crypto.createHash('sha256').update('noxen-sync-v1|' + token).digest();
function nxSeal(token, nodeId, dir, obj) {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', nxKey(token), iv); c.setAAD(Buffer.from(nodeId + '|' + dir));
  const ct = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj))), c.final()]);
  return JSON.stringify({ n: nodeId, z: 0, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), d: ct.toString('base64') });
}
function nxUnseal(token, nodeId, dir, text) {
  const e = JSON.parse(text); const d = crypto.createDecipheriv('aes-256-gcm', nxKey(token), Buffer.from(String(e.iv), 'base64'));
  d.setAAD(Buffer.from(nodeId + '|' + dir)); d.setAuthTag(Buffer.from(String(e.tag), 'base64'));
  let raw = Buffer.concat([d.update(Buffer.from(String(e.d), 'base64')), d.final()]); if (e.z) raw = zlib.gunzipSync(raw, { maxOutputLength: 64 * 1024 * 1024 });
  return JSON.parse(raw.toString('utf8'));
}
function nxNormAddr(a) {
  a = String(a || '').trim(); if (!a) return '';
  if (!/^https?:\/\//i.test(a)) a = 'http://' + a;
  try { return new URL(a).origin; } catch (_) { throw new Error('The main server address is not valid. Example: https://main.example.com or http://1.2.3.4:8080'); }
}
/** Talks to the main server once so a wrong value is caught on the setup page, not silently later. */
async function nxProbe(join) {
  let res;
  try {
    res = await nxWebFetch(join.u, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: nxSeal(join.t, join.i, 'q', { ts: Date.now(), boot: 'probe', gen: 0, full: true, sh: '', stats: { version: 'setup', sync_ms: 5000 } }) });
  } catch (e) { throw new Error('Cannot reach the main server at ' + join.u + ' - is it online, and did you copy the address exactly? (' + (e.cause && e.cause.code || e.message) + ') If this address is wrong or cannot be opened from this server, type the correct one in the optional "Main server address" box.'); }
  const text = await res.text();
  if (res.status === 401) throw new Error('The main server rejected this value. The location may have been deleted or its token renewed, or this server\'s clock is wrong by more than 5 minutes. Copy a fresh JOIN value from the panel.');
  if (res.status === 404) throw new Error('The address answers, but it is not a NOXEN main server (or it is an old version without locations).');
  if (!res.ok) throw new Error('The main server answered HTTP ' + res.status + '. Try again in a moment.');
  let r; try { r = nxUnseal(join.t, join.i, 'r', text); } catch (_) { throw new Error('The main server answered, but the value does not match (wrong token). Copy a fresh JOIN value from the panel.'); }
  if (r && r.disabled) throw new Error('This location is disabled in the main panel. Enable it first.');
  return true;
}

const NX_WIZARD_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NOXEN setup</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 20% 0%,#1b1250 0,#080514 45%,#03020a 100%);color:#e8e6ff;font:16px/1.5 system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;padding:18px}
.box{width:100%;max-width:560px;background:rgba(20,14,48,.72);border:1px solid rgba(139,92,246,.35);border-radius:20px;padding:26px;box-shadow:0 20px 60px rgba(0,0,0,.5);backdrop-filter:blur(12px)}
h1{margin:0 0 4px;font-size:24px;background:linear-gradient(90deg,#6366f1,#a855f7,#d946ef);-webkit-background-clip:text;background-clip:text;color:transparent}
p{margin:6px 0 16px;color:#b9b4e6}.top{display:flex;justify-content:space-between;align-items:center}
button{font:inherit;cursor:pointer;border:0;border-radius:12px;padding:11px 18px;color:#fff;background:linear-gradient(90deg,#6366f1,#a855f7);font-weight:600}
button.ghost{background:transparent;border:1px solid rgba(139,92,246,.5);color:#cfc9ff}button:disabled{opacity:.5;cursor:wait}
.card{display:block;width:100%;text-align:inherit;background:rgba(99,102,241,.1);border:1px solid rgba(139,92,246,.4);border-radius:14px;padding:16px;margin:10px 0}
.card:hover{background:rgba(139,92,246,.2)}.card b{display:block;font-size:18px;margin-bottom:2px}.card span{color:#b9b4e6;font-weight:400;font-size:14px}
label{display:block;margin:14px 0 6px;font-weight:600}input,textarea{width:100%;font:inherit;color:#fff;background:#0b0820;border:1px solid rgba(139,92,246,.5);border-radius:10px;padding:11px;direction:ltr}
textarea{min-height:110px;resize:vertical;font-size:13px;word-break:break-all}.hint{font-size:13px;color:#9d97d4;margin-top:4px}
.err{margin-top:14px;padding:11px;border-radius:10px;background:rgba(239,68,68,.15);border:1px solid rgba(239,68,68,.5);color:#fecaca;display:none}
.ok{margin-top:14px;padding:11px;border-radius:10px;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.45);color:#bbf7d0;display:none}
.row{display:flex;gap:10px;margin-top:18px}.hide{display:none}
</style></head><body><div class="box">
<div class="top"><h1>NOXEN</h1><button class="ghost" id="lang" type="button">فارسی</button></div>
<div id="s1"><p id="t_sub"></p>
<button class="card" id="pickP" type="button"><b id="t_p"></b><span id="t_pd"></span></button>
<button class="card" id="pickN" type="button"><b id="t_n"></b><span id="t_nd"></span></button></div>
<div id="s2" class="hide"><p id="t_form"></p>
<div id="joinBox" class="hide"><label id="t_join"></label><textarea id="join" spellcheck="false" placeholder="nx1.eyJ1Ijoi..."></textarea><div class="hint" id="t_joinh"></div><label id="t_addr"></label><input id="addr" spellcheck="false" placeholder="https://main.example.com  or  http://1.2.3.4:8080"><div class="hint" id="t_addrh"></div></div>
<label id="t_code"></label><input id="code" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="123456"><div class="hint" id="t_codeh"></div>
<div class="err" id="err"></div><div class="ok" id="ok"></div>
<div class="row"><button class="ghost" id="back" type="button"></button><button id="go" type="button"></button></div></div>
</div><script>
var T={en:{sub:"This server is not set up yet. What should it be?",p:"Main server",pd:"The brain: customers, panel and subscriptions live here. Choose this on your FIRST server.",n:"Extra location",nd:"Adds another country or website to your main server. You need the JOIN value from the main panel (Locations tab).",
form_p:"Main server selected. Enter the setup code, then you will create your panel password on the next page.",form_n:"Extra location selected. Paste the JOIN value from the main panel and enter the setup code.",join:"JOIN value",joinh:"Main panel > Locations > Add location > copy.",addr:"Main server address (optional)",addrh:"Leave empty normally. Fill it only if the address inside the JOIN value cannot be reached from this server: type the address exactly as it opens in your browser, e.g. https://main.example.com or http://1.2.3.4:8080",code:"Setup code",codeh:"It is printed in this server's logs (console) right now.",back:"Back",go:"Continue",wait:"Working...",
done_p:"Starting the main server... you will be taken to the panel.",done_n:"Connected. This server is now an extra location. In the main panel > Locations it should show online. Then press TEST on it: for an open-port server its port must be the one in this page's address (",done_n2:") and the type must match.",lang:"فارسی"},
fa:{sub:"این سرور هنوز راه‌اندازی نشده. نقشش چیست؟",p:"سرور اصلی",pd:"مغز سیستم: مشتری‌ها، پنل و ساب‌ها اینجا هستند. روی اولین سرور این را انتخاب کنید.",n:"لوکیشن اضافه",nd:"کشور یا هاست دیگری را به سرور اصلی وصل می‌کند. مقدار JOIN را از پنل اصلی (تب لوکیشن‌ها) بردارید.",
form_p:"سرور اصلی انتخاب شد. کد راه‌اندازی را وارد کنید؛ در صفحهٔ بعد رمز پنل را می‌سازید.",form_n:"لوکیشن اضافه انتخاب شد. مقدار JOIN را از پنل اصلی بچسبانید و کد راه‌اندازی را وارد کنید.",join:"مقدار JOIN",joinh:"پنل اصلی > لوکیشن‌ها > افزودن لوکیشن > کپی.",addr:"آدرس سرور اصلی (اختیاری)",addrh:"معمولاً خالی بماند. فقط وقتی پر کنید که آدرس داخل JOIN از این سرور قابل دسترس نیست: آدرس را دقیقاً همان‌طور که در مرورگر باز می‌شود بنویسید، مثل https://main.example.com یا http://1.2.3.4:8080",code:"کد راه‌اندازی",codeh:"همین الان در لاگ‌های (کنسول) این سرور چاپ شده است.",back:"بازگشت",go:"ادامه",wait:"در حال انجام...",
done_p:"در حال راه‌اندازی سرور اصلی... به پنل منتقل می‌شوید.",done_n:"وصل شد. این سرور حالا یک لوکیشن اضافه است. در پنل اصلی > لوکیشن‌ها باید آنلاین دیده شود. بعد روی دکمهٔ «تست» بزنید: برای سرور با پورت باز، پورتش باید همان پورت آدرس همین صفحه باشد (",done_n2:") و نوع سرور هم باید درست انتخاب شده باشد.",lang:"English"}};
var L=localStorage.getItem('nx_setup_lang')||((navigator.language||'').slice(0,2)==='fa'?'fa':'en'),role=null;
function $(i){return document.getElementById(i)}
function paint(){var t=T[L];document.documentElement.lang=L;document.documentElement.dir=L==='fa'?'rtl':'ltr';
 $('t_sub').textContent=t.sub;$('t_p').textContent=t.p;$('t_pd').textContent=t.pd;$('t_n').textContent=t.n;$('t_nd').textContent=t.nd;
 $('t_form').textContent=role==='node'?t.form_n:t.form_p;$('t_join').textContent=t.join;$('t_joinh').textContent=t.joinh;$('t_addr').textContent=t.addr;$('t_addrh').textContent=t.addrh;$('t_code').textContent=t.code;$('t_codeh').textContent=t.codeh;$('back').textContent=t.back;$('go').textContent=t.go;$('lang').textContent=t.lang}
function show(r){role=r;$('s1').className=r?'hide':'';$('s2').className=r?'':'hide';$('joinBox').className=r==='node'?'':'hide';$('err').style.display='none';paint()}
$('lang').onclick=function(){L=L==='fa'?'en':'fa';localStorage.setItem('nx_setup_lang',L);paint()};
$('pickP').onclick=function(){show('primary')};$('pickN').onclick=function(){show('node')};$('back').onclick=function(){show(null)};
function fail(m){var e=$('err');e.textContent=m;e.style.display='block'}
function poll(){fetch('/_setup/info',{cache:'no-store'}).then(function(r){if(r.headers.get('x-panel-setup')==='1')throw 0;return r.status}).then(function(){finish()}).catch(function(){setTimeout(poll,900)})}
function finish(){var t=T[L];var o=$('ok');o.style.display='block';$('go').style.display='none';$('back').style.display='none';
 if(role==='primary'){o.textContent=t.done_p;fetch('/_setup/info',{cache:'no-store'}).catch(function(){});setTimeout(function(){location.href=(window.NX_PANEL||'/noxen')+'/'},700)}else{o.textContent=t.done_n+(location.port||'80/443')+t.done_n2}}
$('go').onclick=function(){var b=$('go');b.disabled=true;b.textContent=T[L].wait;$('err').style.display='none';
 fetch('/_setup/role',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:role,code:$('code').value.trim(),join:$('join').value,addr:$('addr').value})})
 .then(function(r){return r.json()}).then(function(j){if(!j.ok){b.disabled=false;b.textContent=T[L].go;fail(j.error||'error');return}window.NX_PANEL=j.panel;setTimeout(poll,600)})
 .catch(function(){b.disabled=false;b.textContent=T[L].go;fail('Network error')})};
paint();
</script></body></html>`;

function nxWizard(port) {
  return new Promise((resolve) => {
    const code = String(crypto.randomInt(100000, 1000000));
    let bad = 0; let lockUntil = 0;
    const server = http.createServer((req, res) => {
      const u = String(req.url || '').split('?')[0];
      const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-NOXEN-Setup': '1' }); res.end(JSON.stringify(obj)); };
      if (req.method === 'POST' && u === '/_setup/role') {
        const chunks = []; let n = 0;
        req.on('data', (c) => { n += c.length; if (n > 65536) req.destroy(); else chunks.push(c); });
        req.on('end', async () => {
          let b; try { b = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { return send(400, { ok: false, error: 'Bad request' }); }
          if (Date.now() < lockUntil) return send(429, { ok: false, error: 'Too many wrong codes. Wait a minute and try again.' });
          const given = Buffer.from(String(b.code || '')); const want = Buffer.from(code);
          if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
            if (++bad >= 8) { lockUntil = Date.now() + 60000; bad = 0; }
            return send(403, { ok: false, error: 'Wrong setup code. Look at this server\'s logs: the code is printed there.' });
          }
          try {
            let role;
            if (b.role === 'primary') role = { role: 'primary' };
            else if (b.role === 'node') { const join = nxParseJoin(b.join); const addr = nxNormAddr(b.addr); if (addr) join.u = addr; await nxProbe(join); role = { role: 'node', join }; }
            else return send(400, { ok: false, error: 'Choose a role first.' });
            nxWriteRole(role);
            send(200, { ok: true, panel: '/' + String(NX_CFG.panelPath || 'noxen').replace(/^\//, '') });
            setTimeout(() => { try { if (server.closeAllConnections) server.closeAllConnections(); } catch (_) {} server.close(() => resolve(role)); }, 400);
          } catch (e) { send(400, { ok: false, error: e.message }); }
        });
        return;
      }
      if (u === '/_setup/info') return send(200, { ok: true, setup: true });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-NOXEN-Setup': '1' }); res.end(NX_WIZARD_HTML);
    });
    server.on('clientError', (e, s) => { try { s.destroy(); } catch (_) {} });
    server.on('error', (e) => { console.error('[FATAL] Cannot listen on port ' + port + ': ' + e.message); process.exit(1); });
    server.listen(port, '0.0.0.0', async () => {
      // find the address people can type: the host's SERVER_IP when it is public, otherwise the outside IP
      let ip = '';
      try { ip = bkPublicIpv4(process.env.SERVER_IP) || ''; } catch (_) {}
      if (!ip) {
        for (const u of ['https://api.ipify.org?format=text', 'https://ifconfig.me/ip']) {
          try { const r = await axios.get(u, { timeout: 3000 }); const v = String(r.data || '').trim(); if (/^[0-9a-f:.]{3,45}$/i.test(v)) { ip = v; break; } } catch (_) { /* offline: shown as YOUR-IP below */ }
        }
      }
      const pp = '/' + String(NX_CFG.panelPath || 'noxen').replace(/^\//, '');
      const dom = String((NX_CFG && NX_CFG.domain) || '').trim();
      console.log('\n==============================================================');
      console.log('  NOXEN is not set up yet.');
      console.log('  1) Open this server\'s web address in your browser');
      console.log('  2) Enter this setup code:  ' + code);
      console.log('  3) the ip panel :  http://' + (ip ? (ip.includes(':') ? '[' + ip + ']' : ip) : 'YOUR-IP') + ':' + port + pp);
      if (dom) console.log('  4) the domain   :  https://' + dom + pp);
      console.log('  Listening on port ' + port + '. A domain must forward to THIS port,');
      console.log('  otherwise it shows "Bad Gateway".');
      console.log('==============================================================\n');
    });
  });
}

async function bootstrap() {
  NxMem.start(); // memory guard
  NX_CFG = buildConfig(BK_CONFIG);
  const cmd = process.argv[2];
  const dataDir = NX_CFG.paths.dataDir;
  const nodeDir = path.join(dataDir, 'node');
  if (cmd === 'reset') { try { fs.unlinkSync(NX_ROLE_FILE()); console.log('Role cleared. Start again to see the setup page.'); } catch (_) { console.log('Nothing to reset.'); } process.exit(0); }
  if (cmd === 'export' || cmd === 'status') { const r = nxReadRole(); runNode({ cmd, join: r && r.join, port: NX_CFG.publicPort, dataDir: nodeDir }); process.exit(0); }
  let role = nxReadRole();
  if (!role) {
    // an existing server (data from before the setup page existed) simply stays a main server
    const legacy = ['noxen.json', 'auth.json', 'state.json'].some((f) => { try { return fs.existsSync(path.join(dataDir, f)); } catch (_) { return false; } });
    // AUTO_SETUP=primary skips the first-visit setup page (the installer uses it together with NOXEN_PASSWORD)
    if (legacy || /^(1|true|yes|primary|main)$/i.test(String(process.env.AUTO_SETUP || ''))) { role = { role: 'primary' }; try { nxWriteRole(role); } catch (_) {} } else role = await nxWizard(NX_CFG.publicPort);
  }
  if (role.role === 'node') { Logger.info('Role: extra LOCATION of ' + role.join.u); return runNode({ join: role.join, port: NX_CFG.publicPort, dataDir: nodeDir }); }
  return startGate(BK_CONFIG);
}

// --- Auto-start execution ---
if (require.main === module) {
  bootstrap().catch((err) => {
    console.error('[FATAL] Failed to start NOXEN:', err);
    process.exit(1);
  });
}

module.exports = {
  BK_CONFIG,
  startGate
};
