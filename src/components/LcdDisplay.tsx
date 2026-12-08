import React from 'react';
import type { ControlState, ProductionStats } from '../types/simulation';

interface LcdDisplayProps {
  stats: ProductionStats;
  controlState: ControlState;
  maxHeightMm: number;
  isRunning: boolean;
}

export const LcdDisplay: React.FC<LcdDisplayProps> = ({
  stats,
  controlState,
  maxHeightMm,
  isRunning,
}) => {
  const line1 = `P:${String(stats.passCount).padStart(3, '0')} R:${String(
    stats.rejectCount
  ).padStart(3, '0')} ${stats.acceptanceRate.toFixed(0).padStart(3, ' ')}%`;
  const stateShort = controlState.slice(0, 7).padEnd(7, ' ');
  const runChar = isRunning ? 'RUN' : 'IDL';
  const line2 = `${runChar} ${stateShort} <${maxHeightMm}mm`;

  return (
    <div className="rounded-lg border border-slate-300 bg-slate-900 p-2.5 shadow-inner">
      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
        <span className="font-mono">lcd_counter_node</span>
        <span>16x2 Character Display</span>
      </div>
      <div className="rounded border border-emerald-950/80 bg-[#132A1E] px-3 py-2 font-mono text-[13px] leading-5 tracking-[0.08em] text-[#6EE7B7] select-all">
        <div className="whitespace-pre tabular-nums">{line1}</div>
        <div className="whitespace-pre tabular-nums text-[#34D399]">{line2}</div>
      </div>
    </div>
  );
};
