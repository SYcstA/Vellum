const SIDE = 400;

/** The middle square of a JPEG, PNG or WebP image, small enough to keep. Rust has checked what kind it is and how large. */
export async function smallCopy(image: ArrayBuffer): Promise<Blob> {
  const full = await createImageBitmap(new Blob([image])).catch(() => { throw "This image is damaged"; });
  try {
    const side = Math.min(full.width, full.height), to = Math.min(side, SIDE);
    const canvas = new OffscreenCanvas(to, to);
    const c = canvas.getContext("2d")!;
    c.imageSmoothingQuality = "high";
    c.drawImage(full, (full.width - side) / 2, (full.height - side) / 2, side, side, 0, 0, to, to);
    return await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
  } finally {
    full.close();
  }
}
