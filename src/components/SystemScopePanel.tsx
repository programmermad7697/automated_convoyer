import React from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import type { ControlState, SimulationSnapshot } from '../types/simulation';

interface SystemScopePanelProps {
  snapshot: SimulationSnapshot;
  sawMultipleFeed: boolean;
  sawPausedMotion: boolean;
  sawLowLimitReject: boolean;
}

const PART_FLOW_STEPS = [
  {
    step: '1',
    station: 'Feed and measure',
    action:
      'A manual or automatically generated part enters the belt. Sensor 1 marks the inspection point and associates synthetic color and height values.',
  },
  {
    step: '2',
    station: 'Classify',
    action:
      'Inspection logic compares the part against the selected maximum height limit and color condition, assigning PASS or REJECT before Sensor 2.',
  },
  {
    step: '3',
    station: 'Trigger and pick',
    action:
      'Sensor 2 detects arrival at the pick position. The belt pauses while the robot gripper moves to the part, closes, and lifts it clear.',
  },
  {
    step: '4',
    station: 'Place and count',
    action:
      'The arm carries the part to the Pass or Reject bin, updates counters, acceptance rate, throughput, and event log, then returns to ready pose.',
  },
];

const CONTROL_STATES: Array<{ state: ControlState; description: string }> = [
  {
    state: 'IDLE',
    description: 'Wait for the conveyor start command. A first part is seeded when the line starts.',
  },
  {
    state: 'MEASURING',
    description: 'Track the moving part through Sensor 1 and record its simulated inspection attributes.',
  },
  {
    state: 'CLASSIFYING',
    description: 'Apply the color and height rule and hold the result for downstream handling.',
  },
  {
    state: 'PICKING',
    description: 'At Sensor 2, move the gripper to the part and begin the pickup animation.',
  },
  {
    state: 'PLACING',
    description: 'Carry the part to the selected bin, increment the relevant count, and return to ready pose.',
  },
];

export const SystemScopePanel: React.FC<SystemScopePanelProps> = ({
  snapshot,
  sawMultipleFeed,
  sawPausedMotion,
  sawLowLimitReject,
}) => {
  const hasPickAndPlace = snapshot.stats.totalInspected >= 1;
  const hasLoggedEvents = snapshot.logs.some((l) => l.station === 'ROBOT');

  const checks = [
    {
      title: 'Continuous feed & pause',
      passed: sawMultipleFeed && sawPausedMotion,
      detail:
        'Start the line with Auto-Feed enabled so multiple parts appear over time, then pause the line to verify belt motion halts.',
    },
    {
      title: 'Height & defect classification',
      passed: sawLowLimitReject,
      detail:
        'Lower the Maximum Height Limit slider (e.g. 30–35 mm) and confirm over-height or color-defective parts route to the Reject bin.',
    },
    {
      title: 'Pick and place sequence',
      passed: hasPickAndPlace,
      detail:
        'Observe the two-link gripper approach, close, lift, carry to the target bin, release, and return before counters increment.',
    },
    {
      title: 'Interface & event log sync',
      passed: hasLoggedEvents,
      detail:
        'Confirm the Event Log records Sensor 1 inspection, Sensor 2 trigger, bin placement, and matching LCD counter totals.',
    },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* Header summary */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Workcell Sequence, Boundaries & Acceptance Checks
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-3xl">
              Browser-based visual model of an industrial quality-control sorting cell. The X-ray tunnel serves as an inspection portal metaphor, and the two-link arm follows a prescribed kinematic transfer path rather than full six-axis dynamics.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">
            Active State: <strong className="text-slate-900">{snapshot.controlState}</strong>
          </span>
        </div>
      </div>

      {/* Live Acceptance Checks */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          Interactive Acceptance Checks
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {checks.map((c) => (
            <div
              key={c.title}
              className={`rounded-md border p-3.5 transition-colors ${
                c.passed
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-center gap-2">
                {c.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className="text-sm font-medium text-slate-900">{c.title}</span>
                <span
                  className={`ml-auto font-mono text-[11px] ${
                    c.passed ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {c.passed ? 'VERIFIED' : 'PENDING'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed pl-6">
                {c.detail}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Part flow & Control states */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Four-Step Part Flow
          </h3>
          <div className="divide-y divide-slate-100">
            {PART_FLOW_STEPS.map((row) => (
              <div key={row.step} className="py-3 first:pt-0 last:pb-0 flex gap-3">
                <span className="font-mono text-xs font-semibold text-sky-700 w-5 shrink-0 pt-0.5">
                  0{row.step}
                </span>
                <div>
                  <div className="text-xs font-semibold text-slate-900">{row.station}</div>
                  <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{row.action}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Control State Machine
          </h3>
          <div className="divide-y divide-slate-100">
            {CONTROL_STATES.map((row) => {
              const isCurrent = snapshot.controlState === row.state;
              return (
                <div
                  key={row.state}
                  className={`py-2.5 px-2.5 -mx-2.5 rounded transition-colors flex items-start gap-3 ${
                    isCurrent ? 'bg-sky-50' : ''
                  }`}
                >
                  <span
                    className={`font-mono text-xs font-semibold w-28 shrink-0 ${
                      isCurrent ? 'text-sky-700' : 'text-slate-700'
                    }`}
                  >
                    {row.state}
                  </span>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {row.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* System Boundary */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900 mb-3">
          System Boundary & Implementation Layers
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4 font-medium">Layer</th>
                <th className="py-2 font-medium">Scope Represented</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-900 whitespace-nowrap">
                  Physical concept
                </td>
                <td className="py-2.5">
                  Arduino-class conveyor control, L293D motor driver, upstream/downstream sensing, 16x2 LCD readout, and robotic pick-and-place cell.
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-900 whitespace-nowrap">
                  Browser simulation
                </td>
                <td className="py-2.5">
                  Interactive 3D perspective viewport, operator controls, synthetic parts, live counters, event log, and animated ROS 2 style node graph.
                </td>
              </tr>
              <tr>
                <td className="py-2.5 pr-4 font-semibold text-slate-900 whitespace-nowrap">
                  ROS 2 implementation
                </td>
                <td className="py-2.5">
                  Proposed six-node and five-topic software decomposition. No live ROS 2 middleware, hardware drivers, or DDS transport runs in the browser.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
