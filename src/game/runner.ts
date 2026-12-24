// Runs learner code in a throwaway Web Worker so an infinite loop cannot freeze the page.
/* eslint-disable @typescript-eslint/no-explicit-any -- learner values can be anything */
const worker = () => {
  const scope = self as any; // worker globals, which the page's DOM types do not describe
  const post: (data: unknown) => void = scope.postMessage.bind(scope);
  scope.window = scope; // classic-script questions may mention window
  const show = (v: any, depth = 0, seen = new Set<unknown>()): string => {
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
    const next = (x: unknown) => show(x, depth + 1, seen);
    const wrap = (open: string, parts: string[], close: string) => (parts.length ? `${open} ${parts.join(', ')} ${close}` : `${open}${close}`);
    let out: string;
    if (Array.isArray(v)) {
      const parts: string[] = [];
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
  const log = (...args: unknown[]) => {
    if (count++ < 500) post({ type: 'log', line: args.map((a) => show(a)).join(' ') });
  };
  console.log = console.info = console.warn = console.error = log;
  const fail = (e: any) => post({ type: 'log', line: e?.name ? `${e.name}: ${e.message}` : `Uncaught ${show(e)}` });
  scope.onunhandledrejection = (e: any) => { e.preventDefault(); fail(e.reason); };
  scope.onerror = (e: any) => { fail({ name: 'Error', message: e.message ?? String(e) }); return true; };
  scope.onmessage = (e: any) => {
    try {
      (0, eval)(e.data); // sloppy global script, same semantics as the quiz verifier
    } catch (err: any) {
      post({ type: 'log', line: err?.name ? `${err.name}: ${err.message}` : `Uncaught ${show(err)}`, crash: true });
    }
    post({ type: 'ran' }); // the synchronous part finished, so this was not an endless loop
  };
};

/* eslint-enable @typescript-eslint/no-explicit-any */

export function runCode(code: string, onLine: (line: string) => void, { timeout = 3000, until }: { timeout?: number; until?: (line: string, crash?: boolean) => boolean } = {}) {
  const url = URL.createObjectURL(new Blob([`(${worker.toString()})()`], { type: 'text/javascript' }));
  const w = new Worker(url);
  let done: () => void;
  let ran = false;
  const finished = new Promise<{ timedOut: boolean; stuck: boolean }>((resolve) => {
    const stop = (timedOut: boolean) => {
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

export const forgeProgram = (impl: string, tests: string) => `${impl}
;(async () => {
  const assert = (c, m) => { if (!c) throw new Error(m || 'assert failed'); };
${tests}
})().then(() => console.log('__PASS__'), (e) => console.log('__FAIL__ ' + e.message));`;
