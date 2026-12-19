/**
 * RepShield application controller
 * Integrates MediaPipe Pose, Multi-Sport Biomechanical Kinematics, LESS Scoring,
 * Jump Tracking, Video Scrubber, Body Silhouette Stencil, Auto-Calibration,
 * and Real-Time Injury Risk Alert & Dispatch System.
 */

import {
  POSE_LANDMARKS,
  SPORTS_PROFILES,
  calculateAngle,
  setVideoAspectRatio,
  calculateKneeValgusFPPA,
  calculateKneeFlexion,
  calculateTrunkLean,
  calculateAsymmetry,
  evaluateACLRisk,
  evaluateBodyFraming,
  JumpKinematicsTracker,
  JointVelocityTracker,
  RepetitionTracker,
  SyntheticPoseGenerator,
  LandmarkSmoother,
  evaluateCameraSetup,
  analyzeFrameBrightness
} from './kinematics.js';

import { drawCyberBackdrop, drawBodySilhouetteStencil, drawCenterAlignmentGrid, drawBiomechanicalSkeleton, drawAngleAnnotations, drawJointTrajectoryTrails } from './renderer.js';
import { AthleteProfileManager } from './athleteProfile.js';
import { TrainingSetup } from './trainingSetup.js';
import { SetSummaryModal } from './setSummary.js';
import { VoiceCoach } from './voiceCoach.js';
import { ReportGenerator } from './reportGenerator.js';
import { AlertManager } from './alertManager.js';
import { AuthManager } from './auth.js';
const loadGymModel = () => import('./gymModel.js'); // loaded on first use (large dataset)
import { BiomechTwin3D } from './twin3d.js';
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
import { SupabaseClient } from './supabaseClient.js';

// Landmark Temporal Smoother for High-Accuracy Pose Tracking
const landmarkSmoother = new LandmarkSmoother(0.40);

// Application State
const state = {
  currentMode: 'shield',
  currentSport: 'strength',
  exerciseId: 'squat',
  abilityProfile: 'general',
  videoSource: 'demo',
  isStreaming: false,
  isDemoRunning: false,
  demoWithValgusFlaw: false,
  demoSpeed: 1,
  demoLoop: true,
  isMirrored: true,

  // Pro & Long-Range Camera Settings
  cameraDeviceId: '',
  cameraFacingMode: 'user',
  cameraQuality: '1080p60',
  lightingMode: 'auto',
  cameraZoom: 1.0,
  longRangeMode: false,
  hardwareZoomActive: false,
  
  // Alignment & Calibration
  showSilhouette: true,
  showSkeleton: true,
  showAngles: true,
  showGrid: true,
  digitalTwinMode: false,
  stage3DMode: true,
  isCalibrated: false,
  isCalibrating: false,
  calibrationCount: 0,
  calibrationSamples: [],
  neutralOffsetValgusL: 0,
  neutralOffsetValgusR: 0,
  bodyFramingState: 'PERFECT',
  
  // Video Playback
  playbackRate: 1.0,
  peakValgusTimestamp: 0,
  
  // Report Format
  reportFormat: 'clinical',
  
  // Session Metrics
  sessionStartTime: Date.now(),
  telemetryLogs: [],
  datasetFrames: [],
  maxRiskScore: 0,
  riskSum: 0,
  riskCount: 0,
  maxLessScore: 0,
  maxJumpHeightCm: 0,
  maxImpactGForce: 0,
  peakSnapshotDataUrl: '',
  
  // Performance
  fps: 0,
  lastFrameTime: performance.now(),
  frameCount: 0
};

