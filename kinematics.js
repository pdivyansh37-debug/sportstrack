/**
 * Kinematics & Biomechanics Calculation Engine
 * Handles 2D/3D angle calculations, knee valgus (FPPA), ACL injury risk scoring,
 * sports-specific biomechanical profiles, Jump kinematics & LESS scoring.
 */

// MediaPipe Landmark Index References
export const POSE_LANDMARKS = {
  NOSE: 0,
  LEFT_EYE_INNER: 1, LEFT_EYE: 2, LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4, RIGHT_EYE: 5, RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7, RIGHT_EAR: 8,
  MOUTH_LEFT: 9, MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13, RIGHT_ELBOW: 14,
  LEFT_WRIST: 15, RIGHT_WRIST: 16,
  LEFT_PINKY: 17, RIGHT_PINKY: 18,
  LEFT_INDEX: 19, RIGHT_INDEX: 20,
  LEFT_THUMB: 21, RIGHT_THUMB: 22,
  LEFT_HIP: 23, RIGHT_HIP: 24,
  LEFT_KNEE: 25, RIGHT_KNEE: 26,
  LEFT_ANKLE: 27, RIGHT_ANKLE: 28,
  LEFT_HEEL: 29, RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31, RIGHT_FOOT_INDEX: 32
};

// Sports-Specific Biomechanical Risk Weightings
export const SPORTS_PROFILES = {
  strength: {
    name: 'Powerlifting & Strength',
    icon: '🏋️',
    valgusWeight: 1.3,
    landingWeight: 1.2,
    asymmetryWeight: 1.25,
    trunkWeight: 1.35,
    focus: 'Squat depth, knee tracking & neutral spine under heavy load'
  },
  hypertrophy: {
    name: 'Hypertrophy & Bodybuilding',
    icon: '💪',
    valgusWeight: 1.15,
    landingWeight: 1.0,
    asymmetryWeight: 1.3,
    trunkWeight: 1.15,
    focus: 'Full range of motion (ROM %), controlled tempo & zero momentum swing'
  },
  crossfit: {
    name: 'CrossFit & Functional',
    icon: '🔥',
    valgusWeight: 1.25,
    landingWeight: 1.35,
    asymmetryWeight: 1.15,
    trunkWeight: 1.2,
    focus: 'Box jump shock absorption, GCT/RSI & fatigue valgus guard'
  },
  mobility: {
    name: 'Gym Rehab & Mobility',
    icon: '🧘',
    valgusWeight: 1.0,
    landingWeight: 1.0,
    asymmetryWeight: 1.1,
    trunkWeight: 1.0,
    focus: 'Safe joint alignment, unilateral balance & progressive loading'
  },
  cricket: {
    name: 'Cricket',
    icon: '🏏',
    valgusWeight: 1.25,      // Front-foot brace & knee valgus on delivery
    landingWeight: 1.3,      // High-impulse front-foot plant
    asymmetryWeight: 1.2,
    trunkWeight: 1.35,       // Contralateral lumbar side-flexion stress
    focus: 'Bowling arm extension (15°), front-knee brace & lumbar trunk crunch'
  },
  basketball: {
    name: 'Basketball',
    icon: '🏀',
    valgusWeight: 1.25,      // High risk during rebound landings & cuts
    landingWeight: 1.35,     // Critical impact absorption
    asymmetryWeight: 1.0,
    trunkWeight: 1.1,
    focus: 'Rebound landings, rapid deceleration & cutting mechanics'
  },
  football: {
    name: 'Football / Soccer',
    icon: '⚽',
    valgusWeight: 1.35,      // Plant-and-kick knee valgus & rotational torque
    landingWeight: 1.1,
    asymmetryWeight: 1.3,    // Unilateral kicking limb dominance
    trunkWeight: 1.2,
    focus: 'Single-leg plant stability & sharp change-of-direction (COD)'
  },
  badminton: {
    name: 'Badminton / Volleyball',
    icon: '🏸',
    valgusWeight: 1.2,
    landingWeight: 1.4,      // Backward jump smash impact
    asymmetryWeight: 1.2,
    trunkWeight: 1.25,       // Hyperextension recovery
    focus: 'Overhead smash landing & deep explosive lunges'
  },
  running: {
    name: 'Athletics / Running',
    icon: '🏃',
    valgusWeight: 1.0,
    landingWeight: 1.15,
    asymmetryWeight: 1.4,    // Bilateral gait symmetry is key
    trunkWeight: 1.0,
    focus: 'Cadence symmetry, ground contact stability & knee tracking'
  },
  skiing: {
    name: 'Skiing / Winter Sports',
    icon: '🎿',
    valgusWeight: 1.3,
    landingWeight: 1.2,
    asymmetryWeight: 1.25,
    trunkWeight: 1.3,        // Forward torso & quad dominant loading
    focus: 'Deep asymmetric knee flexion load & eccentric quad control'
  },
  general: {
    name: 'General / Rehab',
    icon: '🧘',
    valgusWeight: 1.0,
    landingWeight: 1.0,
    asymmetryWeight: 1.0,
    trunkWeight: 1.0,
    focus: 'Standard clinical baseline & inclusive movement lab'
  }
};

/**
 * Temporal Exponential Moving Average (EMA) Landmark Smoother
 * Eliminates webcam frame jitter while preserving rapid athletic motion dynamics.
 */
export class LandmarkSmoother {
  constructor(alpha = 0.45) {
    this.alpha = alpha;
    this.smoothedLandmarks = null;
  }

  reset() {
    this.smoothedLandmarks = null;
  }

  smooth(rawLandmarks) {
    if (!rawLandmarks || rawLandmarks.length === 0) return rawLandmarks;

    if (!this.smoothedLandmarks || this.smoothedLandmarks.length !== rawLandmarks.length) {
      this.smoothedLandmarks = rawLandmarks.map(pt => ({ ...pt }));
      return this.smoothedLandmarks;
    }

    for (let i = 0; i < rawLandmarks.length; i++) {
      const raw = rawLandmarks[i];
      const prev = this.smoothedLandmarks[i];
      if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) continue;

      const vis = raw.visibility !== undefined ? raw.visibility : 1.0;

      // Hold previous position if landmark is occluded/unreliable to prevent skeleton teleporting
      if (vis < 0.35) {
        prev.visibility = vis;
        continue;
      }

      // Dynamic velocity-sensitive smoothing with outlier glitch rejection
      const dist = Math.hypot(raw.x - prev.x, raw.y - prev.y);
      let adaptiveAlpha;
      if (dist > 0.25 && vis < 0.65) {
        // Momentary glitch spike: heavily damp instead of snapping
        adaptiveAlpha = 0.12;
      } else {
        adaptiveAlpha = Math.min(0.82, Math.max(this.alpha, this.alpha + dist * 2.5));
      }

      prev.x = prev.x + adaptiveAlpha * (raw.x - prev.x);
      prev.y = prev.y + adaptiveAlpha * (raw.y - prev.y);
      prev.z = (prev.z || 0) + adaptiveAlpha * ((raw.z || 0) - (prev.z || 0));
      prev.visibility = vis;
    }

    return this.smoothedLandmarks;
  }
}

/**
 * MediaPipe landmarks are normalized 0-1 on each axis separately, so on a 16:9 frame one
 * x-unit spans 1.78x more pixels than one y-unit. Angles computed straight from x/y are
 * therefore skewed. We keep the source video aspect ratio (width / height) here and scale
 * x (and z, which MediaPipe expresses in x-scale) into square "height units" before any
 * angle is taken. Defaults to 1 (square), which leaves old behaviour unchanged.
 */
let videoAspectRatio = 1;

export function setVideoAspectRatio(width, height) {
  const ratio = width > 0 && height > 0 ? width / height : 1;
  // Ignore absurd values (bad metadata) so one glitch cannot wreck every angle
  videoAspectRatio = ratio >= 0.3 && ratio <= 4 ? ratio : 1;
  return videoAspectRatio;
}

export function getVideoAspectRatio() {
  return videoAspectRatio;
}

/**
 * Calculates 2D planar angle between three points with vertex at point B (degrees)
 */
export function calculateAngle(a, b, c) {
  return calculateAngle2D(a, b, c);
}

export function calculateAngle2D(a, b, c) {
  if (!a || !b || !c) return 180;

  const ar = videoAspectRatio;
  const radians = Math.atan2(c.y - b.y, (c.x - b.x) * ar) - Math.atan2(a.y - b.y, (a.x - b.x) * ar);
  let angle = Math.abs((radians * 180.0) / Math.PI);

  if (angle > 180.0) {
    angle = 360 - angle;
  }
  return Math.round(angle * 10) / 10;
}

/**
 * Calculates 3D spatial angle between vectors BA and BC using coordinates (x, y, z)
 */
export function calculateAngle3D(a, b, c, depthScale = 1.2) {
  if (!a || !b || !c) return 180;

  const ar = videoAspectRatio;
  const v1 = {
    x: (a.x - b.x) * ar,
    y: a.y - b.y,
    z: ((a.z || 0) - (b.z || 0)) * depthScale * ar
  };
  const v2 = {
    x: (c.x - b.x) * ar,
    y: c.y - b.y,
    z: ((c.z || 0) - (b.z || 0)) * depthScale * ar
  };

  const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
  const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y + v1.z * v1.z);
  const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y + v2.z * v2.z);

  if (mag1 === 0 || mag2 === 0) return 180;

  const cosTheta = Math.max(-1.0, Math.min(1.0, dot / (mag1 * mag2)));
  const angle = Math.acos(cosTheta) * (180.0 / Math.PI);
  return Math.round(angle * 10) / 10;
}

/**
 * Calculates true Frontal Plane Projection Angle (FPPA) and Medial Knee Valgus Collapse.
 * Distinguishes between dangerous Medial Cave (valgus) and safe/beneficial Lateral Flare (varus).
 */
