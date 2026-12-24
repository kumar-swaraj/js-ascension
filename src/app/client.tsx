'use client';

import dynamic from 'next/dynamic';

// The game reads localStorage, WebAudio and the window as it renders, so it runs in the browser only.
const Root = dynamic(() => import('../Root.tsx'), { ssr: false });

export const Client = () => <Root />;
