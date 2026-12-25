// Hybrid AI Matching Engine for VIT Pune Lost & Found
// 1. Built-in AI Topic & Semantic Matcher (works 100% free out of the box with zero API keys):
//    - Unicode NFKC normalization (handles bold/italic/styled fonts, accents, smart punctuation)
//    - Topic/main-point extraction (item type, brand, model numbers, color, mark themes)
//    - Synonym + college-slang grouping + lightweight stemming + fuzzy Dice bigram matching
//    - Strict hard anti-fake-claim guardrails enforced last
// 2. Optional Gemini 2.0 Flash semantic scoring whenever GEMINI_API_KEY is configured.

import { MATCH_THRESHOLD } from './validation.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'my', 'i', 'me', 'is', 'am', 'are', 'was', 'were', 'it', 'its', 'this', 'that',
  'these', 'those', 'near', 'from', 'by', 'as', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'very', 'some', 'any', 'just',
  'lost', 'found', 'item', 'thing', 'stuff', 'object', 'belonging', 'belongings',
  'please', 'help', 'around', 'there', 'here', 'which', 'what', 'who', 'where',
  'when', 'like', 'also', 'inside', 'outside', 'someone', 'anyone', 'left',
  'forgot', 'dropped', 'kept', 'lying', 'misplaced', 'company', 'product',
  'brand', 'name', 'colour', 'color', 'kind', 'type', 'maybe', 'probably',
  'approx', 'approximately', 'about', 'today', 'yesterday', 'morning',
  'afternoon', 'evening', 'night', 'while', 'during', 'after', 'before',
  'got', 'saw', 'picked', 'missing', 'gone', 'put', 'still', 'looks', 'looking',
  'has', 'have', 'one', 'two', 'very', 'really', 'quite', 'only',
]);