export function calculateKneeValgusFPPA(hip, knee, ankle, isLeft = true, oppositeHip = null) {
  if (!hip || !knee || !ankle) {
    return { fppa: 180, valgusCollapseDeg: 0, isValgus: false, direction: 'neutral' };
  }

  // 1. Calculate the mechanical reference axis from Hip to Ankle
  const verticalDelta = Math.max(0.001, ankle.y - hip.y);
  const kneeProgress = Math.max(0, Math.min(1, (knee.y - hip.y) / verticalDelta));
  const neutralAxisX = hip.x + kneeProgress * (ankle.x - hip.x);

  // 2. Identify the anatomical center/midline of the pelvis
  const midPelvisX = oppositeHip ? (hip.x + oppositeHip.x) / 2 : (isLeft ? hip.x - 0.1 : hip.x + 0.1);
  const medialSign = Math.sign(midPelvisX - hip.x);

  // 3. Medial displacement is positive when the knee moves towards the body's midline
  const medialOffset = (knee.x - neutralAxisX) * medialSign;

  // 4. Calculate 2D Frontal Plane Projection Angle
  const planarAngle = calculateAngle2D(hip, knee, ankle);
  const rawDeviation = Math.abs(180 - planarAngle);

  // Only inward (medial) displacement beyond physiological tolerance creates valgus ACL risk
  if (medialOffset > 0.006 && rawDeviation > 4) {
    const valgusCollapse = Math.min(45, Math.round(rawDeviation * 10) / 10);
    return {
      fppa: Math.round((180 - valgusCollapse) * 10) / 10,
      valgusCollapseDeg: valgusCollapse,
      isValgus: valgusCollapse > 7.5,
      direction: 'valgus'
    };
  }

  // Neutral or Lateral (Varus / Knees pushed out properly)
  return {
    fppa: 180,
    valgusCollapseDeg: 0,
    isValgus: false,
    direction: medialOffset < -0.006 ? 'varus' : 'neutral'
  };
}

/**
 * Calculates true Sagittal Knee Flexion depth combining 3D landmark geometry and frontal vertical compression.
 * Standing extension = 175°-180°, Parallel Squat = ~90°, Deep Squat = ~65°-75°.
 */
export function calculateKneeFlexion(hip, knee, ankle) {
  if (!hip || !knee || !ankle) return 180;

  // 1. 3D spatial joint angle
  const angle3D = calculateAngle3D(hip, knee, ankle, 1.4);

  // 2. Vertical kinematic leg segment compression
  const thighLen = Math.hypot((knee.x - hip.x) * videoAspectRatio, knee.y - hip.y);
  const shankLen = Math.hypot((ankle.x - knee.x) * videoAspectRatio, ankle.y - knee.y);
  const totalLegLen = Math.max(0.08, thighLen + shankLen);
  const verticalSpan = Math.max(0.01, Math.abs(ankle.y - hip.y));
  const compressionRatio = Math.min(1.0, verticalSpan / totalLegLen);

  // Map compression ratio [0.35..1.0] to anatomical angle [60°..180°]
  const compressionAngle = Math.max(60, Math.min(180, 60 + Math.pow(compressionRatio, 1.2) * 120));

  // Fuse 3D vector calculation with vertical compression for rock-solid stability
  const fusedFlexion = 0.55 * angle3D + 0.45 * compressionAngle;
  return Math.round(fusedFlexion * 10) / 10;
}

/**
 * Calculates Trunk Lateral Lean angle relative to gravity/vertical axis
 */
export function calculateTrunkLean(leftShoulder, rightShoulder, leftHip, rightHip) {
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return 0;

  const midShoulder = {
    x: (leftShoulder.x + rightShoulder.x) / 2,
    y: (leftShoulder.y + rightShoulder.y) / 2
  };
  const midHip = {
    x: (leftHip.x + rightHip.x) / 2,
    y: (leftHip.y + rightHip.y) / 2
  };

  const dx = (midShoulder.x - midHip.x) * videoAspectRatio;
  const dy = Math.max(0.01, Math.abs(midShoulder.y - midHip.y));

  const leanRadians = Math.atan2(Math.abs(dx), dy);
  return Math.round((leanRadians * 180 / Math.PI) * 10) / 10;
}

/**
 * Calculates Pelvic Tilt (Trendelenburg Angle) in degrees
 */
export function calculatePelvicTilt(leftHip, rightHip) {
  if (!leftHip || !rightHip) return 0;
  const dx = Math.abs(leftHip.x - rightHip.x) * videoAspectRatio;
  const dy = Math.abs(leftHip.y - rightHip.y);
  return Math.round((Math.atan2(dy, Math.max(0.01, dx)) * 180 / Math.PI) * 10) / 10;
}

/**
 * Calculates 3D Axial Segment Rotation (Yaw) in degrees from left/right paired landmarks
 * (e.g., Pelvic Rotation or Shoulder/Trunk Rotation using poseWorldLandmarks)
 */
export function calculateSegmentRotation3D(leftPt, rightPt) {
  if (!leftPt || !rightPt) return 0;
  const dx = leftPt.x - rightPt.x;
  const dz = (leftPt.z || 0) - (rightPt.z || 0);
  if (Math.hypot(dx, dz) < 0.01) return 0;
  const yawRad = Math.atan2(dz, Math.abs(dx));
  return Math.round((yawRad * 180 / Math.PI) * 10) / 10;
}

/**
 * Tracks Joint Angular Velocity (°/s) to detect rapid knee valgus / flexion collapse on impact
 */
export class JointVelocityTracker {
  constructor() {
    this.prevFlexion = null;
    this.prevTime = null;
    this.peakVelocityDegPerSec = 0;
  }

  reset() {
    this.prevFlexion = null;
    this.prevTime = null;
    this.peakVelocityDegPerSec = 0;
  }

  update(avgFlexion, timestampMs = Date.now()) {
    if (this.prevFlexion === null || this.prevTime === null) {
      this.prevFlexion = avgFlexion;
      this.prevTime = timestampMs;
      return { currentVelocity: 0, peakVelocity: this.peakVelocityDegPerSec };
    }

    const dtSec = (timestampMs - this.prevTime) / 1000;
    if (dtSec <= 0.005) {
      return { currentVelocity: 0, peakVelocity: this.peakVelocityDegPerSec };
    }

    const vel = Math.round(Math.abs(avgFlexion - this.prevFlexion) / dtSec);
    if (vel > this.peakVelocityDegPerSec && vel < 1200) {
      this.peakVelocityDegPerSec = vel;
    }

    this.prevFlexion = avgFlexion;
    this.prevTime = timestampMs;
    return { currentVelocity: vel, peakVelocity: this.peakVelocityDegPerSec };
  }
}

/**
 * Calculates Limb Asymmetry %
 */
export function calculateAsymmetry(valLeft, valRight) {
  if (!valLeft && !valRight) return 0;
  const max = Math.max(valLeft, valRight);
  if (max === 0) return 0;
  const diff = Math.abs(valLeft - valRight);
  return Math.round((diff / max) * 100);
}

/**
 * Computes Mean Absolute Error (MAE), Max Error, and Bias against ground-truth
 * (e.g., clinical goniometer angles or jump-mat measurements) for validation studies.
 */
export function evaluateValidationError(predictedValues = [], groundTruthValues = []) {
  const n = Math.min(predictedValues.length, groundTruthValues.length);
  if (n === 0) {
    return { count: 0, mae: 0, maxError: 0, bias: 0 };
  }

  let absSum = 0;
  let signedSum = 0;
  let maxErr = 0;

  for (let i = 0; i < n; i++) {
    const diff = Number(predictedValues[i]) - Number(groundTruthValues[i]);
    const absDiff = Math.abs(diff);
    absSum += absDiff;
    signedSum += diff;
    if (absDiff > maxErr) maxErr = absDiff;
  }

  return {
    count: n,
    mae: Math.round((absSum / n) * 100) / 100,
    maxError: Math.round(maxErr * 100) / 100,
    bias: Math.round((signedSum / n) * 100) / 100
  };
}

/**
 * Comprehensive ACL Injury Risk Assessment Algorithm with Sports-Specific Weighting
 */
