import { POSE_LANDMARKS } from './kinematics.js';

export function mapLandmarkToCanvas(pt, canvasWidth, canvasHeight, videoElem, isMirrored = false) {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
    return { x: 0, y: 0 };
  }
  if (!videoElem || !videoElem.videoWidth || !videoElem.videoHeight || !canvasWidth || !canvasHeight) {
    const normX = isMirrored ? (1 - pt.x) : pt.x;
    return {
      x: normX * canvasWidth,
      y: pt.y * canvasHeight
    };
  }

  const vw = videoElem.videoWidth;
  const vh = videoElem.videoHeight;
  const videoAspect = vw / vh;
  const containerAspect = canvasWidth / canvasHeight;

  let renderWidth = canvasWidth;
  let renderHeight = canvasHeight;
  let offsetX = 0;
  let offsetY = 0;

  if (containerAspect > videoAspect) {
    renderWidth = canvasWidth;
    renderHeight = canvasWidth / videoAspect;
    offsetY = (canvasHeight - renderHeight) / 2;
  } else {
    renderHeight = canvasHeight;
    renderWidth = canvasHeight * videoAspect;
    offsetX = (canvasWidth - renderWidth) / 2;
  }

  const normX = isMirrored ? (1 - pt.x) : pt.x;
  const x = offsetX + normX * renderWidth;
  const y = offsetY + pt.y * renderHeight;

  return { x, y };
}

export function drawBodySilhouetteStencil(c, w, h, isAligned) {
  c.save();
  const centerX = w / 2;
  const stencilColor = isAligned ? 'rgba(16, 185, 129, 0.45)' : 'rgba(6, 182, 212, 0.25)';

  c.strokeStyle = stencilColor;
  c.lineWidth = isAligned ? 2.5 : 1.5;
  c.setLineDash([6, 6]);

  const headY = h * 0.2;
  const headRadius = h * 0.08;
  c.beginPath();
  c.arc(centerX, headY, headRadius, 0, 2 * Math.PI);
  c.stroke();

  const shoulderY = h * 0.32;
  const shoulderWidth = w * 0.24;
  c.beginPath();
  c.moveTo(centerX - shoulderWidth / 2, shoulderY);
  c.lineTo(centerX + shoulderWidth / 2, shoulderY);
  c.lineTo(centerX + shoulderWidth * 0.38, h * 0.58);
  c.lineTo(centerX - shoulderWidth * 0.38, h * 0.58);
  c.closePath();
  c.stroke();

  const hipY = h * 0.58;
  const kneeY = h * 0.74;
  const feetY = h * 0.92;
  const legOffset = shoulderWidth * 0.26;

  c.beginPath();
  c.moveTo(centerX - legOffset, hipY);
  c.lineTo(centerX - legOffset * 1.1, kneeY);
  c.lineTo(centerX - legOffset * 1.15, feetY);
  c.stroke();

  c.beginPath();
  c.moveTo(centerX + legOffset, hipY);
  c.lineTo(centerX + legOffset * 1.1, kneeY);
  c.lineTo(centerX + legOffset * 1.15, feetY);
  c.stroke();

  c.setLineDash([]);
  c.fillStyle = isAligned ? 'rgba(16, 185, 129, 0.18)' : 'rgba(12, 18, 32, 0.75)';
  c.strokeStyle = isAligned ? '#10b981' : 'rgba(255, 255, 255, 0.15)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(centerX - 120, 16, 240, 28, 8);
  c.fill();
  c.stroke();

  c.fillStyle = isAligned ? '#10b981' : '#cbd5e1';
  c.font = 'bold 11px Inter, sans-serif';
  c.textAlign = 'center';
  c.fillText(isAligned ? '🎯 BODY LOCKED IN TARGET' : '📐 ALIGN BODY TO SILHOUETTE', centerX, 34);

  c.restore();
}

