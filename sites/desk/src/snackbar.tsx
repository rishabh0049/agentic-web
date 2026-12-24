import { useEffect, useRef, type PointerEvent } from 'react';

import type { Notice } from './use-run.ts';

const SUCCESS_MS = 6000;
const SWIPE_PX = 80;

/** A message at the bottom of the screen. Success leaves by itself; an error waits to be read. */
export function Snackbar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const start = useRef<number | null>(null);

  useEffect(() => {
    if (notice.kind !== 'ok') return;
    const timer = setTimeout(onClose, SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [notice, onClose]);

  const drag = (event: PointerEvent<HTMLParagraphElement>) => {
    if (start.current === null) return;
    event.currentTarget.style.transform = `translateX(${event.clientX - start.current}px)`;
  };
  const release = (event: PointerEvent<HTMLParagraphElement>) => {
    if (start.current === null) return;
    const moved = Math.abs(event.clientX - start.current);
    start.current = null;
    if (moved > SWIPE_PX) onClose();
    else event.currentTarget.style.transform = '';
  };

  return (
    <p
      className={`banner ${notice.kind === 'ok' ? 'good' : 'bad'}`}
      onPointerDown={(e) => {
        start.current = e.clientX;
      }}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      <span>{notice.text}</span>
      <button type="button" className="button quiet" onClick={onClose}>
        Dismiss
      </button>
    </p>
  );
}