export function evaluateACLRisk(landmarks, exerciseType = 'squat', sportId = 'general', calibrationOffsets = null, worldLandmarks = null) {
  if (!landmarks || landmarks.length < 33) {
    return {
      score: 0,
      level: 'Calibrating',
      color: '#06b6d4',
      valgusLeft: 180,
      valgusRight: 180,
      collapseLeft: 0,
      collapseRight: 0,
      flexionLeft: 180,
      flexionRight: 180,
      avgFlexion: 180,
      asymmetry: 0,
      trunkLean: 0,
      pelvicTilt: 0,
      feedbacks: ['Position yourself fully in camera frame'],
      lessScore: 0,
      riskBreakdown: { valgusPenalty: 0, flexionPenalty: 0, asymmetryPenalty: 0, trunkPenalty: 0 }
    };
  }

  const profile = SPORTS_PROFILES[sportId] || SPORTS_PROFILES.general;

  const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const lKnee = landmarks[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = landmarks[POSE_LANDMARKS.RIGHT_KNEE];
  const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
  const lShoulder = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];

  const isVis = (pt) => pt && (pt.visibility === undefined || pt.visibility >= 0.35);
  const leftLegVisible = isVis(lHip) && isVis(lKnee) && isVis(lAnkle);
  const rightLegVisible = isVis(rHip) && isVis(rKnee) && isVis(rAnkle);

  const leftValgusData = leftLegVisible
    ? calculateKneeValgusFPPA(lHip, lKnee, lAnkle, true, rHip)
    : { fppa: 180, valgusCollapseDeg: 0, isValgus: false, direction: 'neutral' };
  const rightValgusData = rightLegVisible
    ? calculateKneeValgusFPPA(rHip, rKnee, rAnkle, false, lHip)
    : { fppa: 180, valgusCollapseDeg: 0, isValgus: false, direction: 'neutral' };

  if (calibrationOffsets) {
    if (leftLegVisible && calibrationOffsets.valgusL) {
      leftValgusData.valgusCollapseDeg = Math.max(0, Math.round((leftValgusData.valgusCollapseDeg - Math.abs(calibrationOffsets.valgusL) * 0.5) * 10) / 10);
      leftValgusData.fppa = Math.round((180 - leftValgusData.valgusCollapseDeg) * 10) / 10;
      leftValgusData.isValgus = leftValgusData.valgusCollapseDeg > 7.5;
    }
    if (rightLegVisible && calibrationOffsets.valgusR) {
      rightValgusData.valgusCollapseDeg = Math.max(0, Math.round((rightValgusData.valgusCollapseDeg - Math.abs(calibrationOffsets.valgusR) * 0.5) * 10) / 10);
      rightValgusData.fppa = Math.round((180 - rightValgusData.valgusCollapseDeg) * 10) / 10;
      rightValgusData.isValgus = rightValgusData.valgusCollapseDeg > 7.5;
    }
  }

  const leftFlexion = leftLegVisible
    ? (worldLandmarks && worldLandmarks.length >= 33
        ? calculateAngle3D(worldLandmarks[POSE_LANDMARKS.LEFT_HIP], worldLandmarks[POSE_LANDMARKS.LEFT_KNEE], worldLandmarks[POSE_LANDMARKS.LEFT_ANKLE], 1.0)
        : calculateKneeFlexion(lHip, lKnee, lAnkle))
    : 180;
  const rightFlexion = rightLegVisible
    ? (worldLandmarks && worldLandmarks.length >= 33
        ? calculateAngle3D(worldLandmarks[POSE_LANDMARKS.RIGHT_HIP], worldLandmarks[POSE_LANDMARKS.RIGHT_KNEE], worldLandmarks[POSE_LANDMARKS.RIGHT_ANKLE], 1.0)
        : calculateKneeFlexion(rHip, rKnee, rAnkle))
    : 180;
  const avgFlexion = (leftFlexion + rightFlexion) / 2;

  const trunkLean = calculateTrunkLean(lShoulder, rShoulder, lHip, rHip);
  const pelvicTilt = calculatePelvicTilt(lHip, rHip);
  const pelvicRotation3D = worldLandmarks && worldLandmarks.length >= 33
    ? calculateSegmentRotation3D(worldLandmarks[POSE_LANDMARKS.LEFT_HIP], worldLandmarks[POSE_LANDMARKS.RIGHT_HIP])
    : 0;
  const asymmetry = calculateAsymmetry(leftValgusData.valgusCollapseDeg, rightValgusData.valgusCollapseDeg);

  const feedbacks = [];
  let valgusPenalty = 0;
  let flexionPenalty = 0;
  let asymmetryPenalty = 0;
  let trunkPenalty = 0;

  // 1. Dynamic Knee Valgus Penalty & Specific Joint Directives
  const maxCollapse = Math.max(leftValgusData.valgusCollapseDeg, rightValgusData.valgusCollapseDeg);

  if (leftValgusData.valgusCollapseDeg > 12 && rightValgusData.valgusCollapseDeg > 12) {
    valgusPenalty = Math.min(65, 45 + (maxCollapse - 12) * 1.5) * profile.valgusWeight;
    feedbacks.push(`[${profile.name}] Bilateral knee valgus! Push knees out aligned with toes.`);
  } else if (leftValgusData.valgusCollapseDeg > 10) {
    valgusPenalty = Math.min(55, 35 + leftValgusData.valgusCollapseDeg * 1.2) * profile.valgusWeight;
    feedbacks.push(`[${profile.name}] Left knee caving inward (${leftValgusData.valgusCollapseDeg}°). Drive left knee outward over pinky toe.`);
  } else if (rightValgusData.valgusCollapseDeg > 10) {
    valgusPenalty = Math.min(55, 35 + rightValgusData.valgusCollapseDeg * 1.2) * profile.valgusWeight;
    feedbacks.push(`[${profile.name}] Right knee caving inward (${rightValgusData.valgusCollapseDeg}°). Drive right knee outward over pinky toe.`);
  } else if (maxCollapse > 6) {
    valgusPenalty = 16 * profile.valgusWeight;
    feedbacks.push(`[${profile.name}] Slight medial knee tracking. Maintain glute activation.`);
  }

  // 2. Landing / Flexion Stiffness Penalty (LESS Criteria)
  if (exerciseType === 'drop_jump' || exerciseType === 'jump') {
    if (avgFlexion > 155) {
      flexionPenalty = 28 * profile.landingWeight;
      feedbacks.push(`[${profile.name}] Stiff landing detected! Flex knees to at least 45° to dissipate ground reaction forces.`);
    } else if (avgFlexion > 140) {
      flexionPenalty = 15 * profile.landingWeight;
      feedbacks.push(`[${profile.name}] Land softer — increase knee flexion on impact.`);
    }
  } else if (exerciseType === 'squat' && avgFlexion < 105) {
    if (maxCollapse > 8) {
      valgusPenalty += 12 * profile.valgusWeight;
      feedbacks.push(`[${profile.name}] Knee cave at bottom of squat. Engage abduction muscles.`);
    }
  } else if (exerciseType === 'deadlift') {
    // Deadlift / Hip Hinge: Check torso neutral alignment & knee valgus lock
    if (trunkLean > 28) {
      trunkPenalty += 22 * profile.trunkWeight;
      feedbacks.push(`[Deadlift] Excessive torso/spinal lean (${trunkLean}°). Brace lats and keep chest proud.`);
    }
    if (avgFlexion < 115) {
      flexionPenalty += 12;
      feedbacks.push(`[Deadlift] Hips sitting too low (squatting the deadlift). Hinge hips back.`);
    }
  } else if (exerciseType === 'bicep_curl') {
    // Bicep Curl Isolation: Check elbow ROM & torso momentum swing
    const lElbow = landmarks[POSE_LANDMARKS.LEFT_ELBOW];
    const lWrist = landmarks[POSE_LANDMARKS.LEFT_WRIST];
    if (lShoulder && lElbow && lWrist) {
      const curlAngle = calculateAngle2D(lShoulder, lElbow, lWrist);
      if (curlAngle > 155 && trunkLean > 10) {
        trunkPenalty += 18;
        feedbacks.push(`[Bicep Curl] Avoid swinging torso (${trunkLean}°) to initiate lift. Keep elbows pinned.`);
      }
    }
  } else if (exerciseType === 'cricket_bowling') {
    // 1. ICC 15° Bowling Arm Elbow Extension Check (when arm is overhead)
    const rElbow = landmarks[POSE_LANDMARKS.RIGHT_ELBOW];
    const rWrist = landmarks[POSE_LANDMARKS.RIGHT_WRIST];
    if (rShoulder && rElbow && rWrist && rWrist.y < rShoulder.y) {
      const elbowAngle = calculateAngle2D(rShoulder, rElbow, rWrist);
      const elbowFlex = Math.max(0, 180 - elbowAngle);
      if (elbowFlex > 15) {
        flexionPenalty += 25;
        feedbacks.push(`[Cricket Bowling] Elbow bend ${Math.round(elbowFlex)}° (>15° limit). Keep bowling arm straight through release.`);
      }
    }
    // 2. Front-Knee Brace Stability (Left leg plant)
    if (leftFlexion < 145) {
      flexionPenalty += 18 * profile.landingWeight;
      feedbacks.push(`[Cricket Bowling] Front-knee collapse (${Math.round(leftFlexion)}°). Brace front leg stiffer at impact.`);
    }
    // 3. Lumbar Lateral Trunk Crunch
    if (trunkLean > 18) {
      trunkPenalty += 15 * profile.trunkWeight;
      feedbacks.push(`[Cricket Bowling] Excessive lateral trunk crunch (${trunkLean}°). High lumbar stress risk.`);
    }
  } else if (exerciseType === 'wall_sprint') {
    // Pro Wall Sprint: High-knee drive (<95°) + Stance leg triple-extension (>155°)
    const leadKnee = Math.min(leftFlexion, rightFlexion);
    const stanceKnee = Math.max(leftFlexion, rightFlexion);
    if (stanceKnee < 145) {
      flexionPenalty += 16 * profile.landingWeight;
      feedbacks.push(`[Wall Sprint] Incomplete stance extension (${Math.round(stanceKnee)}°). Push hard through the ground.`);
    }
    if (leadKnee > 125) {
      flexionPenalty += 10;
      feedbacks.push(`[Wall Sprint] Drive knee higher toward hip level for explosive sprint mechanics.`);
    }
  }

  // 3. Asymmetry Penalty
  if (asymmetry > 35 && maxCollapse > 5) {
    asymmetryPenalty = 14 * profile.asymmetryWeight;
    feedbacks.push(`[${profile.name}] High limb asymmetry (${asymmetry}%). Balance load equally.`);
  } else if (asymmetry > 20 && maxCollapse > 5) {
    asymmetryPenalty = 7 * profile.asymmetryWeight;
  }

  // 4. Trunk Sway & Pelvic Tilt Penalty
  if (trunkLean > 14) {
    trunkPenalty = 10 * profile.trunkWeight;
    feedbacks.push(`[${profile.name}] Trunk tilt (${trunkLean}°). Maintain upright core stability.`);
  } else if (trunkLean > 8) {
    trunkPenalty = 5 * profile.trunkWeight;
  }

  if (pelvicTilt > 8) {
    trunkPenalty += 6;
  }

  // Calculate LESS (Landing Error Scoring System) Score (0 to 15)
  let lessScore = 0;
  if (maxCollapse > 10) lessScore += 2;
  else if (maxCollapse > 5) lessScore += 1;
  if (avgFlexion > 150) lessScore += 2; // stiff landing
  else if (avgFlexion > 135) lessScore += 1;
  if (trunkLean > 10) lessScore += 1;
  if (asymmetry > 25) lessScore += 1;
  if (pelvicTilt > 6) lessScore += 1;

  let totalScore = Math.min(100, Math.round(valgusPenalty + flexionPenalty + asymmetryPenalty + trunkPenalty));

  if (feedbacks.length === 0) {
    feedbacks.push(`[${profile.name}] Optimal joint alignment! Biomechanics safe and stable.`);
  }

  let level = 'Low Risk';
  let color = '#10b981';

  if (totalScore >= 65) {
    level = 'Severe Risk';
    color = '#ef4444';
  } else if (totalScore >= 40) {
    level = 'High Risk';
    color = '#f97316';
  } else if (totalScore >= 18) {
    level = 'Moderate Risk';
    color = '#f59e0b';
  }

  return {
    score: totalScore,
    level,
    color,
    valgusLeft: leftValgusData.fppa,
    valgusRight: rightValgusData.fppa,
    collapseLeft: leftValgusData.valgusCollapseDeg,
    collapseRight: rightValgusData.valgusCollapseDeg,
    directionLeft: leftValgusData.direction,
    directionRight: rightValgusData.direction,
    flexionLeft: Math.round(leftFlexion),
    pelvicRotation3D,
    flexionRight: Math.round(rightFlexion),
    avgFlexion: Math.round(avgFlexion),
    asymmetry,
    trunkLean,
    pelvicTilt,
    feedbacks,
    lessScore,
    riskBreakdown: { valgusPenalty, flexionPenalty, asymmetryPenalty, trunkPenalty }
  };
}

  /**
   * Jump Kinematics & Hang-Time Calculator
   */
  const JUMP_REF_BODY_SIZE = 0.7;

  export class JumpKinematicsTracker {
    constructor() {
      this.reset();
    }

    reset() {
      this.bodySize = null; // on-screen nose-to-ankle distance (fraction of frame height), smoothed
      this.inFlight = false;
      this.takeoffTime = null;
      this.lastLandingTime = null;
      this.lastJumpHeightCm = 0;
      this.lastHangTimeMs = 0;
      this.lastGroundContactMs = 0;
      this.lastRsi = 0;
      this.lastImpactGForce = 0;
      this.baselineAnkleY = null;
    }

    trackBodySize(landmarks, ankleY) {
      const nose = landmarks[POSE_LANDMARKS.NOSE];
      const size = nose ? ankleY - nose.y : 0;
      if (size < 0.2 || size > 1) return; // head or feet not plausibly in view: keep the last good value
      this.bodySize = this.bodySize === null ? size : this.bodySize * 0.98 + size * 0.02;
    }

    update(landmarks, nowMs = performance.now()) {
      if (!landmarks || landmarks.length < 33) return null;

      const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      if (!lAnkle || !rAnkle) return null;

      const currentAnkleY = (lAnkle.y + rAnkle.y) / 2;

      if (this.baselineAnkleY === null) {
        this.baselineAnkleY = currentAnkleY;
        this.trackBodySize(landmarks, currentAnkleY);
        return null;
      }

      // Adapt baseline when resting
      if (!this.inFlight && currentAnkleY > this.baselineAnkleY) {
        this.baselineAnkleY = currentAnkleY * 0.95 + this.baselineAnkleY * 0.05;
      }

      const elevation = this.baselineAnkleY - currentAnkleY; // positive when airborne
      const now = nowMs;
      if (!this.inFlight && Math.abs(elevation) < 0.02) this.trackBodySize(landmarks, currentAnkleY);
      // Thresholds are tuned for a body filling about 70% of the frame; scale them to the actual size
      // so standing nearer or farther from the camera does not cause missed or false jumps.
      const scale = Math.min(1.3, Math.max(0.5, (this.bodySize ?? JUMP_REF_BODY_SIZE) / JUMP_REF_BODY_SIZE));

      if (!this.inFlight && elevation > 0.045 * scale) {
        // Takeoff detected -> compute Ground Contact Time if we had a prior landing
        if (this.lastLandingTime) {
          const gct = Math.round(now - this.lastLandingTime);
          if (gct > 80 && gct < 1500) {
            this.lastGroundContactMs = gct;
          }
        }
        this.inFlight = true;
        this.takeoffTime = now;
      } else if (this.inFlight && elevation < 0.015 * scale) {
        // Landing detected
        this.inFlight = false;
        this.lastLandingTime = now;
        if (this.takeoffTime) {
          const hangTimeMs = Math.round(now - this.takeoffTime);
          if (hangTimeMs > 120 && hangTimeMs < 1200) { // realistic jump filter
            this.lastHangTimeMs = hangTimeMs;
            const hangTimeSec = hangTimeMs / 1000;
            // Jump Height h = 1/8 * g * t^2
            const heightMeters = 0.5 * 9.81 * Math.pow(hangTimeSec / 2, 2);
            this.lastJumpHeightCm = Math.round(heightMeters * 100 * 10) / 10;
            // Reactive Strength Index (Flight Time / Ground Contact Time)
            this.lastRsi = this.lastGroundContactMs > 0
              ? Number((hangTimeMs / this.lastGroundContactMs).toFixed(2))
              : 0;
            // Estimated peak ground impact G-force
            this.lastImpactGForce = (Math.sqrt(2 * 9.81 * Math.max(0.1, heightMeters)) / 0.08 / 9.81).toFixed(1);

            return {
              jumpCompleted: true,
              hangTimeMs: this.lastHangTimeMs,
              groundContactMs: this.lastGroundContactMs,
              rsi: this.lastRsi,
              jumpHeightCm: this.lastJumpHeightCm,
              jumpHeightInches: (this.lastJumpHeightCm / 2.54).toFixed(1),
              impactGForce: this.lastImpactGForce
            };
          }
        }
      }

      return {
        inFlight: this.inFlight,
        jumpHeightCm: this.lastJumpHeightCm,
        hangTimeMs: this.lastHangTimeMs,
        groundContactMs: this.lastGroundContactMs,
        rsi: this.lastRsi,
        impactGForce: this.lastImpactGForce
      };
    }
  }

  /**
   * Exercise Repetition & Form State Tracker
   */
  export class RepetitionTracker {
    constructor(exerciseId = 'squat') {
      this.setExercise(exerciseId);
      this.reset();
    }

    setExercise(exerciseId) {
      this.exerciseId = exerciseId;
      this.reset();
    }

    reset() {
      this.repCount = 0;
      this.currentPhase = 'IDLE';
      this.repStartTime = null;
      this.minAngleReached = 180;
      this.maxAngleReached = 0;
      this.currentROM = 0;
      this.repHistory = [];
      this.peakRiskInRep = 0;
      this.peakValgusMoment = null;
    }

    update(landmarks, riskData) {
      if (!landmarks || landmarks.length < 33) {
        return {
          repCount: this.repCount,
          phase: this.currentPhase,
          romPercent: 0,
          newRepCompleted: false
        };
      }

      let primaryMetric = 180;
      let newRepCompleted = false;

      const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
      const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
      const lKnee = landmarks[POSE_LANDMARKS.LEFT_KNEE];
      const rKnee = landmarks[POSE_LANDMARKS.RIGHT_KNEE];
      const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      const lShoulder = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
      const rShoulder = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
      const lElbow = landmarks[POSE_LANDMARKS.LEFT_ELBOW];
      const rElbow = landmarks[POSE_LANDMARKS.RIGHT_ELBOW];
      const lWrist = landmarks[POSE_LANDMARKS.LEFT_WRIST];
      const rWrist = landmarks[POSE_LANDMARKS.RIGHT_WRIST];

      if (riskData && riskData.score > this.peakRiskInRep) {
        this.peakRiskInRep = riskData.score;
        this.peakValgusMoment = {
          valgusLeft: riskData.valgusLeft,
          valgusRight: riskData.valgusRight,
          flexionLeft: riskData.flexionLeft,
          flexionRight: riskData.flexionRight,
          riskScore: riskData.score,
          timestamp: Date.now()
        };
      }

      switch (this.exerciseId) {
        case 'deadlift': {
          const avgKnee = (calculateKneeFlexion(lHip, lKnee, lAnkle) + calculateKneeFlexion(rHip, rKnee, rAnkle)) / 2;
          const hipAngle = lShoulder && lHip && lKnee ? calculateAngle2D(lShoulder, lHip, lKnee) : avgKnee;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((180 - hipAngle) / 80) * 100)));

          if (this.currentPhase === 'IDLE' && hipAngle < 145) {
            this.currentPhase = 'HINGE';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'HINGE' && hipAngle > 168) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Deadlift Hinge',
              minFlexion: Math.round(hipAngle),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: this.peakValgusMoment ? this.peakValgusMoment.valgusLeft : 180,
              peakValgusRight: this.peakValgusMoment ? this.peakValgusMoment.valgusRight : 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'bicep_curl': {
          const curlAngle = lShoulder && lElbow && lWrist ? calculateAngle2D(lShoulder, lElbow, lWrist) : 180;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((170 - curlAngle) / 115) * 100)));

          if (this.currentPhase === 'IDLE' && curlAngle < 90) {
            this.currentPhase = 'PEAK_FLEX';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'PEAK_FLEX' && curlAngle > 150) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Bicep Curl',
              minFlexion: Math.round(curlAngle),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: 180,
              peakValgusRight: 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'cricket_bowling': {
          // Track overhead release -> follow-through delivery cycles
          const isOverhead = rWrist && rShoulder && rWrist.y < rShoulder.y - 0.04;
          const isFollowThrough = rWrist && rHip && rWrist.y > rHip.y - 0.05;
          this.currentROM = rWrist && rShoulder
            ? Math.min(100, Math.max(0, Math.round(((rShoulder.y + 0.25 - rWrist.y) / 0.45) * 100)))
            : 0;

          if (this.currentPhase === 'IDLE' && isOverhead) {
            this.currentPhase = 'RELEASE';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'RELEASE' && isFollowThrough) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Cricket Bowling',
              minFlexion: Math.round(riskData ? riskData.flexionLeft : 165),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: this.peakValgusMoment ? this.peakValgusMoment.valgusLeft : 180,
              peakValgusRight: this.peakValgusMoment ? this.peakValgusMoment.valgusRight : 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'wall_sprint': {
          // Track alternating high-knee drive cycles
          const leftKnee = calculateKneeFlexion(lHip, lKnee, lAnkle);
          const rightKnee = calculateKneeFlexion(rHip, rKnee, rAnkle);
          const leadKnee = Math.min(leftKnee, rightKnee);
          this.currentROM = Math.min(100, Math.max(0, Math.round(((170 - leadKnee) / 85) * 100)));

          if (this.currentPhase === 'IDLE' && leadKnee < 115) {
            this.currentPhase = 'DRIVE';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'DRIVE' && leadKnee > 145) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Wall Sprint',
              minFlexion: Math.round(leadKnee),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: this.peakValgusMoment ? this.peakValgusMoment.valgusLeft : 180,
              peakValgusRight: this.peakValgusMoment ? this.peakValgusMoment.valgusRight : 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'squat':
        case 'drop_jump':
        case 'single_leg_squat':
        case 'lunge': {
          const leftKnee = calculateKneeFlexion(lHip, lKnee, lAnkle);
          const rightKnee = calculateKneeFlexion(rHip, rKnee, rAnkle);
          primaryMetric = (this.exerciseId === 'single_leg_squat' || this.exerciseId === 'lunge') ? leftKnee : (leftKnee + rightKnee) / 2;

          this.currentROM = Math.min(100, Math.max(0, Math.round(((180 - primaryMetric) / 90) * 100)));

          if (this.currentPhase === 'IDLE' || this.currentPhase === 'CONCENTRIC') {
            if (primaryMetric < 155) {
              this.currentPhase = 'ECCENTRIC';
              this.repStartTime = Date.now();
              this.minAngleReached = primaryMetric;
              this.peakRiskInRep = riskData ? riskData.score : 0;
            }
          } else if (this.currentPhase === 'ECCENTRIC') {
            if (primaryMetric < this.minAngleReached) {
              this.minAngleReached = primaryMetric;
            }
            if (primaryMetric <= 110) {
              this.currentPhase = 'BOTTOM';
            } else if (primaryMetric > this.minAngleReached + 12) {
              this.currentPhase = 'CONCENTRIC';
            }
          } else if (this.currentPhase === 'BOTTOM') {
            if (primaryMetric < this.minAngleReached) {
              this.minAngleReached = primaryMetric;
            }
            if (primaryMetric > 120) {
              this.currentPhase = 'CONCENTRIC';
            }
          } else if (this.currentPhase === 'CONCENTRIC') {
            if (primaryMetric >= 165) {
              const repDurationMs = Date.now() - (this.repStartTime || Date.now());
              // Filter noise: require at least 500ms duration for valid rep
              if (repDurationMs > 500) {
                this.repCount++;
                newRepCompleted = true;
                const repDurationSec = (repDurationMs / 1000).toFixed(1);
                const qualityGrade = this.peakRiskInRep > 60 ? 'C (High Risk)' : this.peakRiskInRep > 30 ? 'B (Moderate)' : 'A (Excellent)';

                this.repHistory.push({
                  repNumber: this.repCount,
                  durationSec: repDurationSec,
                  minDepthDeg: Math.round(this.minAngleReached),
                  peakRisk: this.peakRiskInRep,
                  grade: qualityGrade,
                  peakMoment: this.peakValgusMoment,
                  timestamp: new Date().toLocaleTimeString()
                });
              }

              this.currentPhase = 'IDLE';
              this.peakRiskInRep = 0;
            }
          }
          break;
        }

        case 'seated_press': {
          const leftArmAngle = calculateAngle(lShoulder, lElbow, lWrist);
          const rightArmAngle = calculateAngle(rShoulder, rElbow, rWrist);
          primaryMetric = (leftArmAngle + rightArmAngle) / 2;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((primaryMetric - 75) / 90) * 100)));

          if (this.currentPhase === 'IDLE' || this.currentPhase === 'ECCENTRIC') {
            if (primaryMetric > 105) {
              this.currentPhase = 'CONCENTRIC';
              this.repStartTime = Date.now();
              this.maxAngleReached = primaryMetric;
            }
          } else if (this.currentPhase === 'CONCENTRIC') {
            if (primaryMetric > this.maxAngleReached) {
              this.maxAngleReached = primaryMetric;
            }
            if (primaryMetric >= 155) {
              this.currentPhase = 'BOTTOM';
            } else if (primaryMetric < this.maxAngleReached - 15) {
              this.currentPhase = 'ECCENTRIC';
            }
          } else if (this.currentPhase === 'BOTTOM') {
            if (primaryMetric < 135) {
              this.currentPhase = 'ECCENTRIC';
            }
          } else if (this.currentPhase === 'ECCENTRIC') {
            if (primaryMetric <= 90) {
              this.repCount++;
              newRepCompleted = true;
              this.repHistory.push({
                repNumber: this.repCount,
                durationSec: ((Date.now() - (this.repStartTime || Date.now())) / 1000).toFixed(1),
                maxExtensionDeg: Math.round(this.maxAngleReached),
                grade: this.maxAngleReached > 150 ? 'A (Full Extension)' : 'B (Partial ROM)',
                timestamp: new Date().toLocaleTimeString()
              });
              this.currentPhase = 'IDLE';
            }
          }
          break;
        }

        case 'seated_boxing': {
          const leftReach = Math.hypot(lWrist.x - lShoulder.x, lWrist.y - lShoulder.y);
          const rightReach = Math.hypot(rWrist.x - rShoulder.x, rWrist.y - rShoulder.y);
          const maxReach = Math.max(leftReach, rightReach);
          this.currentROM = Math.min(100, Math.round(maxReach * 280));

          if (this.currentPhase === 'IDLE') {
            if (this.currentROM > 55) {
              this.currentPhase = 'CONCENTRIC';
              this.repStartTime = Date.now();
            }
          } else if (this.currentPhase === 'CONCENTRIC') {
            if (this.currentROM > 80) {
              this.currentPhase = 'BOTTOM';
            }
          } else if (this.currentPhase === 'BOTTOM') {
            if (this.currentROM < 50) {
              this.repCount++;
              newRepCompleted = true;
              this.repHistory.push({
                repNumber: this.repCount,
                durationSec: '0.8',
                grade: 'A (Crisp Strike)',
                timestamp: new Date().toLocaleTimeString()
              });
              this.currentPhase = 'IDLE';
            }
          }
          break;
        }

        case 'seated_lateral_raise': {
          const leftRaise = calculateAngle(lHip, lShoulder, lElbow);
          const rightRaise = calculateAngle(rHip, rShoulder, rElbow);
          primaryMetric = (leftRaise + rightRaise) / 2;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((primaryMetric - 20) / 70) * 100)));

          if (this.currentPhase === 'IDLE') {
            if (primaryMetric > 45) {
              this.currentPhase = 'CONCENTRIC';
              this.repStartTime = Date.now();
            }
          } else if (this.currentPhase === 'CONCENTRIC') {
            if (primaryMetric >= 80) {
              this.currentPhase = 'BOTTOM';
            }
          } else if (this.currentPhase === 'BOTTOM') {
            if (primaryMetric < 60) {
              this.currentPhase = 'ECCENTRIC';
            }
          } else if (this.currentPhase === 'ECCENTRIC') {
            if (primaryMetric <= 30) {
              this.repCount++;
              newRepCompleted = true;
              this.repHistory.push({
                repNumber: this.repCount,
                durationSec: ((Date.now() - (this.repStartTime || Date.now())) / 1000).toFixed(1),
                grade: 'A (Controlled Tempo)',
                timestamp: new Date().toLocaleTimeString()
              });
              this.currentPhase = 'IDLE';
            }
          }
          break;
        }

        default: {
          this.currentROM = 50;
        }
      }

      return {
        repCount: this.repCount,
        phase: this.currentPhase,
        romPercent: this.currentROM,
        newRepCompleted,
        history: this.repHistory
      };
    }
  }

  /**
   * Synthetic Pose Simulation Engine for Demo / Offline Mode
   * Generates biomechanically accurate motion for every exercise protocol.
   */
  export class SyntheticPoseGenerator {
    constructor() {
      this.frameIndex = 0;
    }

    generateFrame(exerciseId = 'squat', introduceValgusFlaw = false) {
      this.frameIndex += 0.045;
      const t = this.frameIndex;

      const landmarks = [];
      for (let i = 0; i < 33; i++) {
        landmarks.push({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 });
      }

      const headY = 0.22;
      const shoulderY = 0.32;
      const hipY = 0.55;
      const ankleBaseY = 0.88;

      landmarks[POSE_LANDMARKS.NOSE] = { x: 0.5, y: headY, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_EYE] = { x: 0.52, y: headY - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EYE] = { x: 0.48, y: headY - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_EAR] = { x: 0.55, y: headY, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EAR] = { x: 0.45, y: headY, z: 0, visibility: 0.99 };

      switch (exerciseId) {
        // 1. Dynamic Forward Lunge (Asymmetrical front step and rear drop)
        case 'lunge': {
          const lungeCycle = (Math.sin(t) + 1) / 2;
          const depth = lungeCycle * 0.16;

          const dynShoulderY = shoulderY + depth * 0.7;
          const dynHipY = hipY + depth * 0.75;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.56, y: dynShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.44, y: dynShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.58, y: dynShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.42, y: dynShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.54, y: dynShoulderY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.46, y: dynShoulderY + 0.16, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: dynHipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: dynHipY, z: 0, visibility: 0.99 };

          // Front Lead Leg (Left)
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.59, y: ankleBaseY, z: 0, visibility: 0.99 };
          let leadKneeX = 0.59;
          const leadKneeY = (dynHipY + ankleBaseY) / 2 + depth * 0.35;

          if (introduceValgusFlaw && lungeCycle > 0.35) {
            leadKneeX -= (lungeCycle - 0.35) * 0.16; // Severe inward collapse
          }
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: leadKneeX, y: leadKneeY, z: 0, visibility: 0.99 };

          // Rear Trailing Leg (Right)
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.38, y: ankleBaseY - depth * 0.05, z: 0, visibility: 0.99 };
          const rearKneeY = dynHipY + 0.18 + depth * 0.5;
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.40, y: rearKneeY, z: 0, visibility: 0.99 };
          break;
        }

        // 2. Drop Vertical Jump (DVJ / LESS Jump-Landing Protocol)
        case 'drop_jump': {
          const jumpPhase = (t % (Math.PI * 2)) / (Math.PI * 2);
          let heightOffset = 0;
          let kneeCompression = 0;
          let valgusCollapse = 0;

          if (jumpPhase < 0.3) {
            // Pre-jump dip
            kneeCompression = Math.sin(jumpPhase / 0.3 * Math.PI) * 0.08;
            heightOffset = kneeCompression;
          } else if (jumpPhase < 0.6) {
            // Explosive Jump Flight in Air
            const airProgress = (jumpPhase - 0.3) / 0.3;
            heightOffset = -Math.sin(airProgress * Math.PI) * 0.22; // Jump upwards
            kneeCompression = -0.04;
          } else {
            // High-Impact Landing Absorption
            const landProgress = (jumpPhase - 0.6) / 0.4;
            kneeCompression = Math.sin(landProgress * Math.PI) * 0.18;
            heightOffset = kneeCompression * 0.8;
            if (introduceValgusFlaw && landProgress < 0.7) {
              valgusCollapse = Math.sin(landProgress / 0.7 * Math.PI) * 0.15;
            }
          }

          const dynHeadY = headY + heightOffset;
          const dynShoulderY = shoulderY + heightOffset;
          const dynHipY = hipY + heightOffset;
          const dynAnkleY = ankleBaseY + Math.min(0, heightOffset * 0.6);

          landmarks[POSE_LANDMARKS.NOSE] = { x: 0.5, y: dynHeadY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.58, y: dynShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.42, y: dynShoulderY, z: 0, visibility: 0.99 };

          // Arms swing up in jump
          const armLift = heightOffset < -0.05 ? 0.2 : 0;
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.59, y: dynShoulderY + 0.1 - armLift, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.41, y: dynShoulderY + 0.1 - armLift, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.58, y: dynShoulderY + 0.12 - armLift * 1.5, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.42, y: dynShoulderY + 0.12 - armLift * 1.5, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.57, y: dynHipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.43, y: dynHipY, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.60, y: dynAnkleY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.40, y: dynAnkleY, z: 0, visibility: 0.99 };

          const dynKneeY = (dynHipY + dynAnkleY) / 2 + kneeCompression * 0.4;
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.60 - valgusCollapse, y: dynKneeY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.40 + valgusCollapse, y: dynKneeY, z: 0, visibility: 0.99 };
          break;
        }

        // 3. Single-Leg Squat Stability (Unilateral balance & pelvic tilt)
        case 'single_leg_squat': {
          const squatCycle = (Math.sin(t) + 1) / 2;
          const depth = squatCycle * 0.14;

          const dynShoulderY = shoulderY + depth * 0.8;
          const dynHipY = hipY + depth;

          // Trunk lean on single leg
          const trunkLeanX = introduceValgusFlaw ? (squatCycle * 0.04) : 0;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.58 + trunkLeanX, y: dynShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.42 + trunkLeanX, y: dynShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.59, y: dynShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.41, y: dynShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.56, y: dynShoulderY + 0.08, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.44, y: dynShoulderY + 0.08, z: 0, visibility: 0.99 };

          // Pelvic tilt / Trendelenburg
          const pelvicDrop = introduceValgusFlaw ? (squatCycle * 0.05) : 0;
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.56, y: dynHipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: dynHipY + pelvicDrop, z: 0, visibility: 0.99 };

          // Standing/Loaded Leg (Left)
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.56, y: ankleBaseY, z: 0, visibility: 0.99 };
          let stanceKneeX = 0.56;
          if (introduceValgusFlaw && squatCycle > 0.3) {
            stanceKneeX -= (squatCycle - 0.3) * 0.15; // Medial collapse
          }
          const stanceKneeY = (dynHipY + ankleBaseY) / 2 + depth * 0.3;
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: stanceKneeX, y: stanceKneeY, z: 0, visibility: 0.99 };

          // Lifted Leg Floating (Right)
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.41, y: dynHipY + 0.12 - depth * 0.2, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.38, y: ankleBaseY - 0.12 - depth * 0.3, z: 0, visibility: 0.99 };
          break;
        }

        // 4. Seated Overhead Press
        case 'seated_press': {
          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.59, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.41, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.56, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.58, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.42, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.58, y: hipY + 0.32, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.42, y: hipY + 0.32, z: 0, visibility: 0.99 };

          const armCycle = (Math.sin(t) + 1) / 2;
          const elbowY = shoulderY + 0.12 - armCycle * 0.18;
          const wristY = shoulderY - armCycle * 0.22;
          const elbowXOffset = 0.08 - armCycle * 0.03;

          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.59 + elbowXOffset, y: elbowY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.41 - elbowXOffset, y: elbowY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.58, y: wristY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.42, y: wristY, z: 0, visibility: 0.99 };
          break;
        }

        // 5a. Deadlift Hip Hinge (Barbell / RDL)
        case 'deadlift': {
          const hingeCycle = (Math.sin(t) + 1) / 2;
          const hingeDrop = hingeCycle * 0.14;
          const swingFlaw = introduceValgusFlaw && hingeCycle > 0.5 ? 0.08 : 0;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.58 + swingFlaw, y: shoulderY + hingeDrop * 1.15, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.42 + swingFlaw, y: shoulderY + hingeDrop * 1.15, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.56, y: hipY + hingeDrop * 0.4, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: hipY + hingeDrop * 0.4, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.57, y: shoulderY + hingeDrop * 1.15 + 0.14, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.43, y: shoulderY + hingeDrop * 1.15 + 0.14, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.56, y: shoulderY + hingeDrop * 1.15 + 0.26, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.44, y: shoulderY + hingeDrop * 1.15 + 0.26, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.56 + (introduceValgusFlaw ? -0.04 : 0), y: (hipY + ankleBaseY) / 2 + 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.44, y: (hipY + ankleBaseY) / 2 + 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.57, y: ankleBaseY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.43, y: ankleBaseY, z: 0, visibility: 0.99 };
          break;
        }

        // 5b-curl. Dumbbell / Barbell Bicep Curl
        case 'bicep_curl': {
          const curlCycle = (Math.sin(t * 1.3) + 1) / 2;
          const swingX = introduceValgusFlaw && curlCycle < 0.3 ? 0.07 : 0;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.58 + swingX, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.42 + swingX, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.59, y: shoulderY + 0.13, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.41, y: shoulderY + 0.13, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.58, y: shoulderY + 0.25 - curlCycle * 0.21, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.42, y: shoulderY + 0.25 - curlCycle * 0.21, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.56, y: (hipY + ankleBaseY) / 2, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.44, y: (hipY + ankleBaseY) / 2, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.56, y: ankleBaseY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.44, y: ankleBaseY, z: 0, visibility: 0.99 };
          break;
        }

        // 5b. Cricket Bowling Action (Delivery Stride + Overhead Bowling Arm + Front-Leg Brace)
        case 'deadlift': {
          const avgKnee = (calculateKneeFlexion(lHip, lKnee, lAnkle) + calculateKneeFlexion(rHip, rKnee, rAnkle)) / 2;
          const hipAngle = lShoulder && lHip && lKnee ? calculateAngle2D(lShoulder, lHip, lKnee) : avgKnee;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((180 - hipAngle) / 80) * 100)));

          if (this.currentPhase === 'IDLE' && hipAngle < 145) {
            this.currentPhase = 'HINGE';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'HINGE' && hipAngle > 168) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Deadlift Hinge',
              minFlexion: Math.round(hipAngle),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: this.peakValgusMoment ? this.peakValgusMoment.valgusLeft : 180,
              peakValgusRight: this.peakValgusMoment ? this.peakValgusMoment.valgusRight : 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'bicep_curl': {
          const curlAngle = lShoulder && lElbow && lWrist ? calculateAngle2D(lShoulder, lElbow, lWrist) : 180;
          this.currentROM = Math.min(100, Math.max(0, Math.round(((170 - curlAngle) / 115) * 100)));

          if (this.currentPhase === 'IDLE' && curlAngle < 90) {
            this.currentPhase = 'PEAK_FLEX';
            this.repStartTime = Date.now();
            this.peakRiskInRep = riskData ? riskData.score : 0;
          } else if (this.currentPhase === 'PEAK_FLEX' && curlAngle > 150) {
            this.repCount++;
            this.currentPhase = 'IDLE';
            newRepCompleted = true;
            this.repHistory.push({
              repNumber: this.repCount,
              exercise: 'Bicep Curl',
              minFlexion: Math.round(curlAngle),
              maxRiskScore: this.peakRiskInRep,
              peakValgusLeft: 180,
              peakValgusRight: 180,
              durationMs: this.repStartTime ? (Date.now() - this.repStartTime) : 0
            });
          }
          break;
        }

        case 'cricket_bowling': {
          const armAngle = t * 1.4;
          const isRelease = Math.sin(armAngle) < -0.2;
          const trunkTiltX = introduceValgusFlaw ? 0.09 : 0.03;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.57 + trunkTiltX, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.43 + trunkTiltX, y: shoulderY + 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: hipY, z: 0, visibility: 0.99 };

          // Front Plant Leg (Left) & Back Leg (Right)
          const frontKneeDrop = introduceValgusFlaw && isRelease ? 0.06 : 0.01;
          const frontValgusX = introduceValgusFlaw && isRelease ? -0.05 : 0;
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.59 + frontValgusX, y: (hipY + ankleBaseY) / 2 + frontKneeDrop, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.60, y: ankleBaseY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.41, y: (hipY + ankleBaseY) / 2 + 0.03, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.37, y: ankleBaseY - 0.02, z: 0, visibility: 0.99 };

          // Non-bowling front arm (Left) pulls down
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.63, y: shoulderY + 0.09, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.60, y: shoulderY + 0.17, z: 0, visibility: 0.99 };

          // Bowling arm (Right) rotates overhead
          const rSh = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
          const elbowDist = 0.11;
          const wristDist = 0.22;
          const bendOffset = introduceValgusFlaw && isRelease ? 0.55 : 0.05;
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = {
            x: rSh.x + Math.cos(armAngle) * elbowDist,
            y: rSh.y + Math.sin(armAngle) * elbowDist,
            z: 0,
            visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = {
            x: rSh.x + Math.cos(armAngle + bendOffset) * wristDist,
            y: rSh.y + Math.sin(armAngle + bendOffset) * wristDist,
            z: 0,
            visibility: 0.99
          };
          break;
        }

        // 5c. Pro Wall Sprint / Acceleration Drive (Alternating High-Knee Pistons)
        case 'wall_sprint': {
          const driveCycle = Math.sin(t * 1.8);
          const leftDrive = Math.max(0, driveCycle);
          const rightDrive = Math.max(0, -driveCycle);

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.59, y: shoulderY + 0.03, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.45, y: shoulderY + 0.03, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.54, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: hipY, z: 0, visibility: 0.99 };

          // Hands braced forward on wall
          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.63, y: shoulderY + 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.49, y: shoulderY + 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.68, y: shoulderY - 0.02, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.54, y: shoulderY - 0.02, z: 0, visibility: 0.99 };

          const valgusShift = introduceValgusFlaw ? -0.05 : 0;
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = {
            x: 0.56 + (leftDrive > 0.3 ? valgusShift : 0),
            y: (hipY + ankleBaseY) / 2 - leftDrive * 0.14,
            z: 0,
            visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = {
            x: 0.55,
            y: ankleBaseY - leftDrive * 0.15,
            z: 0,
            visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = {
            x: 0.44,
            y: (hipY + ankleBaseY) / 2 - rightDrive * 0.14,
            z: 0,
            visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = {
            x: 0.43,
            y: ankleBaseY - rightDrive * 0.15,
            z: 0,
            visibility: 0.99
          };
          break;
        }

        // 5. Seated Shadow Boxing
        case 'seated_boxing': {
          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.59, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.41, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.56, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.58, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.42, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.58, y: hipY + 0.32, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.42, y: hipY + 0.32, z: 0, visibility: 0.99 };

          const punchLeft = Math.max(0, Math.sin(t));
          const punchRight = Math.max(0, -Math.sin(t));

          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.56, y: shoulderY + 0.1 - punchLeft * 0.05, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.44, y: shoulderY + 0.1 - punchRight * 0.05, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.54 + punchLeft * 0.14, y: shoulderY + 0.02 - punchLeft * 0.05, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.46 - punchRight * 0.14, y: shoulderY + 0.02 - punchRight * 0.05, z: 0, visibility: 0.99 };
          break;
        }

        // 6. Seated Lateral Arm Raises
        case 'seated_lateral_raise': {
          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.59, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.41, y: shoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.56, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.44, y: hipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.58, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.42, y: hipY + 0.16, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.58, y: hipY + 0.32, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.42, y: hipY + 0.32, z: 0, visibility: 0.99 };

          const raiseCycle = (Math.sin(t) + 1) / 2;
          const armAngle = raiseCycle * (Math.PI / 2);
          const armLen = 0.22;

          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = {
            x: 0.59 + Math.sin(armAngle) * (armLen * 0.5),
            y: shoulderY + Math.cos(armAngle) * (armLen * 0.5),
            z: 0, visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = {
            x: 0.41 - Math.sin(armAngle) * (armLen * 0.5),
            y: shoulderY + Math.cos(armAngle) * (armLen * 0.5),
            z: 0, visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = {
            x: 0.59 + Math.sin(armAngle) * armLen,
            y: shoulderY + Math.cos(armAngle) * armLen,
            z: 0, visibility: 0.99
          };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = {
            x: 0.41 - Math.sin(armAngle) * armLen,
            y: shoulderY + Math.cos(armAngle) * armLen,
            z: 0, visibility: 0.99
          };
          break;
        }

        // 7. Standard Deep Squat Alignment (Default)
        default: {
          const squatCycle = (Math.sin(t) + 1) / 2;
          const squatDepth = squatCycle * 0.15;

          const dynamicHipY = hipY + squatDepth;
          const dynamicShoulderY = shoulderY + squatDepth * 0.85;

          landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.58, y: dynamicShoulderY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.42, y: dynamicShoulderY, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.57, y: dynamicShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.43, y: dynamicShoulderY + 0.1, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.55, y: dynamicShoulderY + 0.12, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.45, y: dynamicShoulderY + 0.12, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.57, y: dynamicHipY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.43, y: dynamicHipY, z: 0, visibility: 0.99 };

          landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.60, y: ankleBaseY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.40, y: ankleBaseY, z: 0, visibility: 0.99 };

          const kneeY = (dynamicHipY + ankleBaseY) / 2 + squatDepth * 0.2;
          let leftKneeX = 0.61;
          let rightKneeX = 0.39;

          if (introduceValgusFlaw && squatCycle > 0.4) {
            const valgusShift = (squatCycle - 0.4) * 0.14;
            leftKneeX -= valgusShift;
            rightKneeX += valgusShift;
          } else {
            leftKneeX += squatCycle * 0.02;
            rightKneeX -= squatCycle * 0.02;
          }

          landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: leftKneeX, y: kneeY, z: 0, visibility: 0.99 };
          landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: rightKneeX, y: kneeY, z: 0, visibility: 0.99 };
          break;
        }
      }

      // 8. Populate All Facial & Peripheral Extremity Points for Full 33 Keypoint Tracking
      const nose = landmarks[POSE_LANDMARKS.NOSE];
      landmarks[POSE_LANDMARKS.LEFT_EYE_INNER] = { x: nose.x + 0.015, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_EYE] = { x: nose.x + 0.025, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_EYE_OUTER] = { x: nose.x + 0.035, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EYE_INNER] = { x: nose.x - 0.015, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EYE] = { x: nose.x - 0.025, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EYE_OUTER] = { x: nose.x - 0.035, y: nose.y - 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_EAR] = { x: nose.x + 0.055, y: nose.y - 0.005, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_EAR] = { x: nose.x - 0.055, y: nose.y - 0.005, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.MOUTH_LEFT] = { x: nose.x + 0.015, y: nose.y + 0.025, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.MOUTH_RIGHT] = { x: nose.x - 0.015, y: nose.y + 0.025, z: 0, visibility: 0.99 };

      // Hands & Fingers
      const lW = landmarks[POSE_LANDMARKS.LEFT_WRIST];
      const rW = landmarks[POSE_LANDMARKS.RIGHT_WRIST];
      landmarks[POSE_LANDMARKS.LEFT_PINKY] = { x: lW.x + 0.015, y: lW.y + 0.035, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_INDEX] = { x: lW.x, y: lW.y + 0.045, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_THUMB] = { x: lW.x - 0.015, y: lW.y + 0.025, z: 0, visibility: 0.99 };

      landmarks[POSE_LANDMARKS.RIGHT_PINKY] = { x: rW.x - 0.015, y: rW.y + 0.035, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_INDEX] = { x: rW.x, y: rW.y + 0.045, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_THUMB] = { x: rW.x + 0.015, y: rW.y + 0.025, z: 0, visibility: 0.99 };

      // Feet & Toes
      const lA = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const rA = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      landmarks[POSE_LANDMARKS.LEFT_HEEL] = { x: lA.x - 0.015, y: lA.y + 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.LEFT_FOOT_INDEX] = { x: lA.x + 0.035, y: lA.y + 0.03, z: 0, visibility: 0.99 };

      landmarks[POSE_LANDMARKS.RIGHT_HEEL] = { x: rA.x + 0.015, y: rA.y + 0.02, z: 0, visibility: 0.99 };
      landmarks[POSE_LANDMARKS.RIGHT_FOOT_INDEX] = { x: rA.x - 0.035, y: rA.y + 0.03, z: 0, visibility: 0.99 };

      return landmarks;
    }
  }

