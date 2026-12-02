export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_ORIGINAL_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_OPTIMIZED_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB (server limit)

export const IMAGE_COMPRESSION_PRESETS = {
  photo: {
    maxWidth: 1200,
    maxHeight: 1200,
    targetBytes: 500 * 1024, // ~500 KB
  },
  banner: {
    maxWidth: 2000,
    maxHeight: 1200,
    targetBytes: 1024 * 1024, // ~1 MB
  },
};

const LOSSY_QUALITY_STEPS = [0.86, 0.78, 0.7, 0.62];
const EMERGENCY_QUALITY_STEP = 0.52;
const DOWNSCALE_FALLBACK_FACTORS = [0.75, 0.55];

const GENERIC_OPTIMIZE_ERROR =
  "Unable to optimize this image. Please try another JPG, PNG or WebP image.";

/**
 * Validates the customer-selected file before decoding or compressing.
 * Does not mutate `file`.
 */
export function validateOriginalImageFile(file) {
  if (!file || typeof file === "string" || typeof file.size !== "number" || file.size <= 0) {
    return {
      valid: false,
      error: "Please select a valid JPG, PNG, or WebP image.",
    };
  }

  const mimeType = typeof file.type === "string" ? file.type.toLowerCase().trim() : "";
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeType)) {
    return {
      valid: false,
      error: "Invalid file type. Only JPG, PNG, and WebP images are allowed.",
    };
  }

  if (file.size > MAX_ORIGINAL_IMAGE_BYTES) {
    return {
      valid: false,
      error: "This image is larger than the 20 MB upload limit.",
    };
  }

  return { valid: true, mimeType };
}

/**
 * Validates an optimized File before sending it to the upload API.
 */
export function validateOptimizedImageFile(file) {
  if (!file || typeof file.size !== "number" || file.size <= 0) {
    return { valid: false, error: GENERIC_OPTIMIZE_ERROR };
  }

  const mimeType = typeof file.type === "string" ? file.type.toLowerCase().trim() : "";
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(mimeType)) {
    return { valid: false, error: GENERIC_OPTIMIZE_ERROR };
  }

  if (file.size >= MAX_OPTIMIZED_IMAGE_BYTES) {
    return { valid: false, error: GENERIC_OPTIMIZE_ERROR };
  }

  return { valid: true, mimeType };
}

/**
 * Computes scaled dimensions that fit within `maxWidth` x `maxHeight`
 * while preserving aspect ratio and never upscaling.
 */
export function computeScaledDimensions(width, height, maxWidth, maxHeight) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(maxWidth) ||
    !Number.isFinite(maxHeight) ||
    maxWidth <= 0 ||
    maxHeight <= 0
  ) {
    return null;
  }

  if (width <= maxWidth && height <= maxHeight) {
    return {
      width: Math.round(width),
      height: Math.round(height),
      resized: false,
    };
  }

  const scale = Math.min(maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/**
 * Scans RGBA pixel buffer to determine whether any pixel has alpha < 255.
 */
export function hasImageTransparency(rgbaPixels) {
  if (!rgbaPixels || typeof rgbaPixels.length !== "number") {
    return false;
  }
  for (let i = 3; i < rgbaPixels.length; i += 4) {
    if (rgbaPixels[i] < 255) {
      return true;
    }
  }
  return false;
}

function getExtensionForMime(mimeType) {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

function buildRenamedFileName(originalName, outputMime) {
  const ext = getExtensionForMime(outputMime);
  const raw = typeof originalName === "string" && originalName.trim() ? originalName.trim() : "image";
  const base = raw.replace(/\.[^/.]+$/, "") || "image";
  return `${base}.${ext}`;
}

function createOutputFile(blob, originalName, outputMime) {
  const fileName = buildRenamedFileName(originalName, outputMime);
  return new File([blob], fileName, {
    type: outputMime,
    lastModified: Date.now(),
  });
}

/**
 * Default browser Canvas + ImageBitmap/Image codec.
 * Always revokes temporary object URLs and resets canvas buffers on cleanup.
 */
function createBrowserImageCodec() {
  return {
    async decode(file) {
      if (typeof window === "undefined" || typeof document === "undefined") {
        throw new Error("Browser image decoding is unavailable.");
      }

      if (typeof createImageBitmap === "function") {
        try {
          const bitmap = await createImageBitmap(file);
          return {
            width: bitmap.width,
            height: bitmap.height,
            drawTo: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
            release: () => {
              try {
                bitmap.close?.();
              } catch {}
            },
          };
        } catch {
          // Fall through to HTMLImageElement + object URL fallback
        }
      }

      const objectUrl = URL.createObjectURL(file);
      let released = false;
      const revokeOnce = () => {
        if (!released) {
          released = true;
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {}
        }
      };

      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Image load failed."));
          el.src = objectUrl;
        });

        // Revoke object URL as soon as image pixels are decoded into memory
        revokeOnce();

        return {
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          drawTo: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
          release: revokeOnce,
        };
      } catch (err) {
        revokeOnce();
        throw err;
      }
    },

    renderAndMeasure(decoded, width, height, inspectAlpha) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        canvas.width = 0;
        canvas.height = 0;
        throw new Error("2D canvas context unavailable.");
      }

      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      decoded.drawTo(ctx, width, height);

      let transparent = false;
      if (inspectAlpha) {
        try {
          const imageData = ctx.getImageData(0, 0, width, height);
          transparent = hasImageTransparency(imageData.data);
        } catch {
          // If pixel inspection fails, conservatively assume transparency to preserve it
          transparent = true;
        }
      }

      return {
        transparent,
        toBlob(mimeType, quality) {
          return new Promise((resolve) => {
            canvas.toBlob(
              (blob) => resolve(blob || null),
              mimeType,
              mimeType === "image/png" ? undefined : quality
            );
          });
        },
        release() {
          canvas.width = 0;
          canvas.height = 0;
        },
      };
    },
  };
}