const SYNONYM_GROUPS = [
  // Item core concepts
  ['earbuds', 'airdopes', 'airdope', 'airpods', 'airpod', 'buds', 'bud', 'tws', 'earphones', 'earphone', 'pods', 'pod', 'headphones', 'headphone', 'headset', 'neckband', 'audio', 'bluetooth'],
  ['phone', 'smartphone', 'mobile', 'mob', 'cellphone', 'cell', 'iphone', 'android', 'handset', 'device'],
  ['wallet', 'purse', 'billfold', 'pouch', 'cardholder', 'moneybag'],
  ['icard', 'id', 'idcard', 'identity', 'pass', 'badge', 'lanyard', 'studentcard', 'collegecard', 'buspass'],
  ['spectacles', 'glasses', 'specs', 'spec', 'eyeglasses', 'eyeglass', 'goggles', 'sunglasses', 'shades', 'frame', 'frames', 'chashma'],
  ['bag', 'backpack', 'rucksack', 'sack', 'knapsack', 'satchel', 'laptopbag', 'handbag', 'tote'],
  ['bottle', 'flask', 'sipper', 'milton', 'cello', 'tumbler', 'hydro', 'waterbottle', 'thermos'],
  ['charger', 'adapter', 'adaptor', 'cable', 'wire', 'cord', 'powerbank', 'typec', 'usbc', 'lightning', 'brick'],
  ['watch', 'smartwatch', 'smartband', 'band', 'fitbit', 'tracker', 'wristwatch', 'timepiece'],
  ['calculator', 'calculater', 'calci', 'calcy', 'calc', 'casio', 'scientific', 'fx991ex', 'fx991es', 'fx991ms', 'fx82ms'],
  ['book', 'notebook', 'register', 'notes', 'textbook', 'journal', 'diary', 'copy', 'manual', 'file', 'folder'],
  ['keys', 'key', 'keychain', 'keyring', 'fob', 'scooty', 'bike', 'lock'],
  ['laptop', 'macbook', 'ultrabook', 'tablet', 'ipad', 'tab', 'pc'],
  ['umbrella', 'jacket', 'hoodie', 'sweater', 'coat', 'raincoat', 'cap', 'hat'],
  // Container & parts paraphrases
  ['case', 'box', 'cover', 'shell', 'housing', 'sleeve', 'casing', 'body'],
  ['lid', 'cap', 'flap', 'top', 'closure'],
  // Damage & identifying mark paraphrases
  ['scratch', 'scratched', 'scrape', 'scraped', 'scuff', 'scuffed', 'chip', 'chipped', 'dent', 'dented', 'crack', 'cracked', 'mark', 'marked', 'nick', 'ding', 'damaged', 'tear', 'torn', 'faded', 'peeling'],
  ['sticker', 'decal', 'label', 'patch', 'tape', 'emblem'],
  ['engraving', 'engraved', 'initial', 'initials', 'monogram', 'signature', 'signed', 'written', 'scribbled'],
  ['corner', 'edge', 'border', 'tip'],
  ['small', 'tiny', 'little', 'minor', 'slight', 'mini', 'thin'],
  ['big', 'large', 'huge', 'heavy', 'thick'],
  // Campus location paraphrases
  ['library', 'reading', 'study', 'studyarea', 'readinghall', 'lib'],
  ['table', 'desk', 'bench', 'seat', 'chair', 'counter'],
  ['canteen', 'cafeteria', 'cafe', 'mess', 'food'],
  ['auditorium', 'arena', 'sharad', 'hall'],
  ['parking', 'stand', 'bikestand', 'lot'],
  ['gate', 'entrance', 'security', 'guard'],
  ['lab', 'laboratory', 'workshop', 'computerlab'],
  ['ground', 'gymkhana', 'field', 'court'],
  // Colors
  ['black', 'matteblack', 'charcoal', 'jetblack', 'dark', 'obsidian', 'ebony', 'blk', 'matte'],
  ['blue', 'navy', 'darkblue', 'skyblue', 'cobalt', 'indigo', 'royal', 'azure', 'denim', 'cyan'],
  ['white', 'offwhite', 'ivory', 'cream', 'pearl', 'snow', 'wht'],
  ['grey', 'gray', 'silver', 'metallic', 'ash', 'graphite', 'spacegrey', 'steel', 'chrome'],
  ['red', 'maroon', 'crimson', 'burgundy', 'ruby', 'scarlet', 'wine'],
  ['green', 'olive', 'emerald', 'mint', 'teal', 'lime', 'sage'],
  ['yellow', 'gold', 'golden', 'amber', 'mustard', 'lemon'],
  ['pink', 'rose', 'rosegold', 'magenta', 'peach', 'blush'],
  ['purple', 'violet', 'lavender', 'lilac', 'plum'],
  ['brown', 'tan', 'leather', 'beige', 'khaki', 'coffee', 'chocolate', 'camel', 'bronze'],
  ['orange', 'coral', 'rust'],
  ['transparent', 'clear', 'glass', 'translucent'],
];

// High-level item topics used to verify both reports are actually talking about the same kind of object
const TOPIC_DEFINITIONS = [
  { topic: 'earbuds', tokens: ['earbuds', 'headphones', 'airdopes', 'airpods', 'tws', 'earphones', 'neckband'] },
  { topic: 'calculator', tokens: ['calculator', 'casio', 'scientific'] },
  { topic: 'phone', tokens: ['phone', 'smartphone', 'iphone', 'android'] },
  { topic: 'wallet', tokens: ['wallet', 'purse', 'cardholder'] },
  { topic: 'id_card', tokens: ['icard', 'id', 'idcard', 'identity', 'lanyard', 'buspass'] },
  { topic: 'spectacles', tokens: ['spectacles', 'glasses', 'specs', 'sunglasses', 'goggles'] },
  { topic: 'bottle', tokens: ['bottle', 'flask', 'sipper', 'milton', 'cello', 'tumbler'] },
  { topic: 'charger', tokens: ['charger', 'adapter', 'cable', 'powerbank', 'typec', 'usbc'] },
  { topic: 'watch', tokens: ['watch', 'smartwatch', 'smartband', 'fitbit'] },
  { topic: 'keys', tokens: ['keys', 'key', 'keychain', 'keyring', 'fob'] },
  { topic: 'bag', tokens: ['bag', 'backpack', 'rucksack', 'satchel'] },
  { topic: 'laptop', tokens: ['laptop', 'macbook', 'tablet', 'ipad'] },
  { topic: 'books', tokens: ['book', 'notebook', 'register', 'textbook', 'journal', 'diary'] },
  { topic: 'apparel', tokens: ['umbrella', 'jacket', 'hoodie', 'sweater', 'coat', 'raincoat'] },
];