/**
 * Evaluates body framing in the video viewport.
 * Provides real-time guidance (e.g. step back, move closer, center body, full lower body needed).
 * @param {Array} landmarks - 33 MediaPipe pose landmarks
 * @param {number} width - Canvas width
 * @param {number} height - Canvas height
 * @returns {Object} { state: string, text: string, color: string }
 */
export function evaluateBodyFraming(landmarks, width = 800, height = 450, options = {}) {
  const { longRange = false } = options;
  if (!landmarks || landmarks.length < 33) {
    return { state: 'NO_BODY', text: '🔍 Searching for Body...', color: '#f59e0b' };
  }

  const lShoulder = landmarks[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = landmarks[POSE_LANDMARKS.RIGHT_SHOULDER];
  const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const lKnee = landmarks[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = landmarks[POSE_LANDMARKS.RIGHT_KNEE];
  const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];

  if (!lShoulder || !rShoulder || !lHip || !rHip) {
    return { state: 'NO_BODY', text: '🔍 Align Upper Body', color: '#f59e0b' };
  }

  // Check shoulder width relative to viewport width (proximity check)
  const shoulderWidth = Math.abs(rShoulder.x - lShoulder.x);
  if (shoulderWidth > 0.65) {
    return { state: 'TOO_CLOSE', text: '⚠️ Too Close - Step Back', color: '#f97316' };
  }
  const minShoulderWidth = longRange ? 0.025 : 0.08;
  if (shoulderWidth < minShoulderWidth) {
    return { state: 'TOO_FAR', text: '⚠️ Too Far - Move Closer', color: '#f97316' };
  }

  // Check horizontal centering
  const midHipX = (lHip.x + rHip.x) / 2;
  if (midHipX < 0.18 || midHipX > 0.82) {
    return { state: 'OFF_CENTER', text: '⚠️ Center Yourself in Frame', color: '#f59e0b' };
  }

  // Check lower body visibility for knee/valgus screening
  const minKneeVis = longRange ? 0.25 : 0.35;
  const minAnkleVis = longRange ? 0.2 : 0.3;
  const hasKnees = lKnee && rKnee && (lKnee.visibility === undefined || lKnee.visibility > minKneeVis) && (rKnee.visibility === undefined || rKnee.visibility > minKneeVis);
  const hasAnkles = lAnkle && rAnkle && (lAnkle.visibility === undefined || lAnkle.visibility > minAnkleVis) && (rAnkle.visibility === undefined || rAnkle.visibility > minAnkleVis);

  if (!hasKnees || !hasAnkles || (lAnkle && lAnkle.y > 1.05) || (rAnkle && rAnkle.y > 1.05)) {
    return { state: 'LOWER_BODY_MISSING', text: '⚠️ Step Back - Full Legs Needed', color: '#f59e0b' };
  }

  return { state: 'PERFECT', text: longRange ? '📡 Long-Range Locked' : '🎯 Body Aligned', color: '#10b981' };
}


/**
 * Tracking confidence: how much we should trust the numbers on screen right now.
 * Built from MediaPipe's per-landmark visibility on the joints every metric depends on.
 * Returns a level (HIGH / MEDIUM / LOW), a 0-100 score, and the weakest joints so the UI can
 * say *why* tracking is shaky ("Left knee hidden") instead of showing a precise-looking number.
 */
const CONFIDENCE_JOINTS = [
  { key: 'LEFT_HIP', label: 'Left hip', weight: 2 },
  { key: 'RIGHT_HIP', label: 'Right hip', weight: 2 },
  { key: 'LEFT_KNEE', label: 'Left knee', weight: 2 },
  { key: 'RIGHT_KNEE', label: 'Right knee', weight: 2 },
  { key: 'LEFT_ANKLE', label: 'Left ankle', weight: 2 },
  { key: 'RIGHT_ANKLE', label: 'Right ankle', weight: 2 },
  { key: 'LEFT_SHOULDER', label: 'Left shoulder', weight: 1 },
  { key: 'RIGHT_SHOULDER', label: 'Right shoulder', weight: 1 }
];

export function evaluateTrackingConfidence(landmarks, options = {}) {
  const { longRange = false } = options;
  if (!landmarks || landmarks.length < 33) {
    return { level: 'LOW', score: 0, reliable: false, weakJoints: [], text: 'No body tracked', color: '#ef4444' };
  }

  // Long-range footage gives lower visibility scores for the same quality, so relax slightly
  const high = longRange ? 0.6 : 0.75;
  const medium = longRange ? 0.4 : 0.5;

  let weightedSum = 0;
  let totalWeight = 0;
  const weakJoints = [];
  for (const joint of CONFIDENCE_JOINTS) {
    const pt = landmarks[POSE_LANDMARKS[joint.key]];
    // A missing point counts as fully hidden; a point with no visibility field is trusted (synthetic poses)
    const vis = !pt ? 0 : pt.visibility === undefined ? 1 : Math.max(0, Math.min(1, pt.visibility));
    weightedSum += vis * joint.weight;
    totalWeight += joint.weight;
    if (vis < medium) weakJoints.push(joint.label);
  }

  const mean = weightedSum / totalWeight;
  const score = Math.round(mean * 100);
  let level = 'LOW';
  // One hidden joint caps the level at MEDIUM; two or more (e.g. a whole leg) is LOW even if the average looks fine
  if (mean >= high && weakJoints.length === 0) level = 'HIGH';
  else if (mean >= medium && weakJoints.length <= 1) level = 'MEDIUM';

  const text = level === 'HIGH'
    ? 'Tracking: Good'
    : level === 'MEDIUM'
      ? 'Tracking: Fair'
      : weakJoints.length
        ? `Tracking: Poor (${weakJoints.slice(0, 2).join(', ')} hidden)`
        : 'Tracking: Poor';
  const color = level === 'HIGH' ? '#10b981' : level === 'MEDIUM' ? '#f59e0b' : '#ef4444';

  return { level, score, reliable: level !== 'LOW', weakJoints, text, color };
}

/**
 * Lighting check from a small RGBA pixel sample (e.g. a 32x18 downscale of the video frame).
 * Pure function so it can be unit tested without a camera.
 */
export function analyzeFrameBrightness(rgba) {
  if (!rgba || rgba.length < 4) {
    return { state: 'UNKNOWN', pass: null, meanLuma: 0, contrast: 0, text: 'Lighting unknown' };
  }
  let sum = 0;
  let sumSq = 0;
  const n = Math.floor(rgba.length / 4);
  for (let i = 0; i < n; i++) {
    const luma = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
    sum += luma;
    sumSq += luma * luma;
  }
  const meanLuma = sum / n;
  const contrast = Math.sqrt(Math.max(0, sumSq / n - meanLuma * meanLuma));
  const round = (v) => Math.round(v * 10) / 10;

  if (meanLuma < 55) {
    return { state: 'DARK', pass: false, meanLuma: round(meanLuma), contrast: round(contrast), text: 'Too dark - add light' };
  }
  if (meanLuma > 215) {
    return { state: 'BRIGHT', pass: false, meanLuma: round(meanLuma), contrast: round(contrast), text: 'Too bright - avoid glare' };
  }
  if (contrast < 18) {
    return { state: 'FLAT', pass: false, meanLuma: round(meanLuma), contrast: round(contrast), text: 'Low contrast - avoid a plain or backlit scene' };
  }
  return { state: 'OK', pass: true, meanLuma: round(meanLuma), contrast: round(contrast), text: 'Lighting OK' };
}

/**
 * Pre-set camera checklist: "stand back, camera at hip height, whole body in frame" as pass/fail rows.
 * `lighting` is the result of analyzeFrameBrightness (or null when not measured: that row shows as pending).
 * Camera height is judged from where the hips sit in the frame, which is a proxy, not a measurement.
 */
export function evaluateCameraSetup(landmarks, options = {}) {
  const { longRange = false, lighting = null } = options;
  const framing = evaluateBodyFraming(landmarks, 800, 450, { longRange });
  const confidence = evaluateTrackingConfidence(landmarks, { longRange });

  const nose = landmarks && landmarks[POSE_LANDMARKS.NOSE];
  const lAnkle = landmarks && landmarks[POSE_LANDMARKS.LEFT_ANKLE];
  const rAnkle = landmarks && landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
  const lHip = landmarks && landmarks[POSE_LANDMARKS.LEFT_HIP];
  const rHip = landmarks && landmarks[POSE_LANDMARKS.RIGHT_HIP];
  const hasBody = !!(nose && lAnkle && rAnkle && lHip && rHip);

  let heightPass = false;
  let heightHint = 'Step into view so your head and feet are visible';
  if (hasBody) {
    const ankleY = (lAnkle.y + rAnkle.y) / 2;
    const span = ankleY - nose.y;
    const hipY = (lHip.y + rHip.y) / 2;
    const minSpan = longRange ? 0.25 : 0.55;
    if (nose.y < 0 || ankleY > 1) {
      heightHint = 'Head or feet cut off - move back or lower the camera';
    } else if (span < minSpan) {
      heightHint = 'Too small in frame - move closer';
    } else if (hipY < 0.35) {
      heightHint = 'Camera is too low - raise it to hip height';
    } else if (hipY > 0.65) {
      heightHint = 'Camera is too high - lower it to hip height';
    } else {
      heightPass = true;
      heightHint = 'Camera height looks right';
    }
  }

  const checks = [
    { id: 'framing', label: 'Body in frame', pass: framing.state === 'PERFECT', hint: framing.state === 'PERFECT' ? 'Body aligned' : framing.text.replace(/^[^A-Za-z]+/, '') },
    { id: 'height', label: 'Camera at hip height', pass: heightPass, hint: heightHint },
    { id: 'lighting', label: 'Lighting', pass: lighting ? lighting.pass : null, hint: lighting ? lighting.text : 'Checking light...' },
    { id: 'tracking', label: 'Tracking quality', pass: confidence.level !== 'LOW', hint: confidence.text }
  ];

  const ready = checks.every((c) => c.pass === true);
  return { ready, checks, confidence, framing };
}