export function drawCyberBackdrop(c, w, h) {
  c.save();

  // 1. Deep Cyber Laboratory Gradient
  const grad = c.createRadialGradient(w / 2, h * 0.45, 50, w / 2, h * 0.5, w * 0.85);
  grad.addColorStop(0, '#111e38');
  grad.addColorStop(0.45, '#0a1224');
  grad.addColorStop(0.85, '#050914');
  grad.addColorStop(1, '#02040a');
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);

  const horizonY = h * 0.76;

  // 2. Glowing Perspective Floor Grid Lines
  c.strokeStyle = 'rgba(6, 182, 212, 0.22)';
  c.lineWidth = 1.4;
  for (let x = -w * 0.6; x <= w * 1.6; x += 55) {
    c.beginPath();
    c.moveTo(w / 2, horizonY * 0.94);
    c.lineTo(x, h);
    c.stroke();
  }

  // 3. Horizontal Floor Distance Rings
  for (let y = horizonY; y <= h; y += (h - horizonY) / 5) {
    c.strokeStyle = 'rgba(6, 182, 212, 0.20)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(w, y);
    c.stroke();
  }

  // 4. Illuminated Biomechanical Force Platform on Floor
  const platCenterY = h * 0.87;
  const platRadiusX = w * 0.32;
  const platRadiusY = h * 0.09;

  // Outer Glowing Ring
  c.strokeStyle = 'rgba(6, 182, 212, 0.65)';
  c.lineWidth = 2.0;
  c.beginPath();
  c.ellipse(w / 2, platCenterY, platRadiusX, platRadiusY, 0, 0, 2 * Math.PI);
  c.stroke();

  // Inner Target Ring
  c.strokeStyle = 'rgba(99, 102, 241, 0.55)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.ellipse(w / 2, platCenterY, platRadiusX * 0.6, platRadiusY * 0.6, 0, 0, 2 * Math.PI);
  c.stroke();

  // Center Bullseye Target Marker
  c.fillStyle = 'rgba(6, 182, 212, 0.7)';
  c.beginPath();
  c.ellipse(w / 2, platCenterY, 6, 2.5, 0, 0, 2 * Math.PI);
  c.fill();

  // 5. Subtle Watermark Badge
  c.fillStyle = 'rgba(6, 182, 212, 0.75)';
  c.font = '600 11px Outfit, sans-serif';
  c.textAlign = 'right';
  c.fillText('⚡ BIOMECHANICAL MOTION LAB • SIMULATOR ACTIVE', w - 16, 24);
  c.textAlign = 'left';

  c.restore();
}

export function drawCenterAlignmentGrid(c, w, h, lm, videoElem, isMirrored) {
  const lShoulder = lm[POSE_LANDMARKS.LEFT_SHOULDER];
  const rShoulder = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
  if (!lShoulder || !rShoulder) return;

  const p1 = mapLandmarkToCanvas(lShoulder, w, h, videoElem, isMirrored);
  const p2 = mapLandmarkToCanvas(rShoulder, w, h, videoElem, isMirrored);
  const midX = (p1.x + p2.x) / 2;

  c.save();
  c.setLineDash([4, 6]);
  c.strokeStyle = 'rgba(6, 182, 212, 0.35)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(midX, 0);
  c.lineTo(midX, h);
  c.stroke();
  c.restore();
}

