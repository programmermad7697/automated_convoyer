export type ControlState =
  | 'IDLE'
  | 'MEASURING'
  | 'CLASSIFYING'
  | 'PICKING'
  | 'PLACING';

export type ColorCondition = 'acceptable' | 'defective';

export type InspectionDecision = 'PENDING' | 'PASS' | 'REJECT';

export type RejectReason =
  | 'Spec Compliant'
  | 'Over-Height'
  | 'Color Defect'
  | 'Over-Height & Color Defect';

export type PartStage =
  | 'ON_BELT'
  | 'AT_PICK_STOP'
  | 'IN_GRIPPER'
  | 'IN_PASS_BIN'
  | 'IN_REJECT_BIN';

export interface SimPart {
  id: string;
  seq: number;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  heightMm: number; // Simulated height in mm (24 - 72 mm)
  colorCondition: ColorCondition;
  visualColorHex: string;
  spawnKind: 'good' | 'defective' | 'auto';
  measuredBySensor1: boolean;
  classified: boolean;
  decision: InspectionDecision;
  reason: RejectReason | null;
  triggeredSensor2: boolean;
  stage: PartStage;
  binSlotIndex: number;
}

export type RosNodeId =
  | 'sensor_1_node'
  | 'inspection_node'
  | 'conveyor_node'
  | 'sensor_2_node'
  | 'pick_place_node'
  | 'lcd_counter_node';

export type RosTopicName =
  | '/part/detected'
  | '/inspection/result'
  | '/conveyor/cmd_vel'
  | '/arm/pick_place'
  | '/line/counts';

export interface RosTopicPulse {
  id: string;
  topic: RosTopicName;
  from: RosNodeId;
  to: RosNodeId | 'motor_driver';
  payloadSummary: string;
  payloadJson: Record<string, string | number | boolean>;
  createdAtMs: number;
  severity: 'info' | 'pass' | 'reject';
}

export interface LogEntry {
  id: string;
  timestamp: string;
  partId: string;
  station: 'FEED' | 'SENSOR_1' | 'INSPECT' | 'SENSOR_2' | 'ROBOT' | 'COUNTER' | 'LINE';
  topic?: RosTopicName;
  message: string;
  outcome?: 'pass' | 'reject' | 'neutral';
}

export interface ProductionStats {
  passCount: number;
  rejectCount: number;
  totalInspected: number;
  acceptanceRate: number;
  throughputPpm: number;
  completedTimestamps: number[];
}

export type CameraPreset = 'overview' | 'portal' | 'pick' | 'top';

export type ArmPhase =
  | 'READY'
  | 'APPROACH_PART'
  | 'CLOSE_GRIPPER'
  | 'LIFT_PART'
  | 'CARRY_TO_BIN'
  | 'LOWER_TO_BIN'
  | 'RELEASE_PART'
  | 'RETURN_READY';

export interface ArmPoseState {
  phase: ArmPhase;
  phaseProgress: number; // 0..1
  targetPartId: string | null;
  targetBin: 'PASS' | 'REJECT' | null;
  gripperOpen: number; // 0 (closed) .. 1 (open)
  effectorPos: { x: number; y: number; z: number };
}

export interface SimulationSnapshot {
  isRunning: boolean;
  autoFeed: boolean;
  beltSpeedMps: number; // 0.25 .. 1.00 m/s
  maxHeightMm: number; // 30 .. 70 mm
  controlState: ControlState;
  beltOffset: number;
  parts: SimPart[];
  activePartId: string | null;
  arm: ArmPoseState;
  stats: ProductionStats;
  logs: LogEntry[];
  activePulses: RosTopicPulse[];
  latestPayloads: Partial<Record<RosTopicName, RosTopicPulse>>;
  activeNodes: Partial<Record<RosNodeId, number>>; // node -> expiry timestamp ms
}
