import type { RosNodeId, RosTopicName } from '../types/simulation';

export interface RosNodeSpec {
  id: RosNodeId;
  label: string;
  role: string;
  hardwareEquivalent: string;
  publishes: RosTopicName[];
  subscribes: RosTopicName[];
  x: number; // SVG layout coordinate (0..900)
  y: number; // SVG layout coordinate (0..420)
}

export interface RosTopicSpec {
  topic: RosTopicName;
  from: RosNodeId;
  to: RosNodeId | 'motor_driver';
  toLabel: string;
  msgType: string;
  examplePayload: string;
  description: string;
}

export const ROS_NODES: RosNodeSpec[] = [
  {
    id: 'sensor_1_node',
    label: 'sensor_1_node',
    role: 'Read height/presence sensor at the inspection portal and publish a part-detected measurement.',
    hardwareEquivalent: 'Upstream ultrasonic / optical height sensor via Arduino Uno',
    publishes: ['/part/detected'],
    subscribes: [],
    x: 130,
    y: 95,
  },
  {
    id: 'inspection_node',
    label: 'inspection_node',
    role: 'Combine sensor data with color/size criteria against max height limit and publish a pass/reject result.',
    hardwareEquivalent: 'SBC / host classification logic node',
    publishes: ['/inspection/result'],
    subscribes: ['/part/detected'],
    x: 425,
    y: 95,
  },
  {
    id: 'sensor_2_node',
    label: 'sensor_2_node',
    role: 'Confirm the part has arrived at the downstream photoeye pick location and publish a pick trigger.',
    hardwareEquivalent: 'Downstream IR photoeye sensor',
    publishes: ['/arm/pick_place'],
    subscribes: [],
    x: 130,
    y: 235,
  },
  {
    id: 'pick_place_node',
    label: 'pick_place_node',
    role: 'Execute the two-link robotic pick-and-place sequence to the pass or reject bin and report completion.',
    hardwareEquivalent: 'Robotic arm servo controller / ROS 2 action server',
    publishes: ['/line/counts'],
    subscribes: ['/inspection/result', '/arm/pick_place'],
    x: 425,
    y: 235,
  },
  {
    id: 'lcd_counter_node',
    label: 'lcd_counter_node',
    role: 'Subscribe to completed results and present pass, reject, and line status on the operator display.',
    hardwareEquivalent: '16x2 character LCD module on I2C / parallel GPIO',
    publishes: [],
    subscribes: ['/line/counts'],
    x: 735,
    y: 235,
  },
  {
    id: 'conveyor_node',
    label: 'conveyor_node',
    role: 'Drive the conveyor belt through the motor driver and apply start, stop, pause-for-pick, and speed commands.',
    hardwareEquivalent: 'L293D H-bridge motor driver + DC gearmotor',
    publishes: ['/conveyor/cmd_vel'],
    subscribes: [],
    x: 425,
    y: 365,
  },
];

export const ROS_TOPICS: RosTopicSpec[] = [
  {
    topic: '/part/detected',
    from: 'sensor_1_node',
    to: 'inspection_node',
    toLabel: 'inspection_node',
    msgType: 'sorting_msgs/PartDetected',
    examplePayload: 'Part ID, measured height (mm), color condition, timestamp',
    description: 'Emitted as each part passes through the X-ray-style inspection portal.',
  },
  {
    topic: '/inspection/result',
    from: 'inspection_node',
    to: 'pick_place_node',
    toLabel: 'pick_place_node',
    msgType: 'sorting_msgs/InspectionResult',
    examplePayload: 'Part ID, pass/reject decision, classification reason',
    description: 'Holds the pass/reject verdict queued for downstream robotic sorting.',
  },
  {
    topic: '/arm/pick_place',
    from: 'sensor_2_node',
    to: 'pick_place_node',
    toLabel: 'pick_place_node',
    msgType: 'sorting_msgs/PickTrigger',
    examplePayload: 'Part ID, station position, pick trigger',
    description: 'Synchronizes gripper approach when the downstream photoeye breaks.',
  },
  {
    topic: '/line/counts',
    from: 'pick_place_node',
    to: 'lcd_counter_node',
    toLabel: 'lcd_counter_node',
    msgType: 'sorting_msgs/LineCounts',
    examplePayload: 'Completed pass and reject totals, acceptance rate',
    description: 'Updates shift totals and the 16x2 LCD readout after bin placement.',
  },
  {
    topic: '/conveyor/cmd_vel',
    from: 'conveyor_node',
    to: 'motor_driver',
    toLabel: 'motor_interface',
    msgType: 'geometry_msgs/Twist',
    examplePayload: 'Run state, requested belt speed (m/s), pick-stop hold',
    description: 'Applies operator start/stop, speed slider, and pick-point pauses.',
  },
];
