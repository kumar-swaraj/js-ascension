import type { ReactNode } from 'react';

const TOKEN = /(\/\/.*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|typeof|instanceof|delete|void|in|of|try|catch|finally|throw|async|await|yield|import|export|default|static|get|set)\b|\b(true|false|null|undefined|NaN|Infinity|\d[\d_.]*n?)\b/g;
const KINDS = ['comment', 'string', 'keyword', 'literal'];

export function highlight(code: string) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of code.matchAll(TOKEN)) {
    out.push(code.slice(last, m.index));
    const kind = KINDS[m.slice(1).findIndex((g) => g !== undefined)];
    out.push(<span key={m.index} className={`tk-${kind}`}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(code.slice(last));
  return out;
}

export const Code = ({ children }: { children: string }) => (
  <pre className="code"><code>{highlight(children)}</code></pre>
);

// Renders `inline code` inside question and explanation text.
export const Rich = ({ text }: { text: string }) =>
  String(text).split(/`([^`]+)`/g).map((part, i) => (i % 2 ? <code key={i} className="inline">{part}</code> : part));
