import type {
  ArmPoseState,
  ColorCondition,
  ControlState,
  LogEntry,
  RejectReason,
  RosNodeId,
  RosTopicName,
  RosTopicPulse,
  SimPart,
  SimulationSnapshot,
} from '../types/simulation';

// Shared 3D world geometry constants (meters)
export const BELT_START_X = -3.7;
export const BELT_END_X = 3.05;
export const BELT_TOP_Y = 0.86;
export const BELT_WIDTH = 0.92;

export const SENSOR_1_X = -1.45;
export const PORTAL_HALF_LEN = 0.72;
export const SENSOR_2_X = 1.85;

export const ROBOT_BASE_X = 1.85;
export const ROBOT_BASE_Z = -1.35;
export const ROBOT_SHOULDER_Y = 1.18;
export const ROBOT_L1 = 1.18;
export const ROBOT_L2 = 1.12;

export const PASS_BIN_POS = { x: 3.15, y: 0.42, z: -1.0 };
export const REJECT_BIN_POS = { x: 0.55, y: 0.42, z: -1.0 };
export const ARM_READY_POS = { x: 1.85, y: 1.82, z: -0.28 };

export function mmToWorldHeight(heightMm: number): number {
  return Math.max(0.18, Math.min(0.75, heightMm * 0.0095));
}

