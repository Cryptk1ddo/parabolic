/**
 * Runs an exported Android bundle (`expo export --no-bytecode --source-maps`) in Node, against stand-ins for the
 * native modules, and counts the modules whose code actually runs. Run with `npm run perf:bundle && npm run
 * perf:startup`, or `node apps/mobile/test/perf/startup-run.cjs <export folder>` for another export (`--dev` too).
 *
 * Two points are counted. "First screen" is the first commit with more than 20 native views. "Settled" is 1.5 s
 * after the app is started, by when the pages beside Home are built. A static count cannot give either: with
 * inline requires, what runs depends on which functions are called.
 *
 * The launch is that of a phone already set up: the SQLite stand-in holds a settings row and `onboarded: true`,
 * and every table is empty. An empty database would land on setup, and Home would not be measured.
 *
 * Exits 1 when the app logs an error or Home does not render. It does not prove anything about a phone: the native
 * side here answers every call with nothing.
 */
const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const vm = require('node:vm');
const acorn = require('acorn');
const { SourceMapConsumer } = require('source-map');

const repo = resolve(__dirname, '../../../..');
const defaultDir = join(repo, 'apps/mobile/dist/perf');
const dir = resolve(process.argv[2] ?? defaultDir);
const SETTLE_MS = 1500;
/** Text only Home draws, so an error screen with many views does not pass for it. */
const HOME_TEXT = 'Open Activity';

const jsDir = join(dir, '_expo/static/js/android');
const file = readdirSync(jsDir).find(f => f.endsWith('.js'));
if (!file) throw new Error(`no bundle in ${jsDir}`);
const code = readFileSync(join(jsDir, file), 'utf8');

