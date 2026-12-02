/**
 * Resizes and center-crops a user-selected image file in an offscreen canvas
 * so avatars and custom game covers stay ultra-lightweight in local JSON storage.
 */
export function resizeImageFileToDataUrl(
  file: File,
  targetWidth: number,
  targetHeight: number,
  quality = 0.86
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas context unavailable."));
          return;
        }

        // Center-crop cover fit
        const targetRatio = targetWidth / targetHeight;
        const imgRatio = img.width / img.height;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;

        if (imgRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetRatio;
          sy = (img.height - sh) / 2;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

        const dataUrl = canvas.toDataURL("image/webp", quality);
        resolve(
          dataUrl.startsWith("data:image/webp")
            ? dataUrl
            : canvas.toDataURL("image/jpeg", quality)
        );
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
