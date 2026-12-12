import fs from 'fs';
import path from 'path';

const CSV_PATH = 'C:/Users/pdivy/.gemini/antigravity/brain/b4f450cf-7994-4c98-bf3c-b337079bbaa9/.user_uploaded/media_1797080383515_52a2eb7d.csv';
const OUT_PATH = path.resolve('gymModel.js');

// RFC 4180 compliant CSV parser handling quoted fields with newlines and escaped quotes
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'your', 'you', 'are', 'from',
  'will', 'into', 'then', 'until', 'back', 'down', 'keep', 'body', 'start',
  'starting', 'position', 'exercise', 'hold', 'return', 'repeat', 'slowly',
  'using', 'one', 'two', 'both', 'side', 'each', 'while', 'above', 'below',
  'slightly', 'straight', 'flat', 'floor', 'ground', 'feet', 'hands', 'arms',
  'legs', 'movement', 'motion', 'weight', 'weights', 'also', 'can', 'not',
  'all', 'out', 'off', 'over', 'under', 'through', 'during', 'should', 'make'
]);

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function mapToBiomechanicalProtocol(row) {
  const text = `${row.Title} ${row.Desc}`.toLowerCase();
  const bp = row.BodyPart;
  if (/\b(jump|plyo|hop|bound|leap|box jump|burpee|tuck jump)\b/.test(text) || row.Type === 'Plyometrics') {
    return 'drop_jump';
  }
  if (/\b(deadlift|rdl|romanian|good morning|rack pull|kettlebell swing|hip thrust|glute bridge)\b/.test(text) || bp === 'Lower Back' || bp === 'Hamstrings') {
    return 'deadlift';
  }
  if (/\b(lunge|split squat|step-up|step up|bulgarian)\b/.test(text)) {
    return 'lunge';
  }
  if (/\b(curl|bicep|hammer|preacher|concentration)\b/.test(text) || bp === 'Biceps') {
    return 'bicep_curl';
  }
  if (/\b(press|overhead|military|arnold|lateral raise|shoulder|deltoid|push-up|pushup|bench|dip)\b/.test(text) || bp === 'Shoulders' || bp === 'Chest' || bp === 'Triceps') {
    return 'seated_press';
  }
  return 'squat';
}

function trainMultinomialNB(samples, labelKey) {
  const classCounts = {};
  const tokenCountsByClass = {};
  const totalTokensByClass = {};
  const vocab = new Set();

  for (const s of samples) {
    const label = s[labelKey];
    classCounts[label] = (classCounts[label] || 0) + 1;
    if (!tokenCountsByClass[label]) {
      tokenCountsByClass[label] = {};
      totalTokensByClass[label] = 0;
    }
    // Weight title tokens 2x vs description tokens 1x
    const titleTokens = tokenize(s.Title);
    const descTokens = tokenize(s.Desc);
    for (const t of titleTokens) {
      vocab.add(t);
      tokenCountsByClass[label][t] = (tokenCountsByClass[label][t] || 0) + 2;
      totalTokensByClass[label] += 2;
    }
    for (const t of descTokens) {
      vocab.add(t);
      tokenCountsByClass[label][t] = (tokenCountsByClass[label][t] || 0) + 1;
      totalTokensByClass[label] += 1;
    }
  }

  // Keep top 1200 most informative tokens by total frequency to keep client bundle compact
  const globalFreq = {};
  for (const label of Object.keys(tokenCountsByClass)) {
    for (const [tok, cnt] of Object.entries(tokenCountsByClass[label])) {
      globalFreq[tok] = (globalFreq[tok] || 0) + cnt;
    }
  }
  const topVocab = Object.entries(globalFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 1200)
    .map(([tok]) => tok);
  const topVocabSet = new Set(topVocab);
  const V = topVocab.length;
  const totalDocs = samples.length;

  const priors = {};
  const tokenLogProbs = {};
  const unkLogProb = {};

  for (const label of Object.keys(classCounts)) {
    priors[label] = Number(Math.log(classCounts[label] / totalDocs).toFixed(4));
    let filteredTotal = 0;
    for (const tok of topVocab) {
      filteredTotal += tokenCountsByClass[label][tok] || 0;
    }
    const denom = filteredTotal + V; // Laplace smoothing alpha = 1
    unkLogProb[label] = Number(Math.log(1 / denom).toFixed(4));
    tokenLogProbs[label] = {};
    for (const tok of topVocab) {
      const cnt = tokenCountsByClass[label][tok] || 0;
      if (cnt > 0) {
        tokenLogProbs[label][tok] = Number(Math.log((cnt + 1) / denom).toFixed(4));
      }
    }
  }

  return { priors, unkLogProb, tokenLogProbs, vocabSize: V, classes: Object.keys(classCounts) };
}

