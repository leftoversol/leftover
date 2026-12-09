import { useContext } from 'react';
import { lamports, sol } from './format.ts';
import { LamportsContext } from './units.ts';

/** An amount in SOL, or in lamports when the reader switched units. The exact lamports are always on hover. */
export function Amount({ value, unit = true }: { value: bigint; unit?: boolean }) {
  const inLamports = useContext(LamportsContext);
  const exact = `${lamports(value)} lamports`;
  return (
    <span className="amount" title={inLamports ? `${sol(value, 9)} SOL` : exact}>
      {inLamports ? lamports(value) : sol(value)}
      {unit && <span className="unit">{inLamports ? ' lamports' : ' SOL'}</span>}
    </span>
  );
}
