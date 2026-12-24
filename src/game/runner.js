// Runs learner code in a throwaway Web Worker so an infinite loop cannot freeze the page.
const worker = () => {
  const post = self.postMessage.bind(self);
  self.window = self; // classic-script questions may mention window
  const show = (v, depth = 0, seen = new Set()) => {
    if (typeof v === 'string') return depth ? `'${v}'` : v;
    if (typeof v === 'function') return `[Function: ${v.name || '(anonymous)'}]`;
    if (typeof v === 'bigint') return `${v}n`;
    if (Object.is(v, -0)) return '-0';
    if (!v || typeof v !== 'object') return String(v);
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (v instanceof Date || v instanceof RegExp) return String(v);
    if (v instanceof Promise) return 'Promise { <pending or settled> }';
    if (v instanceof WeakMap || v instanceof WeakSet) return `${v.constructor.name} { <items unknown> }`;
    if (seen.has(v)) return '[Circular]';
    if (depth > 4) return '[Object]';
    seen.add(v);
    const next = (x) => show(x, depth + 1, seen);
    const wrap = (open, parts, close) => (parts.length ? `${open} ${parts.join(', ')} ${close}` : `${open}${close}`);
    let out;
    if (Array.isArray(v)) {
      const parts = [];
      let holes = 0;
      const flush = () => { if (holes) parts.push(`<${holes} empty item${holes > 1 ? 's' : ''}>`); holes = 0; };
      for (let i = 0; i < v.length; i++) {
        if (!(i in v)) holes++;
        else { flush(); parts.push(next(v[i])); }
      }
      flush();
      out = wrap('[', parts, ']');
    }
    else if (v instanceof Map) out = `Map(${v.size}) ${wrap('{', [...v].map(([k, x]) => `${next(k)} => ${next(x)}`), '}')}`;
    else if (v instanceof Set) out = `Set(${v.size}) ${wrap('{', [...v].map(next), '}')}`;
    else {
      const name = Object.getPrototypeOf(v)?.constructor?.name;
      const body = wrap('{', Object.keys(v).map((k) => `${k}: ${next(v[k])}`), '}');
      out = name && name !== 'Object' ? `${name} ${body}` : body;
    }
    seen.delete(v);
    return out;
  };
  let count = 0;
  const log = (...args) => {
    if (count++ < 500) post({ type: 'log', line: args.map((a) => show(a)).join(' ') });
  };
  console.log = console.info = console.warn = console.error = log;
  const fail = (e) => post({ type: 'log', line: e?.name ? `${e.name}: ${e.message}` : `Uncaught ${show(e)}` });
  self.onunhandledrejection = (e) => { e.preventDefault(); fail(e.reason); };
  self.onerror = (e) => { fail({ name: 'Error', message: e.message ?? String(e) }); return true; };
  self.onmessage = (e) => {
    try {
      (0, eval)(e.data); // sloppy global script, same semantics as the quiz verifier
    } catch (err) {
      post({ type: 'log', line: err?.name ? `${err.name}: ${err.message}` : `Uncaught ${show(err)}`, crash: true });
    }
    post({ type: 'ran' }); // the synchronous part finished, so this was not an endless loop
  };
};

export function runCode(code, onLine, { timeout = 3000, until } = {}) {
  const url = URL.createObjectURL(new Blob([`(${worker.toString()})()`], { type: 'text/javascript' }));
  const w = new Worker(url);
  let done;
  let ran = false;
  const finished = new Promise((resolve) => {
    const stop = (timedOut) => {
      clearTimeout(timer);
      w.terminate();
      URL.revokeObjectURL(url);
      resolve({ timedOut, stuck: timedOut && !ran });
    };
    const timer = setTimeout(() => stop(true), timeout);
    done = () => stop(false);
    w.onmessage = ({ data }) => {
      if (data.type === 'ran') { ran = true; return; }
      onLine(data.line);
      if (until?.(data.line, data.crash)) done();
    };
  });
  w.postMessage(code);
  return { finished, stop: () => done() };
}

export const forgeProgram = (impl, tests) => `${impl}
;(async () => {
  const assert = (c, m) => { if (!c) throw new Error(m || 'assert failed'); };
${tests}
})().then(() => console.log('__PASS__'), (e) => console.log('__FAIL__ ' + e.message));`;