function predictNB(model, text) {
  const tokens = tokenize(text);
  let bestLabel = model.classes[0];
  let bestScore = -Infinity;
  const scores = {};

  for (const label of model.classes) {
    let score = model.priors[label];
    const probs = model.tokenLogProbs[label];
    const unk = model.unkLogProb[label];
    for (const tok of tokens) {
      score += probs[tok] !== undefined ? probs[tok] : unk;
    }
    scores[label] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLabel = label;
    }
  }

  // Softmax confidence
  const maxS = bestScore;
  let sumExp = 0;
  for (const label of model.classes) {
    sumExp += Math.exp(scores[label] - maxS);
  }
  const confidence = Number((1 / sumExp).toFixed(3));
  return { label: bestLabel, confidence };
}

// --- MAIN ---
const raw = fs.readFileSync(CSV_PATH, 'utf8');
const rows = parseCSV(raw);
const header = rows[0];
const records = [];

for (let i = 1; i < rows.length; i++) {
  const r = rows[i];
  if (r.length < 8) continue;
  const title = (r[1] || '').trim();
  if (!title) continue;
  const desc = (r[2] || '').trim();
  const type = (r[3] || 'Strength').trim() || 'Strength';
  const bodyPart = (r[4] || 'General').trim() || 'General';
  const equipment = (r[5] || 'Body Only').trim() || 'Body Only';
  const level = (r[6] || 'Intermediate').trim() || 'Intermediate';
  const ratingNum = parseFloat(r[7]);
  const rating = Number.isFinite(ratingNum) ? ratingNum : 0;

  const rec = {
    id: i,
    Title: title,
    Desc: desc,
    Type: type,
    BodyPart: bodyPart,
    Equipment: equipment,
    Level: level,
    Rating: rating
  };
  rec.Protocol = mapToBiomechanicalProtocol(rec);
  records.push(rec);
}

// Deterministic 80/20 split for validation metrics
const trainSet = [];
const testSet = [];
records.forEach((rec, idx) => {
  if (idx % 5 === 0) testSet.push(rec);
  else trainSet.push(rec);
});

const bodyPartModel = trainMultinomialNB(trainSet, 'BodyPart');
const protocolModel = trainMultinomialNB(trainSet, 'Protocol');
const levelModel = trainMultinomialNB(trainSet, 'Level');

let bpCorrect = 0;
let protoCorrect = 0;
let lvlCorrect = 0;
for (const sample of testSet) {
  const q = `${sample.Title} ${sample.Desc}`;
  if (predictNB(bodyPartModel, q).label === sample.BodyPart) bpCorrect++;
  if (predictNB(protocolModel, q).label === sample.Protocol) protoCorrect++;
  if (predictNB(levelModel, q).label === sample.Level) lvlCorrect++;
}

const metrics = {
  totalRows: records.length,
  trainRows: trainSet.length,
  testRows: testSet.length,
  bodyPartAccuracy: Number(((bpCorrect / testSet.length) * 100).toFixed(1)),
  protocolAccuracy: Number(((protoCorrect / testSet.length) * 100).toFixed(1)),
  levelAccuracy: Number(((lvlCorrect / testSet.length) * 100).toFixed(1))
};

// Re-train on 100% of cleaned dataset for production export
const finalBodyPartModel = trainMultinomialNB(records, 'BodyPart');
const finalProtocolModel = trainMultinomialNB(records, 'Protocol');
const finalLevelModel = trainMultinomialNB(records, 'Level');

