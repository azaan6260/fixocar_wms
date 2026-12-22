/**
 * Memory-efficient image compression utility.
 * - Uses createImageBitmap (with EXIF orientation support) and frees GPU/RAM immediately via .close()
 * - Encodes as WebP when supported (typically 30-50% smaller than JPEG at equivalent visual quality),
 *   falling back to JPEG automatically
 * - Never substitutes fake stock images on error
 */

let cachedWebpSupport: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export function getPreferredImageMime(requested?: 'image/webp' | 'image/jpeg' | 'image/png'): 'image/webp' | 'image/jpeg' | 'image/png' {
  if (requested === 'image/png' || requested === 'image/jpeg') return requested;
  return supportsWebpEncoding() ? 'image/webp' : 'image/jpeg';
}

export async function compressImageToBlob(
  file: File | Blob,
  options: {
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    mimeType?: 'image/webp' | 'image/jpeg' | 'image/png';
  } = {}
): Promise<{
  blob: Blob;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  width: number;
  height: number;
  mimeType: string;
}> {
  const maxWidth = options.maxWidth ?? 1280;
  const maxHeight = options.maxHeight ?? 1280;
  const quality = options.quality ?? 0.78;
  const mimeType = getPreferredImageMime(options.mimeType);
  const originalSize = file.size;

  // Prefer createImageBitmap to avoid duplicating the full base64 file in JS heap memory
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image'
      } as ImageBitmapOptions);
    } catch {
      bitmap = await createImageBitmap(file).catch(() => null);
    }

    if (bitmap) {
      try {
        let width = bitmap.width || 1280;
        let height = bitmap.height || 960;
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return {
            blob: file,
            originalSize,
            compressedSize: originalSize,
            compressionRatio: 0,
            width,
            height,
            mimeType: file.type || mimeType
          };
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, width, height);

        const encoded = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((b) => resolve(b), mimeType, quality);
        });

        // Release backing store immediately on low-memory mobile WebViews
        canvas.width = 0;
        canvas.height = 0;

        if (!encoded) {
          return {
            blob: file,
            originalSize,
            compressedSize: originalSize,
            compressionRatio: 0,
            width,
            height,
            mimeType: file.type || mimeType
          };
        }

        const effectiveBlob = encoded.size < originalSize ? encoded : file;
        const compressedSize = effectiveBlob.size;
        const compressionRatio = originalSize > 0
          ? Math.max(0, Math.round(((originalSize - compressedSize) / originalSize) * 100))
          : 0;

        return {
          blob: effectiveBlob,
          originalSize,
          compressedSize,
          compressionRatio,
          width,
          height,
          mimeType: effectiveBlob.type || mimeType
        };
      } finally {
        bitmap.close();
      }
    }
  }

  // Fallback for browsers without createImageBitmap
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unsupported or unreadable image format'));
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width || 1280;
    let height = img.naturalHeight || img.height || 960;
    if (width > maxWidth || height > maxHeight) {
      const ratio = Math.min(maxWidth / width, maxHeight / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: file,
        originalSize,
        compressedSize: originalSize,
        compressionRatio: 0,
        width,
        height,
        mimeType: file.type || mimeType
      };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    const encoded = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), mimeType, quality);
    });

    canvas.width = 0;
    canvas.height = 0;

    if (!encoded) {
      throw new Error('Image compression failed');
    }

    const effectiveBlob = encoded.size < originalSize ? encoded : file;
    const compressedSize = effectiveBlob.size;
    const compressionRatio = originalSize > 0
      ? Math.max(0, Math.round(((originalSize - compressedSize) / originalSize) * 100))
      : 0;

    return {
      blob: effectiveBlob,
      originalSize,
      compressedSize,
      compressionRatio,
      width,
      height,
      mimeType: effectiveBlob.type || mimeType
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode compressed image'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Legacy helper preserved for components that explicitly need a compressed data URL.
 * Prefer compressImageToBlob() + Storage upload for persistent records.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 1024,
  maxHeight = 1024,
  quality = 0.76
): Promise<string> {
  if (!file) return '';
  try {
    const res = await compressImageToBlob(file, { maxWidth, maxHeight, quality });
    return await blobToDataUrl(res.blob);
  } catch (err) {
    console.warn('[imageCompressor] Failed to compress image:', err);
    return '';
  }
}
