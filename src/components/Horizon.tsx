import type { ReactNode } from 'react';

// The skyline of each realm on the path, drawn as flat shapes like the worlds in Scene. They are picked by
// position, so nothing here says what a realm is called.
const SKYLINES: Record<number, ReactNode> = {
  1: (
    <>
      <circle className="sun" cx="182" cy="30" r="13" />
      <path className="far" d="M0 96V64L34 38L58 56L92 24L132 62L160 46L196 66L220 50L240 60V96Z" />
      <path className="near" d="M0 96V78L40 68L70 72L80 44L88 72L130 80L180 70L240 82V96Z" />
    </>
  ),
  2: (
    <>
      <circle className="sun" cx="52" cy="28" r="11" />
      <path className="far" d="M0 96V66H26V40H44V66H70V52H84V24H100V52H142V34H164V66H190V46H208V66H240V96Z" />
      <path className="near" d="M0 96V80H60L76 62H104L112 46H132L140 62H168L184 80H240V96Z" />
    </>
  ),
  3: (
    <>
      <circle className="sun" cx="120" cy="34" r="15" />
      <path className="far" d="M8 72L40 42L54 52L68 30L104 72ZM136 72L170 36L184 48L198 40L232 72Z" />
      <path className="near" d="M0 96V74C40 68 80 82 120 76C160 70 200 82 240 74V96Z" />
    </>
  ),
};

export const Horizon = ({ order }: { order: number }) => (
  <svg className="horizon-art" viewBox="0 0 240 96" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    {SKYLINES[order] ?? SKYLINES[1]}
  </svg>
);

// Past the sealed gate: one faint peak running off the edge.
export const FarPeak = () => (
  <svg className="horizon-art faint" viewBox="0 0 240 96" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    <path d="M92 96L150 58L170 70L222 26L280 64V96Z" />
  </svg>
);
