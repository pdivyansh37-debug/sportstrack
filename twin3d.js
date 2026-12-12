/**
 * twin3d.js
 * Real-Time Interactive 3D Biomechanical Digital Twin Engine (Three.js)
 * Renders a volumetric anatomical human rig, studio force-plate stage,
 * joint risk heatmaps, and 360° orbit/pan/zoom camera controls.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { POSE_LANDMARKS } from './kinematics.js';

const BONE_CONNECTIONS = [
  // Torso & Spine
  { a: POSE_LANDMARKS.LEFT_SHOULDER, b: POSE_LANDMARKS.RIGHT_SHOULDER, rTop: 0.042, rBot: 0.042, part: 'torso' },
  { a: POSE_LANDMARKS.LEFT_HIP, b: POSE_LANDMARKS.RIGHT_HIP, rTop: 0.045, rBot: 0.045, part: 'pelvis' },
  { a: POSE_LANDMARKS.LEFT_SHOULDER, b: POSE_LANDMARKS.LEFT_HIP, rTop: 0.052, rBot: 0.044, part: 'torso' },
  { a: POSE_LANDMARKS.RIGHT_SHOULDER, b: POSE_LANDMARKS.RIGHT_HIP, rTop: 0.052, rBot: 0.044, part: 'torso' },
  // Left Arm
  { a: POSE_LANDMARKS.LEFT_SHOULDER, b: POSE_LANDMARKS.LEFT_ELBOW, rTop: 0.046, rBot: 0.036, part: 'arm' },
  { a: POSE_LANDMARKS.LEFT_ELBOW, b: POSE_LANDMARKS.LEFT_WRIST, rTop: 0.035, rBot: 0.025, part: 'arm' },
  // Right Arm
  { a: POSE_LANDMARKS.RIGHT_SHOULDER, b: POSE_LANDMARKS.RIGHT_ELBOW, rTop: 0.046, rBot: 0.036, part: 'arm' },
  { a: POSE_LANDMARKS.RIGHT_ELBOW, b: POSE_LANDMARKS.RIGHT_WRIST, rTop: 0.035, rBot: 0.025, part: 'arm' },
  // Left Leg
  { a: POSE_LANDMARKS.LEFT_HIP, b: POSE_LANDMARKS.LEFT_KNEE, rTop: 0.072, rBot: 0.052, part: 'leftLeg' },
  { a: POSE_LANDMARKS.LEFT_KNEE, b: POSE_LANDMARKS.LEFT_ANKLE, rTop: 0.050, rBot: 0.034, part: 'leftLeg' },
  { a: POSE_LANDMARKS.LEFT_ANKLE, b: POSE_LANDMARKS.LEFT_FOOT_INDEX, rTop: 0.030, rBot: 0.024, part: 'leftFoot' },
  // Right Leg
  { a: POSE_LANDMARKS.RIGHT_HIP, b: POSE_LANDMARKS.RIGHT_KNEE, rTop: 0.072, rBot: 0.052, part: 'rightLeg' },
  { a: POSE_LANDMARKS.RIGHT_KNEE, b: POSE_LANDMARKS.RIGHT_ANKLE, rTop: 0.050, rBot: 0.034, part: 'rightLeg' },
  { a: POSE_LANDMARKS.RIGHT_ANKLE, b: POSE_LANDMARKS.RIGHT_FOOT_INDEX, rTop: 0.030, rBot: 0.024, part: 'rightFoot' }
];

const JOINT_INDICES = [
  POSE_LANDMARKS.LEFT_SHOULDER,
  POSE_LANDMARKS.RIGHT_SHOULDER,
  POSE_LANDMARKS.LEFT_ELBOW,
  POSE_LANDMARKS.RIGHT_ELBOW,
  POSE_LANDMARKS.LEFT_WRIST,
  POSE_LANDMARKS.RIGHT_WRIST,
  POSE_LANDMARKS.LEFT_HIP,
  POSE_LANDMARKS.RIGHT_HIP,
  POSE_LANDMARKS.LEFT_KNEE,
  POSE_LANDMARKS.RIGHT_KNEE,
  POSE_LANDMARKS.LEFT_ANKLE,
  POSE_LANDMARKS.RIGHT_ANKLE
];

const COLORS = {
  safe: new THREE.Color(0x00e5ff),
  emerald: new THREE.Color(0x10b981),
  caution: new THREE.Color(0xf59e0b),
  danger: new THREE.Color(0xef4444),
  torso: new THREE.Color(0x1e293b),
  torsoEdge: new THREE.Color(0x38bdf8),
  jointCore: new THREE.Color(0xe2e8f0)
};

export class BiomechTwin3D {
  constructor(container) {
    this.container = container;
    this.isDisposed = false;
    this.lastLandmarks = null;
    this.lastRiskData = null;

    // Scene setup
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b12);
    this.scene.fog = new THREE.FogExp2(0x070b12, 0.11);

    const width = Math.max(300, container.clientWidth || 640);
    const height = Math.max(240, container.clientHeight || 480);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 40);
    this.camera.position.set(1.55, 1.35, 2.35);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.outline = 'none';
    this.container.appendChild(this.renderer.domElement);

    // Interactive 360° Orbit Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.92, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 1.1;
    this.controls.maxDistance = 6.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.update();

    this._setupStudioLights();
    this._setupForcePlateStage();
    this._setupHumanRig();

    // Auto-resize observer
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);

    // Smooth idle render loop for OrbitControls damping
    this._animate = this._animate.bind(this);
    this._rafId = requestAnimationFrame(this._animate);
  }

  _setupStudioLights() {
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
    keyLight.position.set(2.5, 4.5, 3.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 12;
    this.scene.add(keyLight);

    const cyanRim = new THREE.PointLight(0x00e5ff, 2.2, 8);
    cyanRim.position.set(-2.0, 2.2, -1.6);
    this.scene.add(cyanRim);

    const emeraldRim = new THREE.PointLight(0x10b981, 1.3, 7);
    emeraldRim.position.set(2.0, 1.0, -1.8);
    this.scene.add(emeraldRim);
  }

  _setupForcePlateStage() {
    // Matte studio floor
    const floorGeo = new THREE.CircleGeometry(6, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0a1019,
      roughness: 0.72,
      metalness: 0.25
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Precision grid
    const grid = new THREE.GridHelper(6, 24, 0x1e3a5f, 0x111c2e);
    grid.position.y = 0.002;
    this.scene.add(grid);

    // Dual Force-Plate Pad
    const plateGeo = new THREE.BoxGeometry(0.95, 0.02, 0.65);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x111a28,
      roughness: 0.4,
      metalness: 0.6
    });
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.position.set(0, 0.01, 0);
    plate.receiveShadow = true;
    this.scene.add(plate);

    // Left & Right Foot Pressure Rings
    const ringGeo = new THREE.RingGeometry(0.09, 0.125, 32);
    const leftRingMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
    const rightRingMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
    this.leftFootRing = new THREE.Mesh(ringGeo, leftRingMat);
    this.leftFootRing.rotation.x = -Math.PI / 2;
    this.leftFootRing.position.set(-0.18, 0.024, 0);

    this.rightFootRing = new THREE.Mesh(ringGeo, rightRingMat);
    this.rightFootRing.rotation.x = -Math.PI / 2;
    this.rightFootRing.position.set(0.18, 0.024, 0);

    this.scene.add(this.leftFootRing);
    this.scene.add(this.rightFootRing);
  }

  _setupHumanRig() {
    this.rigGroup = new THREE.Group();
    this.scene.add(this.rigGroup);

    // Head + Visor
    const headGeo = new THREE.SphereGeometry(0.105, 24, 24);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.5,
      emissive: 0x003344,
      emissiveIntensity: 0.35
    });
    this.headMesh = new THREE.Mesh(headGeo, headMat);
    this.headMesh.castShadow = true;
    this.rigGroup.add(this.headMesh);

    const visorGeo = new THREE.BoxGeometry(0.14, 0.042, 0.08);
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 0.75,
      roughness: 0.15,
      metalness: 0.8
    });
    this.visorMesh = new THREE.Mesh(visorGeo, visorMat);
    this.visorMesh.position.set(0, 0.01, 0.065);
    this.headMesh.add(this.visorMesh);

    // Sculpted Ribcage Core
    const chestGeo = new THREE.CylinderGeometry(0.145, 0.115, 0.34, 16);
    const chestMat = new THREE.MeshStandardMaterial({
      color: 0x162233,
      roughness: 0.4,
      metalness: 0.55,
      transparent: true,
      opacity: 0.92
    });
    this.chestMesh = new THREE.Mesh(chestGeo, chestMat);
    this.chestMesh.castShadow = true;
    this.rigGroup.add(this.chestMesh);

    // Tapered Limb Capsules
    this.boneMeshes = BONE_CONNECTIONS.map((conn) => {
      const geo = new THREE.CylinderGeometry(conn.rTop, conn.rBot, 1, 16);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.45
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      this.rigGroup.add(mesh);
      return { mesh, mat, conn };
    });

    // Joint Spheres
    this.jointMeshes = {};
    for (const idx of JOINT_INDICES) {
      const isKnee = idx === POSE_LANDMARKS.LEFT_KNEE || idx === POSE_LANDMARKS.RIGHT_KNEE;
      const geo = new THREE.SphereGeometry(isKnee ? 0.056 : 0.042, 18, 18);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0x00e5ff,
        emissiveIntensity: isKnee ? 0.55 : 0.25,
        roughness: 0.25,
        metalness: 0.65
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      this.rigGroup.add(mesh);
      this.jointMeshes[idx] = { mesh, mat };
    }

    // 3D Knee Valgus Indicator Rings
    const kneeRingGeo = new THREE.TorusGeometry(0.085, 0.008, 12, 32);
    this.leftKneeRing = new THREE.Mesh(kneeRingGeo, new THREE.MeshBasicMaterial({ color: 0x10b981 }));
    this.rightKneeRing = new THREE.Mesh(kneeRingGeo, new THREE.MeshBasicMaterial({ color: 0x10b981 }));
    this.leftKneeRing.rotation.x = Math.PI / 2;
    this.rightKneeRing.rotation.x = Math.PI / 2;
    this.rigGroup.add(this.leftKneeRing);
    this.rigGroup.add(this.rightKneeRing);
  }

  /**
   * Projects MediaPipe normalized (0..1) landmarks into grounded 3D studio meters.
   */
  _landmarksToVectors(landmarks) {
    // Center horizontally around hip midpoint and ground lowest foot to y = 0.03
    const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
    const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
    const centerX = lHip && rHip ? (lHip.x + rHip.x) * 0.5 : 0.5;

    const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
    const lFoot = landmarks[POSE_LANDMARKS.LEFT_FOOT_INDEX];
    const rFoot = landmarks[POSE_LANDMARKS.RIGHT_FOOT_INDEX];
    const maxY = Math.max(
      lAnkle?.y || 0.85,
      rAnkle?.y || 0.85,
      lFoot?.y || 0.85,
      rFoot?.y || 0.85
    );

    const scaleXY = 1.85;
    const scaleZ = 1.25;
    const vecs = new Array(33);

    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i];
      if (!lm) continue;
      const x = (lm.x - centerX) * scaleXY;
      const y = Math.max(0.03, (maxY - lm.y) * scaleXY + 0.04);
      const z = -(lm.z || 0) * scaleZ;
      vecs[i] = new THREE.Vector3(x, y, z);
    }
    return vecs;
  }

  updatePose(landmarks, riskData = {}) {
    if (!landmarks || landmarks.length < 33) return;
    this.lastLandmarks = landmarks;
    this.lastRiskData = riskData;

    const vecs = this._landmarksToVectors(landmarks);
    const up = new THREE.Vector3(0, 1, 0);

    // Risk colors for left & right knees
    const lValgus = riskData.leftValgus || 0;
    const rValgus = riskData.rightValgus || 0;
    const lColor = lValgus >= 15 ? COLORS.danger : lValgus >= 10 ? COLORS.caution : COLORS.emerald;
    const rColor = rValgus >= 15 ? COLORS.danger : rValgus >= 10 ? COLORS.caution : COLORS.emerald;

    // Position Head
    const nose = vecs[POSE_LANDMARKS.NOSE];
    if (nose) {
      this.headMesh.position.copy(nose);
    }

    // Position Ribcage between shoulders and hips
    const ls = vecs[POSE_LANDMARKS.LEFT_SHOULDER];
    const rs = vecs[POSE_LANDMARKS.RIGHT_SHOULDER];
    const lh = vecs[POSE_LANDMARKS.LEFT_HIP];
    const rh = vecs[POSE_LANDMARKS.RIGHT_HIP];
    if (ls && rs && lh && rh) {
      const midShoulder = new THREE.Vector3().addVectors(ls, rs).multiplyScalar(0.5);
      const midHip = new THREE.Vector3().addVectors(lh, rh).multiplyScalar(0.5);
      const torsoCenter = new THREE.Vector3().addVectors(midShoulder, midHip).multiplyScalar(0.5);
      const torsoDir = new THREE.Vector3().subVectors(midShoulder, midHip);
      const torsoLen = Math.max(0.15, torsoDir.length());
      this.chestMesh.position.copy(torsoCenter);
      this.chestMesh.scale.set(1, torsoLen / 0.34, 0.72);
      if (torsoLen > 0.001) {
        this.chestMesh.quaternion.setFromUnitVectors(up, torsoDir.normalize());
      }
    }

    // Position & Orient Limb Capsules
    for (const item of this.boneMeshes) {
      const pA = vecs[item.conn.a];
      const pB = vecs[item.conn.b];
      if (!pA || !pB) {
        item.mesh.visible = false;
        continue;
      }
      item.mesh.visible = true;
      const diff = new THREE.Vector3().subVectors(pB, pA);
      const len = diff.length();
      if (len < 0.001) continue;

      item.mesh.position.addVectors(pA, pB).multiplyScalar(0.5);
      item.mesh.scale.set(1, len, 1);
      item.mesh.quaternion.setFromUnitVectors(up, diff.normalize());

      // Dynamic risk tinting on legs
      if (item.conn.part === 'leftLeg') {
        item.mat.color.copy(lColor);
        item.mat.emissive.copy(lColor);
        item.mat.emissiveIntensity = lValgus >= 10 ? 0.55 : 0.22;
      } else if (item.conn.part === 'rightLeg') {
        item.mat.color.copy(rColor);
        item.mat.emissive.copy(rColor);
        item.mat.emissiveIntensity = rValgus >= 10 ? 0.55 : 0.22;
      }
    }

    // Position Joint Spheres
    for (const idx of JOINT_INDICES) {
      const p = vecs[idx];
      const j = this.jointMeshes[idx];
      if (!p || !j) continue;
      j.mesh.position.copy(p);
      if (idx === POSE_LANDMARKS.LEFT_KNEE) {
        j.mat.color.copy(lColor);
        j.mat.emissive.copy(lColor);
      } else if (idx === POSE_LANDMARKS.RIGHT_KNEE) {
        j.mat.color.copy(rColor);
        j.mat.emissive.copy(rColor);
      }
    }

    // Position 3D Knee Valgus Rings & Force-Plate Foot Rings
    const lKnee = vecs[POSE_LANDMARKS.LEFT_KNEE];
    const rKnee = vecs[POSE_LANDMARKS.RIGHT_KNEE];
    if (lKnee) {
      this.leftKneeRing.position.copy(lKnee);
      this.leftKneeRing.material.color.copy(lColor);
    }
    if (rKnee) {
      this.rightKneeRing.position.copy(rKnee);
      this.rightKneeRing.material.color.copy(rColor);
    }

    const lAnk = vecs[POSE_LANDMARKS.LEFT_ANKLE];
    const rAnk = vecs[POSE_LANDMARKS.RIGHT_ANKLE];
    if (lAnk) {
      this.leftFootRing.position.set(lAnk.x, 0.024, lAnk.z);
      this.leftFootRing.material.color.copy(lColor);
    }
    if (rAnk) {
      this.rightFootRing.position.set(rAnk.x, 0.024, rAnk.z);
      this.rightFootRing.material.color.copy(rColor);
    }
  }

  setCameraPreset(preset) {
    switch (preset) {
      case 'front':
        this.camera.position.set(0, 1.05, 2.75);
        this.controls.target.set(0, 0.92, 0);
        break;
      case 'side':
        this.camera.position.set(2.65, 1.05, 0);
        this.controls.target.set(0, 0.92, 0);
        break;
      case 'top':
        this.camera.position.set(0, 3.2, 0.45);
        this.controls.target.set(0, 0.85, 0);
        break;
      case 'iso':
      default:
        this.camera.position.set(1.55, 1.35, 2.35);
        this.controls.target.set(0, 0.92, 0);
        break;
    }
    this.controls.update();
  }

  resize() {
    if (this.isDisposed || !this.container) return;
    const width = Math.max(200, this.container.clientWidth || 640);
    const height = Math.max(180, this.container.clientHeight || 480);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _animate() {
    if (this.isDisposed) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._rafId = requestAnimationFrame(this._animate);
  }

  dispose() {
    this.isDisposed = true;
    cancelAnimationFrame(this._rafId);
    this._resizeObserver?.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
