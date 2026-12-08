import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { LcdDisplay } from './components/LcdDisplay';
import { RosGraphPanel } from './components/RosGraphPanel';
import { SystemScopePanel } from './components/SystemScopePanel';
import { WorkcellCanvas3D } from './components/WorkcellCanvas3D';
import { ConveyorSimulationEngine } from './simulation/conveyorEngine';
import type { CameraPreset, SimulationSnapshot } from './types/simulation';

type WorkspaceTab = 'workcell' | 'ros2' | 'scope';
type RailTab = 'log' | 'graph';

export default function App() {
  const engine = useMemo(() => new ConveyorSimulationEngine(), []);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot>(() => engine.getSnapshot());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workcell');
  const [railTab, setRailTab] = useState<RailTab>('log');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [controlsCollapsed, setControlsCollapsed] = useState(false);

  // Acceptance check tracking state
  const [sawMultipleFeed, setSawMultipleFeed] = useState(false);
  const [sawPausedMotion, setSawPausedMotion] = useState(false);
  const [sawLowLimitReject, setSawLowLimitReject] = useState(false);
  const wasRunningRef = useRef(false);

  const handleSnapshot = useCallback((next: SimulationSnapshot) => {
    setSnapshot(next);
    if (next.stats.totalInspected >= 2 && next.autoFeed) {
      setSawMultipleFeed(true);
    }
    if (wasRunningRef.current && !next.isRunning) {
      setSawPausedMotion(true);
    }
    wasRunningRef.current = next.isRunning;

    if (
      next.maxHeightMm <= 42 &&
      next.parts.some(
        (p) =>
          p.decision === 'REJECT' &&
          (p.reason === 'Over-Height' || p.reason === 'Over-Height & Color Defect')
      )
    ) {
      setSawLowLimitReject(true);
    }
  }, []);

  // Keyboard shortcut 'H' to toggle bottom control dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setControlsCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const syncNow = () => setSnapshot(engine.getSnapshot());

  const handleToggleLine = () => {
    engine.toggleRunning();
    syncNow();
  };

  const handleSpawnGood = () => {
    engine.spawnPart('good');
    syncNow();
  };

  const handleSpawnDefective = () => {
    engine.spawnPart('defective');
    syncNow();
  };

  const handleToggleAutoFeed = () => {
    engine.setAutoFeed(!snapshot.autoFeed);
    syncNow();
  };

  const handleSpeedChange = (val: number) => {
    engine.setBeltSpeed(val);
    syncNow();
  };

  const handleMaxHeightChange = (val: number) => {
    engine.setMaxHeight(val);
    syncNow();
  };

  const handleReset = () => {
    engine.resetCounters();
    syncNow();
  };

  const handleCameraSelect = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((t) => t + 1);
  };

  const activePart = snapshot.activePartId
    ? snapshot.parts.find((p) => p.id === snapshot.activePartId)
    : undefined;

  const stateBadgeStyle = (() => {
    switch (snapshot.controlState) {
      case 'MEASURING':
        return 'text-sky-700 bg-sky-50 border-sky-200';
      case 'CLASSIFYING':
        return 'text-indigo-700 bg-indigo-50 border-indigo-200';
      case 'PICKING':
        return 'text-amber-700 bg-amber-50 border-amber-200';
      case 'PLACING':
        return 'text-emerald-700 bg-emerald-50 border-emerald-200';
      default:
        return 'text-slate-700 bg-slate-100 border-slate-200';
    }
  })();

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#F4F6F8] text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Automated Sorting Conveyor
        </span>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('workcell')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'workcell'
                ? 'border-sky-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            3D Workcell
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ros2')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ros2'
                ? 'border-sky-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            ROS 2 Architecture
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('scope')}
            className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'scope'
                ? 'border-sky-600 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Project Scope
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleToggleLine}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              snapshot.isRunning
                ? 'bg-amber-600 text-white hover:bg-amber-700'
                : 'bg-sky-600 text-white hover:bg-sky-700'
            }`}
          >
            {snapshot.isRunning ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                Pause Line
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                Start Line
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Keep 3D Canvas mounted to preserve simulation state across tabs */}
        <div
          className={
            activeTab === 'workcell'
              ? 'flex-1 min-h-[460px] lg:min-h-0 relative overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-200'
              : 'hidden'
          }
        >
          <WorkcellCanvas3D
            engine={engine}
            cameraPreset={cameraPreset}
            cameraTrigger={cameraTrigger}
            onSnapshot={handleSnapshot}
          />

          {/* Top-Left Live Control State & Active Part Readout (Solid backing, no backdrop-blur over WebGL) */}
          <div className="pointer-events-none absolute top-4 left-4 flex flex-col gap-2 max-w-[300px]">
            <div className="pointer-events-auto rounded-lg border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[11px] font-medium text-slate-500">
                  Control State
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${stateBadgeStyle}`}
                >
                  <Activity className="w-3 h-3" />
                  {snapshot.controlState}
                </span>
              </div>

              {activePart ? (
                <div className="mt-2 pt-2 border-t border-slate-100 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      {activePart.id}
                    </span>
                    <span
                      className={`font-mono font-semibold ${
                        activePart.decision === 'PASS'
                          ? 'text-emerald-700'
                          : activePart.decision === 'REJECT'
                            ? 'text-red-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {activePart.decision}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
                    <span>{activePart.heightMm} mm</span>
                    <span aria-hidden="true">·</span>
                    <span>color: {activePart.colorCondition}</span>
                  </div>
                  {activePart.reason && (
                    <div className="text-[11px] text-slate-500">
                      {activePart.reason}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-1.5 text-[11px] text-slate-500">
                  Drag to orbit · Scroll to zoom · {snapshot.parts.length} parts in cell
                </div>
              )}
            </div>
          </div>

          {/* Top-Right Camera Presets */}
          <div className="absolute top-4 right-4 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'portal', label: 'X-Ray Portal' },
                { id: 'pick', label: 'Pick Station' },
                { id: 'top', label: 'Top Plan' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => handleCameraSelect(cam.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  cameraPreset === cam.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
          <div
            className={`absolute left-1/2 -translate-x-1/2 bottom-4 transition-transform duration-200 ease-out flex flex-col items-center ${
              controlsCollapsed ? 'translate-y-[calc(100%-32px)]' : 'translate-y-0'
            }`}
          >
            <button
              type="button"
              onClick={() => setControlsCollapsed((c) => !c)}
              className="mb-1.5 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 shadow-sm cursor-pointer"
            >
              {controlsCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Show Controls
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Hide Controls
                </>
              )}
            </button>

            <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-sm max-w-[92vw]">
              <button
                type="button"
                onClick={handleToggleLine}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  snapshot.isRunning
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'bg-sky-600 text-white hover:bg-sky-700'
                }`}
              >
                {snapshot.isRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Stop
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Start
                  </>
                )}
              </button>

              <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

              <button
                type="button"
                onClick={handleSpawnGood}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Good Part
              </button>

              <button
                type="button"
                onClick={handleSpawnDefective}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-800 hover:bg-red-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Defective Part
              </button>

              <button
                type="button"
                onClick={handleToggleAutoFeed}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  snapshot.autoFeed
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Auto-Feed: {snapshot.autoFeed ? 'On' : 'Off'}
              </button>

              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Right Engineering Inspector Rail (shown in Workcell tab) */}
        {activeTab === 'workcell' && (
          <aside className="w-full lg:w-[410px] xl:w-[430px] shrink-0 bg-white flex flex-col min-h-0 overflow-y-auto">
            {/* Production Summary & 16x2 LCD */}
            <section className="p-4 border-b border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Production Summary
                </h2>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  Total {snapshot.stats.totalInspected}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div className="rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Pass
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                    {snapshot.stats.passCount}
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-red-600" />
                    Reject
                  </div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-red-700 tabular-nums">
                    {snapshot.stats.rejectCount}
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500">Accept</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {snapshot.stats.acceptanceRate.toFixed(0)}%
                  </div>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                  <div className="text-[11px] text-slate-500">Rate</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {snapshot.stats.throughputPpm}
                    <span className="text-[10px] font-normal text-slate-500">/m</span>
                  </div>
                </div>
              </div>

              <LcdDisplay
                stats={snapshot.stats}
                controlState={snapshot.controlState}
                maxHeightMm={snapshot.maxHeightMm}
                isRunning={snapshot.isRunning}
              />
            </section>

            {/* Inspection & Belt Sliders */}
            <section className="p-4 border-b border-slate-200 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="max-height-slider" className="font-medium text-slate-800">
                    Maximum Height Limit
                  </label>
                  <span className="font-mono font-semibold text-sky-700 tabular-nums">
                    {snapshot.maxHeightMm} mm
                  </span>
                </div>
                <input
                  id="max-height-slider"
                  type="range"
                  min={30}
                  max={70}
                  step={1}
                  value={snapshot.maxHeightMm}
                  onChange={(e) => handleMaxHeightChange(Number(e.target.value))}
                  className="precision-slider w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-1">
                  <span>30 mm</span>
                  <span>50 mm</span>
                  <span>70 mm</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="belt-speed-slider" className="font-medium text-slate-800">
                    Belt Speed
                  </label>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {snapshot.beltSpeedMps.toFixed(2)} m/s
                  </span>
                </div>
                <input
                  id="belt-speed-slider"
                  type="range"
                  min={0.25}
                  max={1.0}
                  step={0.05}
                  value={snapshot.beltSpeedMps}
                  onChange={(e) => handleSpeedChange(Number(e.target.value))}
                  className="precision-slider w-full"
                />
                <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-1">
                  <span>0.25 m/s</span>
                  <span>0.65 m/s</span>
                  <span>1.00 m/s</span>
                </div>
              </div>

              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 leading-relaxed">
                <strong className="font-semibold text-slate-900">Acceptance Rule:</strong>{' '}
                Passes only when simulated color is acceptable and height ≤{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {snapshot.maxHeightMm} mm
                </span>
                .
              </p>
            </section>

            {/* Event Log / Compact Live ROS 2 Graph */}
            <section className="flex-1 min-h-[260px] flex flex-col p-4">
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRailTab('log')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      railTab === 'log'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Event Log
                  </button>
                  <button
                    type="button"
                    onClick={() => setRailTab('graph')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      railTab === 'graph'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ROS 2 Topic Flow
                  </button>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {snapshot.logs.length} events
                </span>
              </div>

              {railTab === 'log' ? (
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 pr-1">
                  {snapshot.logs.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      No events recorded yet. Start the line or inject a part.
                    </div>
                  ) : (
                    snapshot.logs.map((entry) => (
                      <div key={entry.id} className="py-2 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
                          <div className="flex items-center gap-1.5">
                            <span>{entry.timestamp}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                entry.outcome === 'pass'
                                  ? 'text-emerald-700 font-semibold'
                                  : entry.outcome === 'reject'
                                    ? 'text-red-700 font-semibold'
                                    : 'text-slate-700 font-medium'
                              }
                            >
                              {entry.station}
                            </span>
                          </div>
                          {entry.topic && (
                            <span className="text-sky-700 truncate max-w-[140px]">
                              {entry.topic}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-slate-700 leading-snug">
                          {entry.message}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto">
                  <RosGraphPanel snapshot={snapshot} compact />
                </div>
              )}
            </section>
          </aside>
        )}

        {/* Full ROS 2 Architecture Tab */}
        {activeTab === 'ros2' && (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="max-w-6xl mx-auto">
              <RosGraphPanel snapshot={snapshot} />
            </div>
          </div>
        )}

        {/* Project Scope & Acceptance Checks Tab */}
        {activeTab === 'scope' && (
          <div className="flex-1 overflow-y-auto p-6">
            <SystemScopePanel
              snapshot={snapshot}
              sawMultipleFeed={sawMultipleFeed}
              sawPausedMotion={sawPausedMotion}
              sawLowLimitReject={sawLowLimitReject}
            />
          </div>
        )}
      </main>
    </div>
  );
}