// Size and source path of every module. A module can span lines, so lines are gathered until the next one starts.
function readModules() {
  const mapFile = join(jsDir, `${file}.map`);
  const map = existsSync(mapFile) ? new SourceMapConsumer(JSON.parse(readFileSync(mapFile, 'utf8'))) : null;
  const lines = code.split('\n');
  const starts = lines.map((l, i) => (/^(__d\(|__r\(|\/\/# )/.test(l) ? i : -1)).filter(i => i >= 0);
  const modules = new Map();
  starts.forEach((i, n) => {
    const first = lines[i];
    if (!first.startsWith('__d(')) return;
    const text = lines.slice(i, starts[n + 1] ?? lines.length).join('\n');
    const [, id, , verboseName] = acorn.parse(text, { ecmaVersion: 'latest' }).body[0].expression.arguments;
    // A --dev export names each module itself, from the app's folder; a release export needs the source map.
    let path = typeof verboseName?.value === 'string' ? join(repo, 'apps/mobile', verboseName.value) : null;
    for (const column of [40, 80, 160, 400, 1200]) {
      if (path || !map) break;
      path = map.originalPositionFor({ line: i + 1, column: Math.min(column, first.length - 1) }).source;
    }
    modules.set(id.value, { bytes: text.length, path: path ?? '(unknown)' });
  });
  return modules;
}

const rel = p => p.replace(/^.*?\/parabolic\//, '').replace(/^\/+/, '');
const isApp = m => /(^|\/)(apps\/mobile\/src|packages\/[a-z]+\/src)\//.test(rel(m.path));
function packageOf(m) {
  const r = rel(m.path);
  const dependency = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(r);
  if (dependency) return dependency[1];
  return isApp(m) ? /(apps\/mobile|packages\/[a-z]+)/.exec(r)[1] : '(other)';
}

const errors = [];
const fail = (where, e) => errors.push(`${where}: ${String(e?.stack ?? e).slice(0, 700)}`);

/** A stand-in that accepts any property or call. Calls answer with `answer()`, by default nothing. */
function anything(known = {}, answer = () => undefined) {
  const target = function () {};
  const cache = new Map(Object.entries(known));
  return new Proxy(target, {
    get(_, key) {
      if (cache.has(key)) return cache.get(key);
      if (key === Symbol.toPrimitive) return () => 0;
      if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') return undefined;
      if (key === 'prototype') return target.prototype;
      if (key === 'length') return 0;
      const value = anything({}, answer);
      cache.set(key, value);
      return value;
    },
    set(_, key, value) { cache.set(key, value); return true; },
    has: () => true,
    apply: () => answer(),
    construct: () => ({}),
  });
}

const subscription = () => ({ remove() {} });

/** The globals fixed below are the one thing this runner itself makes React Native complain about. */
const ownDoing = message => /^Failed to set polyfill\. \w+ is not configurable/.test(message);
const logged = (where, message) => { if (!ownDoing(message)) fail(where, message); };

/**
 * What the encrypted database of a set-up phone with no records answers, by the question asked. Writes are accepted
 * and forgotten. Anything not named here finds nothing.
 */
function rowsFor(sql) {
  if (sql.startsWith('PRAGMA cipher_version')) return [{ cipher_version: '4' }];
  if (sql.startsWith('PRAGMA user_version')) return [{ user_version: 0 }];
  if (sql.startsWith("SELECT 1 FROM meta WHERE key = 'settings'")) return [{ 1: 1 }];
  if (sql.startsWith('SELECT key, value FROM meta')) return [{ key: 'onboarded', value: 'true' }];
  if (sql.startsWith('SELECT count(*)')) return [{ n: 0 }];
  return [];
}

/** expo-sqlite's native module, as far as opening, loading and saving use it. */
function sqliteModule() {
  return {
    defaultDatabaseDirectory: '/data',
    ensureDatabasePathExistsAsync: async () => {},
    NativeDatabase: class {
      async initAsync() {}
      async execAsync() {}
      async closeAsync() {}
      async prepareAsync(statement, sql) { statement.rows = rowsFor(sql.trim()); }
    },
    NativeStatement: class {
      async runAsync() { return { lastInsertRowId: 0, changes: 0, firstRowValues: this.rows[0] ? Object.values(this.rows[0]) : null }; }
      async getColumnNamesAsync() { return Object.keys(this.rows[0] ?? {}); }
      async getAllAsync() { return this.rows.slice(1).map(r => Object.values(r)); }
      async finalizeAsync() {}
    },
  };
}

function createContext(onCommit) {
  const g = {
    console: {
      log() {}, info() {}, warn() {}, debug() {},
      error: (...a) => logged('console.error', a.map(x => String(x?.stack ?? x)).join(' ')),
    },
    // React Native swaps in its own console, which writes here; 3 is the error level.
    nativeLoggingHook: (message, level) => { if (level >= 3) logged('logged error', message); },
    performance, TextEncoder, TextDecoder, atob, btoa, URL, AbortController, process: undefined,
    HermesInternal: { hasPromise: () => true, getRuntimeProperties: () => ({}), enablePromiseRejectionTracker() {}, concat: String.prototype.concat },
    RN$Bridgeless: true,
  };
  g.global = g.globalThis = g.window = g.self = g;
  // New Architecture installs these for UIManager.getViewManagerConfig; expo-router asks it for a masked view.
  g.RN$LegacyInterop_UIManager_getConstants = () => ({});
  g.RN$LegacyInterop_UIManager_getConstantsForViewManager = () => null;
  g.RN$LegacyInterop_UIManager_getDefaultEventTypes = () => ({});

  // A --dev bundle asks whether its debugging views exist.
  g.__nativeComponentRegistry__hasComponent = () => true;

  // Fixed before React Native loads, so it keeps Node's timers and promises instead of installing native ones.
  const timers = {
    setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate, queueMicrotask, Promise,
    requestAnimationFrame: cb => setTimeout(() => cb(performance.now()), 4),
    cancelAnimationFrame: clearTimeout,
  };
  for (const [name, value] of Object.entries(timers)) Object.defineProperty(g, name, { value, configurable: false, writable: false });

  const screen = { width: 1080, height: 2400, scale: 2.6, fontScale: 1, densityDpi: 420 };
  const metrics = { insets: { top: 24, left: 0, right: 0, bottom: 24 }, frame: { x: 0, y: 0, width: 411, height: 914 } };
  const constants = {
    PlatformConstants: { isTesting: false, Version: 35, Release: '15', reactNativeVersion: { major: 0, minor: 88, patch: 1 }, uiMode: 'normal', Brand: 'g', Model: 'p', Manufacturer: 'g', Fingerprint: '', Serial: '', ServerHost: '' },
    DeviceInfo: { Dimensions: { windowPhysicalPixels: screen, screenPhysicalPixels: screen } },
    RNCSafeAreaContext: { initialWindowMetrics: metrics },
    SourceCode: { scriptURL: 'http://localhost/' },
    I18nManager: { isRTL: false, doLeftAndRightSwapInRTL: true },
  };
  const reported = name => data => fail(`ExceptionsManager.${name}`, data?.message ?? data);
  const turbo = {
    NativePerformanceCxx: { getReactNativeStartupTiming: () => ({}), now: () => performance.now(), timeOrigin: () => 0 },
    IntentAndroid: { getInitialURL: () => Promise.resolve('parabolic:///') },
    NativeMicrotasksCxx: { queueMicrotask: f => queueMicrotask(f) },
    NativeIdleCallbacksCxx: { requestIdleCallback: f => setTimeout(() => f({ didTimeout: false, timeRemaining: () => 10 }), 20), cancelIdleCallback() {} },
    Timing: { createTimer() {}, deleteTimer() {}, setSendIdleEvents() {} },
    ExceptionsManager: { reportException: reported('reportException'), reportFatalException: reported('reportFatalException'), reportSoftException() {} },
  };
  const turboCache = new Map();
  g.__turboModuleProxy = name => {
    if (!turboCache.has(name)) turboCache.set(name, anything({ ...turbo[name], getConstants: () => constants[name] ?? {}, addListener() {}, removeListeners() {} }));
    return turboCache.get(name);
  };
  g.nativeModuleProxy = new Proxy({}, { get: (_, name) => g.__turboModuleProxy(name) });

  const callable = {};
  g.RN$registerCallableModule = (name, get) => { callable[name] = get; };

  let sendEvent = () => {};
  const views = {};
  const texts = new Set();
  g.nativeFabricUIManager = anything({
    createNode(tag, name, root, props, handle) {
      views[name] = (views[name] ?? 0) + 1;
      if (name === 'RCTRawText' && props?.text) texts.add(props.text);
      // The router draws nothing until the safe area has reported its size.
      if (name === 'RNCSafeAreaProvider') setTimeout(() => { try { sendEvent(handle, 'topInsetsChange', metrics); } catch (e) { fail('insets event', e); } }, 5);
      return {};
    },
    cloneNode: () => ({}), cloneNodeWithNewChildren: () => ({}), cloneNodeWithNewProps: () => ({}), cloneNodeWithNewChildrenAndProps: () => ({}),
    createChildSet: () => [], appendChild: a => a, appendChildToSet() {},
    completeRoot: () => onCommit(views.RCTView ?? 0),
    registerEventHandler: handler => { sendEvent = handler; },
    unstable_getCurrentEventPriority: () => 16,
    unstable_DefaultEventPriority: 16, unstable_DiscreteEventPriority: 1, unstable_ContinuousEventPriority: 8, unstable_IdleEventPriority: 0,
    measure: (node, cb) => cb(0, 0, 400, 800, 0, 0),
    getRelativeLayoutMetrics: () => ({}),
  });
  // A callback that returns a function has more to do, and is run again.
  const schedule = (priority, callback) => {
    const task = { cancelled: false };
    const run = f => setTimeout(() => {
      if (task.cancelled) return;
      try { const next = f(false); if (typeof next === 'function') run(next); } catch (e) { fail('scheduler', e); }
    }, 0);
    run(callback);
    return task;
  };
  g.nativeRuntimeScheduler = anything({
    unstable_scheduleCallback: schedule,
    unstable_cancelCallback: task => { if (task) task.cancelled = true; },
    unstable_shouldYield: () => false, unstable_requestPaint() {}, unstable_now: () => performance.now(), unstable_getCurrentPriorityLevel: () => 3,
    unstable_ImmediatePriority: 1, unstable_UserBlockingPriority: 2, unstable_NormalPriority: 3, unstable_LowPriority: 4, unstable_IdlePriority: 5,
  });

  class Emitter {
    addListener() { return subscription(); }
    removeListener() {}
    removeAllListeners() {}
    emit() {}
    listenerCount() { return 0; }
  }
  const expoKnown = {
    ExpoLinking: { getLinkingURL: () => 'parabolic:///', addListener: subscription },
    ExponentConstants: { addListener: subscription, manifest: {}, executionEnvironment: 'bare' },
    ExpoSQLite: sqliteModule(),
    // The database key is already there, so none has to be made.
    ExpoSecureStore: { getValueWithKeyAsync: async name => (name === 'parabolic.db.key' ? '00'.repeat(32) : null) },
  };
  const expoCache = new Map();
  g.expo = anything({
    EventEmitter: Emitter,
    NativeModule: class extends Emitter {},
    SharedObject: class extends Emitter {},
    SharedRef: class extends Emitter {},
    getViewConfig: () => ({ validAttributes: {}, directEventTypes: {} }),
    modules: new Proxy({}, {
      get(_, name) {
        if (typeof name !== 'string') return undefined;
        if (!expoCache.has(name)) expoCache.set(name, anything(expoKnown[name] ?? { addListener: subscription }));
        return expoCache.get(name);
      },
      has: () => true,
    }),
  });
  // These two are asked for objects they then hold on to.
  // A --dev bundle checks the styles that shared values feed, so a value read from the UI thread has to be a number.
  g.__workletsModuleProxy = anything({ runOnUISync: () => 1 }, () => ({}));
  g.__reanimatedModuleProxy = anything({}, () => ({}));

  return { g, callable, texts };
}

const modules = readModules();
const ran = new Set();
let firstScreen = null;

const { g, callable, texts } = createContext(viewCount => {
  if (!firstScreen && viewCount > 20) firstScreen = new Set(ran);
});

// Wrap Metro's `__d` as the prelude assigns it, to note when each factory runs.
let define;
const wrappedDefine = (factory, id, ...rest) => define((...args) => {
  ran.add(id);
  try { return factory.apply(g, args); } catch (e) { fail(`module ${id} ${modules.get(id)?.path}`, e); throw e; }
}, id, ...rest);
Object.defineProperty(g, '__d', { get: () => (define ? wrappedDefine : undefined), set: f => { define = f; }, configurable: true });

process.on('uncaughtException', e => fail('uncaught', e));
process.on('unhandledRejection', e => fail('unhandled rejection', e));

const kb = n => Math.round(n / 1024);
function measure(ids) {
  const list = [...ids].map(id => modules.get(id)).filter(Boolean);
  const sum = xs => kb(xs.reduce((n, m) => n + m.bytes, 0));
  const byPackage = new Map();
  for (const m of list) byPackage.set(packageOf(m), [...(byPackage.get(packageOf(m)) ?? []), m]);
  return {
    kb: sum(list), modules: list.length,
    appKb: sum(list.filter(isApp)), appModules: list.filter(isApp).length,
    packages: [...byPackage].map(([name, xs]) => ({ name, kb: sum(xs), modules: xs.length })).sort((a, b) => b.kb - a.kb || a.name.localeCompare(b.name)),
  };
}

function finish() {
  if (!firstScreen) errors.push('Home did not render: no commit with more than 20 views');
  else if (!texts.has(HOME_TEXT)) errors.push(`Home did not render: no "${HOME_TEXT}" text`);
  const report = {
    bundle: { kb: kb(code.length), modules: modules.size },
    firstScreen: measure(firstScreen ?? []),
    settled: measure(ran),
  };
  if (dir === defaultDir) {
    mkdirSync(join(repo, 'docs/perf'), { recursive: true });
    writeFileSync(join(repo, 'docs/perf/startup-latest.json'), `${JSON.stringify(report, null, 2)}\n`);
  }
  const short = ({ packages, ...totals }) => ({ ...totals, largest: packages.slice(0, 8).map(p => `${p.name} ${p.kb}`).join(', ') });
  console.log(JSON.stringify({ bundle: report.bundle, firstScreen: short(report.firstScreen), settled: short(report.settled) }, null, 2));
  if (errors.length) console.error(`\n${errors.length} error(s):\n${errors.slice(0, 10).join('\n\n')}`);
  process.exit(errors.length ? 1 : 0);
}

vm.createContext(g);
try {
  vm.runInContext(code, g, { filename: file });
  const registry = callable.AppRegistry?.();
  if (!registry) throw new Error('the bundle registered no AppRegistry');
  registry.runApplication('main', { rootTag: 11, initialProps: {}, fabric: true });
  setTimeout(finish, SETTLE_MS);
} catch (e) {
  fail('start', e);
  finish();
}
