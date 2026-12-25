// Shared validation rules for VIT Pune Lost & Found

export const VIT_EMAIL_REGEX = /^[a-zA-Z]+[.][a-zA-Z0-9]+@vit[.]edu$/;
export const MATCH_THRESHOLD = 85; // Strict: score must be > 85

export const CATEGORIES = [
  'ID Card / College Pass',
  'Phone / Smartphone',
  'Earbuds / Headphones',
  'Laptop / Tablet',
  'Wallet / Purse',
  'Keys / Keychain',
  'Bag / Backpack',
  'Charger / Power Bank',
  'Water Bottle / Flask',
  'Watch / Smartband',
  'Spectacles / Sunglasses',
  'Calculator / Lab Gear',
  'Books / Notebook',
  'Umbrella / Jacket',
  'Other',
];

export const CAMPUS_LOCATIONS = [
  'Bibwewadi - Main Building',
  'Bibwewadi - Central Library / Reading Hall',
  'Bibwewadi - Canteen / Cafeteria',
  'Bibwewadi - Auditorium / Sharad Arena',
  'Bibwewadi - Engineering Labs / Workshop',
  'Bibwewadi - Classrooms / Seminar Hall',
  'Bibwewadi - Sports Ground / Gymkhana',
  'Bibwewadi - Parking Area',
  'Bibwewadi - Main Gate / Security Desk',
  'Kondhwa Campus - Academic Block',
  'Kondhwa Campus - Canteen / Library',
  'Kondhwa Campus - Parking / Gate',
  'Other Campus Spot',
];

export function isValidVitEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 120) return false;
  return VIT_EMAIL_REGEX.test(trimmed);
}

export function extractPrnFromEmail(email) {
  if (!isValidVitEmail(email)) return '';
  const local = email.trim().toLowerCase().split('@')[0];
  return local.split('.')[1] || '';
}

export function extractFirstNameFromEmail(email) {
  if (!isValidVitEmail(email)) return 'Student';
  const local = email.trim().toLowerCase().split('@')[0];
  const raw = local.split('.')[0] || 'student';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function cleanText(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function cleanMultiline(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

export function validateReportPayload(body) {
  const errors = [];
  const type = cleanText(body?.type, 10).toLowerCase();
  if (type !== 'lost' && type !== 'found') {
    errors.push('Report type must be either "lost" or "found".');
  }

  const category = cleanText(body?.category, 60);
  if (!category || !CATEGORIES.includes(category)) {
    errors.push('Please select a valid item category.');
  }

  const title = cleanText(body?.title, 100);
  if (title.length < 3) {
    errors.push('Item title must be at least 3 characters.');
  }

  const brand = cleanText(body?.brand || '', 60);

  const color = cleanText(body?.color, 40);
  if (color.length < 2) {
    errors.push('Please specify the primary color.');
  }

  const campusLocation = cleanText(body?.campusLocation, 100);
  if (!campusLocation || !CAMPUS_LOCATIONS.includes(campusLocation)) {
    errors.push('Please select a valid VIT Pune campus location.');
  }

  const locationDetail = cleanText(body?.locationDetail || '', 160);

  const eventDate = cleanText(body?.eventDate, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    errors.push('Please provide a valid date (YYYY-MM-DD).');
  }

  const approxTime = cleanText(body?.approxTime || '', 40);

  const description = cleanMultiline(body?.description, 1200);
  if (description.length < 10) {
    errors.push('Please provide at least 10 characters describing the item.');
  }

  const uniqueMark = cleanMultiline(body?.uniqueMark, 400);
  if (uniqueMark.length < 4) {
    errors.push(
      'Please add a private identifying detail (e.g., scratch, sticker, engraving, wallpaper, initials) to prevent fake claims.'
    );
  }

  let photoDataUrl = '';
  if (typeof body?.photoDataUrl === 'string' && body.photoDataUrl.trim().length > 0) {
    const rawPhoto = body.photoDataUrl.trim();
    const safePhotoRegex = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
    if (rawPhoto.length > 350000) {
      errors.push('Attached photo is too large. Please upload a smaller image.');
    } else if (!safePhotoRegex.test(rawPhoto)) {
      errors.push('Only JPG, PNG, or WebP images are allowed.');
    } else {
      photoDataUrl = rawPhoto;
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    data: {
      type,
      category,
      title,
      brand,
      color,
      campusLocation,
      locationDetail,
      eventDate,
      approxTime,
      description,
      uniqueMark,
      photoDataUrl,
    },
  };
}