export function drawBiomechanicalSkeleton(c, w, h, lm, riskData, videoElem, isMirrored) {
  if (!lm || lm.length < 33) return;

  const isVis = (idx) => {
    const p = lm[idx];
    return p && (p.visibility === undefined || p.visibility >= 0.35);
  };
  const pt = (idx) => (isVis(idx) ? mapLandmarkToCanvas(lm[idx], w, h, videoElem, isMirrored) : null);

  c.save();

  const isLeftKneeError = riskData && ((riskData.collapseLeft && riskData.collapseLeft > 7.5) || (riskData.valgusLeft && riskData.valgusLeft < 172));
  const isRightKneeError = riskData && ((riskData.collapseRight && riskData.collapseRight > 7.5) || (riskData.valgusRight && riskData.valgusRight < 172));
  const isTrunkError = riskData && riskData.trunkLean > 12;

  const baseColor = '#00e5ff';
  const leftLegColor = isLeftKneeError ? '#ef4444' : baseColor;
  const rightLegColor = isRightKneeError ? '#ef4444' : baseColor;
  const trunkColor = isTrunkError ? '#f59e0b' : baseColor;

  // Helper: draws a tapered anatomical limb capsule between two joints
  const drawTaperedLimb = (p1, p2, r1, r2, strokeColor, fillAlpha = 0.16) => {
    if (!p1 || !p2) return;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;

    const angle = Math.atan2(dy, dx);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);

    c.save();
    c.beginPath();
    c.moveTo(p1.x + nx * r1, p1.y + ny * r1);
    c.lineTo(p2.x + nx * r2, p2.y + ny * r2);
    c.arc(p2.x, p2.y, r2, angle + Math.PI / 2, angle - Math.PI / 2, true);
    c.lineTo(p1.x - nx * r1, p1.y - ny * r1);
    c.arc(p1.x, p1.y, r1, angle - Math.PI / 2, angle + Math.PI / 2, true);
    c.closePath();

    c.fillStyle = strokeColor === '#ef4444'
      ? `rgba(239, 68, 68, ${fillAlpha + 0.08})`
      : strokeColor === '#f59e0b'
        ? `rgba(245, 158, 11, ${fillAlpha})`
        : `rgba(0, 229, 255, ${fillAlpha})`;
    c.strokeStyle = strokeColor;
    c.lineWidth = 1.8;
    c.fill();
    c.stroke();

    // Inner bone axis line
    c.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(p1.x, p1.y);
    c.lineTo(p2.x, p2.y);
    c.stroke();
    c.restore();
  };

  // Scale limb thickness proportionally to torso height
  const lShoulder = pt(POSE_LANDMARKS.LEFT_SHOULDER);
  const rShoulder = pt(POSE_LANDMARKS.RIGHT_SHOULDER);
  const lHip = pt(POSE_LANDMARKS.LEFT_HIP);
  const rHip = pt(POSE_LANDMARKS.RIGHT_HIP);

  let scaleUnit = 10;
  if (lShoulder && rShoulder && lHip && rHip) {
    const midSY = (lShoulder.y + rShoulder.y) / 2;
    const midHY = (lHip.y + rHip.y) / 2;
    scaleUnit = Math.max(5, Math.min(18, Math.abs(midHY - midSY) * 0.095));
  }

  // 1. Torso / Ribcage & Spine
  if (lShoulder && rShoulder && lHip && rHip) {
    c.save();
    c.beginPath();
    c.moveTo(lShoulder.x, lShoulder.y);
    c.lineTo(rShoulder.x, rShoulder.y);
    c.lineTo(rHip.x, rHip.y);
    c.lineTo(lHip.x, lHip.y);
    c.closePath();
    c.fillStyle = isTrunkError ? 'rgba(245, 158, 11, 0.14)' : 'rgba(0, 229, 255, 0.10)';
    c.strokeStyle = trunkColor;
    c.lineWidth = 2;
    c.fill();
    c.stroke();

    // Spinal column centerline
    const midS = { x: (lShoulder.x + rShoulder.x) / 2, y: (lShoulder.y + rShoulder.y) / 2 };
    const midH = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
    c.setLineDash([4, 3]);
    c.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(midS.x, midS.y);
    c.lineTo(midH.x, midH.y);
    c.stroke();
    c.setLineDash([]);
    c.restore();

    // 2. Neck & Anatomical Head Silhouette (replaces face dots)
    const nose = pt(POSE_LANDMARKS.NOSE);
    const lEar = pt(POSE_LANDMARKS.LEFT_EAR);
    const rEar = pt(POSE_LANDMARKS.RIGHT_EAR);
    const headCenter = lEar && rEar
      ? { x: (lEar.x + rEar.x) / 2, y: (lEar.y + rEar.y) / 2 - scaleUnit * 0.3 }
      : nose
        ? { x: nose.x, y: nose.y - scaleUnit * 0.4 }
        : null;

    if (headCenter) {
      drawTaperedLimb(midS, headCenter, scaleUnit * 0.45, scaleUnit * 0.35, trunkColor, 0.14);
      const headRx = lEar && rEar ? Math.max(scaleUnit * 1.1, Math.hypot(lEar.x - rEar.x, lEar.y - rEar.y) * 0.58) : scaleUnit * 1.25;
      const headRy = headRx * 1.22;
      c.save();
      c.beginPath();
      c.ellipse(headCenter.x, headCenter.y, headRx, headRy, 0, 0, Math.PI * 2);
      c.fillStyle = 'rgba(0, 229, 255, 0.12)';
      c.strokeStyle = trunkColor;
      c.lineWidth = 1.8;
      c.fill();
      c.stroke();
      c.restore();
    }
  }

  // 3. Arms (Tapered Upper Arm -> Forearm -> Hand)
  const lElbow = pt(POSE_LANDMARKS.LEFT_ELBOW);
  const lWrist = pt(POSE_LANDMARKS.LEFT_WRIST);
  const rElbow = pt(POSE_LANDMARKS.RIGHT_ELBOW);
  const rWrist = pt(POSE_LANDMARKS.RIGHT_WRIST);

  drawTaperedLimb(lShoulder, lElbow, scaleUnit * 0.72, scaleUnit * 0.52, baseColor);
  drawTaperedLimb(lElbow, lWrist, scaleUnit * 0.5, scaleUnit * 0.32, baseColor);
  drawTaperedLimb(rShoulder, rElbow, scaleUnit * 0.72, scaleUnit * 0.52, baseColor);
  drawTaperedLimb(rElbow, rWrist, scaleUnit * 0.5, scaleUnit * 0.32, baseColor);

  // 4. Legs (Tapered Thigh -> Shin -> Foot Triangle)
  const lKnee = pt(POSE_LANDMARKS.LEFT_KNEE);
  const lAnkle = pt(POSE_LANDMARKS.LEFT_ANKLE);
  const lHeel = pt(POSE_LANDMARKS.LEFT_HEEL);
  const lFoot = pt(POSE_LANDMARKS.LEFT_FOOT_INDEX);

  const rKnee = pt(POSE_LANDMARKS.RIGHT_KNEE);
  const rAnkle = pt(POSE_LANDMARKS.RIGHT_ANKLE);
  const rHeel = pt(POSE_LANDMARKS.RIGHT_HEEL);
  const rFoot = pt(POSE_LANDMARKS.RIGHT_FOOT_INDEX);

  drawTaperedLimb(lHip, lKnee, scaleUnit * 0.95, scaleUnit * 0.62, leftLegColor, 0.2);
  drawTaperedLimb(lKnee, lAnkle, scaleUnit * 0.6, scaleUnit * 0.36, leftLegColor, 0.2);
  drawTaperedLimb(rHip, rKnee, scaleUnit * 0.95, scaleUnit * 0.62, rightLegColor, 0.2);
  drawTaperedLimb(rKnee, rAnkle, scaleUnit * 0.6, scaleUnit * 0.36, rightLegColor, 0.2);

  // Foot polygons
  const drawFoot = (ankle, heel, toe, color) => {
    if (!ankle || (!heel && !toe)) return;
    c.save();
    c.beginPath();
    c.moveTo(ankle.x, ankle.y);
    if (heel) c.lineTo(heel.x, heel.y);
    if (toe) c.lineTo(toe.x, toe.y);
    c.closePath();
    c.fillStyle = color === '#ef4444' ? 'rgba(239, 68, 68, 0.28)' : 'rgba(0, 229, 255, 0.22)';
    c.strokeStyle = color;
    c.lineWidth = 1.6;
    c.fill();
    c.stroke();
    c.restore();
  };
  drawFoot(lAnkle, lHeel, lFoot, leftLegColor);
  drawFoot(rAnkle, rHeel, rFoot, rightLegColor);

  // 5. Clean Mechanical Pivot Rings ONLY on Primary Kinematic Joints (No noisy dots)
  const pivots = [
    { p: lShoulder, color: trunkColor, r: 4.5, alert: false },
    { p: rShoulder, color: trunkColor, r: 4.5, alert: false },
    { p: lElbow, color: baseColor, r: 3.5, alert: false },
    { p: rElbow, color: baseColor, r: 3.5, alert: false },
    { p: lWrist, color: baseColor, r: 3, alert: false },
    { p: rWrist, color: baseColor, r: 3, alert: false },
    { p: lHip, color: leftLegColor, r: 5, alert: false },
    { p: rHip, color: rightLegColor, r: 5, alert: false },
    { p: lKnee, color: leftLegColor, r: 6, alert: isLeftKneeError },
    { p: rKnee, color: rightLegColor, r: 6, alert: isRightKneeError },
    { p: lAnkle, color: leftLegColor, r: 4, alert: false },
    { p: rAnkle, color: rightLegColor, r: 4, alert: false }
  ];

  pivots.forEach(({ p, color, r, alert }) => {
    if (!p) return;
    c.beginPath();
    c.arc(p.x, p.y, r, 0, Math.PI * 2);
    c.fillStyle = '#090b0f';
    c.fill();
    c.strokeStyle = color;
    c.lineWidth = alert ? 2.5 : 1.8;
    c.stroke();

    if (alert) {
      c.beginPath();
      c.arc(p.x, p.y, r + 4.5, 0, Math.PI * 2);
      c.strokeStyle = 'rgba(239, 68, 68, 0.65)';
      c.lineWidth = 1.5;
      c.stroke();
    }
  });

  c.restore();
}

