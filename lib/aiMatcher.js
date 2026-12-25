// Hybrid AI Matching Engine for VIT Pune Lost & Found
// Supports optional Gemini semantic scoring via GEMINI_API_KEY, plus a high-precision
// built-in multi-signal semantic & attribute matcher so matching (>85%) works out of the box.

import { MATCH_THRESHOLD } from './validation.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with',
  'my', 'i', 'me', 'is', 'was', 'were', 'it', 'this', 'that', 'near', 'from',
  'have', 'has', 'had', 'very', 'some', 'lost', 'found', 'item', 'please', 'help',
  'around', 'there', 'here', 'which', 'like', 'been', 'also', 'inside', 'outside',
]);

const SYNONYM_GROUPS = [
  ['earbuds', 'airdopes', 'airpods', 'buds', 'tws', 'earphones', 'pods', 'headphones', 'headset', 'neckband'],
  ['phone', 'smartphone', 'mobile', 'cellphone', 'iphone', 'android', 'handset'],
  ['wallet', 'purse', 'billfold', 'pouch', 'cardholder'],
  ['icard', 'id', 'idcard', 'identity', 'pass', 'badge', 'lanyard'],
  ['spectacles', 'glasses', 'specs', 'eyeglasses', 'goggles', 'sunglasses', 'shades', 'frame'],
  ['bag', 'backpack', 'rucksack', 'sack', 'knapsack', 'satchel', 'laptopbag'],
  ['bottle', 'flask', 'sipper', 'milton', 'cello', 'tumbler', 'hydro'],
  ['charger', 'adapter', 'cable', 'wire', 'cord', 'powerbank', 'typec', 'usbc'],
  ['watch', 'smartwatch', 'smartband', 'band', 'fitbit', 'tracker', 'wristwatch'],
  ['calculator', 'calc', 'casio', 'scientific'],
  ['book', 'notebook', 'register', 'notes', 'textbook', 'journal', 'diary'],
  ['keys', 'key', 'keychain', 'keyring', 'fob', 'scooty', 'bike'],
  ['laptop', 'notebook', 'macbook', 'ultrabook', 'tablet', 'ipad', 'tab'],
  ['black', 'matteblack', 'charcoal', 'jetblack', 'dark', 'obsidian'],
  ['blue', 'navy', 'darkblue', 'skyblue', 'cobalt', 'indigo', 'royal'],
  ['white', 'offwhite', 'ivory', 'cream', 'pearl'],
  ['grey', 'gray', 'silver', 'metallic', 'ash', 'graphite', 'spacegrey'],
  ['red', 'maroon', 'crimson', 'burgundy', 'ruby'],
  ['green', 'olive', 'emerald', 'mint', 'teal', 'lime'],
  ['yellow', 'gold', 'golden', 'amber', 'mustard'],
  ['pink', 'rose', 'rosegold', 'magenta'],
  ['purple', 'violet', 'lavender'],
  ['brown', 'tan', 'leather', 'beige', 'khaki', 'coffee'],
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

function normalizeToken(token) {
  const clean = token.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return '';
  if (SYNONYM_MAP.has(clean)) return SYNONYM_MAP.get(clean);
  if (clean.length > 4 && clean.endsWith('s') && !clean.endsWith('ss')) {
    const singular = clean.slice(0, -1);
    if (SYNONYM_MAP.has(singular)) return SYNONYM_MAP.get(singular);
    return singular;
  }
  return clean;
}

function tokenize(text) {
  if (!text) return [];
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map(normalizeToken)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function diceBigrams(strA, strB) {
  const a = (strA || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const b = (strB || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!a && !b) return 0;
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
      matched += bestFuzzy * 0.9;
    }
  }

  const recallA = matched / setA.size;
  const recallB = matched / setB.size;
  // Harmonic-blended score rewards strong mutual overlap without punishing a slightly longer description
  if (recallA + recallB === 0) return 0;
  const f1 = (2 * recallA * recallB) / (recallA + recallB);
  const maxRecall = Math.max(recallA, recallB);
  return Math.min(1, f1 * 0.72 + maxRecall * 0.28);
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
  const a = (brandA || '').trim().toLowerCase();
  const b = (brandB || '').trim().toLowerCase();

  if (a && b) {
    const exact = diceBigrams(a, b);
    const tokSim = tokenSimilarity(tokenize(a), tokenize(b));
    return Math.max(exact, tokSim);
  }
  // Check if brand appears inside the other report's title/description
  if (a && tokenize(fallbackTextB).includes(normalizeToken(a))) return 0.9;
  if (b && tokenize(fallbackTextA).includes(normalizeToken(b))) return 0.9;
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
  // Category compatibility gate
  let categoryScore = 0;
  const catPair = `${lostReport.category}::${foundReport.category}`;
  if (lostReport.category === foundReport.category) {
    categoryScore = 1.0;
  } else if (COMPATIBLE_CATEGORIES.has(catPair)) {
    categoryScore = 0.68;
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
  const contentScore = Math.min(1, titleSim * 0.42 + descSim * 0.33 + crossSim * 0.25);

  const secretTokensLost = tokenize(lostReport.uniqueMark);
  const secretTokensFound = tokenize(foundReport.uniqueMark);
  const secretDirect = tokenSimilarity(secretTokensLost, secretTokensFound);
  const secretVsAllA = tokenSimilarity(secretTokensLost, tokenize(`${foundFullText} ${foundReport.uniqueMark}`));
  const secretVsAllB = tokenSimilarity(secretTokensFound, tokenize(`${lostFullText} ${lostReport.uniqueMark}`));
  const secretScore = Math.min(1, secretDirect * 0.68 + Math.max(secretVsAllA, secretVsAllB) * 0.32);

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

  // Authenticity confidence boost only when no hard guardrail fails
  if (
    categoryScore === 1 &&
    colorScore >= 0.8 &&
    brandScore >= 0.8 &&
    secretScore >= 0.72 &&
    contentScore >= 0.55 &&
    dateScore > 0.1
  ) {
    finalScore = Math.max(finalScore, 88);
  }

  // Hard anti-fake-claim guardrails (always enforced last):
  // 1. Incompatible categories cannot trigger a high-confidence match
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
  if (breakdown.category === 100) highlights.push(`same category (${lostReport.category})`);
  if (breakdown.color >= 85) highlights.push('matching color');
  if (breakdown.brand >= 80 && (lostReport.brand || foundReport.brand)) highlights.push('matching brand/model');
  if (breakdown.uniqueDetail >= 65) highlights.push('strong match on private identifying detail');
  if (breakdown.location >= 70) highlights.push('same or nearby VIT Pune zone');
  if (breakdown.timeline >= 80) highlights.push('consistent lost/found dates');

  const matchReason = highlights.length
    ? `Matched with ${finalScore}% confidence based on ${highlights.join(', ')}.`
    : `Overall similarity scored ${finalScore}% across item attributes and description.`;

  return {
    score: finalScore,
    matchEngine: 'VIT Find AI Semantic Matcher',
    matchReason,
    breakdown,
  };
}

async function computeGeminiMatch(lostReport, foundReport, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = `You are a strict anti-fake-claim Lost & Found verification engine for VIT Pune campus.
Compare the LOST item report and FOUND item report below and return ONLY valid JSON with no markdown fences:
{
  "score": <number 0-100, be strict: only score > 85 when the two reports very likely refer to the exact same physical item>,
  "matchReason": "<one concise sentence explaining why it matched or did not match without quoting sensitive secrets verbatim>",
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
  if (geminiKey && heuristic.score >= 50) {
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
