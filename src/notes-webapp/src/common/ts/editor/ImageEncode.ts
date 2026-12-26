import { size } from "../utils/Size";

/** The longer side of an image put in a note, in pixels: enough for the text in a photo to stay readable. */
const MAX_SIDE = 2048;
const WEBP_QUALITY = 0.4;
/** Where the browser can't write WebP. */
const JPEG_QUALITY = 0.6;
/** How much larger than the lossy encoding a lossless one may be and still be kept: flat colors, a screenshot's text, stay sharp. */
const LOSSLESS_ALLOWANCE = 2;

export interface EncodedImage {
  dataUrl: string;
  /** The image's own size, before base64. */
  bytes: number;
}

/**
 * An image for a note, as a data URL: at most {@link MAX_SIDE} pixels on its longer side, never
 * enlarged, as the WebP or the PNG (see {@link LOSSLESS_ALLOWANCE}). A PNG or GIF within bounds
 * stays as it is if that's smaller: a GIF's animation with it. Re-encoded, an image loses its
 * metadata, a photo's location with it.
 * @throws if the browser can't read it.
 */
export async function encodeImage(file: Blob): Promise<EncodedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, width, height);
    const png = await toBlob(canvas, "image/png");
    let lossless = png;
    if (scale === 1 && (file.type === "image/png" || file.type === "image/gif") && (!lossless || file.size < lossless.size)) lossless = file;
    // Without a WebP encoder, the browser writes a PNG instead: JPEG then, on white, as it has no transparency.
    let lossy = await toBlob(canvas, "image/webp", WEBP_QUALITY);
    if (lossy?.type !== "image/webp") {
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      lossy = await toBlob(canvas, "image/jpeg", JPEG_QUALITY);
    }
    const chosen = lossless && (!lossy || lossless.size <= lossy.size * LOSSLESS_ALLOWANCE) ? lossless : lossy;
    if (!chosen) throw new Error("The image couldn't be encoded.");
    // For now, while the settings are tried out.
    const lossyName = lossy?.type === "image/webp" ? "WebP" : "JPEG";
    console.log("Reading image (" + size(file.size) + ", " + bitmap.width + "×" + bitmap.height + ") to " + width + "×" + height + ": "
      + lossyName + " (" + (lossy ? size(lossy.size) : "failed") + ") and PNG (" + (png ? size(png.size) : "failed") + "), keeping the "
      + (chosen === file ? "original" : chosen === png ? "PNG" : lossyName) + ".");
    return { dataUrl: await dataUrlOf(chosen), bytes: chosen.size };
  } finally {
    bitmap.close();
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