export function solveTwoLinkArmIK(
  targetX: number,
  targetY: number,
  targetZ: number
): { yaw: number; q1: number; q2: number; wristPitch: number } {
  const dx = targetX - ROBOT_BASE_X;
  const dz = targetZ - ROBOT_BASE_Z;
  const yaw = Math.atan2(dx, dz); // 0 points along +Z

  const r = Math.max(0.28, Math.hypot(dx, dz));
  const dy = targetY - ROBOT_SHOULDER_Y;
  const maxReach = ROBOT_L1 + ROBOT_L2 - 0.04;
  const minReach = 0.3;
  const d = Math.min(maxReach, Math.max(minReach, Math.hypot(r, dy)));

  const cosQ2 =
    (d * d - ROBOT_L1 * ROBOT_L1 - ROBOT_L2 * ROBOT_L2) /
    (2 * ROBOT_L1 * ROBOT_L2);
  const clampedCos = Math.max(-0.999, Math.min(0.999, cosQ2));
  const q2 = -Math.acos(clampedCos); // elbow-up configuration

  const q1 =
    Math.atan2(dy, r) -
    Math.atan2(ROBOT_L2 * Math.sin(q2), ROBOT_L1 + ROBOT_L2 * Math.cos(q2));

  // Keep gripper vertical pointing downward (-Y)
  const wristPitch = -(q1 + q2) - Math.PI / 2;

  return { yaw, q1, q2, wristPitch };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function formatTime(nowMs: number): string {
  const d = new Date(nowMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export class ConveyorSimulationEngine {
  private isRunning = false;
  private autoFeed = true;
  private beltSpeedMps = 0.65;
  private maxHeightMm = 50;
  private controlState: ControlState = 'IDLE';
  private beltOffset = 0;

  private parts: SimPart[] = [];
  private nextPartSeq = 1;
  private defectiveToggle = 0;
  private autoFeedTimer = 0;

  private arm: ArmPoseState = {
    phase: 'READY',
    phaseProgress: 0,
    targetPartId: null,
    targetBin: null,
    gripperOpen: 1,
    effectorPos: { ...ARM_READY_POS },
  };

  private passCount = 0;
  private rejectCount = 0;
  private completedTimestamps: number[] = [];
  private logs: LogEntry[] = [];
  private activePulses: RosTopicPulse[] = [];
  private latestPayloads: Partial<Record<RosTopicName, RosTopicPulse>> = {};
  private activeNodes: Partial<Record<RosNodeId, number>> = {};

  private passBinSlot = 0;
  private rejectBinSlot = 0;
  private simTimeMs = Date.now();
  private pulseSeq = 1;
  private logSeq = 1;

  constructor() {
    this.addLog({
      partId: 'SYSTEM',
      station: 'LINE',
      message: 'Workcell initialized in IDLE state. Press Start Conveyor to begin.',
      outcome: 'neutral',
    });
  }

  private addLog(entry: Omit<LogEntry, 'id' | 'timestamp'>): void {
    this.logs.unshift({
      ...entry,
      id: `log-${this.logSeq++}`,
      timestamp: formatTime(Date.now()),
    });
    if (this.logs.length > 60) {
      this.logs.length = 60;
    }
  }

  private emitPulse(
    topic: RosTopicName,
    from: RosNodeId,
    to: RosNodeId | 'motor_driver',
    payloadSummary: string,
    payloadJson: Record<string, string | number | boolean>,
    severity: 'info' | 'pass' | 'reject' = 'info'
  ): void {
    const now = performance.now();
    const pulse: RosTopicPulse = {
      id: `pulse-${this.pulseSeq++}`,
      topic,
      from,
      to,
      payloadSummary,
      payloadJson,
      createdAtMs: now,
      severity,
    };
    this.activePulses.push(pulse);
    if (this.activePulses.length > 18) {
      this.activePulses.shift();
    }
    this.latestPayloads[topic] = pulse;
    this.activeNodes[from] = now + 750;
    if (to !== 'motor_driver') {
      this.activeNodes[to] = now + 900;
    }
  }

  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    // Seed first part immediately when starting with an empty belt (per report Table 2)
    const activeOnBelt = this.parts.filter(
      (p) => p.stage === 'ON_BELT' || p.stage === 'AT_PICK_STOP'
    );
    if (activeOnBelt.length === 0) {
      this.spawnPart('good', true);
      this.autoFeedTimer = 0;
    }

    this.emitPulse(
      '/conveyor/cmd_vel',
      'conveyor_node',
      'motor_driver',
      `RUN · ${this.beltSpeedMps.toFixed(2)} m/s`,
      {
        running: true,
        linear_x_mps: Number(this.beltSpeedMps.toFixed(2)),
        pick_hold: false,
      },
      'info'
    );

    this.addLog({
      partId: 'LINE',
      station: 'LINE',
      topic: '/conveyor/cmd_vel',
      message: `Conveyor started at ${this.beltSpeedMps.toFixed(2)} m/s.`,
      outcome: 'neutral',
    });
  }

  public stop(): void {
    if (!this.isRunning) return;
    this.isRunning = false;
    if (this.arm.phase === 'READY') {
      this.controlState = 'IDLE';
    }

    this.emitPulse(
      '/conveyor/cmd_vel',
      'conveyor_node',
      'motor_driver',
      'STOP · 0.00 m/s',
      {
        running: false,
        linear_x_mps: 0,
        pick_hold: false,
      },
      'info'
    );

    this.addLog({
      partId: 'LINE',
      station: 'LINE',
      topic: '/conveyor/cmd_vel',
      message: 'Conveyor paused by operator.',
      outcome: 'neutral',
    });
  }

  public toggleRunning(): void {
    if (this.isRunning) this.stop();
    else this.start();
  }

  public setAutoFeed(enabled: boolean): void {
    this.autoFeed = enabled;
    this.addLog({
      partId: 'FEED',
      station: 'FEED',
      message: enabled
        ? 'Automatic mixed-stream feed enabled.'
        : 'Automatic feed disabled (manual part injection only).',
      outcome: 'neutral',
    });
  }

  public setBeltSpeed(speedMps: number): void {
    this.beltSpeedMps = Math.max(0.25, Math.min(1.0, speedMps));
    this.emitPulse(
      '/conveyor/cmd_vel',
      'conveyor_node',
      'motor_driver',
      `${this.isRunning ? 'RUN' : 'IDLE'} · ${this.beltSpeedMps.toFixed(2)} m/s`,
      {
        running: this.isRunning,
        linear_x_mps: Number(this.beltSpeedMps.toFixed(2)),
        pick_hold: this.arm.phase === 'APPROACH_PART' || this.arm.phase === 'CLOSE_GRIPPER',
      },
      'info'
    );
  }

  public setMaxHeight(maxMm: number): void {
    this.maxHeightMm = Math.max(30, Math.min(70, Math.round(maxMm)));
  }

  public resetCounters(): void {
    this.passCount = 0;
    this.rejectCount = 0;
    this.completedTimestamps = [];
    this.passBinSlot = 0;
    this.rejectBinSlot = 0;
    // Remove parts already placed in bins so bins visually clear
    this.parts = this.parts.filter(
      (p) => p.stage !== 'IN_PASS_BIN' && p.stage !== 'IN_REJECT_BIN'
    );
    this.logs = [];
    this.emitPulse(
      '/line/counts',
      'pick_place_node',
      'lcd_counter_node',
      'RESET · Pass 0 / Reject 0',
      {
        pass_count: 0,
        reject_count: 0,
        acceptance_rate_pct: 0,
      },
      'info'
    );
    this.addLog({
      partId: 'SYSTEM',
      station: 'COUNTER',
      topic: '/line/counts',
      message: 'Shift counters, bin contents, and event log reset.',
      outcome: 'neutral',
    });
  }

  public spawnPart(kind: 'good' | 'defective' | 'auto', forceAtStart = false): boolean {
    // Prevent overlapping parts near the feed entry
    const nearEntry = this.parts.some(
      (p) => p.stage === 'ON_BELT' && p.x < BELT_START_X + 1.05
    );
    if (nearEntry && !forceAtStart) {
      return false;
    }

    // If conveyor is idle and user manually clicks Good Part or Defective Part, auto-start line for immediate feedback
    if (!this.isRunning && kind !== 'auto') {
      this.isRunning = true;
      this.emitPulse(
        '/conveyor/cmd_vel',
        'conveyor_node',
        'motor_driver',
        `RUN · ${this.beltSpeedMps.toFixed(2)} m/s`,
        { running: true, linear_x_mps: Number(this.beltSpeedMps.toFixed(2)), pick_hold: false },
        'info'
      );
    }

    let heightMm: number;
    let colorCondition: ColorCondition;

    if (kind === 'good') {
      heightMm = 28; // Safely in-spec even at low 30 mm limit
      colorCondition = 'acceptable';
    } else if (kind === 'defective') {
      this.defectiveToggle = (this.defectiveToggle + 1) % 3;
      if (this.defectiveToggle === 0) {
        heightMm = 64; // Over-height
        colorCondition = 'acceptable';
      } else if (this.defectiveToggle === 1) {
        heightMm = 38; // Color defect
        colorCondition = 'defective';
      } else {
        heightMm = 66; // Both
        colorCondition = 'defective';
      }
    } else {
      // Auto mixed stream: realistic variation across heights and occasional color defects
      const roll = Math.random();
      if (roll < 0.56) {
        // Likely good
        heightMm = Math.round(25 + Math.random() * 19); // 25..44
        colorCondition = 'acceptable';
      } else if (roll < 0.78) {
        // Likely over-height
        heightMm = Math.round(48 + Math.random() * 22); // 48..70
        colorCondition = 'acceptable';
      } else {
        // Color defect
        heightMm = Math.round(28 + Math.random() * 34); // 28..62
        colorCondition = 'defective';
      }
    }

    const seq = this.nextPartSeq++;
    const id = `PT-${String(seq).padStart(3, '0')}`;
    const goodPalette = ['#0284C7', '#0D9488', '#0EA5E9'];
    const badPalette = ['#DC2626', '#EA580C'];
    const visualColorHex =
      colorCondition === 'acceptable'
        ? goodPalette[seq % goodPalette.length]
        : badPalette[seq % badPalette.length];

    const worldH = mmToWorldHeight(heightMm);
    const part: SimPart = {
      id,
      seq,
      x: BELT_START_X + 0.25,
      y: BELT_TOP_Y + worldH / 2,
      z: 0,
      width: 0.34,
      depth: 0.34,
      heightMm,
      colorCondition,
      visualColorHex,
      spawnKind: kind,
      measuredBySensor1: false,
      classified: false,
      decision: 'PENDING',
      reason: null,
      triggeredSensor2: false,
      stage: 'ON_BELT',
      binSlotIndex: 0,
    };

    this.parts.push(part);
    this.addLog({
      partId: id,
      station: 'FEED',
      message: `Part ${id} entered belt (${kind === 'auto' ? 'auto-feed' : kind === 'good' ? 'manual good' : 'manual defective'}).`,
      outcome: 'neutral',
    });

    return true;
  }

  private classifyPart(part: SimPart): void {
    const overHeight = part.heightMm > this.maxHeightMm;
    const colorDefect = part.colorCondition === 'defective';

    let reason: RejectReason = 'Spec Compliant';
    if (overHeight && colorDefect) {
      reason = 'Over-Height & Color Defect';
    } else if (overHeight) {
      reason = 'Over-Height';
    } else if (colorDefect) {
      reason = 'Color Defect';
    }

    part.classified = true;
    part.decision = overHeight || colorDefect ? 'REJECT' : 'PASS';
    part.reason = reason;
    this.controlState = 'CLASSIFYING';

    this.emitPulse(
      '/inspection/result',
      'inspection_node',
      'pick_place_node',
      `${part.id} · ${part.decision} (${reason})`,
      {
        part_id: part.id,
        decision: part.decision,
        reason,
        height_mm: part.heightMm,
        limit_mm: this.maxHeightMm,
      },
      part.decision === 'PASS' ? 'pass' : 'reject'
    );

    this.addLog({
      partId: part.id,
      station: 'INSPECT',
      topic: '/inspection/result',
      message: `Classified ${part.id} as ${part.decision} — ${reason} (${part.heightMm} mm / limit ${this.maxHeightMm} mm, color ${part.colorCondition}).`,
      outcome: part.decision === 'PASS' ? 'pass' : 'reject',
    });
  }

  private getBinSlotPosition(bin: 'PASS' | 'REJECT', slot: number): { x: number; y: number; z: number } {
    const base = bin === 'PASS' ? PASS_BIN_POS : REJECT_BIN_POS;
    const col = slot % 2;
    const row = Math.floor(slot / 2) % 2;
    const layer = Math.floor(slot / 4) % 3;
    return {
      x: base.x + (col === 0 ? -0.18 : 0.18),
      y: 0.24 + layer * 0.24,
      z: base.z + (row === 0 ? -0.16 : 0.16),
    };
  }

  public step(dtSec: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.simTimeMs += dt * 1000;
    const nowPerf = performance.now();

    // Expire old visual pulses & node highlights
    this.activePulses = this.activePulses.filter((p) => nowPerf - p.createdAtMs < 1300);
    for (const key of Object.keys(this.activeNodes) as RosNodeId[]) {
      if ((this.activeNodes[key] ?? 0) < nowPerf) {
        delete this.activeNodes[key];
      }
    }

    // Prune rolling throughput window (last 60 seconds)
    const nowWall = Date.now();
    this.completedTimestamps = this.completedTimestamps.filter((ts) => nowWall - ts <= 60000);

    // Belt pauses while robot is picking a part off the conveyor at Sensor 2
    const beltHoldForPick =
      this.arm.phase === 'APPROACH_PART' ||
      this.arm.phase === 'CLOSE_GRIPPER' ||
      this.arm.phase === 'LIFT_PART';

    const beltMoving = this.isRunning && !beltHoldForPick;
    const beltVelWorld = beltMoving ? this.beltSpeedMps * 1.45 : 0;

    if (beltMoving) {
      this.beltOffset = (this.beltOffset + beltVelWorld * dt) % 0.4;
    }

    // Auto-feed stream
    if (beltMoving && this.autoFeed) {
      this.autoFeedTimer += dt * beltVelWorld;
      if (this.autoFeedTimer >= 2.05) {
        const spawned = this.spawnPart('auto');
        if (spawned) {
          this.autoFeedTimer = 0;
        }
      }
    }

    // Sort belt parts front-to-back (descending X) to enforce clean queue spacing
    const beltParts = this.parts
      .filter((p) => p.stage === 'ON_BELT' || p.stage === 'AT_PICK_STOP')
      .sort((a, b) => b.x - a.x);

    for (let i = 0; i < beltParts.length; i++) {
      const part = beltParts[i];
      if (part.stage === 'ON_BELT' && beltMoving) {
        let nextX = part.x + beltVelWorld * dt;

        // If another part ahead is stopped at pick point (or arm is busy), maintain safe spacing
        if (i > 0) {
          const ahead = beltParts[i - 1];
          const minGap = 0.78;
          if (nextX > ahead.x - minGap) {
            nextX = Math.max(part.x, ahead.x - minGap);
          }
        }

        // Stop at Sensor 2 if robot is still busy with previous part
        if (nextX >= SENSOR_2_X && this.arm.phase !== 'READY') {
          nextX = SENSOR_2_X;
        }

        part.x = nextX;

        // Station 1: X-Ray Inspection Portal measurement
        if (!part.measuredBySensor1 && part.x >= SENSOR_1_X - 0.1) {
          part.measuredBySensor1 = true;
          this.controlState = 'MEASURING';

          this.emitPulse(
            '/part/detected',
            'sensor_1_node',
            'inspection_node',
            `${part.id} · ${part.heightMm} mm · ${part.colorCondition}`,
            {
              part_id: part.id,
              measured_height_mm: part.heightMm,
              color_condition: part.colorCondition,
              timestamp_ms: Math.round(this.simTimeMs),
            },
            'info'
          );

          this.addLog({
            partId: part.id,
            station: 'SENSOR_1',
            topic: '/part/detected',
            message: `Sensor 1 scanned ${part.id}: height ${part.heightMm} mm, color ${part.colorCondition}.`,
            outcome: 'neutral',
          });
        }

        // Classification immediately after passing Sensor 1 center
        if (part.measuredBySensor1 && !part.classified && part.x >= SENSOR_1_X + 0.35) {
          this.classifyPart(part);
        }

        // Station 2: Downstream Photoeye Trigger
        if (
          !part.triggeredSensor2 &&
          part.x >= SENSOR_2_X &&
          this.arm.phase === 'READY'
        ) {
          part.x = SENSOR_2_X;
          part.triggeredSensor2 = true;
          part.stage = 'AT_PICK_STOP';
          if (!part.classified) {
            this.classifyPart(part);
          }
          this.controlState = 'PICKING';

          this.arm.phase = 'APPROACH_PART';
          this.arm.phaseProgress = 0;
          this.arm.targetPartId = part.id;
          this.arm.targetBin = part.decision === 'PASS' ? 'PASS' : 'REJECT';
          this.arm.gripperOpen = 1;

          this.emitPulse(
            '/arm/pick_place',
            'sensor_2_node',
            'pick_place_node',
            `${part.id} · PICK -> ${this.arm.targetBin}`,
            {
              part_id: part.id,
              pick_x: SENSOR_2_X,
              target_bin: this.arm.targetBin,
              trigger: true,
            },
            part.decision === 'PASS' ? 'pass' : 'reject'
          );

          this.emitPulse(
            '/conveyor/cmd_vel',
            'conveyor_node',
            'motor_driver',
            'HOLD · Pick point pause',
            { running: this.isRunning, linear_x_mps: 0, pick_hold: true },
            'info'
          );

          this.addLog({
            partId: part.id,
            station: 'SENSOR_2',
            topic: '/arm/pick_place',
            message: `Sensor 2 triggered pick for ${part.id}; arm targeting ${this.arm.targetBin} bin.`,
            outcome: 'neutral',
          });
        }
      }
    }

    // Advance Robotic Pick-and-Place Arm state machine
    this.stepArm(dt, beltVelWorld);

    // Update idle/running state label cleanly when arm is READY
    if (this.arm.phase === 'READY') {
      if (!this.isRunning) {
        this.controlState = 'IDLE';
      } else {
        const measuringNow = this.parts.some(
          (p) =>
            p.stage === 'ON_BELT' &&
            Math.abs(p.x - SENSOR_1_X) <= PORTAL_HALF_LEN
        );
        const classifyingNow = this.parts.some(
          (p) =>
            p.stage === 'ON_BELT' &&
            p.classified &&
            p.x > SENSOR_1_X + 0.35 &&
            p.x < SENSOR_2_X - 0.1
        );
        if (measuringNow) this.controlState = 'MEASURING';
        else if (classifyingNow) this.controlState = 'CLASSIFYING';
        else this.controlState = 'IDLE';
      }
    }
  }

  private stepArm(dt: number, _beltVel: number): void {
    const speedFactor = 0.85 + this.beltSpeedMps * 0.75;
    const part = this.arm.targetPartId
      ? this.parts.find((p) => p.id === this.arm.targetPartId)
      : undefined;

    if (this.arm.phase === 'READY') {
      this.arm.effectorPos = { ...ARM_READY_POS };
      this.arm.gripperOpen = 1;
      return;
    }

    if (!part && this.arm.phase !== 'RETURN_READY') {
      this.arm.phase = 'RETURN_READY';
      this.arm.phaseProgress = 0;
      return;
    }

    const partWorldH = part ? mmToWorldHeight(part.heightMm) : 0.35;
    const pickPos = {
      x: SENSOR_2_X,
      y: BELT_TOP_Y + partWorldH + 0.04,
      z: 0,
    };
    const liftPos = {
      x: SENSOR_2_X,
      y: 2.02,
      z: -0.15,
    };
    const binBase = this.arm.targetBin === 'PASS' ? PASS_BIN_POS : REJECT_BIN_POS;
    const binHoverPos = {
      x: binBase.x,
      y: 1.85,
      z: binBase.z,
    };
    const binDropPos = {
      x: binBase.x,
      y: 1.02 + partWorldH * 0.4,
      z: binBase.z,
    };

    switch (this.arm.phase) {
      case 'APPROACH_PART': {
        this.controlState = 'PICKING';
        this.arm.phaseProgress += dt * 2.2 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.effectorPos = {
          x: lerp(ARM_READY_POS.x, pickPos.x, t),
          y: lerp(ARM_READY_POS.y, pickPos.y, t),
          z: lerp(ARM_READY_POS.z, pickPos.z, t),
        };
        this.arm.gripperOpen = 1;
        if (this.arm.phaseProgress >= 1) {
          this.arm.phase = 'CLOSE_GRIPPER';
          this.arm.phaseProgress = 0;
        }
        break;
      }

      case 'CLOSE_GRIPPER': {
        this.controlState = 'PICKING';
        this.arm.phaseProgress += dt * 3.6 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.effectorPos = { ...pickPos };
        this.arm.gripperOpen = lerp(1, 0.18, t);
        if (this.arm.phaseProgress >= 1 && part) {
          part.stage = 'IN_GRIPPER';
          this.arm.phase = 'LIFT_PART';
          this.arm.phaseProgress = 0;
        }
        break;
      }

      case 'LIFT_PART': {
        this.controlState = 'PICKING';
        this.arm.phaseProgress += dt * 2.5 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.effectorPos = {
          x: lerp(pickPos.x, liftPos.x, t),
          y: lerp(pickPos.y, liftPos.y, t),
          z: lerp(pickPos.z, liftPos.z, t),
        };
        this.arm.gripperOpen = 0.18;
        if (part) {
          part.x = this.arm.effectorPos.x;
          part.y = this.arm.effectorPos.y - partWorldH * 0.55;
          part.z = this.arm.effectorPos.z;
        }
        if (this.arm.phaseProgress >= 1) {
          this.arm.phase = 'CARRY_TO_BIN';
          this.arm.phaseProgress = 0;
          this.controlState = 'PLACING';

          // Belt can resume moving upstream parts now that pick point is cleared
          if (this.isRunning) {
            this.emitPulse(
              '/conveyor/cmd_vel',
              'conveyor_node',
              'motor_driver',
              `RUN · ${this.beltSpeedMps.toFixed(2)} m/s`,
              { running: true, linear_x_mps: Number(this.beltSpeedMps.toFixed(2)), pick_hold: false },
              'info'
            );
          }
        }
        break;
      }

      case 'CARRY_TO_BIN': {
        this.controlState = 'PLACING';
        this.arm.phaseProgress += dt * 1.65 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        // Smooth radial arc in XZ + slight vertical clearance
        this.arm.effectorPos = {
          x: lerp(liftPos.x, binHoverPos.x, t),
          y: lerp(liftPos.y, binHoverPos.y, t) + Math.sin(t * Math.PI) * 0.14,
          z: lerp(liftPos.z, binHoverPos.z, t),
        };
        if (part) {
          part.x = this.arm.effectorPos.x;
          part.y = this.arm.effectorPos.y - partWorldH * 0.55;
          part.z = this.arm.effectorPos.z;
        }
        if (this.arm.phaseProgress >= 1) {
          this.arm.phase = 'LOWER_TO_BIN';
          this.arm.phaseProgress = 0;
        }
        break;
      }

      case 'LOWER_TO_BIN': {
        this.controlState = 'PLACING';
        this.arm.phaseProgress += dt * 2.6 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.effectorPos = {
          x: lerp(binHoverPos.x, binDropPos.x, t),
          y: lerp(binHoverPos.y, binDropPos.y, t),
          z: lerp(binHoverPos.z, binDropPos.z, t),
        };
        if (part) {
          part.x = this.arm.effectorPos.x;
          part.y = this.arm.effectorPos.y - partWorldH * 0.55;
          part.z = this.arm.effectorPos.z;
        }
        if (this.arm.phaseProgress >= 1) {
          this.arm.phase = 'RELEASE_PART';
          this.arm.phaseProgress = 0;
        }
        break;
      }

      case 'RELEASE_PART': {
        this.controlState = 'PLACING';
        this.arm.phaseProgress += dt * 3.4 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.gripperOpen = lerp(0.18, 1, t);
        this.arm.effectorPos = {
          x: binDropPos.x,
          y: lerp(binDropPos.y, binHoverPos.y, t),
          z: binDropPos.z,
        };

        if (this.arm.phaseProgress >= 1 && part) {
          const isPass = this.arm.targetBin === 'PASS';
          if (isPass) {
            part.stage = 'IN_PASS_BIN';
            part.binSlotIndex = this.passBinSlot % 12;
            this.passBinSlot++;
            this.passCount++;
          } else {
            part.stage = 'IN_REJECT_BIN';
            part.binSlotIndex = this.rejectBinSlot % 12;
            this.rejectBinSlot++;
            this.rejectCount++;
          }

          const slotPos = this.getBinSlotPosition(isPass ? 'PASS' : 'REJECT', part.binSlotIndex);
          part.x = slotPos.x;
          part.y = slotPos.y + partWorldH * 0.35;
          part.z = slotPos.z;

          this.completedTimestamps.push(Date.now());

          // Keep max 24 settled bin parts total in memory/scene
          const binParts = this.parts.filter(
            (p) => p.stage === 'IN_PASS_BIN' || p.stage === 'IN_REJECT_BIN'
          );
          if (binParts.length > 24) {
            const oldest = binParts[0];
            this.parts = this.parts.filter((p) => p.id !== oldest.id);
          }

          const total = this.passCount + this.rejectCount;
          const acc = total > 0 ? (this.passCount / total) * 100 : 0;

          this.emitPulse(
            '/line/counts',
            'pick_place_node',
            'lcd_counter_node',
            `Pass ${this.passCount} / Reject ${this.rejectCount} (${acc.toFixed(0)}%)`,
            {
              part_id: part.id,
              bin: isPass ? 'PASS' : 'REJECT',
              pass_count: this.passCount,
              reject_count: this.rejectCount,
              acceptance_rate_pct: Number(acc.toFixed(1)),
            },
            isPass ? 'pass' : 'reject'
          );

          this.addLog({
            partId: part.id,
            station: 'ROBOT',
            topic: '/line/counts',
            message: `Placed ${part.id} in ${isPass ? 'PASS' : 'REJECT'} bin. Totals: ${this.passCount} pass / ${this.rejectCount} reject.`,
            outcome: isPass ? 'pass' : 'reject',
          });

          this.arm.targetPartId = null;
          this.arm.phase = 'RETURN_READY';
          this.arm.phaseProgress = 0;
        }
        break;
      }

      case 'RETURN_READY': {
        this.controlState = 'PLACING';
        this.arm.phaseProgress += dt * 2.1 * speedFactor;
        const t = smoothstep(this.arm.phaseProgress);
        this.arm.effectorPos = {
          x: lerp(binHoverPos.x, ARM_READY_POS.x, t),
          y: lerp(binHoverPos.y, ARM_READY_POS.y, t),
          z: lerp(binHoverPos.z, ARM_READY_POS.z, t),
        };
        this.arm.gripperOpen = 1;
        if (this.arm.phaseProgress >= 1) {
          this.arm.phase = 'READY';
          this.arm.phaseProgress = 0;
          this.arm.targetBin = null;
          this.arm.effectorPos = { ...ARM_READY_POS };
        }
        break;
      }
    }
  }

  public getSnapshot(): SimulationSnapshot {
    const totalInspected = this.passCount + this.rejectCount;
    const acceptanceRate =
      totalInspected > 0 ? (this.passCount / totalInspected) * 100 : 0;
    const throughputPpm = this.completedTimestamps.length;

    // Determine primary tracked part (closest to Sensor 2 or currently in gripper)
    const activePart =
      this.parts.find((p) => p.stage === 'IN_GRIPPER') ||
      this.parts.find((p) => p.stage === 'AT_PICK_STOP') ||
      this.parts
        .filter((p) => p.stage === 'ON_BELT')
        .sort((a, b) => b.x - a.x)[0];

    return {
      isRunning: this.isRunning,
      autoFeed: this.autoFeed,
      beltSpeedMps: this.beltSpeedMps,
      maxHeightMm: this.maxHeightMm,
      controlState: this.controlState,
      beltOffset: this.beltOffset,
      parts: this.parts.map((p) => ({ ...p })),
      activePartId: activePart ? activePart.id : null,
      arm: {
        ...this.arm,
        effectorPos: { ...this.arm.effectorPos },
      },
      stats: {
        passCount: this.passCount,
        rejectCount: this.rejectCount,
        totalInspected,
        acceptanceRate,
        throughputPpm,
        completedTimestamps: [...this.completedTimestamps],
      },
      logs: [...this.logs],
      activePulses: [...this.activePulses],
      latestPayloads: { ...this.latestPayloads },
      activeNodes: { ...this.activeNodes },
    };
  }
}