const SYNONYM_MAP = new Map();
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const word of group) {
    SYNONYM_MAP.set(word, canonical);
  }
}

const LOCATION_CLUSTERS = {
  'Bibwewadi - Main Building': ['Bibwewadi - Main Building', 'Bibwewadi - Classrooms / Seminar Hall', 'Bibwewadi - Engineering Labs / Workshop', 'Bibwewadi - Central Library / Reading Hall'],
  'Bibwewadi - Central Library / Reading Hall': ['Bibwewadi - Central Library / Reading Hall', 'Bibwewadi - Main Building', 'Bibwewadi - Classrooms / Seminar Hall'],
  'Bibwewadi - Canteen / Cafeteria': ['Bibwewadi - Canteen / Cafeteria', 'Bibwewadi - Auditorium / Sharad Arena', 'Bibwewadi - Sports Ground / Gymkhana'],
  'Bibwewadi - Auditorium / Sharad Arena': ['Bibwewadi - Auditorium / Sharad Arena', 'Bibwewadi - Canteen / Cafeteria', 'Bibwewadi - Main Building'],
  'Bibwewadi - Engineering Labs / Workshop': ['Bibwewadi - Engineering Labs / Workshop', 'Bibwewadi - Main Building', 'Bibwewadi - Classrooms / Seminar Hall'],
  'Bibwewadi - Classrooms / Seminar Hall': ['Bibwewadi - Classrooms / Seminar Hall', 'Bibwewadi - Main Building', 'Bibwewadi - Engineering Labs / Workshop'],
  'Bibwewadi - Sports Ground / Gymkhana': ['Bibwewadi - Sports Ground / Gymkhana', 'Bibwewadi - Canteen / Cafeteria', 'Bibwewadi - Parking Area'],
  'Bibwewadi - Parking Area': ['Bibwewadi - Parking Area', 'Bibwewadi - Main Gate / Security Desk', 'Bibwewadi - Sports Ground / Gymkhana'],
  'Bibwewadi - Main Gate / Security Desk': ['Bibwewadi - Main Gate / Security Desk', 'Bibwewadi - Parking Area', 'Bibwewadi - Main Building'],
  'Kondhwa Campus - Academic Block': ['Kondhwa Campus - Academic Block', 'Kondhwa Campus - Canteen / Library'],
  'Kondhwa Campus - Canteen / Library': ['Kondhwa Campus - Canteen / Library', 'Kondhwa Campus - Academic Block', 'Kondhwa Campus - Parking / Gate'],
  'Kondhwa Campus - Parking / Gate': ['Kondhwa Campus - Parking / Gate', 'Kondhwa Campus - Canteen / Library'],
};

const COMPATIBLE_CATEGORIES = new Set([
  'ID Card / College Pass::Wallet / Purse',
  'Wallet / Purse::ID Card / College Pass',
  'Charger / Power Bank::Phone / Smartphone',
  'Phone / Smartphone::Charger / Power Bank',
  'Bag / Backpack::Books / Notebook',
  'Books / Notebook::Bag / Backpack',
]);

// Convert fancy Unicode fonts (bold/italic/script/fullwidth), accents, and symbols into clean ASCII lowercase
export function normalizeUnicodeText(input) {
  if (typeof input !== 'string') return '';
  return input
    .normalize('NFKC')
    .replace(/[\u0300-\u036f]/g, '') // Strip combining diacritics after decomposition if any remain
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/colour/g, 'color')
    .replace(/grey/g, 'gray')
    .replace(/centre/g, 'center')
    .replace(/aluminium/g, 'aluminum')
    .replace(/study\s+area/g, 'studyarea')
    .replace(/reading\s+hall/g, 'readinghall')
    .replace(/id\s*card/g, 'idcard')
    .replace(/i[\s-]*card/g, 'icard')
    .replace(/bus\s*pass/g, 'buspass')
    .replace(/power\s*bank/g, 'powerbank')
    .replace(/air\s*pods?/g, 'airpods')
    .replace(/air\s*dopes?/g, 'airdopes')
    .replace(/type[\s-]*c/g, 'typec')
    .replace(/usb[\s-]*c/g, 'usbc')
    .replace(/water\s*bottle/g, 'waterbottle')
    .replace(/laptop\s*bag/g, 'laptopbag')
    .replace(/bike\s*stand/g, 'bikestand')
    .replace(/fx[\s-]*(\d{2,3})([a-z]{0,2})/g, 'fx$1$2')
    .trim();
}

