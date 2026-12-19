import { describe, it, expect } from 'vitest';
import {
  calculateAngle,
  setVideoAspectRatio,
  getVideoAspectRatio,
  calculatePelvicTilt,
  calculateKneeFlexion,
  calculateTrunkLean,
  calculateAsymmetry,
  evaluateBodyFraming,
  evaluateACLRisk,
  evaluateValidationError,
  calculateSegmentRotation3D,
  JointVelocityTracker,
  JumpKinematicsTracker,
  RepetitionTracker,
  LandmarkSmoother,
  POSE_LANDMARKS
} from './kinematics.js';
import { ReportGenerator } from './reportGenerator.js';
import { AlertManager } from './alertManager.js';
import { SupabaseClient } from './supabaseClient.js';
import { classifyGymExercise, recommendCorrectiveExercises, GYM_DATASET_STATS } from './gymModel.js';

describe('kinematics math functions', () => {
  it('calculateAngle should compute the correct angle between 3 points', () => {
    const a = { x: 1, y: 0 };
    const b = { x: 0, y: 0 };
    const c = { x: 0, y: 1 };

    // In this 2D cartesian coordinates with y pointing down,
    // a=(1,0) (right), b=(0,0) (origin), c=(0,1) (down)
    // The angle should be 90 degrees.
    const angle = calculateAngle(a, b, c);
    expect(angle).toBeCloseTo(90, 0);
  });

  it('calculateAngle should return 180 for a straight line', () => {
    const a = { x: -1, y: 0 };
    const b = { x: 0, y: 0 };
    const c = { x: 1, y: 0 };

    const angle = calculateAngle(a, b, c);
    expect(angle).toBeCloseTo(180, 0);
  });

  it('calculateKneeFlexion should correctly evaluate flexion', () => {
    const hip = { x: 0, y: 0, z: 0 };
    const knee = { x: 0, y: 1, z: 0 };
    const ankle = { x: 0, y: 2, z: 0 };

    const flexion = calculateKneeFlexion(hip, knee, ankle);
    // Almost a straight line down
    expect(flexion).toBeCloseTo(180, -1);
  });

  it('calculateTrunkLean should compute correct lean angle relative to vertical', () => {
    const lShoulder = { x: -1, y: 0 };
    const rShoulder = { x: 1, y: 0 };
    const lHip = { x: -1, y: 2 };
    const rHip = { x: 1, y: 2 };

    // Mid shoulder = (0,0), mid hip = (0,2). Vertical line, lean should be 0.
    expect(calculateTrunkLean(lShoulder, rShoulder, lHip, rHip)).toBeCloseTo(0, 0);

    // Tilted shoulders: midShoulder=(2,0), midHip=(0,2) -> 45 degrees
    expect(calculateTrunkLean({ x: 1, y: 0 }, { x: 3, y: 0 }, lHip, rHip)).toBeCloseTo(45, 0);
  });

  it('calculateAsymmetry should correctly evaluate asymmetric distribution', () => {
    const asymmetry = calculateAsymmetry(10, 8);
    // diff = 2, max = 10 -> (2/10)*100 = 20
    expect(asymmetry).toBe(20);
  });

  it('evaluateBodyFraming should return PERFECT for well-aligned landmarks', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.6, y: 0.3, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.4, y: 0.3, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.56, y: 0.72, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.44, y: 0.72, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.57, y: 0.88, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.43, y: 0.88, z: 0, visibility: 0.99 };

    const framing = evaluateBodyFraming(landmarks);
    expect(framing.state).toBe('PERFECT');
  });

  it('evaluateBodyFraming should return NO_BODY when landmarks are missing', () => {
    const framing = evaluateBodyFraming(null);
    expect(framing.state).toBe('NO_BODY');
  });

  it('evaluateBodyFraming should return TOO_CLOSE when shoulders span too wide', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.9, y: 0.3, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.1, y: 0.3, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.6, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.4, y: 0.55, z: 0, visibility: 0.99 };

    const framing = evaluateBodyFraming(landmarks);
    expect(framing.state).toBe('TOO_CLOSE');
  });

  it('evaluateBodyFraming should allow distant athletes when longRange is enabled', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.525, y: 0.35, z: 0, visibility: 0.9 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.475, y: 0.35, z: 0, visibility: 0.9 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.52, y: 0.52, z: 0, visibility: 0.9 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.48, y: 0.52, z: 0, visibility: 0.9 };
    landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.52, y: 0.68, z: 0, visibility: 0.3 };
    landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.48, y: 0.68, z: 0, visibility: 0.3 };
    landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.52, y: 0.82, z: 0, visibility: 0.25 };
    landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.48, y: 0.82, z: 0, visibility: 0.25 };

    expect(evaluateBodyFraming(landmarks).state).toBe('TOO_FAR');
    expect(evaluateBodyFraming(landmarks, 800, 450, { longRange: true }).state).toBe('PERFECT');
  });

  it('LandmarkSmoother should hold previous coordinates when landmark visibility drops below 0.35', () => {
    const smoother = new LandmarkSmoother(0.4);
    const frame1 = [{ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }];
    smoother.smooth(frame1);

    // Occluded/glitch frame jumps to (0.95, 0.05) with visibility 0.1
    const frame2 = [{ x: 0.95, y: 0.05, z: 0, visibility: 0.1 }];
    const out = smoother.smooth(frame2);

    expect(out[0].x).toBeCloseTo(0.5, 2);
    expect(out[0].y).toBeCloseTo(0.5, 2);
  });

  it('evaluateACLRisk should ignore valgus penalties on occluded lower-body landmarks', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
    // Left knee appears severely caved in, but visibility is 0.1 (occluded)
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.5, z: 0, visibility: 0.95 };
    landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.45, y: 0.7, z: 0, visibility: 0.1 };
    landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.56, y: 0.9, z: 0, visibility: 0.1 };

    const risk = evaluateACLRisk(landmarks, 'squat', 'basketball');
    expect(risk.collapseLeft).toBe(0);
    expect(risk.valgusLeft).toBe(180);
  });

  it('calculateSegmentRotation3D should compute 3D axial yaw rotation in degrees', () => {
    const leftHip = { x: -0.15, y: 0, z: 0.15 };
    const rightHip = { x: 0.15, y: 0, z: -0.15 };
    // dx = -0.3, dz = 0.3 -> atan2(0.3, 0.3) = 45 degrees
    expect(calculateSegmentRotation3D(leftHip, rightHip)).toBeCloseTo(45, 0);
  });

  it('JointVelocityTracker should compute angular velocity in deg/s', () => {
    const tracker = new JointVelocityTracker();
    tracker.update(170, 1000);
    const res = tracker.update(120, 1500);
    // 50 degrees over 0.5s = 100 deg/s
    expect(res.currentVelocity).toBe(100);
    expect(res.peakVelocity).toBe(100);
  });

  it('evaluateACLRisk should flag >15 deg elbow bend in cricket_bowling', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.57, y: 0.32, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.43, y: 0.32, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_ELBOW] = { x: 0.43, y: 0.22, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_WRIST] = { x: 0.35, y: 0.14, z: 0, visibility: 0.99 }; // 45 deg bend overhead

    const risk = evaluateACLRisk(landmarks, 'cricket_bowling', 'cricket');
    expect(risk.score).toBeGreaterThan(20);
    expect(risk.feedbacks.some(f => f.includes('Elbow bend'))).toBe(true);
  });

  it('evaluateACLRisk should evaluate wall_sprint stance extension and knee drive', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_KNEE] = { x: 0.55, y: 0.72, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.55, y: 0.88, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_KNEE] = { x: 0.45, y: 0.72, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.45, y: 0.88, z: 0, visibility: 0.99 };

    const risk = evaluateACLRisk(landmarks, 'wall_sprint', 'running');
    expect(risk.feedbacks.some(f => f.includes('Drive knee higher'))).toBe(true);
  });

  it('JumpKinematicsTracker should compute hangTimeMs, groundContactMs, and RSI', () => {
    const tracker = new JumpKinematicsTracker();
    const makePose = (ankleY) => {
      const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
      lm[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.55, y: ankleY, z: 0, visibility: 0.99 };
      lm[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.45, y: ankleY, z: 0, visibility: 0.99 };
      return lm;
    };

    tracker.update(makePose(0.85), 1000);       // baseline
    tracker.update(makePose(0.75), 1100);       // takeoff 1
    const j1 = tracker.update(makePose(0.85), 1500); // landing 1 (400ms hang)
    expect(j1.jumpCompleted).toBe(true);
    expect(j1.hangTimeMs).toBe(400);

    tracker.update(makePose(0.75), 1700);       // takeoff 2 (200ms GCT)
    const j2 = tracker.update(makePose(0.85), 2100); // landing 2 (400ms hang)
    expect(j2.groundContactMs).toBe(200);
    expect(j2.rsi).toBe(2);
  });

  it('JumpKinematicsTracker scales its thresholds to how large the body is in frame', () => {
    const pose = (noseY, ankleY) => {
      const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
      lm[POSE_LANDMARKS.NOSE] = { x: 0.5, y: noseY, z: 0, visibility: 0.99 };
      lm[POSE_LANDMARKS.LEFT_ANKLE] = { x: 0.55, y: ankleY, z: 0, visibility: 0.99 };
      lm[POSE_LANDMARKS.RIGHT_ANKLE] = { x: 0.45, y: ankleY, z: 0, visibility: 0.99 };
      return lm;
    };
    // Far from the camera (small body): a 0.03 lift is a real jump
    const far = new JumpKinematicsTracker();
    far.update(pose(0.55, 0.85), 0);
    far.update(pose(0.52, 0.82), 100);
    expect(far.update(pose(0.55, 0.85), 500).jumpCompleted).toBe(true);
    // Close to the camera (large body): a 0.05 wobble is noise, not a jump
    const near = new JumpKinematicsTracker();
    near.update(pose(0.05, 0.95), 0);
    near.update(pose(0.0, 0.9), 100);
    expect(near.update(pose(0.05, 0.95), 500).jumpCompleted).toBeUndefined();
  });

  it('ReportGenerator.escapeHtml should sanitize XSS payloads in report metadata', () => {
    const html = ReportGenerator.generateHTMLReport({
      athleteName: '<script>alert(1)</script>',
      sport: 'CRICKET',
      exerciseName: 'Cricket Bowling'
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('ReportGenerator shows the lifter profile and escapes it', () => {
    const html = ReportGenerator.generateHTMLReport({
      athleteName: 'Dev', sport: 'strength', exerciseName: 'Squat',
      athleteProfile: { goal: 'strength', muscles: ['Legs', '<b>x</b>'], weightKg: 80, heightCm: 175 }
    });
    expect(html).toContain('175 cm');
    expect(html).toContain('80 kg');
    expect(html).toContain('Get stronger');
    expect(html).not.toContain('<b>x</b>');
  });

  it('ReportGenerator should include RTS Readiness and reject unsafe snapshot URLs', () => {
    const html = ReportGenerator.generateHTMLReport({
      maxRiskScore: 10,
      asymmetryIndex: 5,
      lessScore: 1,
      peakSnapshotUrl: 'javascript:alert(1)'
    });
    expect(html).toContain('Strong form this session');
    expect(html).not.toContain('javascript:alert(1)');
  });

  it('AlertManager should trigger on threshold breach and respect cooldown', () => {
    const mgr = new AlertManager();
    mgr.settings.enableDesktopNotifications = false;
    mgr.settings.enableWebhook = false;
    mgr.settings.riskThreshold = 60;

    expect(mgr.processTelemetry({ score: 40, feedbacks: [] }, { name: 'A' }, 'Squat')).toBeNull();
    const first = mgr.processTelemetry({ score: 75, level: 'High Risk', feedbacks: ['Knee cave'] }, { name: 'A' }, 'Squat');
    expect(first).not.toBeNull();
    expect(mgr.processTelemetry({ score: 80, level: 'Severe Risk', feedbacks: ['Knee cave'] }, { name: 'A' }, 'Squat')).toBeNull();
  });

  it('evaluateValidationError should compute MAE, maxError, and bias vs ground truth', () => {
    const predicted = [92, 88, 95, 101];
    const groundTruth = [90, 90, 95, 100];
    const stats = evaluateValidationError(predicted, groundTruth);
    expect(stats.count).toBe(4);
    expect(stats.mae).toBe(1.25);
    expect(stats.maxError).toBe(2);
    expect(stats.bias).toBe(0.25);
  });

  it('SupabaseClient should default to project URL and validate anon key configuration', () => {
    const client = new SupabaseClient();
    expect(client.url).toContain('supabase.co');
    expect(client.isConfigured()).toBe(false);
    client.configure('https://kvmwraoffopflettlbnm.supabase.co/', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test_anon_key_123456');
    expect(client.url).toBe('https://kvmwraoffopflettlbnm.supabase.co');
    expect(client.isConfigured()).toBe(true);
  });

  it('evaluateACLRisk should flag excessive torso lean in deadlift', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.85, y: 0.25, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.65, y: 0.25, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.99 };

    const risk = evaluateACLRisk(landmarks, 'deadlift', 'strength');
    expect(risk.feedbacks.some(f => f.includes('Deadlift'))).toBe(true);
    expect(risk.score).toBeGreaterThan(20);
  });

  it('evaluateACLRisk should flag torso momentum swing in bicep_curl', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.99 }));
    landmarks[POSE_LANDMARKS.LEFT_SHOULDER] = { x: 0.65, y: 0.30, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: 0.55, y: 0.30, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_HIP] = { x: 0.55, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.RIGHT_HIP] = { x: 0.45, y: 0.55, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_ELBOW] = { x: 0.65, y: 0.42, z: 0, visibility: 0.99 };
    landmarks[POSE_LANDMARKS.LEFT_WRIST] = { x: 0.65, y: 0.54, z: 0, visibility: 0.99 }; // straight arm + 12+ deg torso swing

    const risk = evaluateACLRisk(landmarks, 'bicep_curl', 'hypertrophy');
    expect(risk.feedbacks.some(f => f.includes('Bicep Curl'))).toBe(true);
  });

  it('classifyGymExercise should predict muscle group, protocol, and return dataset matches', () => {
    expect(GYM_DATASET_STATS.totalExercises).toBe(2918);
    const deadliftPred = classifyGymExercise('Barbell Romanian Deadlift');
    expect(deadliftPred.protocol).toBe('deadlift');
    expect(deadliftPred.matches.length).toBeGreaterThan(0);

    const curlPred = classifyGymExercise('Dumbbell Hammer Bicep Curl');
    expect(curlPred.bodyPart).toBe('Biceps');
    expect(curlPred.protocol).toBe('bicep_curl');
  });

  it('recommendCorrectiveExercises should return targeted exercises for knee valgus', () => {
    const recs = recommendCorrectiveExercises({ leftValgus: 16, rightValgus: 9, feedbacks: ['valgus'] }, { limit: 3 });
    expect(recs.length).toBe(3);
    expect(recs.some(r => r.bodyPart === 'Abductors' || r.bodyPart === 'Glutes')).toBe(true);
  });
});