/**
 * Encodes a rendered surface to WebP if supported, falling back cleanly:
 * - Transparent PNG/WebP falls back to PNG (preserving transparency)
 * - Opaque images fall back to JPEG
 */
async function encodeSurfaceWithAdaptiveQuality(surface, { targetBytes, allowJpegFallback }) {
  // 1. Try WebP first across quality schedule
  let bestBlob = null;
  let webpSupported = true;

  for (const quality of LOSSY_QUALITY_STEPS) {
    const blob = await surface.toBlob("image/webp", quality);
    if (!blob || blob.type !== "image/webp") {
      webpSupported = false;
      break;
    }

    bestBlob = blob;
    if (blob.size <= targetBytes) {
      return blob;
    }
  }

  // If WebP worked and stayed below the hard 5 MB cap, return our quality-floor result
  if (webpSupported && bestBlob) {
    if (bestBlob.size < MAX_OPTIMIZED_IMAGE_BYTES) {
      return bestBlob;
    }
    const emergencyWebp = await surface.toBlob("image/webp", EMERGENCY_QUALITY_STEP);
    if (emergencyWebp && emergencyWebp.type === "image/webp" && emergencyWebp.size < bestBlob.size) {
      return emergencyWebp;
    }
    return bestBlob;
  }

  // 2. Fallback when browser does not support WebP encoding
  if (!allowJpegFallback) {
    return await surface.toBlob("image/png");
  }

  let bestJpeg = null;
  for (const quality of LOSSY_QUALITY_STEPS) {
    const blob = await surface.toBlob("image/jpeg", quality);
    if (!blob || blob.type !== "image/jpeg") {
      break;
    }
    bestJpeg = blob;
    if (blob.size <= targetBytes) {
      return blob;
    }
  }

  if (bestJpeg && bestJpeg.size >= MAX_OPTIMIZED_IMAGE_BYTES) {
    const emergencyJpeg = await surface.toBlob("image/jpeg", EMERGENCY_QUALITY_STEP);
    if (emergencyJpeg && emergencyJpeg.type === "image/jpeg" && emergencyJpeg.size < bestJpeg.size) {
      return emergencyJpeg;
    }
  }

  return bestJpeg;
}

/**
 * Resizes and compresses a JPG, PNG, or WebP File in the browser before upload.
 *
 * @param {File} file
 * @param {"photo"|"banner"|{ maxWidth: number, maxHeight: number, targetBytes: number }} presetOrOptions
 * @param {{ codec?: object }} [runtimeOverrides]
 */