function stemLight(word) {
  if (word.length <= 3) return word;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4 && !word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 4 && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function normalizeToken(token) {
  const clean = normalizeUnicodeText(token).replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  if (SYNONYM_MAP.has(clean)) return SYNONYM_MAP.get(clean);
  const stemmed = stemLight(clean);
  if (SYNONYM_MAP.has(stemmed)) return SYNONYM_MAP.get(stemmed);
  // Check trailing 'e' restoration (e.g. "scratched" -> "scratch", "chipped" -> "chip")
  if (stemmed.endsWith('pp') || stemmed.endsWith('tt') || stemmed.endsWith('dd') || stemmed.endsWith('gg')) {
    const undoubled = stemmed.slice(0, -1);
    if (SYNONYM_MAP.has(undoubled)) return SYNONYM_MAP.get(undoubled);
    return undoubled;
  }
  return stemmed;
}

function tokenize(text) {
  if (!text) return [];
  const normalized = normalizeUnicodeText(text);
  return normalized
    .split(/[^a-z0-9]+/)
    .map(normalizeToken)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

// Extract specific numeric/alphanumeric product model codes (e.g., "141", "fx991ex", "s23", "15")
function extractModelCodes(text) {
  const normalized = normalizeUnicodeText(text);
  const matches = normalized.match(/\b(?:fx\d{2,3}[a-z]{0,2}|[a-z]{1,2}\d{2,3}[a-z]{0,2}|\d{3,4})\b/g) || [];
  // Filter out years like 2024-2029 so dates inside descriptions never look like conflicting models
  return new Set(matches.filter((m) => !/^202\d$/.test(m)));
}

// Identify the main item topic(s) a student is talking about
export function extractReportTopics(report) {
  const combined = `${report.title || ''} ${report.brand || ''} ${report.description || ''} ${report.category || ''}`;
  const tokenSet = new Set(tokenize(combined));
  const topics = [];
  for (const def of TOPIC_DEFINITIONS) {
    if (def.tokens.some((tok) => tokenSet.has(normalizeToken(tok)))) {
      topics.push(def.topic);
    }
  }
  return topics;
}

function diceBigrams(strA, strB) {
  const a = normalizeUnicodeText(strA).replace(/[^a-z0-9]/g, '');
  const b = normalizeUnicodeText(strB).replace(/[^a-z0-9]/g, '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.92;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    bigramsA.set(g, (bigramsA.get(g) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const count = bigramsA.get(g) || 0;
    if (count > 0) {
      overlap++;
      bigramsA.set(g, count - 1);
    }
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

function tokenSimilarity(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);

  let matched = 0;
  for (const a of setA) {
    if (setB.has(a)) {
      matched += 1;
      continue;
    }
    let bestFuzzy = 0;
    for (const b of setB) {
      if (Math.abs(a.length - b.length) <= 3 && a.length >= 3 && b.length >= 3) {
        const sim = diceBigrams(a, b);
        if (sim > bestFuzzy) bestFuzzy = sim;
      }
    }
    if (bestFuzzy >= 0.72) {
      matched += bestFuzzy * 0.92;
    }
  }

  const recallA = matched / setA.size;
  const recallB = matched / setB.size;
  if (recallA + recallB === 0) return 0;
  const f1 = (2 * recallA * recallB) / (recallA + recallB);
  const maxRecall = Math.max(recallA, recallB);
  return Math.min(1, f1 * 0.68 + maxRecall * 0.32);
}

function scoreColor(colorA, colorB) {
  const tokensA = tokenize(colorA);
  const tokensB = tokenize(colorB);
  if (!tokensA.length || !tokensB.length) return 0.5;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  for (const t of setA) {
    if (setB.has(t)) return 1.0;
  }
  const fuzzy = diceBigrams(tokensA.join(''), tokensB.join(''));
  return fuzzy >= 0.65 ? fuzzy : 0.08;
}

function scoreBrand(brandA, brandB, fallbackTextA, fallbackTextB) {
  const a = normalizeUnicodeText(brandA || '');
  const b = normalizeUnicodeText(brandB || '');

  if (a && b) {
    const exact = diceBigrams(a, b);
    const tokSim = tokenSimilarity(tokenize(a), tokenize(b));
    return Math.max(exact, tokSim);
  }
  // Check if brand appears inside the other report's title/description
  if (a) {
    const normA = normalizeToken(a);
    if (normA && tokenize(fallbackTextB).includes(normA)) return 0.92;
  }
  if (b) {
    const normB = normalizeToken(b);
    if (normB && tokenize(fallbackTextA).includes(normB)) return 0.92;
  }
  if (!a && !b) return 0.72; // Neutral when both omitted
  return 0.45;
}

function scoreLocation(locA, locB, detailA, detailB) {
  if (locA === locB) {
    const detailBonus = detailA && detailB
      ? Math.max(0, tokenSimilarity(tokenize(detailA), tokenize(detailB)) * 0.15)
      : 0;
    return Math.min(1, 0.9 + detailBonus);
  }
  if (locA === 'Other Campus Spot' || locB === 'Other Campus Spot') return 0.5;
  const neighbors = LOCATION_CLUSTERS[locA] || [];
  if (neighbors.includes(locB)) return 0.72;
  const sameCampus =
    (locA.startsWith('Bibwewadi') && locB.startsWith('Bibwewadi')) ||
    (locA.startsWith('Kondhwa') && locB.startsWith('Kondhwa'));
  return sameCampus ? 0.45 : 0.12;
}

function scoreDate(lostDateStr, foundDateStr) {
  const lostMs = Date.parse(lostDateStr);
  const foundMs = Date.parse(foundDateStr);
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 0.6;
  const diffDays = (foundMs - lostMs) / (1000 * 60 * 60 * 24);
  if (diffDays === 0) return 1.0;
  if (diffDays > 0 && diffDays <= 2) return 0.94;
  if (diffDays > 2 && diffDays <= 7) return 0.8;
  if (diffDays > 7 && diffDays <= 14) return 0.62;
  if (diffDays < 0 && diffDays >= -1) return 0.85; // Minor timezone / date recall slip
  if (diffDays < -1 && diffDays >= -3) return 0.45;
  if (diffDays < -3) return 0.05; // Physically unlikely (found long before lost)
  return 0.35;
}

export function computeHeuristicMatch(lostReport, foundReport) {
  const lostTopics = extractReportTopics(lostReport);
  const foundTopics = extractReportTopics(foundReport);
  const sharedTopics = lostTopics.filter((t) => foundTopics.includes(t));

  // Category & Topic compatibility gate
  let categoryScore = 0;
  const catPair = `${lostReport.category}::${foundReport.category}`;
  if (lostReport.category === foundReport.category) {
    categoryScore = 1.0;
  } else if (COMPATIBLE_CATEGORIES.has(catPair)) {
    categoryScore = 0.72;
  } else if (sharedTopics.length > 0) {
    // AI topic rescue: both descriptions clearly talk about the same object topic even if category differed
    categoryScore = 0.82;
  } else if (lostReport.category === 'Other' || foundReport.category === 'Other') {
    categoryScore = 0.52;
  } else {
    categoryScore = 0.0;
  }

  const colorScore = scoreColor(lostReport.color, foundReport.color);

  const lostFullText = `${lostReport.title} ${lostReport.description}`;
  const foundFullText = `${foundReport.title} ${foundReport.description}`;

  const brandScore = scoreBrand(lostReport.brand, foundReport.brand, lostFullText, foundFullText);

  const titleSim = tokenSimilarity(tokenize(lostReport.title), tokenize(foundReport.title));
  const descSim = tokenSimilarity(tokenize(lostReport.description), tokenize(foundReport.description));
  const crossSim = tokenSimilarity(tokenize(lostFullText), tokenize(foundFullText));
  const contentScore = Math.min(1, titleSim * 0.36 + descSim * 0.30 + crossSim * 0.34);

  const secretTokensLost = tokenize(lostReport.uniqueMark);
  const secretTokensFound = tokenize(foundReport.uniqueMark);
  const secretDirect = tokenSimilarity(secretTokensLost, secretTokensFound);
  const secretVsAllA = tokenSimilarity(secretTokensLost, tokenize(`${foundFullText} ${foundReport.uniqueMark}`));
  const secretVsAllB = tokenSimilarity(secretTokensFound, tokenize(`${lostFullText} ${lostReport.uniqueMark}`));
  const secretScore = Math.min(1, secretDirect * 0.68 + Math.max(secretVsAllA, secretVsAllB) * 0.32);

  // Model number agreement vs conflict check (e.g., Airdopes 141 vs 161)
  const lostModels = extractModelCodes(`${lostReport.title} ${lostReport.brand} ${lostReport.description}`);
  const foundModels = extractModelCodes(`${foundReport.title} ${foundReport.brand} ${foundReport.description}`);
  const hasModelConflict =
    lostModels.size > 0 &&
    foundModels.size > 0 &&
    ![...lostModels].some((m) => foundModels.has(m));
  const hasModelMatch =
    lostModels.size > 0 &&
    foundModels.size > 0 &&
    [...lostModels].some((m) => foundModels.has(m));

  const locationScore = scoreLocation(
    lostReport.campusLocation,
    foundReport.campusLocation,
    lostReport.locationDetail,
    foundReport.locationDetail
  );
  const dateScore = scoreDate(lostReport.eventDate, foundReport.eventDate);

  // Weighted total (0–100)
  const weighted =
    categoryScore * 20 +
    colorScore * 12 +
    brandScore * 14 +
    contentScore * 24 +
    secretScore * 18 +
    locationScore * 7 +
    dateScore * 5;

  let finalScore = weighted;

  // Topic + model alignment boost (when both describe the same core item, color, brand, and secret detail)
  if (hasModelMatch && categoryScore >= 0.8 && colorScore >= 0.8 && secretScore >= 0.65) {
    finalScore = Math.max(finalScore, 90);
  } else if (
    categoryScore === 1 &&
    colorScore >= 0.8 &&
    brandScore >= 0.8 &&
    secretScore >= 0.68 &&
    contentScore >= 0.45 &&
    dateScore > 0.1
  ) {
    finalScore = Math.max(finalScore, 88);
  }

  // Hard anti-fake-claim guardrails (always enforced last):
  // 1. Incompatible categories with no shared topic cannot trigger a high-confidence match
  if (categoryScore === 0) {
    finalScore = Math.min(finalScore, 42);
  }
  // 2. Strongly mismatched colors reduce confidence significantly
  if (colorScore <= 0.1) {
    finalScore = Math.min(finalScore, 76);
  }
  // 3. Impossible timeline (found > 3 days before lost)
  if (dateScore <= 0.1) {
    finalScore = Math.min(finalScore, 60);
  }
  // 4. Conflicting explicit product model numbers (e.g., 141 vs 161, fx991ex vs fx82ms)
  if (hasModelConflict) {
    finalScore = Math.min(finalScore, 78);
  }

  finalScore = Math.round(Math.max(0, Math.min(100, finalScore)) * 10) / 10;

  const breakdown = {
    category: Math.round(categoryScore * 100),
    color: Math.round(colorScore * 100),
    brand: Math.round(brandScore * 100),
    description: Math.round(contentScore * 100),
    uniqueDetail: Math.round(secretScore * 100),
    location: Math.round(locationScore * 100),
    timeline: Math.round(dateScore * 100),
  };

  const highlights = [];
  if (sharedTopics.length > 0) highlights.push(`same main topic (${sharedTopics[0].replace('_', ' ')})`);
  if (breakdown.category === 100) highlights.push(`same category (${lostReport.category})`);
  if (breakdown.color >= 85) highlights.push('matching color');
  if (hasModelMatch) highlights.push('matching model number');
  if (breakdown.brand >= 80 && (lostReport.brand || foundReport.brand)) highlights.push('matching brand');
  if (breakdown.uniqueDetail >= 65) highlights.push('strong match on private identifying detail');
  if (breakdown.location >= 70) highlights.push('same or nearby VIT Pune zone');
  if (breakdown.timeline >= 80) highlights.push('consistent lost/found dates');

  const matchReason = highlights.length
    ? `Matched with ${finalScore}% confidence based on ${highlights.join(', ')}.`
    : `Overall similarity scored ${finalScore}% across item attributes and description.`;

  return {
    score: finalScore,
    sharedTopics,
    matchEngine: 'VIT Find AI Topic & Semantic Matcher',
    matchReason,
    breakdown,
  };
}

async function computeGeminiMatch(lostReport, foundReport, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `You are a strict anti-fake-claim Lost & Found verification engine for VIT Pune campus.
Ignore formatting differences (uppercase/lowercase, fancy Unicode fonts, typos, punctuation, slang, or paraphrasing).
Focus on identifying the MAIN TOPIC and whether both students are describing the EXACT SAME physical object.
Return ONLY valid JSON with no markdown fences:
{
  "score": <number 0-100, be strict: only score > 85 when the two reports very likely refer to the exact same physical item>,
  "matchReason": "<one concise sentence naming the detected topic and why it matched or did not match, without quoting sensitive secrets verbatim>",
  "breakdown": {
    "category": <0-100>,
    "color": <0-100>,
    "brand": <0-100>,
    "description": <0-100>,
    "uniqueDetail": <0-100>,
    "location": <0-100>,
    "timeline": <0-100>
  }
}

LOST REPORT:
Category: ${lostReport.category}
Title: ${lostReport.title}
Brand: ${lostReport.brand || 'Not specified'}
Color: ${lostReport.color}
Campus Location: ${lostReport.campusLocation} (${lostReport.locationDetail || 'No extra spot'})
Date: ${lostReport.eventDate} ${lostReport.approxTime || ''}
Description: ${lostReport.description}
Private Unique Identifying Mark: ${lostReport.uniqueMark}

FOUND REPORT:
Category: ${foundReport.category}
Title: ${foundReport.title}
Brand: ${foundReport.brand || 'Not specified'}
Color: ${foundReport.color}
Campus Location: ${foundReport.campusLocation} (${foundReport.locationDetail || 'No extra spot'})
Date: ${foundReport.eventDate} ${foundReport.approxTime || ''}
Description: ${foundReport.description}
Private Unique Identifying Mark: ${foundReport.uniqueMark}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API returned ${res.status}`);
  }
  const payload = await res.json();
  const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(rawText);
  const score = Math.round(Math.max(0, Math.min(100, Number(parsed.score) || 0)) * 10) / 10;
  return {
    score,
    matchEngine: 'VIT Find AI (Gemini Verified)',
    matchReason: String(parsed.matchReason || '').slice(0, 500) || `Matched at ${score}% confidence.`,
    breakdown: {
      category: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.category) || 0))),
      color: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.color) || 0))),
      brand: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.brand) || 0))),
      description: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.description) || 0))),
      uniqueDetail: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.uniqueDetail) || 0))),
      location: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.location) || 0))),
      timeline: Math.round(Math.max(0, Math.min(100, Number(parsed.breakdown?.timeline) || 0))),
    },
  };
}

export async function scoreReportPair(lostReport, foundReport) {
  const heuristic = computeHeuristicMatch(lostReport, foundReport);
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey && (heuristic.score >= 40 || heuristic.sharedTopics.length > 0)) {
    try {
      return await computeGeminiMatch(lostReport, foundReport, geminiKey);
    } catch (err) {
      console.warn('Gemini scoring fallback to built-in matcher:', err.message);
    }
  }
  return heuristic;
}

export function meetsMatchThreshold(score) {
  // Strictly greater than 85% per VIT Pune anti-fake-claim requirement
  return Number(score) > MATCH_THRESHOLD;
}