// Sub-modules
const authManager = new AuthManager();
const athleteManager = new AthleteProfileManager();
const voiceCoach = new VoiceCoach();
const alertManager = new AlertManager();
const supabaseClient = new SupabaseClient();
const trainingSetup = new TrainingSetup({
  athleteManager,
  onSaved: (athlete) => supabaseClient.syncAthlete(athlete),
  onApply: ({ goal, exerciseId }) => {
    const pick = (el, value) => {
      if (!el || !value || ![...el.options].some((o) => o.value === value)) return;
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    pick(elements.sportSelect, goal);
    pick(elements.exerciseSelect, exerciseId);
  }
});
const repTracker = new RepetitionTracker('squat');
const jumpTracker = new JumpKinematicsTracker();
const velocityTracker = new JointVelocityTracker();
const syntheticGenerator = new SyntheticPoseGenerator();
const jointTrails = { leftKnee: [], rightKnee: [], pelvis: [] };
let twin3d = null;

// DOM Elements
const elements = {
  navLiveStudio: document.getElementById('navLiveStudio'),
  navVideoCompare: document.getElementById('navVideoCompare'),
  navProtocolsAthletes: document.getElementById('navProtocolsAthletes'),
  navClinicalReports: document.getElementById('navClinicalReports'),
  appMain: document.querySelector('main.app-main'),
  controlRibbon: document.querySelector('.control-ribbon'),
  viewProtocolsAthletes: document.getElementById('viewProtocolsAthletes'),
  viewClinicalReports: document.getElementById('viewClinicalReports'),
  athletesOverviewBody: document.getElementById('athletesOverviewBody'),
  newAthleteQuickBtn: document.getElementById('newAthleteQuickBtn'),
  jumpToCompareBtn: document.getElementById('jumpToCompareBtn'),
  tabReportContent: document.getElementById('tabReportContent'),
  tabReportFormatSelect: document.getElementById('tabReportFormatSelect'),
  tabPrintReportBtn: document.getElementById('tabPrintReportBtn'),
  tabExportExcelBtn: document.getElementById('tabExportExcelBtn'),
  tabExportCsvBtn: document.getElementById('tabExportCsvBtn'),
  tabExportJsonBtn: document.getElementById('tabExportJsonBtn'),
  tabExportDatasetBtn: document.getElementById('tabExportDatasetBtn'),
  tabSupabaseStatus: document.getElementById('tabSupabaseStatus'),
  tabWebhookStatus: document.getElementById('tabWebhookStatus'),
  tabOpenSettingsBtn: document.getElementById('tabOpenSettingsBtn'),
  modeShieldBtn: document.getElementById('modeShield'),
  modeFitBtn: document.getElementById('modeFit'),
  sportSelect: document.getElementById('sportSelect'),
  exerciseSelect: document.getElementById('exerciseSelect'),
  abilitySelect: document.getElementById('abilitySelect'),
  abilityGroup: document.getElementById('abilityGroup'),
  
  // Authentication & User Profile Elements
  loginPortal: document.getElementById('loginPortal'),
  athleteBadgeBtn: document.getElementById('athleteBadgeBtn'),
  userHeaderAvatar: document.getElementById('userHeaderAvatar'),
  athleteHeaderName: document.getElementById('athleteHeaderName'),
  athleteHeaderSport: document.getElementById('athleteHeaderSport'),
  signOutBtn: document.getElementById('signOutBtn'),
  profileSideToggleBtn: document.getElementById('profileSideToggleBtn'),
  profileSideDrawer: document.getElementById('profileSideDrawer'),
  profileDrawerBackdrop: document.getElementById('profileDrawerBackdrop'),
  closeProfileDrawerBtn: document.getElementById('closeProfileDrawerBtn'),
  sideLauncherAvatar: document.getElementById('sideLauncherAvatar'),
  
  // Login Portal Form Elements
  authCardTitle: document.getElementById('authCardTitle'),
  authCardSubtitle: document.getElementById('authCardSubtitle'),
  authAlertBox: document.getElementById('authAlertBox'),
  customGoogleSignInBtn: document.getElementById('customGoogleSignInBtn'),
  googleSignInBtnMount: document.getElementById('googleSignInBtnMount'),
  openGoogleConfigFromLoginBtn: document.getElementById('openGoogleConfigFromLoginBtn'),
  tabSignInBtn: document.getElementById('tabSignInBtn'),
  tabSignUpBtn: document.getElementById('tabSignUpBtn'),
  signInForm: document.getElementById('signInForm'),
  signUpForm: document.getElementById('signUpForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  togglePasswordBtn: document.getElementById('togglePasswordBtn'),
  rememberMeCheck: document.getElementById('rememberMeCheck'),
  forgotPasswordBtn: document.getElementById('forgotPasswordBtn'),
  regName: document.getElementById('regName'),
  regEmail: document.getElementById('regEmail'),
  regRole: document.getElementById('regRole'),
  regSport: document.getElementById('regSport'),
  regPassword: document.getElementById('regPassword'),
  guestLoginBtn: document.getElementById('guestLoginBtn'),
  
  // Google Cloud Setup Modal
  googleConfigModal: document.getElementById('googleConfigModal'),
  closeGoogleConfigModalBtn: document.getElementById('closeGoogleConfigModalBtn'),
  googleConfigForm: document.getElementById('googleConfigForm'),
  googleClientIdInput: document.getElementById('googleClientIdInput'),
  googleConfigStatus: document.getElementById('googleConfigStatus'),
  resetGoogleClientIdBtn: document.getElementById('resetGoogleClientIdBtn'),
  
  // Forgot Password Modal
  forgotPassModal: document.getElementById('forgotPassModal'),
  closeForgotPassModalBtn: document.getElementById('closeForgotPassModalBtn'),
  forgotPassForm: document.getElementById('forgotPassForm'),
  forgotEmailInput: document.getElementById('forgotEmailInput'),
  forgotPassFeedback: document.getElementById('forgotPassFeedback'),

  reportBtn: document.getElementById('reportBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  
  viewportCard: document.querySelector('.viewport-card'),
  webcam: document.getElementById('webcam'),
  videoUploadPlayer: document.getElementById('videoUploadPlayer'),
  overlay: document.getElementById('overlay'),
  backgroundCanvas: document.getElementById('backgroundCanvas'),
  videoFileInput: document.getElementById('videoFileInput'),
  fpsCounter: document.getElementById('fpsCounter'),
  demoBadge: document.getElementById('demoBadge'),
  sourceCameraBtn: document.getElementById('sourceCameraBtn'),
  sourceUploadBtn: document.getElementById('sourceUploadBtn'),
  sourceCompareBtn: document.getElementById('sourceCompareBtn'),
  sourceDemoBtn: document.getElementById('sourceDemoBtn'),
  annotationCanvas: document.getElementById('annotationCanvas'),
  compareStage: document.getElementById('compareStage'),
  compareVideoA: document.getElementById('compareVideoA'),
  compareVideoB: document.getElementById('compareVideoB'),
  compareOverlayA: document.getElementById('compareOverlayA'),
  compareOverlayB: document.getElementById('compareOverlayB'),
  compareDeltaBar: document.getElementById('compareDeltaBar'),
  loadCompareABtn: document.getElementById('loadCompareABtn'),
  loadCompareBBtn: document.getElementById('loadCompareBBtn'),
  compareInputA: document.getElementById('compareInputA'),
  compareInputB: document.getElementById('compareInputB'),
  recordClipBtn: document.getElementById('recordClipBtn'),
  toggleDigitalTwinBtn: document.getElementById('toggleDigitalTwin'),
  toggle3DStageBtn: document.getElementById('toggle3DStageBtn'),
  twin3dContainer: document.getElementById('twin3dContainer'),
  twin3dCameraBar: document.getElementById('twin3dCameraBar'),
  annotateBtns: document.querySelectorAll('.annotate-btn[data-tool]'),
  undoAnnotateBtn: document.getElementById('undoAnnotateBtn'),
  clearAnnotateBtn: document.getElementById('clearAnnotateBtn'),
  toggleFlawBtn: document.getElementById('toggleFlawBtn'),
  mirrorToggleBtn: document.getElementById('mirrorToggleBtn'),
  calibrateBtn: document.getElementById('calibrateBtn'),
  framingPill: document.getElementById('framingPill'),

  // Pro & Long-Range Camera Controls
  proCameraBar: document.getElementById('proCameraBar'),
  cameraDeviceSelect: document.getElementById('cameraDeviceSelect'),
  flipCameraBtn: document.getElementById('flipCameraBtn'),
  cameraQualitySelect: document.getElementById('cameraQualitySelect'),
  lightingModeSelect: document.getElementById('lightingModeSelect'),
  cameraZoomSlider: document.getElementById('cameraZoomSlider'),
  cameraZoomValue: document.getElementById('cameraZoomValue'),
  longRangeToggleBtn: document.getElementById('longRangeToggleBtn'),
  cameraStatusBadge: document.getElementById('cameraStatusBadge'),
  simulationControlBar: document.getElementById('simulationControlBar'),
  simClipSelect: document.getElementById('simClipSelect'),
  simScenarioSelect: document.getElementById('simScenarioSelect'),
  simLoopToggleBtn: document.getElementById('simLoopToggleBtn'),
  offCamPrivacyBar: document.getElementById('offCamPrivacyBar'),
  offCamLoadSimBtn: document.getElementById('offCamLoadSimBtn'),
  gymClassifierInput: document.getElementById('gymClassifierInput'),
  gymClassifyBtn: document.getElementById('gymClassifyBtn'),
  gymPredictionBanner: document.getElementById('gymPredictionBanner'),
  gymFinderResults: document.getElementById('gymFinderResults'),
  gymModelMetaText: document.getElementById('gymModelMetaText'),
  
  videoScrubberBar: document.getElementById('videoScrubberBar'),
  videoTimeline: document.getElementById('videoTimeline'),
  timeDisplay: document.getElementById('timeDisplay'),
  playPauseBtn: document.getElementById('playPauseBtn'),
  stepBackBtn: document.getElementById('stepBackBtn'),
  stepFwdBtn: document.getElementById('stepFwdBtn'),
  freezePeakBtn: document.getElementById('freezePeakBtn'),
  speedChips: document.querySelectorAll('.speed-chip'),
  
  toggleSkeletonBtn: document.getElementById('toggleSkeleton'),
  toggleAnglesBtn: document.getElementById('toggleAngles'),
  toggleGridBtn: document.getElementById('toggleGrid'),
  toggleSilhouetteBtn: document.getElementById('toggleSilhouette'),
  
  gaugeNum: document.getElementById('gaugeNum'),
  gaugeStatusBadge: document.getElementById('gaugeStatusBadge'),
  gaugeNeedle: document.getElementById('gaugeNeedle'),
  gaugeLabel: document.getElementById('gaugeLabel'),
  
  valgusLeftVal: document.getElementById('valgusLeftVal'),
  valgusRightVal: document.getElementById('valgusRightVal'),
  flexionDepthVal: document.getElementById('flexionDepthVal'),
  asymmetryVal: document.getElementById('asymmetryVal'),
  trunkLeanVal: document.getElementById('trunkLeanVal'),
  repCountVal: document.getElementById('repCountVal'),
  romPercentVal: document.getElementById('romPercentVal'),
  repPhaseBadge: document.getElementById('repPhaseBadge'),
  lessScoreVal: document.getElementById('lessScoreVal'),
  jumpHeightVal: document.getElementById('jumpHeightVal'),
  gctRsiVal: document.getElementById('gctRsiVal'),
  hangTimeSubtext: document.getElementById('hangTimeSubtext'),
  hangTimeVal: document.getElementById('hangTimeVal'),
  impactGVal: document.getElementById('impactGVal'),
  rsiBadge: document.getElementById('rsiBadge'),
  valgusLeftBox: document.getElementById('valgusLeftBox'),
  valgusRightBox: document.getElementById('valgusRightBox'),
  valgusLeftStatus: document.getElementById('valgusLeftStatus'),
  valgusRightStatus: document.getElementById('valgusRightStatus'),
  pelvicRotVal: document.getElementById('pelvicRotVal'),
  angularVelSubtext: document.getElementById('angularVelSubtext'),
  angularVelVal: document.getElementById('angularVelVal'),
  privacyShieldPill: document.getElementById('privacyShieldPill'),
  
  feedbackText: document.getElementById('feedbackText'),
  coachBeacon: document.getElementById('coachBeacon'),
  
  historyList: document.getElementById('historyList'),
  downloadExcelBtn: document.getElementById('downloadExcelBtn'),
  modalExcelBtn: document.getElementById('modalExcelBtn'),
  downloadCsvBtn: document.getElementById('downloadCsvBtn'),
  downloadJsonBtn: document.getElementById('downloadJsonBtn'),
  downloadDatasetBtn: document.getElementById('downloadDatasetBtn'),
  resetBtn: document.getElementById('resetBtn'),
  
  reportModal: document.getElementById('reportModal'),
  reportContent: document.getElementById('reportContent'),
  reportFormatSelect: document.getElementById('reportFormatSelect'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  printReportBtn: document.getElementById('printReportBtn'),
  
  // Athlete Profile Modal Elements
  athleteModal: document.getElementById('athleteModal'),
  closeAthleteModalBtn: document.getElementById('closeAthleteModalBtn'),
  athleteForm: document.getElementById('athleteForm'),
  athleteSelectDropdown: document.getElementById('athleteSelectDropdown'),
  addNewAthleteBtn: document.getElementById('addNewAthleteBtn'),
  athleteSessionHistoryList: document.getElementById('athleteSessionHistoryList'),
  deleteAthleteBtn: document.getElementById('deleteAthleteBtn'),
  newAthleteName: document.getElementById('newAthleteName'),
  newAthleteSport: document.getElementById('newAthleteSport'),
  newAthletePosition: document.getElementById('newAthletePosition'),
  newAthleteLeg: document.getElementById('newAthleteLeg'),
  newAthleteInjury: document.getElementById('newAthleteInjury'),

  // Unified System Settings Modal Elements
  settingsModal: document.getElementById('settingsModal'),
  closeSettingsModalBtn: document.getElementById('closeSettingsModalBtn'),
  closeSettingsModalFooterBtn: document.getElementById('closeSettingsModalFooterBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  voiceCoachToggle: document.getElementById('voiceCoachToggle'),
  voiceRateSlider: document.getElementById('voiceRateSlider'),
  voiceRateValue: document.getElementById('voiceRateValue'),
  enableChimesToggle: document.getElementById('enableChimesToggle'),
  enableVoiceAlertsToggle: document.getElementById('enableVoiceAlertsToggle'),
  testVoiceBtn: document.getElementById('testVoiceBtn'),
  alertThresholdSlider: document.getElementById('alertThresholdSlider'),
  alertThresholdValue: document.getElementById('alertThresholdValue'),
  enableDesktopNotifs: document.getElementById('enableDesktopNotifs'),
  requestNotifPermBtn: document.getElementById('requestNotifPermBtn'),
  enableAudioSiren: document.getElementById('enableAudioSiren'),
  enableWebhookToggle: document.getElementById('enableWebhookToggle'),
  webhookUrlInput: document.getElementById('webhookUrlInput'),
  clinicNameInput: document.getElementById('clinicNameInput'),
  supabaseUrlInput: document.getElementById('supabaseUrlInput'),
  supabaseAnonKeyInput: document.getElementById('supabaseAnonKeyInput'),
  testSupabaseBtn: document.getElementById('testSupabaseBtn'),
  supabaseStatusText: document.getElementById('supabaseStatusText'),
  coachEmailInput: document.getElementById('coachEmailInput'),
  testAlertBtn: document.getElementById('testAlertBtn'),
  sendEmailAlertBtn: document.getElementById('sendEmailAlertBtn'),
  incidentLogsList: document.getElementById('incidentLogsList')
};

const ctx = elements.overlay.getContext('2d');
const bgCtx = elements.backgroundCanvas.getContext('2d');
let poseDetector = null;
let cameraInstance = null;
let demoAnimationFrameId = null;
let telemetryChart = null;

let isInitializingPose = false;

/**
 * Initializes MediaPipe Pose Detector asynchronously with CDN loading check
 */
async function ensurePoseDetector() {
  if (poseDetector) return poseDetector;
  if (isInitializingPose) {
    while (isInitializingPose) {
      await new Promise(r => setTimeout(r, 50));
    }
    return poseDetector;
  }

  isInitializingPose = true;
  try {
    let retries = 35;
    while (!window.Pose && retries > 0) {
      await new Promise(r => setTimeout(r, 100));
      retries--;
    }

    if (!window.Pose) {
      throw new Error('MediaPipe Pose script is loading from CDN. Please wait a moment or check internet connection.');
    }

    if (!poseDetector) {
      poseDetector = new window.Pose({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5.1675469404/${file}`
      });

      poseDetector.setOptions({
        modelComplexity: state.longRangeMode ? 2 : 1,
        smoothLandmarks: true,
        enableSegmentation: false,
        smoothSegmentation: false,
        minDetectionConfidence: state.longRangeMode ? 0.4 : 0.5,
        minTrackingConfidence: state.longRangeMode ? 0.4 : 0.5
      });

      poseDetector.onResults(onPoseResults);
      await poseDetector.initialize();
      console.log('✅ MediaPipe Pose initialized and warmed up');
    }
    return poseDetector;
  } catch (err) {
    console.error('MediaPipe initialization exception:', err);
    throw err;
  } finally {
    isInitializingPose = false;
  }
}

function initMediaPipePose() {
  ensurePoseDetector().catch(e => console.warn('Pose detector pre-init notice:', e.message));
}

/**
 * Initialize Application
 */
async function initApp() {
  try { setupEventListeners(); } catch (e) { console.error('setupEventListeners:', e); }
  try { initAuthUI(); } catch (e) { console.error('initAuthUI:', e); }
  try { initTelemetryChart(); } catch (e) { console.error('initTelemetryChart:', e); }
  try { initMediaPipePose(); } catch (e) { console.error('initMediaPipePose:', e); }
  try { initSettingsUI(); } catch (e) { console.error('initSettingsUI:', e); }
  
  // Verify login status
  if (authManager.isLoggedIn()) {
    const user = authManager.getCurrentUser();
    if (elements.loginPortal) {
      elements.loginPortal.classList.remove('active');
      elements.loginPortal.style.display = 'none';
    }
    updateUserHeaderUI();
    athleteManager.ensureAthleteForUser(user);
    updateAthleteUI();
    switchVideoSource('demo');
  } else {
    if (elements.loginPortal) {
      elements.loginPortal.style.display = 'flex';
      elements.loginPortal.classList.add('active');
    }
    updateAthleteUI();
  }
}

/**
 * Setup Authentication UI and Listeners
 */
function initAuthUI() {
  // Try initializing Google Identity Services button
  setTimeout(() => {
    authManager.initGoogleIdentity('googleSignInBtnMount');
  }, 300);

  // Subscribe to auth state changes
  authManager.onAuthChange((event, user) => {
    if (event === 'login' || event === 'update') {
      updateUserHeaderUI();
    }
  });

  // Athlete Profile button directly opens the profile modal
  if (elements.athleteBadgeBtn) {
    elements.athleteBadgeBtn.addEventListener('click', openAthleteModal);
  }

  // Header Sign Out button
  if (elements.signOutBtn) {
    elements.signOutBtn.addEventListener('click', handleSignOut);
  }

  // Docked side profile drawer toggle
  const setProfileDrawerOpen = (open) => {
    if (elements.profileSideDrawer) elements.profileSideDrawer.hidden = !open;
    if (elements.profileDrawerBackdrop) elements.profileDrawerBackdrop.hidden = !open;
    if (elements.profileSideToggleBtn) {
      elements.profileSideToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  };
  if (elements.profileSideToggleBtn) {
    elements.profileSideToggleBtn.addEventListener('click', () => {
      const isOpen = elements.profileSideDrawer ? !elements.profileSideDrawer.hidden : false;
      setProfileDrawerOpen(!isOpen);
    });
  }
  if (elements.closeProfileDrawerBtn) {
    elements.closeProfileDrawerBtn.addEventListener('click', () => setProfileDrawerOpen(false));
  }
  if (elements.profileDrawerBackdrop) {
    elements.profileDrawerBackdrop.addEventListener('click', () => setProfileDrawerOpen(false));
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && elements.profileSideDrawer && !elements.profileSideDrawer.hidden) {
      setProfileDrawerOpen(false);
    }
  });
  ['athleteBadgeBtn', 'planBtn', 'reportBtn', 'settingsBtn', 'signOutBtn'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('click', () => setProfileDrawerOpen(false));
  });

  // Tab switcher in login portal
  if (elements.tabSignInBtn && elements.tabSignUpBtn) {
    elements.tabSignInBtn.addEventListener('click', () => {
      elements.tabSignInBtn.classList.add('active');
      elements.tabSignUpBtn.classList.remove('active');
      if (elements.signInForm) elements.signInForm.style.display = 'flex';
      if (elements.signUpForm) elements.signUpForm.style.display = 'none';
      if (elements.authCardTitle) elements.authCardTitle.textContent = 'Sign In to Movement Lab';
      if (elements.authCardSubtitle) elements.authCardSubtitle.textContent = 'Choose your authentication method to access real-time biomechanics';
      clearAuthAlert();
    });

    elements.tabSignUpBtn.addEventListener('click', () => {
      elements.tabSignUpBtn.classList.add('active');
      elements.tabSignInBtn.classList.remove('active');
      if (elements.signUpForm) elements.signUpForm.style.display = 'flex';
      if (elements.signInForm) elements.signInForm.style.display = 'none';
      if (elements.authCardTitle) elements.authCardTitle.textContent = 'Create Movement Lab Account';
      if (elements.authCardSubtitle) elements.authCardSubtitle.textContent = 'Join the platform for AI knee valgus screening and inclusive coaching';
      clearAuthAlert();
    });
  }

  // Google Sign-In button click
  if (elements.customGoogleSignInBtn) {
    elements.customGoogleSignInBtn.addEventListener('click', async () => {
      try {
        showAuthAlert('Connecting to Google Identity Services...', 'info');
        const res = await authManager.signInWithGooglePrompt();
        if (res && res.user) {
          if (res.isSimulated) {
            showAuthAlert('Signed in with Google Simulation Account! (Configure your Google Cloud Client ID anytime via Settings)', 'success');
          } else {
            showAuthAlert('Google authentication verified successfully!', 'success');
          }
          setTimeout(() => handleAuthLogin(res.user), 450);
        }
      } catch (err) {
        showAuthAlert(err.message || 'Google sign-in encountered an error.', 'error');
      }
    });
  }

  // Open Google Config Modal from Login Portal link
  if (elements.openGoogleConfigFromLoginBtn) {
    elements.openGoogleConfigFromLoginBtn.addEventListener('click', openGoogleConfigModal);
  }

  // Sign In form submit
  if (elements.signInForm) {
    elements.signInForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = elements.loginEmail ? elements.loginEmail.value : '';
      const password = elements.loginPassword ? elements.loginPassword.value : '';
      const remember = elements.rememberMeCheck ? elements.rememberMeCheck.checked : true;
      try {
        const user = authManager.signInWithCredentials(email, password, remember);
        syncCloud(email, password, user.name);
        showAuthAlert('Welcome back! Entering Movement Lab...', 'success');
        setTimeout(() => handleAuthLogin(user), 350);
      } catch (err) {
        showAuthAlert(err.message, 'error');
      }
    });
  }

  // Sign Up form submit
  if (elements.signUpForm) {
    elements.signUpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = elements.regName ? elements.regName.value : '';
      const email = elements.regEmail ? elements.regEmail.value : '';
      const password = elements.regPassword ? elements.regPassword.value : '';
      const role = elements.regRole ? elements.regRole.value : 'Athlete / Player';
      const sport = elements.regSport ? elements.regSport.value : 'basketball';
      try {
        const user = authManager.signUp(name, email, password, role, sport);
        syncCloud(email, password, name);
        showAuthAlert('Account created successfully! Entering Movement Lab...', 'success');
        setTimeout(() => handleAuthLogin(user), 400);
      } catch (err) {
        showAuthAlert(err.message, 'error');
      }
    });
  }

  // Fast Guest / Demo Login button
  if (elements.guestLoginBtn) {
    elements.guestLoginBtn.addEventListener('click', () => {
      const user = authManager.loginAsGuest();
      showAuthAlert('Continuing as Demo Coach & Biomechanist...', 'info');
      setTimeout(() => handleAuthLogin(user), 300);
    });
  }

  // Password visibility toggle
  if (elements.togglePasswordBtn && elements.loginPassword) {
    elements.togglePasswordBtn.addEventListener('click', () => {
      const isPass = elements.loginPassword.type === 'password';
      elements.loginPassword.type = isPass ? 'text' : 'password';
      elements.togglePasswordBtn.textContent = isPass ? '🙈' : '👁️';
    });
  }

  // Google Config Modal handlers
  if (elements.closeGoogleConfigModalBtn) {
    elements.closeGoogleConfigModalBtn.addEventListener('click', closeGoogleConfigModal);
  }

  if (elements.googleConfigForm) {
    elements.googleConfigForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const newId = elements.googleClientIdInput ? elements.googleClientIdInput.value : '';
      authManager.setGoogleClientId(newId);
      if (elements.googleConfigStatus) {
        elements.googleConfigStatus.textContent = authManager.isGoogleConfigured()
          ? '✅ Google OAuth 2.0 Client ID saved & initialized!'
          : 'ℹ️ Saved default placeholder.';
      }
      setTimeout(() => {
        closeGoogleConfigModal();
        authManager.initGoogleIdentity('googleSignInBtnMount');
      }, 700);
    });
  }

  if (elements.resetGoogleClientIdBtn) {
    elements.resetGoogleClientIdBtn.addEventListener('click', () => {
      authManager.setGoogleClientId('');
      if (elements.googleClientIdInput) {
        elements.googleClientIdInput.value = authManager.getGoogleClientId();
      }
      if (elements.googleConfigStatus) {
        elements.googleConfigStatus.textContent = 'ℹ️ Reset to default placeholder.';
      }
      authManager.initGoogleIdentity('googleSignInBtnMount');
    });
  }

  // Forgot Password modal
  if (elements.forgotPasswordBtn) {
    elements.forgotPasswordBtn.addEventListener('click', openForgotPassModal);
  }
  if (elements.closeForgotPassModalBtn) {
    elements.closeForgotPassModalBtn.addEventListener('click', closeForgotPassModal);
  }
  if (elements.forgotPassForm) {
    elements.forgotPassForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (elements.forgotPassFeedback) {
        elements.forgotPassFeedback.style.display = 'block';
        elements.forgotPassFeedback.className = 'auth-alert-box success';
        elements.forgotPassFeedback.textContent = 'Password reset instructions dispatched to your email address (or use Demo User: marcus.vance@sportsbiomechanics.io / password123).';
      }
      setTimeout(closeForgotPassModal, 2200);
    });
  }
}

function openGoogleConfigModal() {
  if (elements.googleClientIdInput) {
    elements.googleClientIdInput.value = authManager.getGoogleClientId() || '';
  }
  if (elements.googleConfigStatus) {
    elements.googleConfigStatus.textContent = authManager.isGoogleConfigured()
      ? '✅ Connected with Google Cloud Client ID'
      : 'ℹ️ Placeholder active (Simulated Google authentication available)';
  }
  if (elements.googleConfigModal) {
    elements.googleConfigModal.classList.add('active');
  }
}

function closeGoogleConfigModal() {
  if (elements.googleConfigModal) {
    elements.googleConfigModal.classList.remove('active');
  }
}

function openForgotPassModal() {
  if (elements.forgotPassFeedback) {
    elements.forgotPassFeedback.style.display = 'none';
  }
  if (elements.forgotPassModal) {
    elements.forgotPassModal.classList.add('active');
  }
}

function closeForgotPassModal() {
  if (elements.forgotPassModal) {
    elements.forgotPassModal.classList.remove('active');
  }
}

function showAuthAlert(message, type = 'error') {
  if (!elements.authAlertBox) return;
  elements.authAlertBox.textContent = message;
  elements.authAlertBox.className = `auth-alert-box ${type}`;
  elements.authAlertBox.style.display = 'block';
}

function clearAuthAlert() {
  if (elements.authAlertBox) {
    elements.authAlertBox.style.display = 'none';
    elements.authAlertBox.textContent = '';
  }
}

function updateUserHeaderUI() {
  const user = authManager.getCurrentUser();
  if (!user) return;

  if (elements.athleteHeaderName) {
    elements.athleteHeaderName.textContent = user.name;
  }
  if (elements.athleteHeaderSport) {
    elements.athleteHeaderSport.textContent = user.provider === 'google' 
      ? 'GOOGLE AUTH' 
      : (user.sport ? user.sport.toUpperCase() : 'VERIFIED');
  }
  if (elements.userHeaderAvatar) {
    if (user.avatarUrl) {
      const avatarImg = `<img src="${escapeHtml(user.avatarUrl)}" alt="${escapeHtml(user.name)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" />`;
      elements.userHeaderAvatar.innerHTML = avatarImg;
      if (elements.sideLauncherAvatar) elements.sideLauncherAvatar.innerHTML = avatarImg;
    } else {
      const initials = user.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || '👤';
      elements.userHeaderAvatar.textContent = initials;
      if (elements.sideLauncherAvatar) elements.sideLauncherAvatar.textContent = initials;
    }
  }
}

function handleAuthLogin(user) {
  if (elements.loginPortal) {
    elements.loginPortal.classList.remove('active');
    setTimeout(() => {
      if (elements.loginPortal && authManager.isLoggedIn()) {
        elements.loginPortal.style.display = 'none';
      }
    }, 400);
  }
  
  // Sync with athlete manager
  const athlete = athleteManager.ensureAthleteForUser(user);
  if (athlete && athlete.sport) {
    state.currentSport = athlete.sport;
    if (elements.sportSelect) elements.sportSelect.value = athlete.sport;
  }

  updateUserHeaderUI();
  updateAthleteUI();
  setTimeout(() => trainingSetup.maybeOpen(), 700);
  
  // Start simulation stream
  switchVideoSource('demo');
  
  const firstName = user.name ? user.name.split(' ')[0] : 'Coach';
  voiceCoach.speak(`Welcome to Movement Lab, ${firstName}`);
}

let cameraStreamActive = false;
let isProcessingCameraFrame = false;
let currentUploadObjectUrl = null;
let lastPoseTimestamp = 0;

function stopAllStreams() {
  cameraStreamActive = false;
  isProcessingCameraFrame = false;

  if (cameraInstance) {
    try { cameraInstance.stop(); } catch (e) {}
    cameraInstance = null;
  }
  if (elements.webcam && elements.webcam.srcObject) {
    try {
      elements.webcam.srcObject.getTracks().forEach(track => track.stop());
    } catch (e) {}
    elements.webcam.srcObject = null;
  }
  if (elements.videoUploadPlayer && !elements.videoUploadPlayer.paused) {
    try { elements.videoUploadPlayer.pause(); } catch (e) {}
  }
  if (demoAnimationFrameId) {
    cancelAnimationFrame(demoAnimationFrameId);
    demoAnimationFrameId = null;
  }
  state.isStreaming = false;
  state.isDemoRunning = false;
}

/**
 * Cloud sync: link this login to a cloud account (created on first use), upload local data,
 * then merge anything stored from other devices. Guest and Google logins stay local-only.
 */
async function syncCloud(email, password, name = '') {
  if (!supabaseClient.isConfigured()) return;
  let r = await supabaseClient.signIn(email, password);
  if (!r.ok && r.invalid) r = await supabaseClient.signUp(email, password, name);
  if (!r.ok || !supabaseClient.isSignedIn()) {
    showAuthAlert(r.needsConfirmation ? 'Check your email to confirm your cloud account.' : 'Cloud sync is unavailable. Your data is saved on this device.', 'info');
    return;
  }
  await supabaseClient.pushAll(athleteManager.athletes);
  if (athleteManager.mergeCloud(await supabaseClient.fetchAll())) {
    updateAthleteUI();
    renderAthleteHistory();
  }
}

function handleSignOut() {
  stopAllStreams();
  authManager.signOut();
  supabaseClient.signOut();
  if (elements.userProfileContainer) {
    elements.userProfileContainer.classList.remove('open');
  }
  if (elements.athleteModal) {
    elements.athleteModal.classList.remove('active');
  }
  if (elements.reportModal) {
    elements.reportModal.classList.remove('active');
  }
  if (elements.settingsModal) {
    elements.settingsModal.classList.remove('active');
  }
  if (elements.loginPortal) {
    elements.loginPortal.style.display = 'flex';
    requestAnimationFrame(() => {
      elements.loginPortal.classList.add('active');
    });
  }
  clearAuthAlert();
  voiceCoach.speak('Signed out of Movement Lab');
}

/**
 * Event Listeners Setup
 */
function setupEventListeners() {
  elements.modeShieldBtn.addEventListener('click', () => setMode('shield'));
  elements.modeFitBtn.addEventListener('click', () => setMode('fit'));
  
  if (elements.sportSelect) {
    elements.sportSelect.addEventListener('change', (e) => {
      state.currentSport = e.target.value;
      const profile = SPORTS_PROFILES[state.currentSport];
      voiceCoach.speak(`Loaded ${profile.name} biomechanical profile`);
    });
  }

  elements.exerciseSelect.addEventListener('change', (e) => {
    state.exerciseId = e.target.value;
    repTracker.setExercise(state.exerciseId);
    syntheticGenerator.frameIndex = 0;
    voiceCoach.speak(`Starting ${e.target.options[e.target.selectedIndex].text}`);
  });

  if (elements.abilitySelect) {
    elements.abilitySelect.addEventListener('change', (e) => {
      state.abilityProfile = e.target.value;
      updateExerciseDropdown();
    });
  }

  if (elements.addNewAthleteBtn) {
    elements.addNewAthleteBtn.addEventListener('click', prepareNewAthleteForm);
  }

  elements.sourceCameraBtn.addEventListener('click', () => switchVideoSource('camera'));
  elements.sourceUploadBtn.addEventListener('click', () => elements.videoFileInput.click());
  if (elements.sourceCompareBtn) {
    elements.sourceCompareBtn.addEventListener('click', () => switchVideoSource('compare'));
  }
  elements.sourceDemoBtn.addEventListener('click', () => switchVideoSource('demo'));

  elements.videoFileInput.addEventListener('change', handleFileUpload);

  if (elements.toggleFlawBtn) {
    elements.toggleFlawBtn.addEventListener('click', () => {
      state.demoWithValgusFlaw = !state.demoWithValgusFlaw;
      elements.toggleFlawBtn.classList.toggle('active', state.demoWithValgusFlaw);
      elements.toggleFlawBtn.textContent = state.demoWithValgusFlaw ? '⚠️ Valgus Flaw: ON' : '✨ Perfect Form: ON';
      voiceCoach.speak(state.demoWithValgusFlaw ? 'Simulating knee valgus collapse' : 'Simulating optimal form');
    });
  }

  if (elements.mirrorToggleBtn) {
    elements.mirrorToggleBtn.addEventListener('click', () => {
      state.isMirrored = !state.isMirrored;
      updateWebcamTransform();
      elements.mirrorToggleBtn.classList.toggle('active', state.isMirrored);
      elements.mirrorToggleBtn.textContent = state.isMirrored ? '🪞 Mirrored: ON' : '🪞 Mirrored: OFF';
    });
  }

  if (elements.calibrateBtn) {
    elements.calibrateBtn.addEventListener('click', triggerAutoCalibration);
  }

  setupProCameraControls();
  setupScrubberControls();
  setupCompareControls();
  setupAnnotationTools();
  setupVideoRecorder();
  setupStudioNavigation();
  setupSettingsControls();

  if (elements.twin3dContainer && !twin3d) {
    try {
      twin3d = new BiomechTwin3D(elements.twin3dContainer);
    } catch (err) {
      console.warn('3D WebGL stage unavailable, falling back to 2D canvas:', err);
      state.stage3DMode = false;
    }
  }

  const sync3DStageVisibility = () => {
    const show3D = state.stage3DMode && state.videoSource !== 'compare';
    if (elements.twin3dContainer) {
      elements.twin3dContainer.style.display = show3D ? 'block' : 'none';
      if (show3D) twin3d?.resize();
    }
    if (elements.twin3dCameraBar) {
      elements.twin3dCameraBar.style.display = show3D ? 'flex' : 'none';
    }
    if (elements.toggle3DStageBtn) {
      elements.toggle3DStageBtn.classList.toggle('active', state.stage3DMode);
    }
  };
  window.__sync3DStageVisibility = sync3DStageVisibility;
  sync3DStageVisibility();

  if (elements.toggle3DStageBtn) {
    elements.toggle3DStageBtn.addEventListener('click', () => {
      state.stage3DMode = !state.stage3DMode;
      sync3DStageVisibility();
      voiceCoach.speak(state.stage3DMode ? '3D anatomical model stage active' : '2D video overlay stage active');
    });
  }

  document.querySelectorAll('.twin3d-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.twin3d-preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      twin3d?.setCameraPreset(btn.dataset.camPreset || 'iso');
    });
  });

  if (elements.toggleDigitalTwinBtn) {
    elements.toggleDigitalTwinBtn.addEventListener('click', () => {
      state.digitalTwinMode = !state.digitalTwinMode;
      if (state.digitalTwinMode) {
        state.stage3DMode = true;
      }
      elements.toggleDigitalTwinBtn.classList.toggle('active', state.digitalTwinMode);
      if (elements.webcam) {
        elements.webcam.style.opacity = state.digitalTwinMode ? '0' : '1';
      }
      if (elements.videoUploadPlayer) {
        elements.videoUploadPlayer.style.opacity = state.digitalTwinMode ? '0' : '1';
      }
      if (elements.privacyShieldPill) {
        elements.privacyShieldPill.style.display = state.digitalTwinMode ? 'flex' : 'none';
      }
      if (elements.offCamPrivacyBar) {
        elements.offCamPrivacyBar.style.display = state.digitalTwinMode ? 'flex' : 'none';
      }
      sync3DStageVisibility();
      voiceCoach.speak(state.digitalTwinMode ? 'Digital Twin mode active' : 'Video overlay mode active');
    });
  }

  if (elements.offCamLoadSimBtn) {
    elements.offCamLoadSimBtn.addEventListener('click', () => {
      switchVideoSource('demo');
      voiceCoach.speak('Loaded video simulation');
    });
  }

  if (elements.simClipSelect) {
    elements.simClipSelect.addEventListener('change', (e) => {
      state.exerciseId = e.target.value;
      if (elements.exerciseSelect) elements.exerciseSelect.value = state.exerciseId;
      repTracker.setExercise(state.exerciseId);
      syntheticGenerator.frameIndex = 0;
    });
  }

  if (elements.simScenarioSelect) {
    elements.simScenarioSelect.addEventListener('change', (e) => {
      state.demoWithValgusFlaw = e.target.value === 'valgus';
      if (elements.toggleFlawBtn) {
        elements.toggleFlawBtn.classList.toggle('active', state.demoWithValgusFlaw);
        elements.toggleFlawBtn.textContent = state.demoWithValgusFlaw ? '⚠️ Valgus Flaw: ON' : '✨ Perfect Form: ON';
      }
    });
  }

  document.querySelectorAll('.sim-speed-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.sim-speed-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.demoSpeed = parseFloat(chip.dataset.simSpeed) || 1;
    });
  });

  if (elements.simLoopToggleBtn) {
    elements.simLoopToggleBtn.addEventListener('click', () => {
      state.demoLoop = !state.demoLoop;
      elements.simLoopToggleBtn.classList.toggle('active', state.demoLoop);
      elements.simLoopToggleBtn.textContent = state.demoLoop ? 'AUTO-REPLAY' : 'SINGLE PASS';
    });
  }

  // Layer Toggles
  elements.toggleSkeletonBtn.addEventListener('click', () => {
    state.showSkeleton = !state.showSkeleton;
    elements.toggleSkeletonBtn.classList.toggle('active', state.showSkeleton);
  });
  elements.toggleAnglesBtn.addEventListener('click', () => {
    state.showAngles = !state.showAngles;
    elements.toggleAnglesBtn.classList.toggle('active', state.showAngles);
  });
  elements.toggleGridBtn.addEventListener('click', () => {
    state.showGrid = !state.showGrid;
    elements.toggleGridBtn.classList.toggle('active', state.showGrid);
  });
  if (elements.toggleSilhouetteBtn) {
    elements.toggleSilhouetteBtn.addEventListener('click', () => {
      state.showSilhouette = !state.showSilhouette;
      elements.toggleSilhouetteBtn.classList.toggle('active', state.showSilhouette);
    });
  }

  elements.reportBtn.addEventListener('click', showBiomechanicalReport);
  
  if (elements.downloadExcelBtn) {
    elements.downloadExcelBtn.addEventListener('click', handleExcelDownload);
  }
  if (elements.modalExcelBtn) {
    elements.modalExcelBtn.addEventListener('click', handleExcelDownload);
  }

  elements.downloadCsvBtn.addEventListener('click', () => ReportGenerator.downloadCSV(state.telemetryLogs));
  elements.downloadJsonBtn.addEventListener('click', () => {
    const athlete = athleteManager.getActiveAthlete();
    ReportGenerator.downloadJSON({
      athleteMeta: athlete,
      sessionMeta: {
        mode: state.currentMode === 'shield' ? 'Strength AI' : 'Adaptive Gym',
        sport: state.currentSport,
        exercise: state.exerciseId,
        date: new Date().toISOString(),
        durationSeconds: Math.round((Date.now() - state.sessionStartTime) / 1000)
      },
      summary: {
        totalReps: repTracker.repCount,
        maxRiskScore: state.maxRiskScore,
        avgRiskScore: state.riskCount > 0 ? Math.round(state.riskSum / state.riskCount) : 0,
        maxLessScore: state.maxLessScore,
        jumpHeightCm: state.maxJumpHeightCm
      },
      repHistory: repTracker.repHistory,
      telemetryLogs: state.telemetryLogs
    });
  });

  if (elements.downloadDatasetBtn) {
    elements.downloadDatasetBtn.addEventListener('click', () => {
      ReportGenerator.downloadDatasetJSON(
        state.datasetFrames,
        { sport: state.currentSport, exercise: state.exerciseId },
        `repshield_dataset_${state.currentSport}_${state.exerciseId}.json`
      );
    });
  }

  elements.resetBtn.addEventListener('click', resetSession);

  if (elements.reportFormatSelect) {
    elements.reportFormatSelect.addEventListener('change', (e) => {
      state.reportFormat = e.target.value;
      showBiomechanicalReport();
    });
  }

  elements.closeModalBtn.addEventListener('click', () => {
    elements.reportModal.classList.remove('active');
  });
  elements.printReportBtn.addEventListener('click', () => window.print());
  const dlHtml = document.getElementById('downloadReportHtmlBtn');
  if (dlHtml) dlHtml.addEventListener('click', () => ReportGenerator.downloadHTML(elements.reportContent.innerHTML, `repshield-report-${new Date().toISOString().slice(0, 10)}.html`));

  if (elements.closeAthleteModalBtn) {
    elements.closeAthleteModalBtn.addEventListener('click', () => {
      elements.athleteModal.classList.remove('active');
    });
  }

  if (elements.athleteForm) {
    elements.athleteForm.addEventListener('submit', handleNewAthleteSubmit);
  }

  if (elements.athleteSelectDropdown) {
    elements.athleteSelectDropdown.addEventListener('change', (e) => {
      athleteManager.setActiveAthlete(e.target.value);
      updateAthleteUI();
      populateAthleteForm(athleteManager.getActiveAthlete());
      renderAthleteHistory();
    });
  }

  document.getElementById('planBtn')?.addEventListener('click', () => trainingSetup.open());
  const setSummary = new SetSummaryModal(() => repTracker.repHistory);
  document.getElementById('setSummaryBtn')?.addEventListener('click', () => setSummary.open());

  if (elements.deleteAthleteBtn) {
    elements.deleteAthleteBtn.addEventListener('click', () => {
      if (confirm('Delete this athlete profile?')) {
        supabaseClient.deleteAthlete(athleteManager.activeAthleteId);
        athleteManager.deleteAthlete(athleteManager.activeAthleteId);
        updateAthleteUI();
        openAthleteModal();
      }
    });
  }
}

/**
 * Setup Settings Modal & Handlers (Voice & Alerts)
 */
function setupSettingsControls() {
  if (elements.settingsBtn) {
    elements.settingsBtn.addEventListener('click', openSettingsModal);
  }
  if (elements.closeSettingsModalBtn) {
    elements.closeSettingsModalBtn.addEventListener('click', () => {
      elements.settingsModal.classList.remove('active');
    });
  }
  if (elements.closeSettingsModalFooterBtn) {
    elements.closeSettingsModalFooterBtn.addEventListener('click', () => {
      elements.settingsModal.classList.remove('active');
    });
  }

  if (elements.voiceRateSlider) {
    elements.voiceRateSlider.addEventListener('input', (e) => {
      if (elements.voiceRateValue) {
        elements.voiceRateValue.textContent = `${parseFloat(e.target.value).toFixed(2)}x`;
      }
    });
  }

  if (elements.testVoiceBtn) {
    elements.testVoiceBtn.addEventListener('click', () => {
      const rate = elements.voiceRateSlider ? parseFloat(elements.voiceRateSlider.value) : 1.05;
      const chimes = elements.enableChimesToggle ? elements.enableChimesToggle.checked : true;
      voiceCoach.setSettings({ enabled: true, rate, enableChimes: chimes });
      voiceCoach.playChime('start');
      voiceCoach.speak('Voice Coach online. Knee alignment is optimal. Keep chest upright and track knees over toes.', true);
    });
  }

  if (elements.alertThresholdSlider) {
    elements.alertThresholdSlider.addEventListener('input', (e) => {
      if (elements.alertThresholdValue) {
        elements.alertThresholdValue.textContent = `${e.target.value}%`;
      }
    });
  }

  if (elements.requestNotifPermBtn) {
    elements.requestNotifPermBtn.addEventListener('click', async () => {
      const granted = await alertManager.requestPermission();
      if (granted) {
        elements.requestNotifPermBtn.textContent = '✅ Push Allowed';
        elements.requestNotifPermBtn.style.borderColor = 'var(--emerald-safe)';
        alertManager.sendDesktopNotification({
          riskScore: 75,
          athleteName: athleteManager.getActiveAthlete() ? athleteManager.getActiveAthlete().name : 'Demo Athlete',
          exercise: 'Deep Squat Alignment',
          valgusLeft: 162,
          valgusRight: 165,
          feedback: 'Test Push Alert: MediaPipe Biomechanical Engine Connected!'
        });
      } else {
        alert('Browser notifications were blocked. Please enable them in your browser settings.');
      }
    });
  }

  if (elements.saveSettingsBtn) {
    elements.saveSettingsBtn.addEventListener('click', saveAllSettings);
  }

  if (elements.testSupabaseBtn) {
    elements.testSupabaseBtn.addEventListener('click', async () => {
      const urlVal = elements.supabaseUrlInput ? elements.supabaseUrlInput.value : '';
      const keyVal = elements.supabaseAnonKeyInput ? elements.supabaseAnonKeyInput.value : '';
      supabaseClient.configure(urlVal, keyVal);
      if (elements.supabaseStatusText) elements.supabaseStatusText.textContent = 'Testing...';
      const res = await supabaseClient.testConnection();
      if (elements.supabaseStatusText) {
        elements.supabaseStatusText.textContent = res.ok ? 'Connected' : res.message;
        elements.supabaseStatusText.style.color = res.ok ? 'var(--emerald-safe)' : 'var(--rose-danger)';
      }
    });
  }

  if (elements.testAlertBtn) {
    elements.testAlertBtn.addEventListener('click', () => {
      triggerVisualDangerAlarm();
      voiceCoach.playChime('danger_siren');
      if (elements.enableVoiceAlertsToggle && elements.enableVoiceAlertsToggle.checked) {
        voiceCoach.speak('Warning! Knee valgus collapse detected!', true);
      }
      
      const testIncident = {
        id: 'test_' + Date.now(),
        timestamp: new Date().toLocaleTimeString(),
        athleteName: athleteManager.getActiveAthlete() ? athleteManager.getActiveAthlete().name : 'Demo Athlete',
        sport: state.currentSport,
        exercise: elements.exerciseSelect.options[elements.exerciseSelect.selectedIndex].text,
        riskScore: 82,
        riskLevel: 'Severe Risk',
        lessScore: 9,
        valgusLeft: 160,
        valgusRight: 162,
        feedback: 'Severe Left Knee Inward Collapse. Push knees outward!'
      };

      if (elements.enableDesktopNotifs && elements.enableDesktopNotifs.checked) {
        alertManager.sendDesktopNotification(testIncident);
      }
      if (elements.enableWebhookToggle && elements.enableWebhookToggle.checked) {
        alertManager.sendWebhookAlert(testIncident);
      }
      alertManager.incidentLogs.unshift(testIncident);
      renderIncidentLogs();
    });
  }

  if (elements.sendEmailAlertBtn) {
    elements.sendEmailAlertBtn.addEventListener('click', () => {
      const athlete = athleteManager.getActiveAthlete();
      const avgRisk = state.riskCount > 0 ? Math.round(state.riskSum / state.riskCount) : 0;
      const mailtoUrl = alertManager.generateEmailLink(athlete, {
        exerciseName: elements.exerciseSelect.options[elements.exerciseSelect.selectedIndex].text,
        maxRiskScore: state.maxRiskScore,
        avgRiskScore: avgRisk,
        lessScore: state.maxLessScore,
        jumpHeightCm: state.maxJumpHeightCm,
        totalReps: repTracker.repCount,
        timestamp: new Date().toLocaleString()
      });
      window.open(mailtoUrl, '_blank');
    });
  }
}

/**
 * Initializes Settings UI Form values
 */
function initSettingsUI() {
  if (elements.voiceCoachToggle) elements.voiceCoachToggle.checked = voiceCoach.enabled;
  if (elements.voiceRateSlider) {
    elements.voiceRateSlider.value = voiceCoach.rate || 1.05;
    if (elements.voiceRateValue) elements.voiceRateValue.textContent = `${voiceCoach.rate || 1.05}x`;
  }
  if (elements.enableChimesToggle) elements.enableChimesToggle.checked = voiceCoach.enableChimes !== false;
  if (elements.enableVoiceAlertsToggle) elements.enableVoiceAlertsToggle.checked = alertManager.settings.enableVoiceAlert !== false;

  if (elements.alertThresholdSlider) {
    elements.alertThresholdSlider.value = alertManager.settings.riskThreshold || 60;
    if (elements.alertThresholdValue) elements.alertThresholdValue.textContent = `${alertManager.settings.riskThreshold || 60}%`;
  }
  if (elements.enableDesktopNotifs) elements.enableDesktopNotifs.checked = alertManager.settings.enableDesktopNotifications;
  if (elements.enableAudioSiren) elements.enableAudioSiren.checked = alertManager.settings.enableAudioSiren;
  if (elements.enableWebhookToggle) elements.enableWebhookToggle.checked = alertManager.settings.enableWebhook;
  if (elements.webhookUrlInput) elements.webhookUrlInput.value = alertManager.settings.webhookUrl || '';
  if (elements.clinicNameInput) elements.clinicNameInput.value = alertManager.settings.clinicName || 'RepShield';
  if (elements.supabaseUrlInput) elements.supabaseUrlInput.value = supabaseClient.url || '';
  if (elements.supabaseAnonKeyInput) elements.supabaseAnonKeyInput.value = supabaseClient.anonKey || '';
  if (elements.supabaseStatusText) {
    elements.supabaseStatusText.textContent = supabaseClient.isSignedIn() ? 'Synced' : supabaseClient.isConfigured() ? 'Configured' : 'Local only';
    elements.supabaseStatusText.style.color = supabaseClient.isConfigured() ? 'var(--cyan-primary)' : 'var(--text-muted)';
  }
  if (elements.coachEmailInput) elements.coachEmailInput.value = alertManager.settings.coachEmail || '';
}

/**
 * Opens Settings Modal
 */
function openSettingsModal() {
  initSettingsUI();
  renderIncidentLogs();
  elements.settingsModal.classList.add('active');
}

/**
 * Saves All Voice & Alert Settings
 */
function saveAllSettings() {
  const isVoiceActive = elements.voiceCoachToggle ? elements.voiceCoachToggle.checked : true;
  const voiceRate = elements.voiceRateSlider ? parseFloat(elements.voiceRateSlider.value) : 1.05;
  const isChimesActive = elements.enableChimesToggle ? elements.enableChimesToggle.checked : true;
  const isVoiceAlertActive = elements.enableVoiceAlertsToggle ? elements.enableVoiceAlertsToggle.checked : true;

  voiceCoach.setSettings({
    enabled: isVoiceActive,
    rate: voiceRate,
    enableChimes: isChimesActive
  });

  alertManager.saveSettings({
    riskThreshold: parseInt(elements.alertThresholdSlider.value),
    enableDesktopNotifications: elements.enableDesktopNotifs.checked,
    enableAudioSiren: elements.enableAudioSiren.checked,
    enableVoiceAlert: isVoiceAlertActive,
    enableWebhook: elements.enableWebhookToggle.checked,
    webhookUrl: elements.webhookUrlInput.value.trim(),
    clinicName: elements.clinicNameInput ? elements.clinicNameInput.value.trim() || 'RepShield' : 'RepShield',
    coachEmail: elements.coachEmailInput.value.trim()
  });

  if (elements.supabaseUrlInput || elements.supabaseAnonKeyInput) {
    supabaseClient.configure(
      elements.supabaseUrlInput ? elements.supabaseUrlInput.value : '',
      elements.supabaseAnonKeyInput ? elements.supabaseAnonKeyInput.value : ''
    );
  }

  if (isVoiceActive) {
    voiceCoach.speak('Settings updated');
  }
  elements.settingsModal.classList.remove('active');
}

/**
 * Renders Live Incident Logs
 */
function renderIncidentLogs() {
  if (!elements.incidentLogsList) return;
  elements.incidentLogsList.innerHTML = '';

  if (alertManager.incidentLogs.length === 0) {
    elements.incidentLogsList.innerHTML = '<div style="color: var(--text-dim); font-size: 0.8rem; padding: 6px;">No critical injury risk incidents recorded yet in this session.</div>';
    return;
  }

  alertManager.incidentLogs.forEach(inc => {
    const item = document.createElement('div');
    item.className = 'incident-item';
    item.innerHTML = `
      <div style="display: flex; justify-content: space-between; font-weight: 600;">
        <span>${inc.riskScore}% peak valgus</span>
        <span style="color: var(--rose-danger); font-size: 0.75rem;">${inc.timestamp}</span>
      </div>
      <div style="font-size: 0.75rem; color: var(--text-muted);">
        ${escapeHtml(inc.athleteName)} • ${escapeHtml(inc.exercise)} • LESS: ${inc.lessScore}/15
      </div>
      <div style="font-size: 0.75rem; color: #cbd5e1; margin-top: 2px;">
        ${escapeHtml(inc.feedback)}
      </div>
    `;
    elements.incidentLogsList.appendChild(item);
  });
}

/**
 * Triggers Visual Danger Flasher on Viewport
 */
function triggerVisualDangerAlarm() {
  if (elements.viewportCard) {
    elements.viewportCard.classList.add('danger-alert-active');
    setTimeout(() => {
      elements.viewportCard.classList.remove('danger-alert-active');
    }, 1200);
  }
}

/**
 * Triggers 3-Second Neutral Stance Auto-Calibration
 */
function triggerAutoCalibration() {
  state.isCalibrating = true;
  state.calibrationCount = 0;
  state.calibrationSamples = [];
  voiceCoach.speak('Stand tall in neutral posture. Calibrating in 3, 2, 1...');
  if (elements.calibrateBtn) {
    elements.calibrateBtn.textContent = '⏳ Calibrating...';
  }
}


/**
 * Handles Excel (.xlsx) download
 */
function handleExcelDownload() {
  const athlete = athleteManager.getActiveAthlete();
  const avgRisk = state.riskCount > 0 ? Math.round(state.riskSum / state.riskCount) : 0;
  const duration = Math.round((Date.now() - state.sessionStartTime) / 1000);

  const sessionSummary = {
    athleteName: athlete ? athlete.name : 'Athlete / Patient',
    sport: state.currentSport.toUpperCase(),
    mode: state.currentMode === 'shield' ? 'Strength AI' : 'Adaptive Gym',
    exerciseName: elements.exerciseSelect.options[elements.exerciseSelect.selectedIndex].text,
    durationSeconds: duration,
    totalReps: repTracker.repCount,
    avgRiskScore: avgRisk,
    maxRiskScore: state.maxRiskScore,
    lessScore: state.maxLessScore,
    jumpHeightCm: state.maxJumpHeightCm,
    impactGForce: state.maxImpactGForce,
    maxValgusCollapse: Math.max(0, 180 - parseInt(elements.valgusLeftVal.textContent || 180)),
    asymmetryIndex: elements.asymmetryVal.textContent.replace('%', ''),
    avgFlexionDepth: elements.flexionDepthVal.textContent.replace('°', ''),
    repHistory: repTracker.repHistory,
    timestamp: new Date().toLocaleString()
  };

  ReportGenerator.downloadExcel(sessionSummary, state.telemetryLogs, `Biomechanics_${athlete ? athlete.name.replace(/\s+/g, '_') : 'Session'}.xlsx`);
}

/**
 * Setup Scrubber & Slow-Mo Events
 */
function setupScrubberControls() {
  const getActiveVideos = () => {
    if (state.videoSource === 'compare') {
      return [elements.compareVideoA, elements.compareVideoB].filter(v => v && v.src);
    }
    return elements.videoUploadPlayer ? [elements.videoUploadPlayer] : [];
  };

  if (elements.playPauseBtn) {
    elements.playPauseBtn.addEventListener('click', () => {
      const vids = getActiveVideos();
      if (vids.length === 0) return;
      const shouldPlay = vids[0].paused;
      vids.forEach(v => (shouldPlay ? v.play().catch(() => {}) : v.pause()));
      elements.playPauseBtn.textContent = shouldPlay ? '⏸️ Pause' : '▶️ Play';
    });
  }

  if (elements.videoTimeline) {
    elements.videoTimeline.addEventListener('input', (e) => {
      const pct = parseFloat(e.target.value) / 100;
      getActiveVideos().forEach(v => {
        if (v.duration) v.currentTime = pct * v.duration;
      });
    });
  }

  const updateTimelineUI = (vid) => {
    if (vid.duration && elements.videoTimeline) {
      elements.videoTimeline.value = (vid.currentTime / vid.duration) * 100;
      if (elements.timeDisplay) {
        elements.timeDisplay.textContent = `${vid.currentTime.toFixed(1)}s / ${vid.duration.toFixed(1)}s`;
      }
    }
  };

  elements.videoUploadPlayer.addEventListener('timeupdate', () => {
    if (state.videoSource === 'upload') updateTimelineUI(elements.videoUploadPlayer);
  });
  if (elements.compareVideoA) {
    elements.compareVideoA.addEventListener('timeupdate', () => {
      if (state.videoSource === 'compare') updateTimelineUI(elements.compareVideoA);
    });
  }

  if (elements.stepBackBtn) {
    elements.stepBackBtn.addEventListener('click', () => {
      getActiveVideos().forEach(v => {
        v.pause();
        v.currentTime = Math.max(0, v.currentTime - 0.04);
      });
      if (elements.playPauseBtn) elements.playPauseBtn.textContent = '▶️ Play';
    });
  }

  if (elements.stepFwdBtn) {
    elements.stepFwdBtn.addEventListener('click', () => {
      getActiveVideos().forEach(v => {
        v.pause();
        if (v.duration) v.currentTime = Math.min(v.duration, v.currentTime + 0.04);
      });
      if (elements.playPauseBtn) elements.playPauseBtn.textContent = '▶️ Play';
    });
  }

  elements.speedChips.forEach(chip => {
    chip.addEventListener('click', () => {
      elements.speedChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      state.playbackRate = parseFloat(chip.dataset.speed || 1.0);
      getActiveVideos().forEach(v => { v.playbackRate = state.playbackRate; });
      voiceCoach.speak(`Playback ${state.playbackRate}x`);
    });
  });

  if (elements.freezePeakBtn) {
    elements.freezePeakBtn.addEventListener('click', () => {
      if (state.peakValgusTimestamp && elements.videoUploadPlayer) {
        elements.videoUploadPlayer.pause();
        elements.videoUploadPlayer.currentTime = state.peakValgusTimestamp;
        voiceCoach.speak('Frozen at peak knee valgus angle');
      } else {
        alert('No peak valgus event recorded yet.');
      }
    });
  }
}

let compareActiveSide = 'A';
const compareMetrics = { A: null, B: null };

function setupCompareControls() {
  let compareUrlA = null;
  let compareUrlB = null;
  let isProcessingCompare = false;

  const processCompareSide = async (side) => {
    const vid = side === 'A' ? elements.compareVideoA : elements.compareVideoB;
    if (!vid || !poseDetector || isProcessingCompare || vid.readyState < 2) return;
    isProcessingCompare = true;
    compareActiveSide = side;
    try {
      await poseDetector.send({ image: vid });
    } catch (e) {
    } finally {
      isProcessingCompare = false;
    }
  };

  const runCompareLoop = async () => {
    if (state.videoSource !== 'compare') return;
    const vA = elements.compareVideoA;
    const vB = elements.compareVideoB;
    const nextSide = compareActiveSide === 'A' ? 'B' : 'A';
    const nextVid = nextSide === 'A' ? vA : vB;
    const altSide = nextSide === 'A' ? 'B' : 'A';
    const altVid = altSide === 'A' ? vA : vB;

    if (nextVid && nextVid.src && !nextVid.paused && nextVid.readyState >= 2) {
      await processCompareSide(nextSide);
    } else if (altVid && altVid.src && !altVid.paused && altVid.readyState >= 2) {
      await processCompareSide(altSide);
    }
    if (state.videoSource === 'compare') {
      requestAnimationFrame(runCompareLoop);
    }
  };

  const bindCompareLoader = (btn, input, videoElem, isA) => {
    if (!btn || !input || !videoElem) return;
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try { await ensurePoseDetector(); } catch (err) {}
      if (isA && compareUrlA) URL.revokeObjectURL(compareUrlA);
      if (!isA && compareUrlB) URL.revokeObjectURL(compareUrlB);
      const url = URL.createObjectURL(file);
      if (isA) compareUrlA = url;
      else compareUrlB = url;
      videoElem.src = url;
      videoElem.playbackRate = state.playbackRate;
      videoElem.play().catch(() => {});
      if (elements.playPauseBtn) elements.playPauseBtn.textContent = '⏸️ Pause';
      requestAnimationFrame(runCompareLoop);
    });
    videoElem.addEventListener('seeked', () => {
      if (state.videoSource === 'compare' && videoElem.paused) {
        processCompareSide(isA ? 'A' : 'B');
      }
    });
    videoElem.addEventListener('play', () => {
      if (state.videoSource === 'compare') requestAnimationFrame(runCompareLoop);
    });
  };

  bindCompareLoader(elements.loadCompareABtn, elements.compareInputA, elements.compareVideoA, true);
  bindCompareLoader(elements.loadCompareBBtn, elements.compareInputB, elements.compareVideoB, false);
}

let mediaRecorderInstance = null;
let recordedChunks = [];
let isRecordingVideo = false;
let recordCompositeCanvas = null;
let recordCompositeCtx = null;
let recordAnimationId = null;

function stopVideoRecording() {
  isRecordingVideo = false;
  if (recordAnimationId) {
    cancelAnimationFrame(recordAnimationId);
    recordAnimationId = null;
  }
  if (mediaRecorderInstance && mediaRecorderInstance.state !== 'inactive') {
    try { mediaRecorderInstance.stop(); } catch (e) {}
  }
  if (elements.recordClipBtn) {
    elements.recordClipBtn.classList.remove('recording');
    elements.recordClipBtn.textContent = 'REC Video';
  }
}

function switchStudioTab(tab) {
  const tabs = [
    elements.navLiveStudio,
    elements.navVideoCompare,
    elements.navProtocolsAthletes,
    elements.navClinicalReports
  ];
  tabs.forEach(btn => {
    if (btn) btn.classList.toggle('active', btn.dataset.tab === tab);
  });

  const showMain = tab === 'live' || tab === 'compare';
  if (elements.appMain) elements.appMain.style.display = showMain ? 'grid' : 'none';
  if (elements.controlRibbon) elements.controlRibbon.style.display = showMain ? 'flex' : 'none';
  if (elements.viewProtocolsAthletes) elements.viewProtocolsAthletes.style.display = tab === 'protocols' ? 'flex' : 'none';
  if (elements.viewClinicalReports) elements.viewClinicalReports.style.display = tab === 'reports' ? 'flex' : 'none';

  if (tab === 'compare') {
    if (state.videoSource !== 'compare') switchVideoSource('compare');
  } else if (tab === 'live') {
    if (state.videoSource === 'compare') switchVideoSource('demo');
  } else if (tab === 'protocols') {
    renderProtocolsAndAthletesTab();
  } else if (tab === 'reports') {
    renderClinicalReportsTab();
  }
}

function renderProtocolsAndAthletesTab() {
  if (!elements.athletesOverviewBody) return;
  const athletes = athleteManager.athletes || [];
  elements.athletesOverviewBody.innerHTML = '';

  athletes.forEach((ath) => {
    const latest = ath.sessions && ath.sessions[0];
    const rts = latest
      ? Math.max(0, Math.min(100, Math.round(100 - (latest.maxRiskScore || 0) * 0.65 - (latest.asymmetryIndex || 0) * 0.25 - (latest.lessScore || 0) * 1.5)))
      : 100;
    const rtsColor = rts >= 85 ? 'var(--emerald-safe)' : rts >= 65 ? 'var(--amber-warn)' : 'var(--rose-danger)';

    const tr = document.createElement('tr');
    const nameTd = document.createElement('td');
    nameTd.textContent = ath.name;
    const sportTd = document.createElement('td');
    sportTd.textContent = latest ? `${latest.sport} • ${latest.exercise}` : `${(ath.sport || 'general').toUpperCase()} • Baseline`;
    const valgusTd = document.createElement('td');
    valgusTd.textContent = latest ? `${latest.maxValgusCollapse || 0}°` : '—';
    const lessTd = document.createElement('td');
    lessTd.textContent = latest ? `${latest.lessScore || 0} / 15` : '—';
    const jumpTd = document.createElement('td');
    jumpTd.textContent = latest && latest.jumpHeightCm ? `${latest.jumpHeightCm} cm` : '—';
    const rtsTd = document.createElement('td');
    rtsTd.style.color = rtsColor;
    rtsTd.style.fontWeight = '700';
    rtsTd.textContent = latest ? `${rts}%` : 'Ready';

    const actionTd = document.createElement('td');
    const btn = document.createElement('button');
    btn.className = 'btn-secondary';
    btn.style.padding = '4px 10px';
    btn.style.fontSize = '0.72rem';
    btn.textContent = 'Select & Screen';
    btn.addEventListener('click', () => {
      athleteManager.setActiveAthlete(ath.id);
      updateAthleteUI();
      switchStudioTab('live');
    });
    actionTd.appendChild(btn);

    tr.append(nameTd, sportTd, valgusTd, lessTd, jumpTd, rtsTd, actionTd);
    elements.athletesOverviewBody.appendChild(tr);
  });
}

function renderClinicalReportsTab() {
  if (!elements.tabReportContent) return;
  const reportData = buildSessionReportData();
  elements.tabReportContent.innerHTML = ReportGenerator.generateHTMLReport(reportData, state.reportFormat);

  if (elements.tabSupabaseStatus) {
    elements.tabSupabaseStatus.textContent = supabaseClient.isSignedIn() ? 'Synced' : supabaseClient.isConfigured() ? 'Sign in to sync' : 'Local only';
    elements.tabSupabaseStatus.style.color = supabaseClient.isConfigured() ? 'var(--emerald-safe)' : 'var(--text-muted)';
  }
  if (elements.tabWebhookStatus) {
    const whOn = alertManager.settings?.enableWebhook && alertManager.settings?.webhookUrl;
    elements.tabWebhookStatus.textContent = whOn ? 'Active' : 'Disabled';
    elements.tabWebhookStatus.style.color = whOn ? 'var(--emerald-safe)' : 'var(--text-muted)';
  }
}

function setupStudioNavigation() {
  [
    elements.navLiveStudio,
    elements.navVideoCompare,
    elements.navProtocolsAthletes,
    elements.navClinicalReports
  ].forEach(btn => {
    if (btn) {
      btn.addEventListener('click', () => switchStudioTab(btn.dataset.tab));
    }
  });

  document.querySelectorAll('.sidebar-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sidebar-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.sideTab;
      const panes = {
        telemetry: document.getElementById('sideTabTelemetry'),
        less: document.getElementById('sideTabLess'),
        alerts: document.getElementById('sideTabAlerts')
      };
      Object.entries(panes).forEach(([k, el]) => {
        if (el) el.style.display = k === target ? 'flex' : 'none';
      });
    });
  });

  document.querySelectorAll('.proto-launch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode || 'shield';
      const sport = btn.dataset.sport || 'cricket';
      const exercise = btn.dataset.exercise || 'squat';
      setMode(mode);
      state.currentSport = sport;
      if (elements.sportSelect) elements.sportSelect.value = sport;
      state.exerciseId = exercise;
      if (elements.exerciseSelect) elements.exerciseSelect.value = exercise;
      repTracker.setExercise(exercise);
      syntheticGenerator.frameIndex = 0;
      switchStudioTab('live');
      voiceCoach.speak(`Launched ${exercise.replace(/_/g, ' ')}`);
    });
  });

  if (elements.newAthleteQuickBtn) {
    elements.newAthleteQuickBtn.addEventListener('click', () => {
      prepareNewAthleteForm();
      openAthleteModal();
    });
  }
  if (elements.jumpToCompareBtn) {
    elements.jumpToCompareBtn.addEventListener('click', () => switchStudioTab('compare'));
  }
  if (elements.tabReportFormatSelect) {
    elements.tabReportFormatSelect.addEventListener('change', (e) => {
      state.reportFormat = e.target.value;
      renderClinicalReportsTab();
    });
  }
  if (elements.tabPrintReportBtn) {
    elements.tabPrintReportBtn.addEventListener('click', () => window.print());
  }
  if (elements.tabExportExcelBtn) {
    elements.tabExportExcelBtn.addEventListener('click', handleExcelDownload);
  }
  if (elements.tabExportCsvBtn && elements.downloadCsvBtn) {
    elements.tabExportCsvBtn.addEventListener('click', () => elements.downloadCsvBtn.click());
  }
  if (elements.tabExportJsonBtn && elements.downloadJsonBtn) {
    elements.tabExportJsonBtn.addEventListener('click', () => elements.downloadJsonBtn.click());
  }
  if (elements.tabExportDatasetBtn && elements.downloadDatasetBtn) {
    elements.tabExportDatasetBtn.addEventListener('click', () => elements.downloadDatasetBtn.click());
  }
  if (elements.tabOpenSettingsBtn) {
    elements.tabOpenSettingsBtn.addEventListener('click', openSettingsModal);
  }

  // Gym ML Classifier & Corrective Exercise Finder
  if (elements.gymModelMetaText) loadGymModel().then(({ GYM_DATASET_STATS }) => {
    const v = GYM_DATASET_STATS.validation;
    elements.gymModelMetaText.textContent =
      `Trained on ${GYM_DATASET_STATS.totalExercises.toLocaleString()} exercises (${GYM_DATASET_STATS.datasetName}) • ` +
      `Protocol Acc ${v.protocolAccuracy}% • Muscle Acc ${v.bodyPartAccuracy}% • Level Acc ${v.levelAccuracy}%`;
  });

  function bindGymLaunchBtn(btn) {
    btn.addEventListener('click', () => {
      const protocol = btn.dataset.protocol || 'squat';
      state.exerciseId = protocol;
      if (elements.exerciseSelect) elements.exerciseSelect.value = protocol;
      if (elements.simClipSelect) elements.simClipSelect.value = protocol;
      repTracker.setExercise(protocol);
      syntheticGenerator.frameIndex = 0;
      switchStudioTab('live');
      voiceCoach.speak(`Launched ${protocol.replace(/_/g, ' ')} tracking`);
    });
  }

  const runGymClassifierUI = async (queryText = '') => {
    if (!elements.gymFinderResults || !elements.gymPredictionBanner) return;
    const { classifyGymExercise } = await loadGymModel();
    const res = classifyGymExercise(queryText);
    const protoLabel = res.protocol.replace(/_/g, ' ').toUpperCase();
    elements.gymPredictionBanner.innerHTML = `
      <div>
        <strong>ML Classification:</strong>
        <span style="color:var(--cyan-primary); font-family:var(--font-mono); margin-left:6px;">${res.bodyPart}</span>
        <span style="color:var(--text-dim); margin:0 6px;">•</span>
        <span>Protocol: <strong style="color:var(--emerald-safe);">${protoLabel}</strong> (${Math.round(res.protocolConfidence * 100)}%)</span>
        <span style="color:var(--text-dim); margin:0 6px;">•</span>
        <span>Level: <strong>${res.level}</strong></span>
      </div>
      <button type="button" class="btn-secondary gym-launch-pred-btn" data-protocol="${res.protocol}" style="font-size:0.75rem; padding:5px 10px;">
        Launch ${protoLabel}
      </button>
    `;

    elements.gymFinderResults.innerHTML = res.matches.map((m) => `
      <div class="gym-match-card">
        <div class="gym-match-top">
          <span class="proto-tag">${m.bp}</span>
          <span class="proto-spec">★ ${m.rt ? m.rt.toFixed(1) : '8.5'} • ${m.lvl}</span>
        </div>
        <div class="gym-match-title">${m.t}</div>
        <div class="gym-match-desc">${m.d || 'Targeted movement from trained megaGymDataset catalog.'}</div>
        <div class="gym-match-meta">
          <span>${m.eq}</span>
          <button type="button" class="btn-secondary gym-launch-pred-btn" data-protocol="${m.pr}" style="font-size:0.7rem; padding:4px 9px;">Track Form</button>
        </div>
      </div>
    `).join('');

    elements.gymPredictionBanner.querySelectorAll('.gym-launch-pred-btn').forEach(bindGymLaunchBtn);
    elements.gymFinderResults.querySelectorAll('.gym-launch-pred-btn').forEach(bindGymLaunchBtn);
  };

  if (elements.gymClassifyBtn) {
    elements.gymClassifyBtn.addEventListener('click', () => {
      runGymClassifierUI(elements.gymClassifierInput?.value || '');
    });
  }
  if (elements.gymClassifierInput) {
    elements.gymClassifierInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        runGymClassifierUI(elements.gymClassifierInput.value);
      }
    });
  }
  runGymClassifierUI('Barbell Squat');
}

function setupVideoRecorder() {
  if (!elements.recordClipBtn) return;

  elements.recordClipBtn.addEventListener('click', () => {
    if (isRecordingVideo) {
      stopVideoRecording();
      return;
    }

    if (typeof MediaRecorder === 'undefined') {
      alert('Video recording is not supported in this browser.');
      return;
    }

    const w = Math.max(640, elements.overlay?.width || 1280);
    const h = Math.max(360, elements.overlay?.height || 720);

    if (!recordCompositeCanvas) {
      recordCompositeCanvas = document.createElement('canvas');
      recordCompositeCtx = recordCompositeCanvas.getContext('2d');
    }
    recordCompositeCanvas.width = w;
    recordCompositeCanvas.height = h;

    const drawCompositeFrame = () => {
      if (!isRecordingVideo) return;
      const rc = recordCompositeCtx;
      rc.clearRect(0, 0, w, h);

      if (state.videoSource === 'demo' || state.digitalTwinMode) {
        if (elements.backgroundCanvas) rc.drawImage(elements.backgroundCanvas, 0, 0, w, h);
      } else {
        const vid = state.videoSource === 'camera' ? elements.webcam : elements.videoUploadPlayer;
        if (vid && vid.readyState >= 2) {
          rc.save();
          if (state.videoSource === 'camera' && state.isMirrored) {
            rc.translate(w, 0);
            rc.scale(-1, 1);
          }
          rc.drawImage(vid, 0, 0, w, h);
          rc.restore();
        } else {
          rc.fillStyle = '#090b0f';
          rc.fillRect(0, 0, w, h);
        }
      }

      if (elements.overlay) rc.drawImage(elements.overlay, 0, 0, w, h);
      if (elements.annotationCanvas) rc.drawImage(elements.annotationCanvas, 0, 0, w, h);

      recordAnimationId = requestAnimationFrame(drawCompositeFrame);
    };

    const stream = recordCompositeCanvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';

    recordedChunks = [];
    mediaRecorderInstance = new MediaRecorder(stream, { mimeType });
    mediaRecorderInstance.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorderInstance.onstop = () => {
      if (recordedChunks.length === 0) return;
      const blob = new Blob(recordedChunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ACL_Shield_${state.currentSport}_${state.exerciseId}_${Date.now()}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      voiceCoach.speak('Recorded video saved');
    };

    isRecordingVideo = true;
    mediaRecorderInstance.start(200);
    elements.recordClipBtn.classList.add('recording');
    elements.recordClipBtn.textContent = 'STOP & SAVE';
    drawCompositeFrame();
    voiceCoach.speak('Recording started');
  });
}

function setupAnnotationTools() {
  const canvas = elements.annotationCanvas;
  if (!canvas) return;
  const aCtx = canvas.getContext('2d');

  let activeTool = 'none';
  let annotations = [];
  let isDrawing = false;
  let draftShape = null;

  const syncSize = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && (canvas.width !== rect.width || canvas.height !== rect.height)) {
      canvas.width = rect.width;
      canvas.height = rect.height;
      redraw();
    }
  };

  const redraw = () => {
    aCtx.clearRect(0, 0, canvas.width, canvas.height);
    const drawItem = (item) => {
      aCtx.save();
      aCtx.strokeStyle = item.color || '#a3e635';
      aCtx.fillStyle = item.color || '#a3e635';
      aCtx.lineWidth = 2.5;
      aCtx.lineCap = 'round';

      if (item.type === 'pen' && item.points.length > 1) {
        aCtx.beginPath();
        aCtx.moveTo(item.points[0].x, item.points[0].y);
        for (let i = 1; i < item.points.length; i++) aCtx.lineTo(item.points[i].x, item.points[i].y);
        aCtx.stroke();
      } else if (item.type === 'line' && item.points.length === 2) {
        aCtx.beginPath();
        aCtx.moveTo(item.points[0].x, item.points[0].y);
        aCtx.lineTo(item.points[1].x, item.points[1].y);
        aCtx.stroke();
      } else if (item.type === 'angle' && item.points.length >= 2) {
        aCtx.beginPath();
        aCtx.moveTo(item.points[0].x, item.points[0].y);
        aCtx.lineTo(item.points[1].x, item.points[1].y);
        if (item.points.length === 3) aCtx.lineTo(item.points[2].x, item.points[2].y);
        aCtx.stroke();

        item.points.forEach(pt => {
          aCtx.beginPath();
          aCtx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
          aCtx.fill();
        });

        if (item.points.length === 3) {
          const deg = calculateAngle(item.points[0], item.points[1], item.points[2]);
          aCtx.font = 'bold 12px "JetBrains Mono", monospace';
          aCtx.fillStyle = '#090b0f';
          aCtx.fillRect(item.points[1].x + 8, item.points[1].y - 18, 54, 20);
          aCtx.fillStyle = '#a3e635';
          aCtx.fillText(`${deg}°`, item.points[1].x + 13, item.points[1].y - 4);
        }
      }
      aCtx.restore();
    };

    annotations.forEach(drawItem);
    if (draftShape) drawItem(draftShape);
  };

  const getPos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  elements.annotateBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      elements.annotateBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeTool = btn.dataset.tool || 'none';
      draftShape = null;
      canvas.classList.toggle('drawing-active', activeTool !== 'none');
      syncSize();
    });
  });

  if (elements.undoAnnotateBtn) {
    elements.undoAnnotateBtn.addEventListener('click', () => {
      annotations.pop();
      redraw();
    });
  }
  if (elements.clearAnnotateBtn) {
    elements.clearAnnotateBtn.addEventListener('click', () => {
      annotations = [];
      draftShape = null;
      redraw();
    });
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (activeTool === 'none') return;
    syncSize();
    const pos = getPos(e);

    if (activeTool === 'angle') {
      if (!draftShape || draftShape.type !== 'angle') {
        draftShape = { type: 'angle', points: [pos], color: '#a3e635' };
      } else {
        draftShape.points.push(pos);
        if (draftShape.points.length === 3) {
          annotations.push(draftShape);
          draftShape = null;
        }
      }
      redraw();
      return;
    }

    isDrawing = true;
    draftShape = activeTool === 'pen'
      ? { type: 'pen', points: [pos], color: '#00e5ff' }
      : { type: 'line', points: [pos, pos], color: '#f59e0b' };
    redraw();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isDrawing || !draftShape) return;
    const pos = getPos(e);
    if (draftShape.type === 'pen') {
      draftShape.points.push(pos);
    } else if (draftShape.type === 'line') {
      draftShape.points[1] = pos;
    }
    redraw();
  });

  window.addEventListener('pointerup', () => {
    if (!isDrawing || !draftShape) return;
    isDrawing = false;
    annotations.push(draftShape);
    draftShape = null;
    redraw();
  });
}

/**
 * Mode Switching
 */
function setMode(mode) {
  state.currentMode = mode;
  if (mode === 'shield') {
    elements.modeShieldBtn.classList.add('active');
    elements.modeShieldBtn.classList.remove('fit-active');
    elements.modeFitBtn.classList.remove('active', 'fit-active');
    elements.abilityGroup.style.display = 'none';
    elements.gaugeLabel.textContent = 'ACL INJURY RISK GAUGE';
  } else {
    elements.modeFitBtn.classList.add('fit-active');
    elements.modeShieldBtn.classList.remove('active', 'fit-active');
    elements.abilityGroup.style.display = 'flex';
    elements.gaugeLabel.textContent = 'MOVEMENT ACCURACY METER';
  }

  updateExerciseDropdown();
  resetSession();
}

/**
 * Updates Exercise options
 */
function updateExerciseDropdown() {
  elements.exerciseSelect.innerHTML = '';

  let exercises = [];
  if (state.currentMode === 'shield') {
    exercises = [
      { id: 'squat', name: 'Barbell / Bodyweight Squat' },
      { id: 'deadlift', name: 'Deadlift & Hip Hinge (RDL)' },
      { id: 'lunge', name: 'Split Squat / Forward Lunge' },
      { id: 'drop_jump', name: 'Box Jump & Plyo (GCT / RSI)' },
      { id: 'single_leg_squat', name: 'Single-Leg Squat Stability' },
      { id: 'bicep_curl', name: 'Bicep Curl (Elbow ROM & Swing)' }
    ];
  } else {
    if (state.abilityProfile === 'seated') {
      exercises = [
        { id: 'seated_press', name: 'Seated Overhead Press' },
        { id: 'seated_boxing', name: 'Seated Shadow Boxing' },
        { id: 'seated_lateral_raise', name: 'Seated Lateral Arm Raises' }
      ];
    } else if (state.abilityProfile === 'rehab') {
      exercises = [
        { id: 'seated_press', name: 'Upper Limb Range of Motion' },
        { id: 'seated_lateral_raise', name: 'Shoulder Abduction Arc' }
      ];
    } else {
      exercises = [
        { id: 'squat', name: 'Adaptive Chair Sit-to-Stand' },
        { id: 'seated_press', name: 'Overhead Press' },
        { id: 'seated_boxing', name: 'Cardio Shadow Boxing' },
        { id: 'seated_lateral_raise', name: 'Lateral Arm Raises' }
      ];
    }
  }

  exercises.forEach(ex => {
    const opt = document.createElement('option');
    opt.value = ex.id;
    opt.textContent = ex.name;
    elements.exerciseSelect.appendChild(opt);
  });

  state.exerciseId = exercises[0].id;
  repTracker.setExercise(state.exerciseId);
}

/**
 * Switches video source
 */
async function switchVideoSource(source) {
  stopAllStreams();
  state.videoSource = source;

  if (bgCtx) {
    bgCtx.clearRect(0, 0, elements.backgroundCanvas.width, elements.backgroundCanvas.height);
    if (source === 'demo') {
      drawCyberBackdrop(bgCtx, elements.backgroundCanvas.width, elements.backgroundCanvas.height);
    }
  }

  elements.sourceCameraBtn.classList.toggle('active', source === 'camera');
  elements.sourceUploadBtn.classList.toggle('active', source === 'upload');
  if (elements.sourceCompareBtn) {
    elements.sourceCompareBtn.classList.toggle('active', source === 'compare');
  }
  elements.sourceDemoBtn.classList.toggle('active', source === 'demo');
  elements.demoBadge.style.display = source === 'demo' ? 'flex' : 'none';
  if (elements.toggleFlawBtn) {
    elements.toggleFlawBtn.style.display = source === 'demo' ? 'inline-block' : 'none';
  }
  if (elements.mirrorToggleBtn) {
    elements.mirrorToggleBtn.style.display = source === 'camera' ? 'inline-block' : 'none';
  }
  if (elements.calibrateBtn) {
    elements.calibrateBtn.style.display = source === 'camera' ? 'inline-block' : 'none';
  }
  if (elements.videoScrubberBar) {
    elements.videoScrubberBar.style.display = (source === 'upload' || source === 'compare') ? 'flex' : 'none';
  }
  if (elements.proCameraBar) {
    elements.proCameraBar.style.display = source === 'camera' ? 'flex' : 'none';
  }
  if (elements.simulationControlBar) {
    elements.simulationControlBar.style.display = source === 'demo' ? 'flex' : 'none';
  }
  if (elements.compareStage) {
    elements.compareStage.style.display = source === 'compare' ? 'grid' : 'none';
  }
  if (elements.overlay) {
    elements.overlay.style.display = source === 'compare' ? 'none' : 'block';
  }
  if (elements.backgroundCanvas) {
    elements.backgroundCanvas.style.display = source === 'compare' ? 'none' : 'block';
  }

  elements.webcam.style.display = source === 'camera' ? 'block' : 'none';
  elements.videoUploadPlayer.style.display = source === 'upload' ? 'block' : 'none';

  landmarkSmoother.reset();

  if (source === 'camera' || source === 'upload') {
    if (!state.digitalTwinMode) state.stage3DMode = false;
  } else if (source === 'demo') {
    state.stage3DMode = true;
  }
  window.__sync3DStageVisibility?.();

  if (source === 'camera') {
    startWebcam();
  } else if (source === 'upload') {
    if (elements.videoUploadPlayer.src) {
      elements.videoUploadPlayer.play().catch(() => {});
    }
  } else if (source === 'demo') {
    startDemoSimulation();
  }
}

let roiCropCanvas = null;
let roiCropCtx = null;

function updateWebcamTransform() {
  if (!elements.webcam) return;
  const scaleX = state.isMirrored ? -1 : 1;
  const zoomScale = !state.hardwareZoomActive && state.cameraZoom > 1.01 ? state.cameraZoom : 1;
  elements.webcam.style.transform = `scale(${scaleX * zoomScale}, ${zoomScale})`;
}

function getCameraConstraints() {
  const presets = {
    '720p60': { width: { ideal: 1280, min: 640 }, height: { ideal: 720, min: 480 }, frameRate: { ideal: 60, min: 24 } },
    '1080p60': { width: { ideal: 1920, min: 1280 }, height: { ideal: 1080, min: 720 }, frameRate: { ideal: 60, min: 24 } },
    '4k30': { width: { ideal: 3840, min: 1920 }, height: { ideal: 2160, min: 1080 }, frameRate: { ideal: 30, min: 24 } }
  };
  const preset = presets[state.cameraQuality] || presets['1080p60'];
  const videoConstraints = { ...preset };

  if (state.cameraDeviceId) {
    videoConstraints.deviceId = { exact: state.cameraDeviceId };
  } else {
    videoConstraints.facingMode = state.cameraFacingMode;
  }

  return { video: videoConstraints, audio: false };
}

async function populateCameraDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices || !elements.cameraDeviceSelect) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoInputs = devices.filter(d => d.kind === 'videoinput');
    const currentId = state.cameraDeviceId;

    elements.cameraDeviceSelect.innerHTML = '';
    if (videoInputs.length === 0) {
      elements.cameraDeviceSelect.innerHTML = '<option value="">Default Camera</option>';
      return;
    }

    videoInputs.forEach((dev, idx) => {
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      opt.textContent = dev.label || `Camera ${idx + 1}`;
      if (dev.deviceId === currentId) opt.selected = true;
      elements.cameraDeviceSelect.appendChild(opt);
    });
  } catch (e) {
    console.warn('Could not enumerate camera devices:', e);
  }
}

async function applyCameraHardwareControls() {
  const stream = elements.webcam && elements.webcam.srcObject;
  const track = stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
  if (!track) return;

  state.hardwareZoomActive = false;
  const capabilities = track.getCapabilities ? track.getCapabilities() : {};
  const advanced = [];

  // Apply optical/hardware zoom if supported; otherwise digital ROI crop handles it
  if (capabilities.zoom && typeof capabilities.zoom.min === 'number' && typeof capabilities.zoom.max === 'number') {
    const clampedZoom = Math.min(capabilities.zoom.max, Math.max(capabilities.zoom.min, state.cameraZoom));
    advanced.push({ zoom: clampedZoom });
    state.hardwareZoomActive = true;
  }

  // Apply lighting/exposure presets where browser/hardware exposes them
  if (capabilities.exposureMode && Array.isArray(capabilities.exposureMode)) {
    if (capabilities.exposureMode.includes('continuous')) {
      advanced.push({ exposureMode: 'continuous' });
    }
  }
  if (capabilities.exposureCompensation && typeof capabilities.exposureCompensation.min === 'number') {
    const compMap = { auto: 0, indoor: 0.7, outdoor: -0.7 };
    const targetComp = compMap[state.lightingMode] ?? 0;
    const clampedComp = Math.min(capabilities.exposureCompensation.max, Math.max(capabilities.exposureCompensation.min, targetComp));
    advanced.push({ exposureCompensation: clampedComp });
  }

  if (advanced.length > 0 && track.applyConstraints) {
    try {
      await track.applyConstraints({ advanced });
    } catch (e) {
      state.hardwareZoomActive = false;
      console.warn('Camera hardware constraint notice:', e.message);
    }
  }

  updateWebcamTransform();
  updateCameraStatusBadge(track);
}

function updateCameraStatusBadge(track) {
  if (!elements.cameraStatusBadge) return;
  const settings = track && track.getSettings ? track.getSettings() : {};
  const w = settings.width || elements.webcam?.videoWidth || '?';
  const h = settings.height || elements.webcam?.videoHeight || '?';
  const fps = settings.frameRate ? `${Math.round(settings.frameRate)}fps` : '';
  const zoomType = state.cameraZoom > 1.01 ? (state.hardwareZoomActive ? 'HW Zoom' : 'ROI Crop') : '';
  elements.cameraStatusBadge.textContent = [ `${w}×${h}`, fps, zoomType ].filter(Boolean).join(' • ');
}

function getPoseInputFrame(videoElem) {
  if (state.hardwareZoomActive || state.cameraZoom <= 1.01 || !videoElem.videoWidth || !videoElem.videoHeight) {
    return videoElem;
  }
  const vw = videoElem.videoWidth;
  const vh = videoElem.videoHeight;
  const cropW = Math.round(vw / state.cameraZoom);
  const cropH = Math.round(vh / state.cameraZoom);
  const sx = Math.round((vw - cropW) / 2);
  const sy = Math.round((vh - cropH) / 2);

  if (!roiCropCanvas) {
    roiCropCanvas = document.createElement('canvas');
    roiCropCtx = roiCropCanvas.getContext('2d');
  }
  if (roiCropCanvas.width !== cropW || roiCropCanvas.height !== cropH) {
    roiCropCanvas.width = cropW;
    roiCropCanvas.height = cropH;
  }
  roiCropCtx.drawImage(videoElem, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
  return roiCropCanvas;
}

function setupProCameraControls() {
  if (elements.cameraDeviceSelect) {
    elements.cameraDeviceSelect.addEventListener('change', (e) => {
      state.cameraDeviceId = e.target.value;
      if (state.videoSource === 'camera') {
        stopAllStreams();
        startWebcam();
      }
    });
  }

  if (elements.flipCameraBtn) {
    elements.flipCameraBtn.addEventListener('click', () => {
      state.cameraDeviceId = '';
      state.cameraFacingMode = state.cameraFacingMode === 'user' ? 'environment' : 'user';
      // Auto-disable mirror on rear camera
      state.isMirrored = state.cameraFacingMode === 'user';
      if (elements.mirrorToggleBtn) {
        elements.mirrorToggleBtn.classList.toggle('active', state.isMirrored);
        elements.mirrorToggleBtn.textContent = state.isMirrored ? '🪞 Mirrored: ON' : '🪞 Mirrored: OFF';
      }
      if (state.videoSource === 'camera') {
        stopAllStreams();
        startWebcam();
      }
    });
  }

  if (elements.cameraQualitySelect) {
    elements.cameraQualitySelect.addEventListener('change', (e) => {
      state.cameraQuality = e.target.value;
      if (state.videoSource === 'camera') {
        stopAllStreams();
        startWebcam();
      }
    });
  }

  if (elements.lightingModeSelect) {
    elements.lightingModeSelect.addEventListener('change', (e) => {
      state.lightingMode = e.target.value;
      applyCameraHardwareControls();
    });
  }

  if (elements.cameraZoomSlider) {
    elements.cameraZoomSlider.addEventListener('input', (e) => {
      state.cameraZoom = parseFloat(e.target.value) || 1.0;
      if (elements.cameraZoomValue) {
        elements.cameraZoomValue.textContent = `${state.cameraZoom.toFixed(1)}x`;
      }
      applyCameraHardwareControls();
    });
  }

  if (elements.longRangeToggleBtn) {
    elements.longRangeToggleBtn.addEventListener('click', () => {
      state.longRangeMode = !state.longRangeMode;
      elements.longRangeToggleBtn.classList.toggle('active', state.longRangeMode);
      elements.longRangeToggleBtn.textContent = state.longRangeMode
        ? '📡 Long-Range Mode: ON'
        : '📡 Long-Range Mode: OFF';

      if (poseDetector) {
        poseDetector.setOptions({
          modelComplexity: state.longRangeMode ? 2 : 1,
          minDetectionConfidence: state.longRangeMode ? 0.4 : 0.5,
          minTrackingConfidence: state.longRangeMode ? 0.4 : 0.5
        });
      }
      voiceCoach.speak(state.longRangeMode ? 'Long range tracking enabled' : 'Standard range tracking');
    });
  }
}

/**
 * Starts Camera Stream & Continuous MediaPipe Pose Processing Loop
 */
async function startWebcam() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera access requires HTTPS or http://localhost. If running locally, please serve via http://localhost:5173 / localhost:3000 instead of opening index.html directly as a file:// URL.');
    }

    if (elements.framingPill) {
      elements.framingPill.textContent = '📷 Connecting Camera...';
      elements.framingPill.style.borderColor = 'var(--cyan-primary)';
      elements.framingPill.style.color = 'var(--cyan-primary)';
    }

    // Ensure Pose detector is initialized
    await ensurePoseDetector();

    const constraints = getCameraConstraints();
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    elements.webcam.srcObject = stream;

    await populateCameraDevices();

    await new Promise((resolve) => {
      elements.webcam.onloadedmetadata = () => {
        elements.webcam.play().then(resolve).catch(resolve);
      };
      if (elements.webcam.readyState >= 1) {
        elements.webcam.play().then(resolve).catch(resolve);
      }
    });

    await applyCameraHardwareControls();

    state.isStreaming = true;
    cameraStreamActive = true;
    console.log('✅ Webcam active and streaming:', elements.webcam.videoWidth, 'x', elements.webcam.videoHeight);

    // Continuous processing frame loop
    const processCameraFrame = async () => {
      if (!cameraStreamActive || state.videoSource !== 'camera') return;

      if (elements.webcam && elements.webcam.readyState >= 2 && !elements.webcam.paused && !elements.webcam.ended) {
        if (poseDetector && !isProcessingCameraFrame) {
          isProcessingCameraFrame = true;
          try {
            const poseInput = getPoseInputFrame(elements.webcam);
            await poseDetector.send({ image: poseInput });
          } catch (err) {
            console.warn('Camera Pose Detection Exception:', err);
          } finally {
            isProcessingCameraFrame = false;
          }
        }
      }

      if (cameraStreamActive && state.videoSource === 'camera') {
        requestAnimationFrame(processCameraFrame);
      }
    };

    requestAnimationFrame(processCameraFrame);
  } catch (err) {
    console.warn('Camera access error:', err);
    alert(`Camera Notice: ${err.message || 'Camera permission denied or camera device unavailable.'}\n\nFalling back to Interactive Simulator Demo.`);
    switchVideoSource('demo');
  }
}

/**
 * Handles uploaded video file
 */
async function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  stopAllStreams();
  switchVideoSource('upload');

  try {
    await ensurePoseDetector();
  } catch (err) {
    alert(`Pose Engine Notice: ${err.message || 'Could not initialize pose detector.'}`);
  }

  if (currentUploadObjectUrl) {
    try { URL.revokeObjectURL(currentUploadObjectUrl); } catch (err) {}
    currentUploadObjectUrl = null;
  }

  const url = URL.createObjectURL(file);
  currentUploadObjectUrl = url;
  elements.videoUploadPlayer.src = url;
  elements.videoUploadPlayer.onerror = () => {
    alert('Load Video Error: This video file could not be decoded. Please use MP4 (H.264) or WebM.');
    switchVideoSource('demo');
  };
  elements.videoUploadPlayer.play().catch(() => {});

  let isProcessingUploadFrame = false;
  const sendSingleUploadFrame = async () => {
    if (state.videoSource !== 'upload' || !poseDetector || isProcessingUploadFrame || elements.videoUploadPlayer.readyState < 2) return;
    isProcessingUploadFrame = true;
    try {
      await poseDetector.send({ image: elements.videoUploadPlayer });
    } catch (err) {
      console.error('Video Upload Pose Detection Exception:', err);
    } finally {
      isProcessingUploadFrame = false;
    }
  };

  const processUploadedFrame = async () => {
    if (state.videoSource === 'upload' && !elements.videoUploadPlayer.paused && !elements.videoUploadPlayer.ended) {
      await sendSingleUploadFrame();
      if (state.videoSource === 'upload') {
        requestAnimationFrame(processUploadedFrame);
      }
    }
  };

  elements.videoUploadPlayer.onplay = () => {
    processUploadedFrame();
  };

  // Re-analyze paused frame when stepping frame-by-frame or scrubbing
  elements.videoUploadPlayer.onseeked = () => {
    if (elements.videoUploadPlayer.paused) {
      sendSingleUploadFrame();
    }
  };
}

/**
 * Runs synthetic pose simulation
 */
let demoFrameAccum = 0;
function startDemoSimulation() {
  if (demoAnimationFrameId) {
    cancelAnimationFrame(demoAnimationFrameId);
    demoAnimationFrameId = null;
  }
  state.isDemoRunning = true;
  demoFrameAccum = 1;

  const runDemo = () => {
    if (state.videoSource !== 'demo') return;

    try {
      demoFrameAccum += state.demoSpeed || 1;
      if (demoFrameAccum >= 1) {
        demoFrameAccum -= 1;
        if (!state.demoLoop && syntheticGenerator.frameIndex >= 119) {
          demoAnimationFrameId = requestAnimationFrame(runDemo);
          return;
        }
        const syntheticLandmarks = syntheticGenerator.generateFrame(state.exerciseId, state.demoWithValgusFlaw);
        onPoseResults({
          poseLandmarks: syntheticLandmarks,
          image: null
        });
      }
    } catch (err) {
      console.error('Error during synthetic demo simulation:', err);
    }

    demoAnimationFrameId = requestAnimationFrame(runDemo);
  };

  demoAnimationFrameId = requestAnimationFrame(runDemo);
}

/**
 * Primary MediaPipe Pose Results Handler
 */
/* ---------- Camera setup guide & tracking confidence ---------- */
const lightCanvas = document.createElement('canvas');
lightCanvas.width = 64; lightCanvas.height = 36;
let lastSetupCheck = 0, lastLightingAt = 0, lastLighting = null, readySince = 0;

function setConfidenceBadge(confidence) {
  const badge = document.getElementById('confidenceBadge');
  if (!badge) return;
  badge.textContent = confidence ? `Tracking: ${confidence.level.toLowerCase()} (${confidence.score}%)` : 'Tracking: no body found';
  badge.style.color = confidence ? confidence.color : 'var(--amber-warn)';
  badge.style.borderColor = badge.style.color;
}

function updateSetupGuide(landmarks, video) {
  const now = performance.now();
  if (now - lastSetupCheck < 400) return;
  lastSetupCheck = now;
  if (video && video.videoWidth && now - lastLightingAt > 1500) {
    lastLightingAt = now;
    try {
      const c = lightCanvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(video, 0, 0, 64, 36);
      lastLighting = analyzeFrameBrightness(c.getImageData(0, 0, 64, 36).data);
    } catch (e) { lastLighting = null; }
  }
  const setup = evaluateCameraSetup(landmarks, { longRange: state.longRangeMode, lighting: lastLighting });
  setConfidenceBadge(setup.confidence);
  const guide = document.getElementById('setupGuide');
  const list = document.getElementById('setupChecks');
  if (!guide || !list) return;
  readySince = setup.ready ? (readySince || now) : 0;
  guide.hidden = state.videoSource !== 'camera' || (setup.ready && now - readySince > 2000);
  list.replaceChildren(...setup.checks.map((c) => {
    const li = document.createElement('li');
    li.className = c.pass === true ? 'ok' : c.pass === false ? 'bad' : 'wait';
    li.textContent = `${c.label}: ${c.hint}`;
    return li;
  }));
}

function onPoseResults(results) {
  try {
    if (state.videoSource === 'compare') {
      const side = compareActiveSide;
      const vid = side === 'A' ? elements.compareVideoA : elements.compareVideoB;
      const overlay = side === 'A' ? elements.compareOverlayA : elements.compareOverlayB;
      if (!overlay || !vid) return;
      const rect = overlay.parentElement.getBoundingClientRect();
      const cw = Math.max(200, Math.round(rect.width));
      const ch = Math.max(150, Math.round(rect.height));
      if (overlay.width !== cw || overlay.height !== ch) {
        overlay.width = cw;
        overlay.height = ch;
      }
      const cCtx = overlay.getContext('2d');
      cCtx.clearRect(0, 0, cw, ch);
      if (results && results.poseLandmarks) {
        setVideoAspectRatio(vid.videoWidth || 1, vid.videoHeight || 1);
        const risk = evaluateACLRisk(results.poseLandmarks, state.exerciseId, state.currentSport, null, results.poseWorldLandmarks || null);
        compareMetrics[side] = risk;
        drawBiomechanicalSkeleton(cCtx, cw, ch, results.poseLandmarks, risk, vid, false);
        drawAngleAnnotations(cCtx, cw, ch, results.poseLandmarks, risk, vid, false);

        if (elements.compareDeltaBar && compareMetrics.A && compareMetrics.B) {
          const dRisk = compareMetrics.B.score - compareMetrics.A.score;
          const dValgus = Math.round((compareMetrics.B.valgusLeft - compareMetrics.A.valgusLeft) * 10) / 10;
          const riskSign = dRisk > 0 ? `+${dRisk}%` : `${dRisk}%`;
          const valSign = dValgus > 0 ? `+${dValgus}°` : `${dValgus}°`;
          elements.compareDeltaBar.textContent =
            `CLIP A Risk: ${compareMetrics.A.score}% | CLIP B Risk: ${compareMetrics.B.score}% (Δ ${riskSign}) • Δ Valgus L: ${valSign}`;
        }
      }
      return;
    }

    updateFPS();

    const container = elements.overlay.parentElement;
    const width = Math.max(320, container ? container.clientWidth : 800);
    const height = Math.max(180, container ? container.clientHeight : 450);
    
    if (elements.overlay.width !== width || elements.overlay.height !== height) {
      elements.overlay.width = width;
      elements.overlay.height = height;

      elements.backgroundCanvas.width = width;
      elements.backgroundCanvas.height = height;
    }

    if (state.videoSource === 'demo' || state.digitalTwinMode) {
      bgCtx.clearRect(0, 0, width, height);
      drawCyberBackdrop(bgCtx, width, height);
    } else {
      bgCtx.clearRect(0, 0, width, height);
    }

    ctx.clearRect(0, 0, width, height);

    if (!results || !results.poseLandmarks) {
      if (lastPoseTimestamp && Date.now() - lastPoseTimestamp > 1200) {
        landmarkSmoother.reset();
      }
      if (state.showSilhouette) {
        drawBodySilhouetteStencil(ctx, width, height, false);
      }
      setConfidenceBadge(null);
      if (elements.framingPill) {
        elements.framingPill.textContent = '🔍 Searching for Body...';
        elements.framingPill.style.borderColor = 'var(--amber-warn)';
        elements.framingPill.style.color = 'var(--amber-warn)';
      }
      return;
    }

    lastPoseTimestamp = Date.now();

    const rawLandmarks = results.poseLandmarks;
    const landmarks = state.videoSource === 'demo' ? rawLandmarks : landmarkSmoother.smooth(rawLandmarks);
    const activeVideo = state.videoSource === 'camera' ? elements.webcam : state.videoSource === 'upload' ? elements.videoUploadPlayer : null;
    // Landmarks are normalized per-axis, so tell the angle math the real video shape (16:9, 4:3, portrait...).
    // Demo/synthetic poses are generated in square units, so they use 1.
    setVideoAspectRatio(activeVideo?.videoWidth || 1, activeVideo?.videoHeight || 1);
    const isMirrored = state.videoSource === 'camera' && state.isMirrored;
    const activeAthlete = athleteManager.getActiveAthlete();

    try { updateSetupGuide(landmarks, activeVideo); } catch (e) { console.warn('Setup guide:', e); }

    // 1. Evaluate Body Framing & Stencil Fit
    let framing = { state: 'PERFECT', text: '🎯 Body Aligned', color: '#10b981' };
    try {
      framing = evaluateBodyFraming(landmarks, width, height, { longRange: state.longRangeMode });
      if (elements.framingPill) {
        elements.framingPill.textContent = framing.text;
        elements.framingPill.style.borderColor = framing.color;
        elements.framingPill.style.color = framing.color;
      }
    } catch (e) {
      console.warn('Framing evaluation warning:', e);
    }

    const isAligned = framing.state === 'PERFECT';
    if (state.showSilhouette) {
      try {
        drawBodySilhouetteStencil(ctx, width, height, isAligned);
      } catch (e) {}
    }

    // 2. Handle Auto-Calibration Samples (require visible lower-body landmarks)
    if (state.isCalibrating) {
      const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
      const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
      const lKnee = landmarks[POSE_LANDMARKS.LEFT_KNEE];
      const rKnee = landmarks[POSE_LANDMARKS.RIGHT_KNEE];
      const lAnkle = landmarks[POSE_LANDMARKS.LEFT_ANKLE];
      const rAnkle = landmarks[POSE_LANDMARKS.RIGHT_ANKLE];
      const calVis = (pt) => pt && (pt.visibility === undefined || pt.visibility >= 0.5);

      if (calVis(lHip) && calVis(rHip) && calVis(lKnee) && calVis(rKnee) && calVis(lAnkle) && calVis(rAnkle)) {
        const valgusL = calculateAngle(lHip, lKnee, lAnkle);
        const valgusR = calculateAngle(rHip, rKnee, rAnkle);
        state.calibrationSamples.push({ valgusL, valgusR });
        state.calibrationCount++;

        if (elements.calibrateBtn) {
          elements.calibrateBtn.textContent = `⏳ Calibrating (${state.calibrationCount}/45)`;
        }

        if (state.calibrationCount >= 45) {
          const avgL = state.calibrationSamples.reduce((a, b) => a + b.valgusL, 0) / state.calibrationSamples.length;
          const avgR = state.calibrationSamples.reduce((a, b) => a + b.valgusR, 0) / state.calibrationSamples.length;
          state.neutralOffsetValgusL = 180 - avgL;
          state.neutralOffsetValgusR = 180 - avgR;
          state.isCalibrating = false;
          state.isCalibrated = true;
          if (elements.calibrateBtn) {
            elements.calibrateBtn.textContent = '✅ Calibrated';
          }
          voiceCoach.playChime('lock_success');
          voiceCoach.speak('Calibration complete! Ready to start screening.');
        }
      } else if (elements.calibrateBtn) {
        elements.calibrateBtn.textContent = '⚠️ Show Full Legs to Calibrate';
      }
    }

    // 3. Biomechanical Evaluation with Sports Profile, Calibration Offset & 3D World Landmarks
    const calOffsets = state.isCalibrated
      ? { valgusL: state.neutralOffsetValgusL, valgusR: state.neutralOffsetValgusR }
      : null;
    const worldLandmarks = results.poseWorldLandmarks || null;
    const riskData = evaluateACLRisk(landmarks, state.exerciseId, state.currentSport, calOffsets, worldLandmarks);
    const velData = velocityTracker.update(riskData.avgFlexion);
    riskData.angularVelocity = velData.currentVelocity;
    riskData.peakAngularVelocity = velData.peakVelocity;

    // Record 24-frame joint trajectory trails for Digital Twin view
    const lKnee = landmarks[POSE_LANDMARKS.LEFT_KNEE];
    const rKnee = landmarks[POSE_LANDMARKS.RIGHT_KNEE];
    const lHip = landmarks[POSE_LANDMARKS.LEFT_HIP];
    const rHip = landmarks[POSE_LANDMARKS.RIGHT_HIP];
    if (lKnee && rKnee && lHip && rHip) {
      jointTrails.leftKnee.push({ x: lKnee.x, y: lKnee.y });
      jointTrails.rightKnee.push({ x: rKnee.x, y: rKnee.y });
      jointTrails.pelvis.push({ x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 });
      if (jointTrails.leftKnee.length > 24) jointTrails.leftKnee.shift();
      if (jointTrails.rightKnee.length > 24) jointTrails.rightKnee.shift();
      if (jointTrails.pelvis.length > 24) jointTrails.pelvis.shift();
    }

    let repData = { repCount: repTracker.repCount, phase: 'IDLE', romPercent: 0, newRepCompleted: false };
    try {
      repData = repTracker.update(landmarks, riskData);
    } catch (e) {}

    let jumpData = null;
    try {
      jumpData = jumpTracker.update(landmarks);
    } catch (e) {}

    if (riskData.score > state.maxRiskScore) {
      state.maxRiskScore = riskData.score;
      if (state.videoSource === 'upload' && elements.videoUploadPlayer) {
        state.peakValgusTimestamp = elements.videoUploadPlayer.currentTime;
      }
      capturePeakSnapshot();
    }

    if (riskData.lessScore > state.maxLessScore) {
      state.maxLessScore = riskData.lessScore;
    }

    if (jumpData && jumpData.jumpCompleted) {
      state.maxJumpHeightCm = jumpData.jumpHeightCm;
      state.maxImpactGForce = jumpData.impactGForce;
      voiceCoach.speak(`Jump height ${jumpData.jumpHeightCm} centimeters!`);
    }

    // 4. Critical Injury Risk Alerts Processing
    let exerciseName = 'Squat Protocol';
    if (elements.exerciseSelect && elements.exerciseSelect.selectedIndex >= 0 && elements.exerciseSelect.options[elements.exerciseSelect.selectedIndex]) {
      exerciseName = elements.exerciseSelect.options[elements.exerciseSelect.selectedIndex].text;
    }
    const incident = alertManager.processTelemetry(riskData, activeAthlete, exerciseName);
    if (incident) {
      triggerVisualDangerAlarm();
      if (alertManager.settings && alertManager.settings.enableAudioSiren) {
        voiceCoach.playChime('danger_siren');
      }
      voiceCoach.speak(incident.feedback, true);
    }

    // 5. Update Interactive 3D WebGL Digital Twin + Render 2D Canvas Overlays
    if (twin3d && state.stage3DMode && state.videoSource !== 'compare') {
      twin3d.updatePose(landmarks, riskData);
    }

    if (state.showGrid) {
      try {
        drawCenterAlignmentGrid(ctx, width, height, landmarks, activeVideo, isMirrored);
      } catch (e) {
        console.warn('Grid render note:', e);
      }
    }
    if (state.digitalTwinMode) {
      try {
        drawJointTrajectoryTrails(ctx, width, height, jointTrails, activeVideo, isMirrored);
      } catch (e) {}
    }
    if (state.showSkeleton) {
      try {
        drawBiomechanicalSkeleton(ctx, width, height, landmarks, riskData, activeVideo, isMirrored);
      } catch (e) {
        console.error('Skeleton render error:', e);
      }
    }
    if (state.showAngles) {
      try {
        drawAngleAnnotations(ctx, width, height, landmarks, riskData, activeVideo, isMirrored);
      } catch (e) {
        console.warn('Angles render note:', e);
      }
    }

    // 6. Update DOM Telemetry & Gauges
    updateDashboardUI(riskData, repData, jumpData);

    // 7. Voice Coaching & Chimes
    handleCoachingFeedback(riskData, repData);

    // 8. Log Telemetry
    logTelemetry(riskData, repData, landmarks, worldLandmarks);
  } catch (renderErr) {
    console.error('Render Frame Error in onPoseResults:', renderErr);
  }
}

/**
 * Updates UI Dashboard
 */
function updateDashboardUI(riskData, repData, jumpData) {
  let scoreToDisplay = riskData.score;
  let statusText = riskData.level;
  let statusColor = riskData.color;

  if (state.currentMode === 'fit') {
    scoreToDisplay = Math.max(0, 100 - riskData.score);
    statusText = scoreToDisplay > 75 ? 'Optimal Form' : scoreToDisplay > 50 ? 'Good Form' : 'Adjust Form';
    statusColor = scoreToDisplay > 75 ? '#10b981' : scoreToDisplay > 50 ? '#f59e0b' : '#ef4444';
  }

  elements.gaugeNum.textContent = `${scoreToDisplay}%`;
  elements.gaugeNum.style.color = statusColor;
  elements.gaugeStatusBadge.textContent = statusText;
  elements.gaugeStatusBadge.style.color = statusColor;
  elements.gaugeStatusBadge.style.background = `${statusColor}22`;

  const needleRotation = -90 + (scoreToDisplay / 100) * 180;
  if (elements.gaugeNeedle) {
    elements.gaugeNeedle.style.transform = `rotate(${needleRotation}deg)`;
  }

  elements.valgusLeftVal.textContent = `${riskData.valgusLeft}°`;
  elements.valgusRightVal.textContent = `${riskData.valgusRight}°`;

  const updateValgusBox = (box, statusEl, collapse) => {
    if (!box || !statusEl) return;
    box.classList.remove('safe', 'caution', 'danger');
    if (collapse > 12) {
      box.classList.add('danger');
      statusEl.textContent = 'HIGH RISK';
    } else if (collapse > 7) {
      box.classList.add('caution');
      statusEl.textContent = 'CAUTION';
    } else {
      box.classList.add('safe');
      statusEl.textContent = 'SAFE';
    }
  };
  updateValgusBox(elements.valgusLeftBox, elements.valgusLeftStatus, riskData.collapseLeft || 0);
  updateValgusBox(elements.valgusRightBox, elements.valgusRightStatus, riskData.collapseRight || 0);
  elements.flexionDepthVal.textContent = `${riskData.avgFlexion}°`;
  elements.asymmetryVal.textContent = `${riskData.asymmetry}%`;
  elements.trunkLeanVal.textContent = `${riskData.trunkLean}°`;

  elements.repCountVal.textContent = repData.repCount;
  elements.romPercentVal.textContent = `${repData.romPercent}%`;
  elements.repPhaseBadge.textContent = repData.phase;

  if (elements.lessScoreVal) {
    elements.lessScoreVal.textContent = `${riskData.lessScore}/15`;
    elements.lessScoreVal.style.color = riskData.lessScore > 5 ? '#ef4444' : '#10b981';
  }

  if (elements.jumpHeightVal) {
    if (jumpData && jumpData.jumpHeightCm > 0) {
      elements.jumpHeightVal.textContent = `${jumpData.jumpHeightCm}cm`;
    } else {
      elements.jumpHeightVal.textContent = `${state.maxJumpHeightCm || 0}cm`;
    }
  }

  if (elements.gctRsiVal) {
    const gct = (jumpData && jumpData.groundContactMs) || jumpTracker.lastGroundContactMs || 0;
    const hang = (jumpData && jumpData.hangTimeMs) || jumpTracker.lastHangTimeMs || 0;
    const rsi = (jumpData && jumpData.rsi) || jumpTracker.lastRsi || 0;
    const impG = (jumpData && jumpData.impactGForce) || state.maxImpactGForce || 0;
    elements.gctRsiVal.textContent = gct > 0 ? `${gct} ms` : '— ms';
    if (elements.hangTimeVal) elements.hangTimeVal.textContent = hang > 0 ? `${hang} ms` : '— ms';
    if (elements.impactGVal) elements.impactGVal.textContent = impG ? `${impG} G` : '— G';
    if (elements.rsiBadge) elements.rsiBadge.textContent = rsi ? `RSI ${rsi}` : 'RSI —';
    if (elements.hangTimeSubtext) {
      elements.hangTimeSubtext.textContent = `Hang: ${hang || '—'} ms • RSI: ${rsi || '—'}`;
    }
  }

  if (elements.pelvicRotVal) {
    elements.pelvicRotVal.textContent = `${riskData.pelvicRotation3D || 0}°`;
  }
  if (elements.angularVelVal) {
    elements.angularVelVal.textContent = `${riskData.angularVelocity || 0} °/s`;
  }
  if (elements.angularVelSubtext) {
    elements.angularVelSubtext.textContent = `Velocity: ${riskData.angularVelocity || 0} °/s`;
  }

  const primaryFeedback = riskData.feedbacks[0] || 'Keep posture steady';
  elements.feedbackText.textContent = primaryFeedback;
  elements.feedbackText.style.borderLeftColor = statusColor;
  elements.coachBeacon.style.background = statusColor;
  elements.coachBeacon.style.boxShadow = `0 0 10px ${statusColor}`;
}

/**
 * Handles spoken coach voice & audio chimes
 */
function handleCoachingFeedback(riskData, repData) {
  if (repData.newRepCompleted) {
    voiceCoach.playChime('rep_success');
    voiceCoach.speak(`Rep ${repData.repCount} complete!`);
    addRepToHistoryList(repData.history[repData.history.length - 1]);
  } else if (riskData.score >= 50 && !alertManager.settings.enableAudioSiren) {
    voiceCoach.speak(riskData.feedbacks[0], true);
  }
}

/**
 * Adds completed repetition to the history feed
 */
function addRepToHistoryList(rep) {
  if (!rep) return;
  const item = document.createElement('div');
  const isHighRisk = rep.peakRisk > 45;
  item.className = `history-item ${isHighRisk ? 'high-risk' : ''}`;
  item.innerHTML = `
    <div><strong>Rep #${rep.repNumber}</strong> (${rep.durationSec}s)</div>
    <div>${rep.minDepthDeg ? `Depth: ${rep.minDepthDeg}°` : ''}</div>
    <div><strong>${rep.grade}</strong></div>
    <div style="color: ${isHighRisk ? '#ef4444' : '#10b981'}">${rep.peakRisk || 0}% Risk</div>
  `;
  elements.historyList.prepend(item);
}

/**
 * Logs telemetry sample
 */
function logTelemetry(riskData, repData, landmarks = null, worldLandmarks = null) {
  state.riskSum += riskData.score;
  state.riskCount++;

  const now = Date.now();
  if (!state.lastLogTime || now - state.lastLogTime > 500) {
    state.lastLogTime = now;

    if (landmarks && landmarks.length >= 33) {
      state.datasetFrames.push({
        t: now,
        sport: state.currentSport,
        exercise: state.exerciseId,
        label: riskData.level,
        metrics: {
          riskScore: riskData.score,
          lessScore: riskData.lessScore,
          valgusLeft: riskData.valgusLeft,
          valgusRight: riskData.valgusRight,
          flexionLeft: riskData.flexionLeft,
          flexionRight: riskData.flexionRight,
          pelvicRotation3D: riskData.pelvicRotation3D || 0
        },
        poseLandmarks: landmarks.map(p => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4), z: +(p.z || 0).toFixed(4), v: +(p.visibility ?? 1).toFixed(2) })),
        poseWorldLandmarks: worldLandmarks ? worldLandmarks.map(p => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4), z: +(p.z || 0).toFixed(4) })) : null
      });
      if (state.datasetFrames.length > 600) state.datasetFrames.shift();
    }
    
    const sample = {
      timestamp: new Date().toLocaleTimeString(),
      repCount: repData.repCount,
      riskScore: riskData.score,
      riskLevel: riskData.level,
      lessScore: riskData.lessScore,
      valgusLeft: riskData.valgusLeft,
      valgusRight: riskData.valgusRight,
      flexionLeft: riskData.flexionLeft,
      flexionRight: riskData.flexionRight,
      asymmetry: riskData.asymmetry,
      trunkLean: riskData.trunkLean
    };
    state.telemetryLogs.push(sample);
    if (state.telemetryLogs.length > 2000) {
      state.telemetryLogs.shift();
    }

    if (telemetryChart) {
      if (telemetryChart.data.labels.length > 25) {
        telemetryChart.data.labels.shift();
        telemetryChart.data.datasets[0].data.shift();
        telemetryChart.data.datasets[1].data.shift();
      }
      telemetryChart.data.labels.push(sample.timestamp);
      telemetryChart.data.datasets[0].data.push(sample.riskScore);
      telemetryChart.data.datasets[1].data.push(sample.flexionLeft);
      telemetryChart.update('none');
    }
  }
}

/**
 * Initializes Chart.js real-time graph
 */
function initTelemetryChart() {
  const chartCanvas = document.getElementById('telemetryChart');
  if (!chartCanvas || !window.Chart) return;

  telemetryChart = new window.Chart(chartCanvas.getContext('2d'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        {
          label: 'Injury Risk Score (%)',
          data: [],
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          yAxisID: 'y'
        },
        {
          label: 'Knee Flexion (°)',
          data: [],
          borderColor: '#06b6d4',
          borderWidth: 1.5,
          borderDash: [4, 4],
          tension: 0.35,
          yAxisID: 'y1'
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: {
          labels: { color: '#94a3b8', font: { family: 'Inter', size: 11 } }
        }
      },
      scales: {
        x: {
          ticks: { color: '#64748b', font: { size: 10 } },
          grid: { color: 'rgba(255, 255, 255, 0.05)' }
        },
        y: {
          min: 0,
          max: 100,
          ticks: { color: '#ef4444', font: { size: 10 } },
          grid: { color: 'rgba(255, 255, 255, 0.05)' }
        },
        y1: {
          position: 'right',
          min: 0,
          max: 180,
          ticks: { color: '#06b6d4', font: { size: 10 } },
          grid: { display: false }
        }
      }
    }
  });
}

/**
 * Updates Athlete Profile UI
 */
function updateAthleteUI() {
  const athlete = athleteManager.getActiveAthlete();
  if (athlete) {
    if (elements.athleteHeaderName) {
      elements.athleteHeaderName.textContent = athlete.name;
    }
    if (elements.athleteHeaderSport) {
      elements.athleteHeaderSport.textContent = athlete.sport.toUpperCase();
    }
    if (elements.athleteBadgeBtn) {
      elements.athleteBadgeBtn.title = `Active Athlete: ${athlete.name} (${athlete.sport.toUpperCase()}) • Click to Manage Profiles`;
    }
  }
}

/**
 * Populates Athlete Edit Form
 */
function populateAthleteForm(athlete) {
  if (!athlete) return;
  if (elements.newAthleteName) elements.newAthleteName.value = athlete.name || '';
  if (elements.newAthleteSport) elements.newAthleteSport.value = athlete.sport || 'basketball';
  if (elements.newAthletePosition) elements.newAthletePosition.value = athlete.position || '';
  if (elements.newAthleteLeg) elements.newAthleteLeg.value = athlete.dominantLeg || 'Right';
  if (elements.newAthleteInjury) elements.newAthleteInjury.value = athlete.injuryHistory || '';
  if (elements.athleteForm) {
    elements.athleteForm.dataset.mode = 'edit';
    elements.athleteForm.dataset.athleteId = athlete.id;
  }
}

/**
 * Prepares Blank Form for Creating New Athlete
 */
function prepareNewAthleteForm() {
  if (elements.athleteForm) {
    elements.athleteForm.reset();
    elements.athleteForm.dataset.mode = 'create';
    delete elements.athleteForm.dataset.athleteId;
  }
  if (elements.newAthleteName) {
    elements.newAthleteName.focus();
  }
}

/**
 * Opens Athlete Profile Modal
 */
function openAthleteModal() {
  if (!elements.athleteModal) return;

  if (elements.athleteSelectDropdown) {
    elements.athleteSelectDropdown.innerHTML = '';
    athleteManager.athletes.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a.id;
      opt.textContent = `${a.name} (${a.sport.toUpperCase()})`;
      if (a.id === athleteManager.activeAthleteId) opt.selected = true;
      elements.athleteSelectDropdown.appendChild(opt);
    });
  }

  const activeAthlete = athleteManager.getActiveAthlete();
  populateAthleteForm(activeAthlete);
  renderAthleteHistory();
  elements.athleteModal.classList.add('active');
}

/**
 * Renders Athlete Multi-Session History
 */
function renderAthleteHistory() {
  if (!elements.athleteSessionHistoryList) return;
  const athlete = athleteManager.getActiveAthlete();
  elements.athleteSessionHistoryList.innerHTML = '';

  if (!athlete || !athlete.sessions || athlete.sessions.length === 0) {
    elements.athleteSessionHistoryList.innerHTML = '<div style="color: var(--text-dim); font-size: 0.82rem; padding: 8px;">No previous sessions recorded.</div>';
    return;
  }

  athlete.sessions.forEach(s => {
    const isHigh = s.maxRiskScore > 50;
    const card = document.createElement('div');
    card.className = 'athlete-session-card';
    card.style.borderLeft = `3px solid ${isHigh ? '#ef4444' : '#10b981'}`;
    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; font-weight: 600;">
        <span>${escapeHtml(s.exercise)}</span>
        <span style="color: ${isHigh ? '#ef4444' : '#10b981'};">${s.maxRiskScore}% Peak Risk</span>
      </div>
      <div style="color: var(--text-muted); font-size: 0.75rem;">
        ${s.date} ${s.time} • ${s.totalReps} Reps • LESS: ${s.lessScore || '—'}/15 • Jump: ${s.jumpHeightCm || '—'}cm
      </div>
    `;
    elements.athleteSessionHistoryList.appendChild(card);
  });
}

/**
 * Handles creation or edit of athlete profile
 */
function handleNewAthleteSubmit(e) {
  e.preventDefault();
  const name = elements.newAthleteName.value.trim();
  const sport = elements.newAthleteSport.value;
  const position = elements.newAthletePosition.value.trim();
  const dominantLeg = elements.newAthleteLeg.value;
  const injuryHistory = elements.newAthleteInjury.value.trim();

  if (!name) return;

  const isEditing = elements.athleteForm && elements.athleteForm.dataset.mode === 'edit' && elements.athleteForm.dataset.athleteId;
  if (isEditing) {
    athleteManager.updateAthlete(elements.athleteForm.dataset.athleteId, {
      name, sport, position, dominantLeg, injuryHistory
    });
    updateAthleteUI();
    openAthleteModal();
    voiceCoach.speak(`Profile updated for ${name}`);
  } else {
    athleteManager.createAthlete({ name, sport, position, dominantLeg, injuryHistory });
    updateAthleteUI();
    openAthleteModal();
    voiceCoach.speak(`Profile created for ${name}`);
  }
}

/**
 * FPS Counter calculation
 */
function updateFPS() {
  state.frameCount++;
  const now = performance.now();
  if (now - state.lastFrameTime >= 1000) {
    state.fps = state.frameCount;
    state.frameCount = 0;
    state.lastFrameTime = now;
    if (elements.fpsCounter) {
      elements.fpsCounter.textContent = `${state.fps} FPS`;
    }
  }
}

/**
 * Shows Clinical Biomechanical Report Modal
 */
function capturePeakSnapshot() {
  try {
    if (!elements.overlay || !elements.overlay.width) return;
    const snap = document.createElement('canvas');
    snap.width = 640;
    snap.height = 360;
    const sCtx = snap.getContext('2d');
    if (elements.backgroundCanvas && state.videoSource === 'demo') {
      sCtx.drawImage(elements.backgroundCanvas, 0, 0, 640, 360);
    } else {
      const vid = state.videoSource === 'camera' ? elements.webcam : state.videoSource === 'upload' ? elements.videoUploadPlayer : null;
      if (vid && vid.readyState >= 2) {
        sCtx.drawImage(vid, 0, 0, 640, 360);
      } else {
        sCtx.fillStyle = '#090b0f';
        sCtx.fillRect(0, 0, 640, 360);
      }
    }
    sCtx.drawImage(elements.overlay, 0, 0, 640, 360);
    state.peakSnapshotDataUrl = snap.toDataURL('image/jpeg', 0.75);
  } catch (e) {}
}

function buildSessionReportData() {
  const athlete = athleteManager.getActiveAthlete();
  const avgRisk = state.riskCount > 0 ? Math.round(state.riskSum / state.riskCount) : 0;
  const duration = Math.round((Date.now() - state.sessionStartTime) / 1000);
  const logs = state.telemetryLogs;

  let avgValgusLeft = parseInt(elements.valgusLeftVal?.textContent || 180, 10) || 180;
  let avgValgusRight = parseInt(elements.valgusRightVal?.textContent || 180, 10) || 180;
  let avgFlexionDepth = parseInt(elements.flexionDepthVal?.textContent || 180, 10) || 180;
  let asymmetryIndex = parseInt(elements.asymmetryVal?.textContent || 0, 10) || 0;
  let maxValgusCollapse = Math.max(0, 180 - Math.min(avgValgusLeft, avgValgusRight));

  if (logs.length > 0) {
    const sumL = logs.reduce((s, r) => s + (r.valgusLeft ?? 180), 0);
    const sumR = logs.reduce((s, r) => s + (r.valgusRight ?? 180), 0);
    const sumFlex = logs.reduce((s, r) => s + (((r.flexionLeft ?? 180) + (r.flexionRight ?? 180)) / 2), 0);
    const sumAsym = logs.reduce((s, r) => s + (r.asymmetry ?? 0), 0);
    const minValgus = logs.reduce((m, r) => Math.min(m, r.valgusLeft ?? 180, r.valgusRight ?? 180), 180);

    avgValgusLeft = Math.round(sumL / logs.length);
    avgValgusRight = Math.round(sumR / logs.length);
    avgFlexionDepth = Math.round(sumFlex / logs.length);
    asymmetryIndex = Math.round(sumAsym / logs.length);
    maxValgusCollapse = Math.max(0, 180 - minValgus);
  }

  return {
    athleteName: athlete ? athlete.name : 'Athlete / Patient',
    clinicName: alertManager.settings?.clinicName || 'RepShield',
    sport: state.currentSport.toUpperCase(),
    mode: state.currentMode === 'shield' ? 'Strength AI' : 'Adaptive Gym',
    exerciseName: elements.exerciseSelect?.options[elements.exerciseSelect.selectedIndex]?.text || state.exerciseId,
    durationSeconds: duration,
    totalReps: repTracker.repCount,
    avgRiskScore: avgRisk,
    maxRiskScore: state.maxRiskScore,
    riskLevel: state.maxRiskScore > 65 ? 'Severe Risk' : state.maxRiskScore > 35 ? 'Moderate Risk' : 'Low Risk',
    lessScore: state.maxLessScore,
    jumpHeightCm: state.maxJumpHeightCm,
    hangTimeMs: jumpTracker.lastHangTimeMs || 0,
    groundContactMs: jumpTracker.lastGroundContactMs || 0,
    rsi: jumpTracker.lastRsi || 0,
    impactGForce: state.maxImpactGForce,
    avgValgusLeft,
    avgValgusRight,
    maxValgusCollapse,
    avgFlexionDepth,
    asymmetryIndex,
    peakSnapshotUrl: state.peakSnapshotDataUrl || '',
    repHistory: repTracker.repHistory,
    timestamp: new Date().toLocaleString()
  };
}

async function showBiomechanicalReport() {
  await ReportGenerator.preload();
  const reportData = buildSessionReportData();
  const savedRecord = athleteManager.saveSessionToActiveAthlete(reportData);
  const activeAthlete = athleteManager.getActiveAthlete();
  if (supabaseClient.isSignedIn() && activeAthlete && savedRecord) {
    const { peakSnapshotUrl, ...payload } = reportData;
    supabaseClient.saveSession(activeAthlete, { ...savedRecord, clinicName: reportData.clinicName }, payload);
  }

  const reportHTML = ReportGenerator.generateHTMLReport(reportData, state.reportFormat);
  elements.reportContent.innerHTML = reportHTML;
  elements.reportModal.classList.add('active');
}

/**
 * Resets current session metrics
 */
function resetSession() {
  state.sessionStartTime = Date.now();
  state.telemetryLogs = [];
  state.datasetFrames = [];
  state.maxRiskScore = 0;
  state.riskSum = 0;
  state.riskCount = 0;
  state.maxLessScore = 0;
  state.maxJumpHeightCm = 0;
  state.maxImpactGForce = 0;
  state.peakSnapshotDataUrl = '';
  state.isCalibrated = false;
  state.neutralOffsetValgusL = 0;
  state.neutralOffsetValgusR = 0;
  landmarkSmoother.reset();
  repTracker.reset();
  jumpTracker.reset();
  velocityTracker.reset();
  jointTrails.leftKnee = [];
  jointTrails.rightKnee = [];
  jointTrails.pelvis = [];

  elements.historyList.innerHTML = '';
  if (telemetryChart) {
    telemetryChart.data.labels = [];
    telemetryChart.data.datasets[0].data = [];
    telemetryChart.data.datasets[1].data = [];
    telemetryChart.update();
  }

  if (elements.calibrateBtn) {
    elements.calibrateBtn.textContent = '⏱️ Calibrate Body';
  }

  voiceCoach.speak('Session reset');
}

// Launch on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  initApp();
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
});
