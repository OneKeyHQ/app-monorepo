// Points at elements and keeps what is said about them. It keeps them by the page's path, which is the same for every story, so
// each story's own are put there while it is open.
import { useLayoutEffect, useState } from 'react';

import { Agentation } from 'agentation';

const HERE = `feedback-annotations-${globalThis.location.pathname}`;
const move = (from: string, to: string) => {
  const notes = localStorage.getItem(from);
  if (notes === null) localStorage.removeItem(to);
  else localStorage.setItem(to, notes);
};

export function Notes({ story }: { story: string }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const own = `desktop-notes-${story}`;
    move(own, HERE);
    setReady(true);
    const keep = () => move(HERE, own);
    globalThis.addEventListener('pagehide', keep);
    return () => {
      globalThis.removeEventListener('pagehide', keep);
      keep();
    };
  }, [story]);
  return ready ? <Agentation /> : null;
}