export async function compressImageFile(file, presetOrOptions = "photo", runtimeOverrides = {}) {
  const originalCheck = validateOriginalImageFile(file);
  if (!originalCheck.valid) {
    return { success: false, error: originalCheck.error };
  }

  const preset =
    typeof presetOrOptions === "string"
      ? IMAGE_COMPRESSION_PRESETS[presetOrOptions] || IMAGE_COMPRESSION_PRESETS.photo
      : {
          maxWidth: presetOrOptions?.maxWidth || 1200,
          maxHeight: presetOrOptions?.maxHeight || 1200,
          targetBytes: presetOrOptions?.targetBytes || 500 * 1024,
        };

  const codec = runtimeOverrides?.codec || createBrowserImageCodec();
  let decoded = null;

  try {
    decoded = await codec.decode(file);
    const scaled = computeScaledDimensions(
      decoded.width,
      decoded.height,
      preset.maxWidth,
      preset.maxHeight
    );

    if (!scaled) {
      return { success: false, error: GENERIC_OPTIMIZE_ERROR };
    }

    // Avoid unnecessary re-compression when image is already within target size and dimensions
    if (!scaled.resized && file.size <= preset.targetBytes) {
      return {
        success: true,
        file,
        skipped: true,
        originalSize: file.size,
        optimizedSize: file.size,
        width: scaled.width,
        height: scaled.height,
        outputType: originalCheck.mimeType,
      };
    }

    const inspectAlpha =
      originalCheck.mimeType === "image/png" || originalCheck.mimeType === "image/webp";

    let candidateWidth = scaled.width;
    let candidateHeight = scaled.height;
    let chosenBlob = null;
    let finalWidth = candidateWidth;
    let finalHeight = candidateHeight;

    // Initial pass at target dimensions, plus bounded downscale retries only if still >= 5 MB
    const scaleAttempts = [1, ...DOWNSCALE_FALLBACK_FACTORS];
    for (let i = 0; i < scaleAttempts.length; i++) {
      const factor = scaleAttempts[i];
      candidateWidth = Math.max(1, Math.round(scaled.width * factor));
      candidateHeight = Math.max(1, Math.round(scaled.height * factor));

      let surface = null;
      try {
        surface = codec.renderAndMeasure(decoded, candidateWidth, candidateHeight, inspectAlpha);
        const allowJpegFallback = !surface.transparent;
        const encoded = await encodeSurfaceWithAdaptiveQuality(surface, {
          targetBytes: preset.targetBytes,
          allowJpegFallback,
        });

        if (encoded && ALLOWED_IMAGE_MIME_TYPES.includes(encoded.type)) {
          chosenBlob = encoded;
          finalWidth = candidateWidth;
          finalHeight = candidateHeight;
          if (encoded.size < MAX_OPTIMIZED_IMAGE_BYTES) {
            break;
          }
        }
      } finally {
        surface?.release?.();
      }
    }

    // If not resized and re-encoding enlarged an already-valid file, keep the smaller original
    if (
      !scaled.resized &&
      file.size < MAX_OPTIMIZED_IMAGE_BYTES &&
      (!chosenBlob || chosenBlob.size >= file.size)
    ) {
      return {
        success: true,
        file,
        skipped: true,
        originalSize: file.size,
        optimizedSize: file.size,
        width: scaled.width,
        height: scaled.height,
        outputType: originalCheck.mimeType,
      };
    }

    if (!chosenBlob) {
      return { success: false, error: GENERIC_OPTIMIZE_ERROR };
    }

    const outputFile = createOutputFile(chosenBlob, file.name, chosenBlob.type);
    const optimizedCheck = validateOptimizedImageFile(outputFile);
    if (!optimizedCheck.valid) {
      return { success: false, error: optimizedCheck.error };
    }

    return {
      success: true,
      file: outputFile,
      skipped: false,
      originalSize: file.size,
      optimizedSize: outputFile.size,
      width: finalWidth,
      height: finalHeight,
      outputType: outputFile.type,
    };
  } catch {
    return { success: false, error: GENERIC_OPTIMIZE_ERROR };
  } finally {
    decoded?.release?.();
  }
}

export async function optimizeProfilePhoto(file, runtimeOverrides) {
  return compressImageFile(file, "photo", runtimeOverrides);
}

export async function optimizeBannerImage(file, runtimeOverrides) {
  return compressImageFile(file, "banner", runtimeOverrides);
}
