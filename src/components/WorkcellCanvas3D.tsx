import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BELT_END_X,
  BELT_START_X,
  BELT_TOP_Y,
  BELT_WIDTH,
  ConveyorSimulationEngine,
  PASS_BIN_POS,
  PORTAL_HALF_LEN,
  REJECT_BIN_POS,
  ROBOT_BASE_X,
  ROBOT_BASE_Z,
  ROBOT_L1,
  ROBOT_L2,
  ROBOT_SHOULDER_Y,
  SENSOR_1_X,
  SENSOR_2_X,
  mmToWorldHeight,
  solveTwoLinkArmIK,
} from '../simulation/conveyorEngine';
import type { CameraPreset, SimPart, SimulationSnapshot } from '../types/simulation';

interface WorkcellCanvas3DProps {
  engine: ConveyorSimulationEngine;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  onSnapshot: (snapshot: SimulationSnapshot) => void;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { pos: [0.4, 4.35, 6.25], target: [0.15, 0.9, -0.35] },
  portal: { pos: [-1.45, 2.35, 3.35], target: [-1.45, 1.15, 0] },
  pick: { pos: [2.85, 2.55, 2.95], target: [1.85, 1.05, -0.55] },
  top: { pos: [0.2, 7.6, 0.65], target: [0.2, 0.6, -0.45] },
};

function createGridFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#E8EDF2';
  ctx.fillRect(0, 0, 512, 512);

  // Fine subgrid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  const step = 64;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Major meter line
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createLabelPlaqueTexture(
  title: string,
  subtitle: string,
  accentHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 512, 160);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 22, 160);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 54px "Plus Jakarta Sans", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 44, 62);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 28px "IBM Plex Mono", monospace';
  ctx.fillText(subtitle, 44, 118);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createHazardStripeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, 0, 256, 64);

  ctx.fillStyle = '#1E293B';
  for (let x = -64; x < 320; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 24, 64);
    ctx.lineTo(x + 56, 0);
    ctx.lineTo(x + 32, 0);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export const WorkcellCanvas3D: React.FC<WorkcellCanvas3DProps> = ({
  engine,
  cameraPreset,
  cameraTrigger,
  onSnapshot,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const presetTargetRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });

  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset];
    presetTargetRef.current.pos.set(...preset.pos);
    presetTargetRef.current.target.set(...preset.target);
    presetTargetRef.current.active = true;
  }, [cameraPreset, cameraTrigger]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 500);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f6);
    scene.fog = new THREE.FogExp2(0xeef2f6, 0.036);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / (container.clientHeight || 500),
      0.1,
      80
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.4;
    controls.maxDistance = 13.5;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minPolarAngle = 0.14;
    controls.update();

    const onControlStart = () => {
      presetTargetRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // 3-Point Studio Lighting + Cool Hemisphere Fill
    const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0x94a3b8, 0.85);
    hemiLight.position.set(0, 12, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.9);
    keyLight.position.set(5.5, 9.5, 6.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 5;
    keyLight.shadow.camera.bottom = -5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.75);
    rimLight.position.set(-5.0, 5.0, -5.5);
    scene.add(rimLight);

    // Track disposable resources
    const disposables: Array<{ dispose: () => void }> = [envTex];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // Floor Plane
    const floorTex = track(createGridFloorTexture(maxAniso));
    const floorGeo = track(new THREE.PlaneGeometry(36, 36));
    const floorMat = track(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.88,
        metalness: 0.05,
      })
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Shared Industrial Materials
    const brushedAluminumMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        metalness: 0.82,
        roughness: 0.28,
      })
    );
    const darkSteelMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        metalness: 0.65,
        roughness: 0.42,
      })
    );
    const beltRubberMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.08,
        roughness: 0.86,
      })
    );
    const cleatMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        metalness: 0.15,
        roughness: 0.72,
      })
    );
    const safetyOrangeMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xea580c,
        metalness: 0.35,
        roughness: 0.32,
      })
    );
    const robotShellMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        metalness: 0.25,
        roughness: 0.35,
      })
    );

    // =========================================================================
    // 1. CONVEYOR SYSTEM GROUP
    // =========================================================================
    const conveyorGroup = new THREE.Group();
    const beltLength = BELT_END_X - BELT_START_X;
    const beltCenterX = (BELT_START_X + BELT_END_X) / 2;

    // Main belt bed
    const beltGeo = track(new THREE.BoxGeometry(beltLength, 0.08, BELT_WIDTH));
    const beltMesh = new THREE.Mesh(beltGeo, beltRubberMat);
    beltMesh.position.set(beltCenterX, BELT_TOP_Y - 0.04, 0);
    beltMesh.receiveShadow = true;
    beltMesh.castShadow = true;
    conveyorGroup.add(beltMesh);

    // End Rollers
    const rollerGeo = track(new THREE.CylinderGeometry(0.085, 0.085, BELT_WIDTH + 0.04, 20));
    rollerGeo.rotateX(Math.PI / 2);
    const startRoller = new THREE.Mesh(rollerGeo, brushedAluminumMat);
    startRoller.position.set(BELT_START_X, BELT_TOP_Y - 0.06, 0);
    startRoller.castShadow = true;
    const endRoller = new THREE.Mesh(rollerGeo, brushedAluminumMat);
    endRoller.position.set(BELT_END_X, BELT_TOP_Y - 0.06, 0);
    endRoller.castShadow = true;
    conveyorGroup.add(startRoller, endRoller);

    // Aluminum side rails
    const railGeo = track(new THREE.BoxGeometry(beltLength + 0.24, 0.16, 0.07));
    const frontRail = new THREE.Mesh(railGeo, brushedAluminumMat);
    frontRail.position.set(beltCenterX, BELT_TOP_Y - 0.04, BELT_WIDTH / 2 + 0.04);
    frontRail.castShadow = true;
    frontRail.receiveShadow = true;
    const backRail = new THREE.Mesh(railGeo, brushedAluminumMat);
    backRail.position.set(beltCenterX, BELT_TOP_Y - 0.04, -(BELT_WIDTH / 2 + 0.04));
    backRail.castShadow = true;
    backRail.receiveShadow = true;
    conveyorGroup.add(frontRail, backRail);

    // Guide rails above belt edges
    const guideGeo = track(new THREE.BoxGeometry(beltLength - 0.2, 0.03, 0.025));
    const frontGuide = new THREE.Mesh(guideGeo, darkSteelMat);
    frontGuide.position.set(beltCenterX, BELT_TOP_Y + 0.08, BELT_WIDTH / 2 - 0.03);
    const backGuide = new THREE.Mesh(guideGeo, darkSteelMat);
    backGuide.position.set(beltCenterX, BELT_TOP_Y + 0.08, -(BELT_WIDTH / 2 - 0.03));
    conveyorGroup.add(frontGuide, backGuide);

    // Support Legs grounded at y=0
    const legXs = [BELT_START_X + 0.45, -0.3, BELT_END_X - 0.45];
    const legGeo = track(new THREE.BoxGeometry(0.09, BELT_TOP_Y - 0.08, 0.09));
    const footGeo = track(new THREE.CylinderGeometry(0.08, 0.09, 0.04, 16));
    const crossbarGeo = track(new THREE.BoxGeometry(0.06, 0.06, BELT_WIDTH + 0.06));
    for (const lx of legXs) {
      for (const lz of [-BELT_WIDTH / 2 - 0.03, BELT_WIDTH / 2 + 0.03]) {
        const leg = new THREE.Mesh(legGeo, darkSteelMat);
        leg.position.set(lx, (BELT_TOP_Y - 0.08) / 2, lz);
        leg.castShadow = true;
        conveyorGroup.add(leg);

        const foot = new THREE.Mesh(footGeo, beltRubberMat);
        foot.position.set(lx, 0.02, lz);
        conveyorGroup.add(foot);
      }
      const bar = new THREE.Mesh(crossbarGeo, darkSteelMat);
      bar.position.set(lx, 0.28, 0);
      conveyorGroup.add(bar);
    }

    // Conveyor Drive Motor & Arduino/L293D Control Enclosure mounted on front apron
    const motorHousingGeo = track(new THREE.CylinderGeometry(0.12, 0.12, 0.28, 18));
    motorHousingGeo.rotateX(Math.PI / 2);
    const motorMesh = new THREE.Mesh(motorHousingGeo, darkSteelMat);
    motorMesh.position.set(BELT_END_X - 0.15, BELT_TOP_Y - 0.08, BELT_WIDTH / 2 + 0.22);
    motorMesh.castShadow = true;
    conveyorGroup.add(motorMesh);

    const ctrlBoxGeo = track(new THREE.BoxGeometry(0.42, 0.22, 0.12));
    const ctrlBoxMat = track(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.35 })
    );
    const ctrlBox = new THREE.Mesh(ctrlBoxGeo, ctrlBoxMat);
    ctrlBox.position.set(-0.3, BELT_TOP_Y - 0.12, BELT_WIDTH / 2 + 0.12);
    conveyorGroup.add(ctrlBox);

    const motorStatusMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x64748b,
        emissive: 0x000000,
        emissiveIntensity: 1.2,
      })
    );
    const motorLedGeo = track(new THREE.SphereGeometry(0.024, 12, 12));
    const motorLed = new THREE.Mesh(motorLedGeo, motorStatusMat);
    motorLed.position.set(-0.3, BELT_TOP_Y - 0.06, BELT_WIDTH / 2 + 0.185);
    conveyorGroup.add(motorLed);

    // Moving belt cleats (InstancedMesh)
    const cleatCount = 18;
    const cleatGeo = track(new THREE.BoxGeometry(0.035, 0.012, BELT_WIDTH - 0.08));
    const cleatInstanced = new THREE.InstancedMesh(cleatGeo, cleatMat, cleatCount);
    cleatInstanced.frustumCulled = false;
    cleatInstanced.receiveShadow = true;
    conveyorGroup.add(cleatInstanced);

    scene.add(conveyorGroup);

    // =========================================================================
    // 2. STATION 1: X-RAY-STYLE INSPECTION PORTAL
    // =========================================================================
    const portalGroup = new THREE.Group();
    portalGroup.position.set(SENSOR_1_X, BELT_TOP_Y, 0);

    const portalLen = PORTAL_HALF_LEN * 2;
    const portalHeight = 0.94;
    const portalOuterW = BELT_WIDTH + 0.24;

    const portalMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        metalness: 0.55,
        roughness: 0.38,
      })
    );
    const portalTopGeo = track(new THREE.BoxGeometry(portalLen, 0.16, portalOuterW));
    const portalTop = new THREE.Mesh(portalTopGeo, portalMat);
    portalTop.position.set(0, portalHeight - 0.08, 0);
    portalTop.castShadow = true;
    portalGroup.add(portalTop);

    // Pillars at the 4 corners of tunnel
    const pillarGeo = track(new THREE.BoxGeometry(0.14, portalHeight, 0.11));
    for (const px of [-PORTAL_HALF_LEN + 0.07, PORTAL_HALF_LEN - 0.07]) {
      for (const pz of [-portalOuterW / 2 + 0.055, portalOuterW / 2 - 0.055]) {
        const pillar = new THREE.Mesh(pillarGeo, portalMat);
        pillar.position.set(px, portalHeight / 2, pz);
        pillar.castShadow = true;
        portalGroup.add(pillar);
      }
    }

    // Side translucent smoked-glass inspection windows
    const windowGeo = track(new THREE.PlaneGeometry(portalLen - 0.28, portalHeight - 0.22));
    const windowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        transparent: true,
        opacity: 0.16,
        roughness: 0.15,
        metalness: 0.1,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const frontWin = new THREE.Mesh(windowGeo, windowMat);
    frontWin.position.set(0, portalHeight / 2 - 0.04, portalOuterW / 2 - 0.05);
    const backWin = new THREE.Mesh(windowGeo, windowMat);
    backWin.position.set(0, portalHeight / 2 - 0.04, -(portalOuterW / 2 - 0.05));
    portalGroup.add(frontWin, backWin);

    // Hazard stripe trim on portal front & back arch
    const hazardTex = track(createHazardStripeTexture(maxAniso));
    const trimGeo = track(new THREE.BoxGeometry(portalLen + 0.01, 0.045, portalOuterW + 0.01));
    const trimMat = track(
      new THREE.MeshStandardMaterial({
        map: hazardTex,
        roughness: 0.45,
        metalness: 0.2,
      })
    );
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.set(0, portalHeight - 0.16, 0);
    portalGroup.add(trimMesh);

    // X-ray Inspection Plaque on top
    const portalPlaqueTex = track(
      createLabelPlaqueTexture('STATION 1', 'X-RAY INSPECT', '#0284C7', maxAniso)
    );
    const portalPlaqueGeo = track(new THREE.BoxGeometry(0.95, 0.24, 0.04));
    const portalPlaqueMat = track(
      new THREE.MeshStandardMaterial({ map: portalPlaqueTex, roughness: 0.35 })
    );
    const portalPlaque = new THREE.Mesh(portalPlaqueGeo, portalPlaqueMat);
    portalPlaque.position.set(0, portalHeight + 0.12, portalOuterW / 2 - 0.04);
    portalGroup.add(portalPlaque);

    // Interior X-Ray Curtain Beam (lights up when a part is inside)
    const xrayPlaneGeo = track(new THREE.PlaneGeometry(BELT_WIDTH - 0.08, portalHeight - 0.18));
    xrayPlaneGeo.rotateY(Math.PI / 2);
    const xrayPlaneMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const xrayPlane = new THREE.Mesh(xrayPlaneGeo, xrayPlaneMat);
    xrayPlane.position.set(0, (portalHeight - 0.18) / 2, 0);
    portalGroup.add(xrayPlane);

    // Dynamic Max-Height Laser Gauge Bar inside the X-Ray tunnel
    const heightBeamGeo = track(new THREE.CylinderGeometry(0.012, 0.012, BELT_WIDTH - 0.06, 8));
    heightBeamGeo.rotateX(Math.PI / 2);
    const heightBeamMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
      })
    );
    const heightBeam = new THREE.Mesh(heightBeamGeo, heightBeamMat);
    heightBeam.position.set(0, mmToWorldHeight(50), 0);
    portalGroup.add(heightBeam);

    scene.add(portalGroup);

    // =========================================================================
    // 3. STATION 2: DOWNSTREAM PHOTOEYE SENSOR
    // =========================================================================
    const sensor2Group = new THREE.Group();
    sensor2Group.position.set(SENSOR_2_X, BELT_TOP_Y, 0);

    const emitterGeo = track(new THREE.BoxGeometry(0.09, 0.14, 0.08));
    const emitterMesh = new THREE.Mesh(emitterGeo, darkSteelMat);
    emitterMesh.position.set(0, 0.12, BELT_WIDTH / 2 + 0.09);
    const reflectorMesh = new THREE.Mesh(emitterGeo, darkSteelMat);
    reflectorMesh.position.set(0, 0.12, -(BELT_WIDTH / 2 + 0.09));
    sensor2Group.add(emitterMesh, reflectorMesh);

    const photoBeamGeo = track(new THREE.CylinderGeometry(0.009, 0.009, BELT_WIDTH + 0.1, 8));
    photoBeamGeo.rotateX(Math.PI / 2);
    const photoBeamMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.65,
      })
    );
    const photoBeam = new THREE.Mesh(photoBeamGeo, photoBeamMat);
    photoBeam.position.set(0, 0.14, 0);
    sensor2Group.add(photoBeam);

    scene.add(sensor2Group);

    // =========================================================================
    // 4. TWO-LINK ROBOTIC PICK-AND-PLACE ARM
    // =========================================================================
    const robotTurret = new THREE.Group();
    robotTurret.position.set(ROBOT_BASE_X, 0, ROBOT_BASE_Z);
    scene.add(robotTurret);

    // Fixed Base Pedestal (not rotating with turret, placed in scene)
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.set(ROBOT_BASE_X, 0, ROBOT_BASE_Z);
    const basePlate = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 24)),
      darkSteelMat
    );
    basePlate.position.y = 0.04;
    basePlate.receiveShadow = true;
    const pedColumn = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.24, 0.3, 0.88, 24)),
      darkSteelMat
    );
    pedColumn.position.y = 0.52;
    pedColumn.castShadow = true;
    pedestalGroup.add(basePlate, pedColumn);
    scene.add(pedestalGroup);

    // Rotating Turret Housing
    const turretBody = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.24, 0.25, 0.22, 24)),
      safetyOrangeMat
    );
    turretBody.position.y = 1.07;
    turretBody.castShadow = true;
    robotTurret.add(turretBody);

    // Shoulder Pivot (at y = ROBOT_SHOULDER_Y)
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(0, ROBOT_SHOULDER_Y, 0);
    robotTurret.add(shoulderPivot);

    const shoulderJointDrum = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.14, 0.14, 0.28, 20)).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    shoulderJointDrum.castShadow = true;
    shoulderPivot.add(shoulderJointDrum);

    // Upper Arm Link extending along local +Z from 0 to ROBOT_L1
    const upperArmMesh = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.15, 0.16, ROBOT_L1)),
      robotShellMat
    );
    upperArmMesh.position.set(0, 0, ROBOT_L1 / 2);
    upperArmMesh.castShadow = true;
    const upperAccent = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.17, 0.05, ROBOT_L1 * 0.72)),
      safetyOrangeMat
    );
    upperAccent.position.set(0, 0, ROBOT_L1 / 2);
    shoulderPivot.add(upperArmMesh, upperAccent);

    // Elbow Pivot at (0, 0, ROBOT_L1)
    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, 0, ROBOT_L1);
    shoulderPivot.add(elbowPivot);

    const elbowDrum = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 20)).rotateZ(Math.PI / 2),
      darkSteelMat
    );
    elbowDrum.castShadow = true;
    elbowPivot.add(elbowDrum);

    // Forearm Link extending along local +Z from 0 to ROBOT_L2
    const forearmMesh = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.11, 0.12, ROBOT_L2)),
      robotShellMat
    );
    forearmMesh.position.set(0, 0, ROBOT_L2 / 2);
    forearmMesh.castShadow = true;
    const forearmStripe = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.125, 0.038, ROBOT_L2 * 0.65)),
      safetyOrangeMat
    );
    forearmStripe.position.set(0, 0, ROBOT_L2 / 2);
    elbowPivot.add(forearmMesh, forearmStripe);

    // Wrist Pivot at (0, 0, ROBOT_L2)
    const wristPivot = new THREE.Group();
    wristPivot.position.set(0, 0, ROBOT_L2);
    elbowPivot.add(wristPivot);

    const wristHub = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 16)).rotateX(Math.PI / 2),
      darkSteelMat
    );
    wristHub.position.set(0, 0, 0.04);
    wristPivot.add(wristHub);

    // Parallel Gripper Crossbar & 2 Animated Jaws (extending along local +Z so when wrist points -Y, jaws point down)
    const gripperBar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.32, 0.06, 0.05)),
      darkSteelMat
    );
    gripperBar.position.set(0, 0, 0.1);
    wristPivot.add(gripperBar);

    const jawGeo = track(new THREE.BoxGeometry(0.038, 0.07, 0.18));
    const jawLeft = new THREE.Mesh(jawGeo, brushedAluminumMat);
    jawLeft.position.set(-0.14, 0, 0.19);
    jawLeft.castShadow = true;
    const jawRight = new THREE.Mesh(jawGeo, brushedAluminumMat);
    jawRight.position.set(0.14, 0, 0.19);
    jawRight.castShadow = true;
    wristPivot.add(jawLeft, jawRight);

    // =========================================================================
    // 5. PASS AND REJECT BINS (BESIDE THE BELT)
    // =========================================================================
    const createBin = (
      pos: { x: number; y: number; z: number },
      title: string,
      subtitle: string,
      accentColor: number,
      accentCss: string
    ) => {
      const binGroup = new THREE.Group();
      binGroup.position.set(pos.x, 0, pos.z);

      const binW = 0.88;
      const binD = 0.78;
      const binH = 0.56;
      const wallT = 0.05;

      const binBodyMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.6,
          metalness: 0.25,
        })
      );
      const binRimMat = track(
        new THREE.MeshStandardMaterial({
          color: accentColor,
          roughness: 0.35,
          metalness: 0.2,
        })
      );

      // Floor
      const floor = new THREE.Mesh(
        track(new THREE.BoxGeometry(binW, 0.05, binD)),
        binBodyMat
      );
      floor.position.y = 0.025;
      floor.receiveShadow = true;
      binGroup.add(floor);

      // 4 Walls
      const fbGeo = track(new THREE.BoxGeometry(binW, binH, wallT));
      const lrGeo = track(new THREE.BoxGeometry(wallT, binH, binD - wallT * 2));
      const wFront = new THREE.Mesh(fbGeo, binBodyMat);
      wFront.position.set(0, binH / 2, binD / 2 - wallT / 2);
      wFront.castShadow = true;
      wFront.receiveShadow = true;
      const wBack = new THREE.Mesh(fbGeo, binBodyMat);
      wBack.position.set(0, binH / 2, -(binD / 2 - wallT / 2));
      wBack.castShadow = true;
      const wLeft = new THREE.Mesh(lrGeo, binBodyMat);
      wLeft.position.set(-(binW / 2 - wallT / 2), binH / 2, 0);
      wLeft.castShadow = true;
      const wRight = new THREE.Mesh(lrGeo, binBodyMat);
      wRight.position.set(binW / 2 - wallT / 2, binH / 2, 0);
      wRight.castShadow = true;
      binGroup.add(wFront, wBack, wLeft, wRight);

      // Top colored rim frame
      const rimFB = track(new THREE.BoxGeometry(binW + 0.04, 0.045, 0.065));
      const rimLR = track(new THREE.BoxGeometry(0.065, 0.045, binD + 0.04));
      const rF = new THREE.Mesh(rimFB, binRimMat);
      rF.position.set(0, binH + 0.02, binD / 2);
      const rB = new THREE.Mesh(rimFB, binRimMat);
      rB.position.set(0, binH + 0.02, -binD / 2);
      const rL = new THREE.Mesh(rimLR, binRimMat);
      rL.position.set(-binW / 2, binH + 0.02, 0);
      const rR = new THREE.Mesh(rimLR, binRimMat);
      rR.position.set(binW / 2, binH + 0.02, 0);
      binGroup.add(rF, rB, rL, rR);

      // Front sign plaque
      const plaqueTex = track(
        createLabelPlaqueTexture(title, subtitle, accentCss, maxAniso)
      );
      const plaqueMesh = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.68, 0.22, 0.025)),
        track(new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.4 }))
      );
      plaqueMesh.position.set(0, 0.34, binD / 2 + 0.015);
      binGroup.add(plaqueMesh);

      scene.add(binGroup);
    };

    createBin(PASS_BIN_POS, 'PASS', 'IN-SPEC PARTS', 0x059669, '#10B981');
    createBin(REJECT_BIN_POS, 'REJECT', 'DEFECTIVE / HIGH', 0xdc2626, '#EF4444');

    // =========================================================================
    // 6. DYNAMIC PARTS POOL
    // =========================================================================
    const partMeshes = new Map<
      string,
      {
        group: THREE.Group;
        bodyMat: THREE.MeshStandardMaterial;
        capMesh: THREE.Mesh;
        capMat: THREE.MeshStandardMaterial;
      }
    >();
    const unitBoxGeo = track(new THREE.BoxGeometry(1, 1, 1));
    const unitCapGeo = track(new THREE.BoxGeometry(0.86, 0.04, 0.86));

    const syncPartsToScene = (parts: SimPart[]) => {
      const activeIds = new Set(parts.map((p) => p.id));

      for (const [id, entry] of partMeshes.entries()) {
        if (!activeIds.has(id)) {
          scene.remove(entry.group);
          entry.bodyMat.dispose();
          entry.capMat.dispose();
          partMeshes.delete(id);
        }
      }

      for (const part of parts) {
        let entry = partMeshes.get(part.id);
        const worldH = mmToWorldHeight(part.heightMm);
        const isBin = part.stage === 'IN_PASS_BIN' || part.stage === 'IN_REJECT_BIN';
        const scaleFactor = isBin ? 0.72 : 1.0;

        if (!entry) {
          const group = new THREE.Group();
          const bodyMat = new THREE.MeshStandardMaterial({
            color: part.visualColorHex,
            roughness: part.colorCondition === 'acceptable' ? 0.28 : 0.65,
            metalness: part.colorCondition === 'acceptable' ? 0.45 : 0.15,
          });
          const bodyMesh = new THREE.Mesh(unitBoxGeo, bodyMat);
          bodyMesh.scale.set(part.width, worldH, part.depth);
          bodyMesh.castShadow = true;
          bodyMesh.receiveShadow = true;

          const capMat = new THREE.MeshStandardMaterial({
            color: 0xe2e8f0,
            roughness: 0.25,
            metalness: 0.75,
          });
          const capMesh = new THREE.Mesh(unitCapGeo, capMat);
          capMesh.scale.set(part.width, 1, part.depth);
          capMesh.position.y = worldH / 2 + 0.02;
          capMesh.castShadow = true;

          group.add(bodyMesh, capMesh);
          scene.add(group);
          entry = { group, bodyMat, capMesh, capMat };
          partMeshes.set(part.id, entry);
        }

        entry.group.position.set(part.x, part.y, part.z);
        entry.group.scale.setScalar(scaleFactor);

        // Tint top cap bezel once classified so operator sees decision at a glance
        if (part.decision === 'PASS') {
          entry.capMat.color.setHex(0x10b981);
          entry.capMat.emissive.setHex(0x064e3b);
          entry.capMat.emissiveIntensity = 0.35;
        } else if (part.decision === 'REJECT') {
          entry.capMat.color.setHex(0xef4444);
          entry.capMat.emissive.setHex(0x7f1d1d);
          entry.capMat.emissiveIntensity = 0.4;
        }
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Reusable matrix for InstancedMesh cleats (zero GC in loop)
    const dummyMat4 = new THREE.Matrix4();
    const dummyPos = new THREE.Vector3();
    const dummyQuat = new THREE.Quaternion();
    const dummyScale = new THREE.Vector3(1, 1, 1);

    // Animation loop
    let frameId = 0;
    let lastTimeMs = performance.now();
    let lastUiPushMs = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTimeMs) / 1000);
      lastTimeMs = now;

      // Advance simulation engine
      engine.step(dt);
      const snap = engine.getSnapshot();

      // Update belt cleats
      const spacing = beltLength / cleatCount;
      for (let i = 0; i < cleatCount; i++) {
        const rawOffset = (i * spacing + snap.beltOffset * 1.4) % beltLength;
        const cx = BELT_START_X + rawOffset;
        dummyPos.set(cx, BELT_TOP_Y + 0.006, 0);
        dummyMat4.compose(dummyPos, dummyQuat, dummyScale);
        cleatInstanced.setMatrixAt(i, dummyMat4);
      }
      cleatInstanced.instanceMatrix.needsUpdate = true;

      // Update motor LED
      if (snap.controlState === 'PICKING') {
        motorStatusMat.color.setHex(0xf59e0b);
        motorStatusMat.emissive.setHex(0xd97706);
      } else if (snap.isRunning) {
        motorStatusMat.color.setHex(0x10b981);
        motorStatusMat.emissive.setHex(0x059669);
      } else {
        motorStatusMat.color.setHex(0x64748b);
        motorStatusMat.emissive.setHex(0x000000);
      }

      // Update X-ray tunnel beam & dynamic Max Height laser gauge
      heightBeam.position.y = mmToWorldHeight(snap.maxHeightMm);
      const partInsidePortal = snap.parts.some(
        (p) =>
          p.stage === 'ON_BELT' &&
          Math.abs(p.x - SENSOR_1_X) <= PORTAL_HALF_LEN * 0.85
      );
      xrayPlaneMat.opacity = partInsidePortal ? 0.42 : 0.14;
      xrayPlaneMat.color.setHex(partInsidePortal ? 0x0ea5e9 : 0x38bdf8);

      // Update Photoeye beam
      const atPick = snap.parts.some(
        (p) =>
          (p.stage === 'AT_PICK_STOP' || p.stage === 'ON_BELT') &&
          Math.abs(p.x - SENSOR_2_X) < 0.25
      );
      photoBeamMat.color.setHex(atPick ? 0xf59e0b : 0x10b981);
      photoBeamMat.opacity = atPick ? 0.95 : 0.55;

      // Update Two-Link Robotic Arm IK
      const ik = solveTwoLinkArmIK(
        snap.arm.effectorPos.x,
        snap.arm.effectorPos.y + 0.18, // wrist flange offset above gripper tips
        snap.arm.effectorPos.z
      );
      robotTurret.rotation.y = ik.yaw;
      shoulderPivot.rotation.x = -ik.q1;
      elbowPivot.rotation.x = -ik.q2;
      wristPivot.rotation.x = -ik.wristPitch;

      const jawOffset = 0.065 + snap.arm.gripperOpen * 0.095;
      jawLeft.position.x = -jawOffset;
      jawRight.position.x = jawOffset;

      // Sync parts
      syncPartsToScene(snap.parts);

      // Smooth camera preset glide
      if (presetTargetRef.current.active) {
        const lambda = 6.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          presetTargetRef.current.pos.x,
          lambda,
          dt
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          presetTargetRef.current.pos.y,
          lambda,
          dt
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          presetTargetRef.current.pos.z,
          lambda,
          dt
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          presetTargetRef.current.target.x,
          lambda,
          dt
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          presetTargetRef.current.target.y,
          lambda,
          dt
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          presetTargetRef.current.target.z,
          lambda,
          dt
        );
        if (
          camera.position.distanceTo(presetTargetRef.current.pos) < 0.03 &&
          controls.target.distanceTo(presetTargetRef.current.target) < 0.03
        ) {
          presetTargetRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Push React snapshot at ~15 Hz to keep DOM crisp without excessive re-renders
      if (now - lastUiPushMs >= 65) {
        lastUiPushMs = now;
        onSnapshotRef.current(snap);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    const resizeObserver = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      for (const entry of partMeshes.values()) {
        entry.bodyMat.dispose();
        entry.capMat.dispose();
      }
      partMeshes.clear();

      for (const d of disposables) {
        d.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [engine]);

  return (
    <div className="relative w-full h-full bg-[#EEF2F6]">
      <div ref={mountRef} className="w-full h-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100/95 p-6 text-center">
          <div className="max-w-sm rounded-lg border border-slate-300 bg-white p-5 shadow-sm">
            <p className="text-sm font-semibold text-slate-900">
              3D WebGL Viewport Paused
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Graphics context was suspended by the browser and will restore automatically.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
