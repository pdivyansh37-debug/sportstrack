# Clinical & Biomechanical Validation Protocol (20–30 Athlete Pilot)

Use this 1-page protocol with a partner physiotherapy clinic or sports academy to benchmark **ACL‑Shield • AdaptiFit** against standard clinical instruments and produce a publishable accuracy sheet for B2B sales.

---

## 1. Equipment Needed
* 1 Laptop or Tablet running **ACL‑Shield • AdaptiFit** (1080p 60fps camera on a tripod at 3–4m distance, or Long-Range Mode at 8–12m)
* 1 Standard **Universal Goniometer** (operated by a licensed physiotherapist)
* 1 **Contact / Jump Mat** or **Vertec** (optional, for Drop Vertical Jump height & Ground Contact Time)

---

## 2. Test Battery (10 Minutes per Athlete)
1. **Static Neutral Calibration (5s):** Stand facing the camera; click **Calibrate Body**.
2. **Deep Squat Alignment (5 reps):** Record `valgusLeft`, `valgusRight`, and `flexionDepth` at bottom of squat vs. goniometer reading on paused frame.
3. **Drop Vertical Jump (3 trials):** Record `jumpHeightCm`, `hangTimeMs`, `groundContactMs`, and `LESS Score` vs. jump mat / clinician LESS checklist.
4. **Sport-Specific Trial (3 reps):**
   * *Cricket:* **Cricket Bowling Action** (check elbow extension `<15°` and front-knee brace).
   * *Athletics:* **Pro Wall Sprint & Drive** (check high-knee drive & stance extension).

---

## 3. Dataset Export & Error Calculation
1. After each session, click **🧬 Export ML Dataset** to download anonymized `poseLandmarks`, `poseWorldLandmarks`, and computed metrics (`acl_shield_dataset_*.json`).
2. Compare ACL‑Shield's measured angles against the goniometer ground truth using `evaluateValidationError(predictedValues, groundTruthValues)` in `kinematics.js` to report:
   * **MAE (Mean Absolute Error)** — Target: **≤ 3.5°** for sagittal knee flexion, **≤ 3.0°** for FPPA valgus.
   * **Bias** — Systematic offset (should be within **±1.5°** after calibration).
   * **Jump Height MAE** — Target: **≤ 2.5 cm** vs. contact mat.

---

## 4. Sample Accuracy Table Template (For Clinic Sales Deck)
| Metric | Reference Instrument | Sample Size (N) | MAE | Bias |
| :--- | :--- | :--- | :--- | :--- |
| Knee Flexion Angle (°) | Clinical Goniometer | 25 athletes | *TBD* | *TBD* |
| Knee Valgus FPPA (°) | Clinical Goniometer | 25 athletes | *TBD* | *TBD* |
| Vertical Jump Height (cm) | Contact Jump Mat | 25 athletes | *TBD* | *TBD* |
| Ground Contact Time (ms) | Contact Jump Mat | 25 athletes | *TBD* | *TBD* |
