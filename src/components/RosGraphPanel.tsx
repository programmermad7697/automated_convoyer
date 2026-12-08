import React, { useMemo, useState } from 'react';
import { ROS_NODES, ROS_TOPICS } from '../simulation/rosArchitecture';
import type {
  RosNodeId,
  RosTopicName,
  SimulationSnapshot,
} from '../types/simulation';

interface RosGraphPanelProps {
  snapshot: SimulationSnapshot;
  compact?: boolean;
}

interface EdgeCoord {
  topic: RosTopicName;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  labelX: number;
  labelY: number;
}

const MOTOR_TARGET = { x: 735, y: 365 };

export const RosGraphPanel: React.FC<RosGraphPanelProps> = ({
  snapshot,
  compact = false,
}) => {
  const [selectedNode, setSelectedNode] = useState<RosNodeId | null>('inspection_node');
  const [selectedTopic, setSelectedTopic] = useState<RosTopicName | null>(null);

  const nowPerf = performance.now();

  const edges: EdgeCoord[] = useMemo(() => {
    const nodeMap = new Map(ROS_NODES.map((n) => [n.id, n]));
    return ROS_TOPICS.map((t) => {
      const src = nodeMap.get(t.from)!;
      const dst = t.to === 'motor_driver' ? MOTOR_TARGET : nodeMap.get(t.to)!;
      const midX = (src.x + dst.x) / 2;
      const midY = (src.y + dst.y) / 2;
      return {
        topic: t.topic,
        fromX: src.x,
        fromY: src.y,
        toX: dst.x,
        toY: dst.y,
        labelX: midX,
        labelY: midY - 12,
      };
    });
  }, []);

  const activeTopicInfo = selectedTopic
    ? ROS_TOPICS.find((t) => t.topic === selectedTopic)
    : null;
  const activeNodeInfo = selectedNode
    ? ROS_NODES.find((n) => n.id === selectedNode)
    : null;

  const latestTopicPulse = selectedTopic
    ? snapshot.latestPayloads[selectedTopic]
    : activeNodeInfo?.publishes[0]
      ? snapshot.latestPayloads[activeNodeInfo.publishes[0]]
      : undefined;

  return (
    <div className="flex flex-col gap-4 h-full">
      <div className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              ROS 2 Publisher / Subscriber Topology
            </h3>
            <p className="text-xs text-slate-500">
              Illustrative browser graph · Select any node or topic to inspect its role and latest payload
            </p>
          </div>
          {!compact && (
            <span className="text-xs text-slate-500 font-mono">
              6 nodes · 5 topics · simulated traffic
            </span>
          )}
        </div>

        <div className="w-full overflow-hidden rounded border border-slate-100 bg-[#F8FAFC]">
          <svg
            viewBox="0 0 880 420"
            className={`w-full ${compact ? 'h-56' : 'h-[360px]'} select-none`}
            role="img"
            aria-label="ROS 2 Node and Topic Architecture Graph"
          >
            <defs>
              <marker
                id="arrow-idle"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
              </marker>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284C7" />
              </marker>
            </defs>

            {/* Topic Edges */}
            {edges.map((edge) => {
              const pulses = snapshot.activePulses.filter((p) => p.topic === edge.topic);
              const isSelected = selectedTopic === edge.topic;
              const hasPulse = pulses.length > 0;

              // Shorten line slightly so arrow stops cleanly at node box border
              const dx = edge.toX - edge.fromX;
              const dy = edge.toY - edge.fromY;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const x1 = edge.fromX + ux * 86;
              const y1 = edge.fromY + uy * 26;
              const x2 = edge.toX - ux * 86;
              const y2 = edge.toY - uy * 26;

              return (
                <g
                  key={edge.topic}
                  className="cursor-pointer"
                  onClick={() => {
                    setSelectedTopic(edge.topic);
                    setSelectedNode(null);
                  }}
                >
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={isSelected ? '#0284C7' : hasPulse ? '#0EA5E9' : '#CBD5E1'}
                    strokeWidth={isSelected || hasPulse ? 2.5 : 1.75}
                    markerEnd={hasPulse || isSelected ? 'url(#arrow-active)' : 'url(#arrow-idle)'}
                  />
                  {/* Clickable topic label */}
                  <rect
                    x={edge.labelX - 66}
                    y={edge.labelY - 10}
                    width={132}
                    height={20}
                    rx={4}
                    fill={isSelected ? '#E0F2FE' : '#FFFFFF'}
                    stroke={isSelected ? '#0284C7' : '#E2E8F0'}
                    strokeWidth={1}
                  />
                  <text
                    x={edge.labelX}
                    y={edge.labelY + 3}
                    textAnchor="middle"
                    className="font-mono text-[10.5px]"
                    fill={isSelected ? '#0369A1' : '#334155'}
                  >
                    {edge.topic}
                  </text>

                  {/* Animated message pulses */}
                  {pulses.map((pulse) => {
                    const age = Math.min(1, Math.max(0, (nowPerf - pulse.createdAtMs) / 900));
                    const px = x1 + (x2 - x1) * age;
                    const py = y1 + (y2 - y1) * age;
                    const fill =
                      pulse.severity === 'pass'
                        ? '#059669'
                        : pulse.severity === 'reject'
                          ? '#DC2626'
                          : '#0284C7';
                    return (
                      <circle
                        key={pulse.id}
                        cx={px}
                        cy={py}
                        r={5.5}
                        fill={fill}
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                        opacity={1 - age * 0.25}
                      />
                    );
                  })}
                </g>
              );
            })}

            {/* 6 ROS 2 Nodes */}
            {ROS_NODES.map((node) => {
              const isActive = (snapshot.activeNodes[node.id] ?? 0) > nowPerf;
              const isSelected = selectedNode === node.id;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x - 84}, ${node.y - 26})`}
                  className="cursor-pointer"
                  onClick={() => {
                    setSelectedNode(node.id);
                    setSelectedTopic(null);
                  }}
                >
                  <rect
                    width={168}
                    height={52}
                    rx={8}
                    fill={isSelected ? '#F0F9FF' : '#FFFFFF'}
                    stroke={isSelected ? '#0284C7' : isActive ? '#0EA5E9' : '#CBD5E1'}
                    strokeWidth={isSelected || isActive ? 2 : 1.25}
                  />
                  <text
                    x={84}
                    y={22}
                    textAnchor="middle"
                    className="font-mono text-[11.5px] font-semibold"
                    fill="#0F172A"
                  >
                    {node.label}
                  </text>
                  <text
                    x={84}
                    y={39}
                    textAnchor="middle"
                    className="text-[10px]"
                    fill={isActive ? '#0284C7' : '#64748B'}
                  >
                    {isActive ? 'Publishing / Active' : 'ROS 2 Node'}
                  </text>
                </g>
              );
            })}

            {/* Downstream Motor Interface Box */}
            <g transform={`translate(${MOTOR_TARGET.x - 80}, ${MOTOR_TARGET.y - 24})`}>
              <rect
                width={160}
                height={48}
                rx={8}
                fill="#F1F5F9"
                stroke="#CBD5E1"
                strokeDasharray="4 3"
                strokeWidth={1.25}
              />
              <text
                x={80}
                y={21}
                textAnchor="middle"
                className="font-mono text-[11px] font-medium"
                fill="#334155"
              >
                motor_interface
              </text>
              <text
                x={80}
                y={36}
                textAnchor="middle"
                className="text-[10px]"
                fill="#64748B"
              >
                L293D / Belt Drive
              </text>
            </g>
          </svg>
        </div>
      </div>

      {/* Selected Node or Topic Inspector */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
        {activeTopicInfo ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-sky-700">
                {activeTopicInfo.topic}
              </span>
              <span className="font-mono text-slate-500">
                {activeTopicInfo.msgType}
              </span>
            </div>
            <p className="text-slate-700 leading-relaxed">
              {activeTopicInfo.description}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
              <span>
                Route: <span className="font-mono text-slate-900">{activeTopicInfo.from}</span> →{' '}
                <span className="font-mono text-slate-900">{activeTopicInfo.toLabel}</span>
              </span>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-800 overflow-x-auto">
              {latestTopicPulse
                ? JSON.stringify(latestTopicPulse.payloadJson, null, 2)
                : `Waiting for simulated traffic on ${activeTopicInfo.topic}...`}
            </div>
          </div>
        ) : activeNodeInfo ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-slate-900">
                {activeNodeInfo.label}
              </span>
              <span className="text-slate-500">
                {activeNodeInfo.publishes.length > 0
                  ? `Publishes ${activeNodeInfo.publishes.join(', ')}`
                  : `Subscribes ${activeNodeInfo.subscribes.join(', ')}`}
              </span>
            </div>
            <p className="text-slate-700 leading-relaxed">{activeNodeInfo.role}</p>
            <div className="text-slate-500">
              Hardware mapping: <span className="text-slate-800">{activeNodeInfo.hardwareEquivalent}</span>
            </div>
            {latestTopicPulse && (
              <div className="rounded border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-800 overflow-x-auto">
                {JSON.stringify(latestTopicPulse.payloadJson, null, 2)}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {!compact && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <h4 className="text-sm font-semibold text-slate-900 mb-2">
              Proposed Topic Contract
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Topic</th>
                    <th className="py-2 pr-3 font-medium">Producer → Consumer</th>
                    <th className="py-2 font-medium">Simulated Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ROS_TOPICS.map((t) => (
                    <tr
                      key={t.topic}
                      onClick={() => {
                        setSelectedTopic(t.topic);
                        setSelectedNode(null);
                      }}
                      className="cursor-pointer hover:bg-slate-50 transition-colors"
                    >
                      <td className="py-2 pr-3 font-mono font-medium text-sky-700 whitespace-nowrap">
                        {t.topic}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-700 whitespace-nowrap">
                        {t.from} → {t.toLabel}
                      </td>
                      <td className="py-2 text-slate-600">{t.examplePayload}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5 text-xs text-slate-700 leading-relaxed">
            <h4 className="text-sm font-semibold text-slate-900">
              Hardware Migration & ROS 2 Notes
            </h4>
            <p>
              For production deployment, the pick-and-place cycle should report explicit completion or fault feedback using a <strong className="font-semibold text-slate-900">ROS 2 Action</strong> rather than a fire-and-forget topic trigger, while fast sensor updates and line counts remain standard publisher/subscriber topics.
            </p>
            <p>
              The original physical concept pairs an <strong className="font-semibold text-slate-900">Arduino Uno</strong>, <strong className="font-semibold text-slate-900">L293D</strong> motor driver, two optical/height sensors, and a <strong className="font-semibold text-slate-900">16×2 LCD</strong>. Upgrading to an articulated pick-and-place arm requires verified reach, joint motion control, and assessing MCU memory before adopting a <strong className="font-semibold text-slate-900">micro-ROS</strong> Agent bridge.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
