import { useEffect, useState } from 'react';

const STEP_MS = 50;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A figure on split-flap tiles. When `value` changes (and on mount, when `settle` is set) the digits
 * cycle and land left to right, the way a departures board settles. Reduced motion shows the value at once.
 */
export function Flap({ value, settle = false }: { value: string; settle?: boolean }) {
  const still = reducedMotion();
  const [shown, setShown] = useState(settle && !still ? scramble(value, 0) : value);
  const [from, setFrom] = useState(settle && !still ? '' : value);

  useEffect(() => {
    if (value === from || still) return;
    let step = 0;
    const id = setInterval(() => {
      step++;
      setShown(scramble(value, step));
      if (step >= value.length + 3) {
        clearInterval(id);
        setFrom(value);
      }
    }, STEP_MS);
    return () => clearInterval(id);
  }, [value, from, still]);

  return (
    <span className="flap flap-lg" aria-hidden="true">
      {(still ? value : shown).split('').map((ch, i) =>
        /\d/.test(ch) ? (
          <span className="flap-cell" key={`${i}-${ch}`}>
            {ch}
          </span>
        ) : (
          <span className="flap-sep" key={i}>
            {ch}
          </span>
        ),
      )}
    </span>
  );
}

/** Digit i has landed once step passes i + 3; until then it shows a passing digit. */
function scramble(value: string, step: number): string {
  return value.replace(/\d/g, (digit, i: number) => (step > i + 3 ? digit : String((Number(digit) + step + i) % 10)));
}