export function drawAngleAnnotations(c, w, h, lm, riskData, videoElem, isMirrored) {
  if (!riskData || !lm) return;
  const lKnee = lm[POSE_LANDMARKS.LEFT_KNEE];
  const rKnee = lm[POSE_LANDMARKS.RIGHT_KNEE];
  const isLeftKneeError = (riskData.collapseLeft && riskData.collapseLeft > 7.5) || (riskData.valgusLeft && riskData.valgusLeft < 172);
  const isRightKneeError = (riskData.collapseRight && riskData.collapseRight > 7.5) || (riskData.valgusRight && riskData.valgusRight < 172);

  c.save();

  // Left Knee Badge (Red if faulty, Green if correct)
  if (lKnee && (lKnee.visibility === undefined || lKnee.visibility > 0.4)) {
    const p = mapLandmarkToCanvas(lKnee, w, h, videoElem, isMirrored);
    const text = `${isLeftKneeError ? '⚠️ ' : ''}L: ${riskData.valgusLeft || 180}°`;
    drawBadge(c, p.x + 15, p.y, text, isLeftKneeError ? '#ef4444' : '#10b981');
  }

  // Right Knee Badge (Red if faulty, Green if correct)
  if (rKnee && (rKnee.visibility === undefined || rKnee.visibility > 0.4)) {
    const p = mapLandmarkToCanvas(rKnee, w, h, videoElem, isMirrored);
    const text = `${isRightKneeError ? '⚠️ ' : ''}R: ${riskData.valgusRight || 180}°`;
    drawBadge(c, p.x - 100, p.y, text, isRightKneeError ? '#ef4444' : '#10b981');
  }

  // Trunk Sway Badge (Only appears if posture tilts)
  if (riskData.trunkLean > 12) {
    const nose = lm[POSE_LANDMARKS.NOSE];
    if (nose && (nose.visibility === undefined || nose.visibility > 0.4)) {
      const p = mapLandmarkToCanvas(nose, w, h, videoElem, isMirrored);
      drawBadge(c, p.x + 20, p.y, `⚠️ Lean: ${riskData.trunkLean}°`, '#ef4444');
    }
  }

  c.restore();
}