describe('aspect-ratio corrected angles (16:9 video)', () => {
  // A real 90 degree knee on 1920x1080 footage: thigh goes sideways 0.1 of the frame height
  // in pixels, shank goes straight down. In normalized coords x is divided by 1920, y by 1080.
  const px = (xPx, yPx, w = 1920, h = 1080) => ({ x: xPx / w, y: yPx / h });

  it('reports the true 90 deg angle on 16:9 once the aspect ratio is set', () => {
    const hip = px(100, 500);
    const knee = px(0, 500);
    const ankle = px(0, 600);
    setVideoAspectRatio(1920, 1080);
    expect(calculateAngle(hip, knee, ankle)).toBeCloseTo(90, 0);
    setVideoAspectRatio(1, 1);
  });

  it('shows the old distortion when the aspect ratio is left at square', () => {
    const hip = px(100, 500);
    const knee = px(0, 500);
    const ankle = px(0, 600);
    setVideoAspectRatio(1, 1);
    // Perpendicular limbs survive the distortion, so use a slanted thigh (true angle is 135 deg)
    const hip2 = px(100, 400);
    const ankle2 = px(0, 600);
    const rawSlanted = calculateAngle(hip2, knee, ankle2);
    setVideoAspectRatio(1920, 1080);
    const fixedSlanted = calculateAngle(hip2, knee, ankle2);
    setVideoAspectRatio(1, 1);
    expect(fixedSlanted).toBeCloseTo(135, 0);
    expect(Math.abs(rawSlanted - fixedSlanted)).toBeGreaterThan(5);
  });

  it('gives the same angle for the same pose on 16:9 and 4:3 frames', () => {
    const pts = [[160, 300], [40, 420], [90, 600]];
    setVideoAspectRatio(1920, 1080);
    const a169 = calculateAngle(px(...pts[0]), px(...pts[1]), px(...pts[2]));
    setVideoAspectRatio(1440, 1080);
    const a43 = calculateAngle(px(...pts[0], 1440), px(...pts[1], 1440), px(...pts[2], 1440));
    setVideoAspectRatio(1, 1);
    // Same pixel geometry, different frame width: corrected angles must match
    expect(a169).toBeCloseTo(a43, 0);
  });

  it('keeps legacy square behaviour and rejects invalid sizes', () => {
    expect(setVideoAspectRatio(0, 0)).toBe(1);
    expect(setVideoAspectRatio(1920, 1080)).toBeCloseTo(16 / 9, 3);
    expect(setVideoAspectRatio(5000, 100)).toBe(1);
    setVideoAspectRatio(1, 1);
    expect(getVideoAspectRatio()).toBe(1);
  });

  it('computes pelvic tilt in true pixel geometry on 16:9', () => {
    const l = px(900, 500);
    const r = px(1000, 550); // 100px across, 50px down => ~26.6 deg
    setVideoAspectRatio(1920, 1080);
    expect(calculatePelvicTilt(l, r)).toBeCloseTo(26.6, 0);
    setVideoAspectRatio(1, 1);
  });
});
