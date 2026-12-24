import { useEffect, useRef, useState, type PointerEvent } from 'react';

import type { Notice } from './use-run.ts';

const SUCCESS_MS = 6000;
/** Longer when there is something to press. */
const ACTION_MS = 10_000;
const SWIPE_PX = 80;

/** A message at the bottom of the screen. Success leaves by itself; an error waits to be read. */
export function Snackbar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const start = useRef<number | null>(null);

  /** Not taken away while someone is on it. */
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (notice.kind !== 'ok' || held) return;
    const timer = setTimeout(onClose, notice.action ? ACTION_MS : SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [notice, onClose, held]);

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
        if (!(e.target as Element).closest('button')) start.current = e.clientX;
      }}
      onPointerMove={drag}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={(e) => {
        setHeld(false);
        release(e);
      }}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>{notice.text}</span>
      {notice.action && (
        <button
          type="button"
          className="button quiet"
          // The button just pressed is gone, so the keyboard lands on the way back.
          autoFocus
          onClick={() => {
            onClose();
            notice.action?.run();
          }}
        >
          {notice.action.label}
        </button>
      )}
      <button type="button" className="button quiet" onClick={onClose}>
        Dismiss
      </button>
    </p>
  );
}
