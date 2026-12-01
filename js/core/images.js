// Фото: 1280px уходит в Gemini и живёт только в памяти; в историю и облако — миниатюры 360px.
import { uid } from './model.js';

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    img.src = src;
  });
}

function draw(img, maxDim, quality) {
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const full = draw(img, 1280, 0.8);
    return { id: uid('ph'), mimeType: 'image/jpeg', base64: full.split(',')[1], full, thumb: draw(img, 360, 0.65) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function shrinkDataUrl(dataUrl) {
  try {
    return draw(await loadImage(dataUrl), 360, 0.65);
  } catch {
    return dataUrl;
  }
}
