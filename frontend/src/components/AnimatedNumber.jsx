// A number that counts smoothly to its new value. format() turns it into text.
import { useCountUp } from '../hooks/useCountUp';

export function AnimatedNumber({ value, format = (n) => Math.round(n).toLocaleString('en-IN'), ...props }) {
  const shown = useCountUp(Number(value) || 0);
  return <span {...props}>{format(shown)}</span>;
}