export function drawBadge(c, x, y, text, color) {
  c.save();
  c.font = 'bold 11px Inter, sans-serif';
  const textWidth = c.measureText(text).width;
  const paddingX = 10;
  const badgeWidth = textWidth + paddingX * 2;
  const badgeHeight = 24;

  // Clamping within canvas boundaries
  const drawX = Math.max(8, x);
  const drawY = Math.max(16, y);

  c.fillStyle = 'rgba(12, 18, 32, 0.90)';
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(drawX, drawY - 12, badgeWidth, badgeHeight, 6);
  c.fill();
  c.stroke();

  c.fillStyle = '#ffffff';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillText(text, drawX + paddingX, drawY);
  c.restore();
}

/**
 * Draws glowing joint trajectory trails (used in Digital Twin mode)
 */
export function drawJointTrajectoryTrails(c, w, h, trails, videoElem, isMirrored) {
  if (!trails) return;
  const series = [
    { points: trails.leftKnee, color: '0, 229, 255' },
    { points: trails.rightKnee, color: '163, 230, 53' },
    { points: trails.pelvis, color: '245, 158, 11' }
  ];

  c.save();
  series.forEach(({ points, color }) => {
    if (!points || points.length < 2) return;
    for (let i = 1; i < points.length; i++) {
      const p0 = mapLandmarkToCanvas(points[i - 1], w, h, videoElem, isMirrored);
      const p1 = mapLandmarkToCanvas(points[i], w, h, videoElem, isMirrored);
      const alpha = (i / points.length) * 0.75;
      c.strokeStyle = `rgba(${color}, ${alpha.toFixed(2)})`;
      c.lineWidth = 2 + (i / points.length) * 2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(p0.x, p0.y);
      c.lineTo(p1.x, p1.y);
      c.stroke();
    }
  });
  c.restore();
}

