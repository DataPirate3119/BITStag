/**
 * Resize and re-encode an image in the browser before upload.
 * Re-encoding through a canvas drops all metadata, including EXIF and GPS.
 */
export async function toWebp(file: File, maxSide = 640, quality = 0.85): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif|gif)$/.test(file.type)) {
    throw new Error("Pick a JPG, PNG or WebP image.");
  }
  if (file.size > 20 * 1024 * 1024) throw new Error("That image is over 20 MB. Pick a smaller one.");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not process the image.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob || blob.type !== "image/webp") throw new Error("Your browser could not convert the image. Try another one.");
  return blob;
}
