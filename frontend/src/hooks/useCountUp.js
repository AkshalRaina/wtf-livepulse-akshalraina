// Animates a number from its previous value to the new one (400ms, ease-out),
// so KPI values glide instead of jumping (assignment §7.2).
import { useEffect, useRef, useState } from 'react';

const DURATION_MS = 400;

export function useCountUp(target) {
  const [value, setValue] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    const start = performance.now();
    let frame;

    const step = (now) => {
      const t = Math.min((now - start) / DURATION_MS, 1);
      const eased = 1 - (1 - t) ** 3;
      const current = from + (target - from) * eased;
      setValue(current);
      fromRef.current = current;
      if (t < 1) frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return value;
}
