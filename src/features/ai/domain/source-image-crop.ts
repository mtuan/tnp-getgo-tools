export type PixelCrop = { x: number; y: number; width: number; height: number };
export type PixelSize = { width: number; height: number };

export function normalizedSourceImageCrop(
  bbox: number[],
  size: { width: number; height: number },
): PixelCrop {
  if (bbox.length !== 4 || bbox.some(value => !Number.isFinite(value)))
    throw new Error("An extracted-image crop must contain four finite coordinates.");
  const [x0, y0, x1, y1] = bbox;
  if (!(0 <= x0 && x0 < x1 && x1 <= 1000 && 0 <= y0 && y0 < y1 && y1 <= 1000))
    throw new Error("An extracted-image crop must use the 0–1000 image coordinate scale.");
  if (!Number.isInteger(size.width) || !Number.isInteger(size.height) || size.width < 1 || size.height < 1)
    throw new Error("The extracted image has invalid dimensions.");
  const left = Math.floor(x0 * size.width / 1000);
  const top = Math.floor(y0 * size.height / 1000);
  const right = Math.ceil(x1 * size.width / 1000);
  const bottom = Math.ceil(y1 * size.height / 1000);
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.min(size.width, right) - left),
    height: Math.max(1, Math.min(size.height, bottom) - top),
  };
}

export function sourceImageDisplaySize(
  pixelSize: PixelSize,
  pdfBounds: number[],
  normalizedCrop: number[] = [0, 0, 1000, 1000],
): PixelSize {
  if (pdfBounds.length !== 4 || pdfBounds.some(value => !Number.isFinite(value))) return pixelSize;
  const [left, top, right, bottom] = pdfBounds;
  const [cropLeft, cropTop, cropRight, cropBottom] = normalizedCrop;
  const boundsWidth = right - left;
  const boundsHeight = bottom - top;
  const cropWidth = cropRight - cropLeft;
  const cropHeight = cropBottom - cropTop;
  if (boundsWidth <= 0 || boundsHeight <= 0 || cropWidth <= 0 || cropHeight <= 0) return pixelSize;
  const displayAspect = (boundsWidth / boundsHeight) * (cropWidth / cropHeight);
  const width = Math.max(1, Math.round(pixelSize.height * displayAspect));
  return Math.abs(width / pixelSize.width - 1) < 0.01 ? pixelSize : { width, height: pixelSize.height };
}