// Compute dataset distributions
const bodyPartCounts = {};
const equipmentCounts = {};
const levelCounts = {};
const typeCounts = {};
let ratedSum = 0;
let ratedCount = 0;

for (const r of records) {
  bodyPartCounts[r.BodyPart] = (bodyPartCounts[r.BodyPart] || 0) + 1;
  equipmentCounts[r.Equipment] = (equipmentCounts[r.Equipment] || 0) + 1;
  levelCounts[r.Level] = (levelCounts[r.Level] || 0) + 1;
  typeCounts[r.Type] = (typeCounts[r.Type] || 0) + 1;
  if (r.Rating > 0) {
    ratedSum += r.Rating;
    ratedCount++;
  }
}

// Build curated top-rated exercise catalog (top 18 per BodyPart sorted by Rating desc, keeping compact fields)
const byBodyPart = {};
for (const r of records) {
  if (!byBodyPart[r.BodyPart]) byBodyPart[r.BodyPart] = [];
  byBodyPart[r.BodyPart].push(r);
}
const curatedExercises = [];
for (const [bp, list] of Object.entries(byBodyPart)) {
  const sorted = list
    .slice()
    .sort((a, b) => b.Rating - a.Rating || a.Title.localeCompare(b.Title))
    .slice(0, 18);
  for (const item of sorted) {
    curatedExercises.push({
      t: item.Title,
      bp: item.BodyPart,
      eq: item.Equipment,
      lvl: item.Level,
      ty: item.Type,
      rt: item.Rating,
      pr: item.Protocol,
      d: item.Desc ? item.Desc.slice(0, 140) : ''
    });
  }
}

