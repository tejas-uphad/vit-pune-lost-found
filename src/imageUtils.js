// Client-side optional photo validator & compressor for VIT Find.
// Compresses phone/laptop photos in the browser to compact JPEG (<= 900px, <= ~240 KB)
// so uploads are instant, private, and fit cleanly inside database free-tier limits.

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_DIMENSION = 900;
const MAX_ENCODED_CHARS = 340000; // ~250 KB raw JPEG bytes

export function formatByteSize(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  const base64Part = dataUrl.split(',')[1] || '';
  const approxBytes = Math.round((base64Part.length * 3) / 4);
  if (approxBytes < 1024) return `${approxBytes} B`;
  return `${Math.round(approxBytes / 1024)} KB`;
}

export async function compressPhotoFile(file) {
  if (!file) return '';
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Please choose an image smaller than 15 MB.');
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('The selected file is not a valid image.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing is not supported in this browser.');

  // Try progressively tighter compression until within MAX_ENCODED_CHARS
  const attempts = [
    { maxDim: MAX_DIMENSION, quality: 0.78 },
    { maxDim: 760, quality: 0.68 },
    { maxDim: 620, quality: 0.58 },
    { maxDim: 480, quality: 0.5 },
  ];

  for (const { maxDim, quality } of attempts) {
    let { width, height } = img;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed.length <= MAX_ENCODED_CHARS) {
      return compressed;
    }
  }

  throw new Error('This photo is still too large after compression. Please try a simpler/cropped photo.');
}
