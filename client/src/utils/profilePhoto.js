import { FIELD_LIMITS, validateUploadFile } from './validationRules';

const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_EDGE = 1024;

export async function prepareProfilePhoto(file) {
  const error = validateUploadFile(file, { maxBytes: MAX_SOURCE_BYTES });
  if (error) throw new Error(error);
  if (file.size <= FIELD_LIMITS.PROFILE_IMAGE_MAX_BYTES) return file;

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not resize the profile photo.');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    if (!blob || blob.size > FIELD_LIMITS.PROFILE_IMAGE_MAX_BYTES) {
      throw new Error('Could not compress the profile photo.');
    }
    const ext = blob.type === 'image/webp' ? 'webp' : 'png';
    return new File([blob], 'profile.' + ext, { type: blob.type });
  } finally {
    bitmap.close();
  }
}