const outContent = `/**
 * gymModel.js
 * Client-side Multinomial Naive Bayes + Curated Recommender trained on megaGymDataset.csv (${records.length} exercises).
 * Auto-generated by scripts/train_gym_model.mjs
 */

export const GYM_DATASET_STATS = ${JSON.stringify({
  datasetName: 'megaGymDataset.csv',
  totalExercises: records.length,
  ratedExercises: ratedCount,
  meanRating: Number((ratedSum / Math.max(1, ratedCount)).toFixed(2)),
  validation: metrics,
  bodyPartCounts,
  equipmentCounts,
  levelCounts,
  typeCounts
}, null, 2)};

const BODY_PART_MODEL = ${JSON.stringify(finalBodyPartModel)};
const PROTOCOL_MODEL = ${JSON.stringify(finalProtocolModel)};
const LEVEL_MODEL = ${JSON.stringify(finalLevelModel)};
export const CURATED_GYM_EXERCISES = ${JSON.stringify(curatedExercises)};

const STOPWORDS = new Set(${JSON.stringify([...STOPWORDS])});

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\\s-]/g, ' ')
    .split(/\\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function predictNB(model, text) {
  const tokens = tokenize(text);
  let bestLabel = model.classes[0];
  let bestScore = -Infinity;
  const scores = {};

  for (const label of model.classes) {
    let score = model.priors[label];
    const probs = model.tokenLogProbs[label];
    const unk = model.unkLogProb[label];
    for (const tok of tokens) {
      score += probs[tok] !== undefined ? probs[tok] : unk;
    }
    scores[label] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLabel = label;
    }
  }

  let sumExp = 0;
  for (const label of model.classes) {
    sumExp += Math.exp(scores[label] - bestScore);
  }
  return { label: bestLabel, confidence: Number((1 / sumExp).toFixed(3)) };
}

/**
 * Classifies any gym exercise name or description using the trained Naive Bayes models
 * and returns matching exercises from the curated 2,918-row catalog.
 */
export function classifyGymExercise(query) {
  const clean = String(query || '').trim();
  if (!clean) {
    return {
      query: '',
      bodyPart: 'Quadriceps',
      bodyPartConfidence: 0,
      protocol: 'squat',
      protocolConfidence: 0,
      level: 'Intermediate',
      matches: CURATED_GYM_EXERCISES.slice(0, 6)
    };
  }

  const bpPred = predictNB(BODY_PART_MODEL, clean);
  const protoPred = predictNB(PROTOCOL_MODEL, clean);
  const lvlPred = predictNB(LEVEL_MODEL, clean);

  const qLower = clean.toLowerCase();
  const exactMatches = CURATED_GYM_EXERCISES.filter((ex) =>
    ex.t.toLowerCase().includes(qLower) || ex.bp.toLowerCase().includes(qLower)
  );
  const fallbackMatches = CURATED_GYM_EXERCISES.filter((ex) => ex.bp === bpPred.label);
  const matches = (exactMatches.length > 0 ? exactMatches : fallbackMatches)
    .slice()
    .sort((a, b) => b.rt - a.rt)
    .slice(0, 6);

  return {
    query: clean,
    bodyPart: bpPred.label,
    bodyPartConfidence: bpPred.confidence,
    protocol: protoPred.label,
    protocolConfidence: protoPred.confidence,
    level: lvlPred.label,
    matches
  };
}

/**
 * Recommends top-rated corrective/accessory gym exercises from the trained dataset
 * based on biomechanical risk telemetry (valgus, stiff landing, asymmetry, trunk lean).
 */
export function recommendCorrectiveExercises(riskData = {}, options = {}) {
  const { level = null, equipment = null, limit = 4 } = options;
  const maxValgus = Math.max(riskData.leftValgus || 0, riskData.rightValgus || 0);
  const avgFlex = riskData.avgKneeFlexion || 120;
  const asym = riskData.asymmetry || 0;
  const feedbacksText = (riskData.feedbacks || []).join(' ').toLowerCase();

  const targetMuscles = new Set();
  if (maxValgus >= 10 || feedbacksText.includes('valgus') || feedbacksText.includes('cave')) {
    targetMuscles.add('Abductors');
    targetMuscles.add('Glutes');
  }
  if (avgFlex > 130 || feedbacksText.includes('stiff') || feedbacksText.includes('depth')) {
    targetMuscles.add('Quadriceps');
    targetMuscles.add('Hamstrings');
  }
  if (feedbacksText.includes('trunk') || feedbacksText.includes('back') || feedbacksText.includes('lean')) {
    targetMuscles.add('Lower Back');
    targetMuscles.add('Abdominals');
  }
  if (asym >= 15 || feedbacksText.includes('asymmetry')) {
    targetMuscles.add('Glutes');
    targetMuscles.add('Quadriceps');
  }
  if (targetMuscles.size === 0) {
    targetMuscles.add('Quadriceps');
    targetMuscles.add('Glutes');
    targetMuscles.add('Abdominals');
  }

  let pool = CURATED_GYM_EXERCISES.filter((ex) => targetMuscles.has(ex.bp));
  if (level) {
    const lvlFiltered = pool.filter((ex) => ex.lvl === level);
    if (lvlFiltered.length >= limit) pool = lvlFiltered;
  }
  if (equipment) {
    const eqFiltered = pool.filter((ex) => ex.eq === equipment);
    if (eqFiltered.length >= 1) pool = eqFiltered;
  }

  // Pick diverse body parts sorted by rating
  const picked = [];
  const usedTitles = new Set();
  const sorted = pool.slice().sort((a, b) => b.rt - a.rt);
  for (const ex of sorted) {
    if (usedTitles.has(ex.t)) continue;
    usedTitles.add(ex.t);
    picked.push({
      title: ex.t,
      bodyPart: ex.bp,
      equipment: ex.eq,
      level: ex.lvl,
      type: ex.ty,
      rating: ex.rt,
      protocol: ex.pr,
      description: ex.d
    });
    if (picked.length >= limit) break;
  }

  return picked;
}
`;

fs.writeFileSync(OUT_PATH, outContent, 'utf8');
console.log('Trained Gym ML Model:', JSON.stringify(metrics, null, 2));
console.log('Curated exercises exported:', curatedExercises.length);
console.log('Bundle size (KB):', (Buffer.byteLength(outContent, 'utf8') / 1024).toFixed(1));
