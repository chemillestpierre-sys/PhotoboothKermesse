import {EventProfile, PhotoboothSettings, PhotoOrientation} from '../types';

export interface BannerLogoSources {
  leftUrl: string | null;
  rightUrl: string | null;
}

const staticLogoImageCache = new Map<
  string,
  Promise<HTMLImageElement | null>
>();

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .catch(() => {})
          .finally(() => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadLogoImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) {
    return Promise.resolve(null);
  }
  if (src.startsWith('blob:') || src.startsWith('data:')) {
    return loadImageElement(src);
  }

  const existing = staticLogoImageCache.get(src);
  if (existing) {
    return existing;
  }

  const promise = loadImageElement(src).then((img) => {
    if (!img) {
      staticLogoImageCache.delete(src);
    }
    return img;
  });

  staticLogoImageCache.set(src, promise);
  return promise;
}

interface DrawBannerOptions {
  photoWidth: number;
  photoHeight: number;
  bannerText: string;
  bannerDate: string;
  showBannerLogos: boolean;
  leftLogo: HTMLImageElement | null;
  rightLogo: HTMLImageElement | null;
}

function drawBannerOnCanvas(
  ctx: CanvasRenderingContext2D,
  options: DrawBannerOptions,
): void {
  const {
    photoWidth,
    photoHeight,
    bannerText,
    bannerDate,
    showBannerLogos,
    leftLogo,
    rightLogo,
  } = options;
  const isLandscape = photoWidth >= photoHeight;
  const bannerHeight = Math.round(photoHeight * 0.14);
  const imageAreaHeight = photoHeight - bannerHeight;

  // Sober white bottom banner (14% of photo height)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, imageAreaHeight, photoWidth, bannerHeight);

  // Subtle top hairline divider
  ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
  ctx.fillRect(0, imageAreaHeight, photoWidth, 2);

  // Left and right logos (80% of banner height, aspect ratio preserved, vertically centered)
  const edgeMarginX = Math.round(bannerHeight * 0.16);
  const logoTargetH = Math.round(bannerHeight * 0.8);
  const maxLogoW = Math.round(photoWidth * 0.22);
  const textGap = Math.round(bannerHeight * 0.16);

  let leftOccupied = 48;
  let rightOccupied = 48;

  if (showBannerLogos && leftLogo) {
    const natW = leftLogo.naturalWidth || 400;
    const natH = leftLogo.naturalHeight || 400;
    const scale = Math.min(maxLogoW / natW, logoTargetH / natH);
    const drawW = natW * scale;
    const drawH = natH * scale;
    const drawX = edgeMarginX;
    const drawY = imageAreaHeight + (bannerHeight - drawH) / 2;
    ctx.drawImage(leftLogo, drawX, drawY, drawW, drawH);
    leftOccupied = edgeMarginX + drawW + textGap;
  }

  if (showBannerLogos && rightLogo) {
    const natW = rightLogo.naturalWidth || 400;
    const natH = rightLogo.naturalHeight || 400;
    const scale = Math.min(maxLogoW / natW, logoTargetH / natH);
    const drawW = natW * scale;
    const drawH = natH * scale;
    const drawX = photoWidth - edgeMarginX - drawW;
    const drawY = imageAreaHeight + (bannerHeight - drawH) / 2;
    ctx.drawImage(rightLogo, drawX, drawY, drawW, drawH);
    rightOccupied = edgeMarginX + drawW + textGap;
  }

  const bannerTitle = bannerText.trim();
  const trimmedDate = bannerDate.trim();

  const textLeft = leftOccupied;
  const textRight = photoWidth - rightOccupied;
  const maxTextWidth = Math.max(120, textRight - textLeft);
  const textCenterX = (textLeft + textRight) / 2;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (bannerTitle) {
    let titleFontSize = isLandscape ? 38 : 42;
    ctx.fillStyle = '#0F172A';
    while (titleFontSize > 14) {
      ctx.font = `700 ${titleFontSize}px "Bricolage Grotesque", "Plus Jakarta Sans", sans-serif`;
      if (ctx.measureText(bannerTitle).width <= maxTextWidth) {
        break;
      }
      titleFontSize -= 2;
    }

    const titleY = trimmedDate
      ? imageAreaHeight + Math.round(bannerHeight * 0.37)
      : imageAreaHeight + bannerHeight / 2;
    ctx.fillText(bannerTitle, textCenterX, titleY, maxTextWidth);
  }

  if (trimmedDate) {
    let dateFontSize = isLandscape ? 26 : 28;
    ctx.fillStyle = '#475569';
    while (dateFontSize > 12) {
      ctx.font = `600 ${dateFontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
      if (ctx.measureText(trimmedDate).width <= maxTextWidth) {
        break;
      }
      dateFontSize -= 1;
    }
    const dateY = bannerTitle
      ? imageAreaHeight + Math.round(bannerHeight * 0.69)
      : imageAreaHeight + bannerHeight / 2;
    ctx.fillText(trimmedDate, textCenterX, dateY, maxTextWidth);
  }
}

export interface ViewfinderCropRects {
  videoRect: DOMRect;
  viewfinderRect: DOMRect;
  mirroredPreview?: boolean;
}

export async function composePhotoBlob(
  video: HTMLVideoElement,
  settings: PhotoboothSettings,
  event: Pick<EventProfile, 'bannerText' | 'bannerDate' | 'showBannerLogos'>,
  logoSources: BannerLogoSources,
  cropRects?: ViewfinderCropRects | null,
): Promise<Blob> {
  const showLogos = event.showBannerLogos !== false;

  const [, logos] = await Promise.all([
    document.fonts?.ready ?? Promise.resolve(),
    showLogos
      ? Promise.all([
          loadLogoImage(logoSources.leftUrl),
          loadLogoImage(logoSources.rightUrl),
        ])
      : Promise.resolve([null, null] as const),
  ]);

  const [leftLogo, rightLogo] = logos;

  const isLandscape = settings.photoOrientation !== 'portrait';
  const photoWidth = isLandscape ? 1800 : 1200;
  const photoHeight = isLandscape ? 1200 : 1800;
  const bannerHeight = Math.round(photoHeight * 0.14);
  const imageAreaHeight = photoHeight - bannerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = photoWidth;
  canvas.height = photoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexte canvas indisponible');
  }

  // White base
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, photoWidth, photoHeight);

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('Flux vidéo non prêt');
  }

  // Compute source region from the exact viewfinder frame if available
  let baseSx = 0;
  let baseSy = 0;
  let baseSw = vw;
  let baseSh = vh;

  if (
    cropRects &&
    cropRects.videoRect.width > 0 &&
    cropRects.videoRect.height > 0 &&
    cropRects.viewfinderRect.width > 0 &&
    cropRects.viewfinderRect.height > 0
  ) {
    const {videoRect, viewfinderRect, mirroredPreview} = cropRects;
    const scale = Math.max(videoRect.width / vw, videoRect.height / vh);
    const renderedW = vw * scale;
    const renderedH = vh * scale;
    const renderedLeft = videoRect.left + (videoRect.width - renderedW) / 2;
    const renderedTop = videoRect.top + (videoRect.height - renderedH) / 2;

    const rawSx = mirroredPreview
      ? (renderedLeft + renderedW - viewfinderRect.right) / scale
      : (viewfinderRect.left - renderedLeft) / scale;
    const rawSy = (viewfinderRect.top - renderedTop) / scale;
    const rawSw = viewfinderRect.width / scale;
    const rawSh = viewfinderRect.height / scale;

    baseSx = Math.max(0, Math.min(vw - 1, rawSx));
    baseSy = Math.max(0, Math.min(vh - 1, rawSy));
    baseSw = Math.max(1, Math.min(vw - baseSx, rawSw));
    baseSh = Math.max(1, Math.min(vh - baseSy, rawSh));
  }

  // Center-crop without distortion (object-fit: cover) into the photo area
  const targetRatio = photoWidth / imageAreaHeight;
  const sourceRatio = baseSw / baseSh;

  let sx = baseSx;
  let sy = baseSy;
  let sw = baseSw;
  let sh = baseSh;

  if (sourceRatio > targetRatio) {
    sw = baseSh * targetRatio;
    sx = baseSx + (baseSw - sw) / 2;
  } else {
    sh = baseSw / targetRatio;
    sy = baseSy + (baseSh - sh) / 2;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, photoWidth, imageAreaHeight);
  ctx.clip();

  ctx.drawImage(
    video,
    sx,
    sy,
    sw,
    sh,
    0,
    0,
    photoWidth,
    imageAreaHeight,
  );
  ctx.restore();

  drawBannerOnCanvas(ctx, {
    photoWidth,
    photoHeight,
    bannerText: event.bannerText,
    bannerDate: event.bannerDate,
    showBannerLogos: showLogos,
    leftLogo,
    rightLogo,
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Échec de génération JPEG'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      0.92,
    );
  });
}

export async function renderExamplePreviewCanvas(
  canvas: HTMLCanvasElement,
  orientation: PhotoOrientation,
  event: Pick<EventProfile, 'bannerText' | 'bannerDate' | 'showBannerLogos'>,
  logoSources: BannerLogoSources,
): Promise<void> {
  const showLogos = event.showBannerLogos !== false;

  const [, logos] = await Promise.all([
    document.fonts?.ready ?? Promise.resolve(),
    showLogos
      ? Promise.all([
          loadLogoImage(logoSources.leftUrl),
          loadLogoImage(logoSources.rightUrl),
        ])
      : Promise.resolve([null, null] as const),
  ]);

  const [leftLogo, rightLogo] = logos;

  const isLandscape = orientation !== 'portrait';
  const photoWidth = isLandscape ? 1800 : 1200;
  const photoHeight = isLandscape ? 1200 : 1800;
  const bannerHeight = Math.round(photoHeight * 0.14);
  const imageAreaHeight = photoHeight - bannerHeight;

  canvas.width = photoWidth;
  canvas.height = photoHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Festive sunlit backdrop for example photo area
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, photoWidth, imageAreaHeight);
  ctx.clip();

  const bgGrad = ctx.createLinearGradient(0, 0, photoWidth, imageAreaHeight);
  bgGrad.addColorStop(0, '#FEF3C7');
  bgGrad.addColorStop(0.55, '#FDE68A');
  bgGrad.addColorStop(1, '#BAE6FD');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, photoWidth, imageAreaHeight);

  // Soft bokeh light circles
  const bokehs = [
    {x: 0.15, y: 0.28, r: 0.14, color: 'rgba(255, 255, 255, 0.42)'},
    {x: 0.84, y: 0.24, r: 0.16, color: 'rgba(255, 90, 54, 0.15)'},
    {x: 0.72, y: 0.65, r: 0.18, color: 'rgba(14, 165, 233, 0.16)'},
    {x: 0.26, y: 0.74, r: 0.15, color: 'rgba(16, 185, 129, 0.15)'},
    {x: 0.5, y: 0.42, r: 0.22, color: 'rgba(255, 255, 255, 0.35)'},
  ];
  for (const b of bokehs) {
    ctx.beginPath();
    ctx.arc(
      b.x * photoWidth,
      b.y * imageAreaHeight,
      b.r * Math.min(photoWidth, imageAreaHeight),
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = b.color;
    ctx.fill();
  }

  // Cheerful festive bunting along the top of the sample photo
  const flagColors = ['#FF5A36', '#F59E0B', '#0EA5E9', '#10B981'];
  const flagCount = 9;
  const flagSpan = photoWidth / flagCount;
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.quadraticCurveTo(photoWidth / 2, 72, photoWidth, 14);
  ctx.stroke();

  for (let i = 0; i < flagCount; i += 1) {
    const cx = (i + 0.5) * flagSpan;
    const t = (i + 0.5) / flagCount;
    const topY = 14 + 4 * t * (1 - t) * (72 - 14) * 0.5;
    const halfW = flagSpan * 0.26;
    const flagH = Math.round(imageAreaHeight * 0.085);
    ctx.beginPath();
    ctx.moveTo(cx - halfW, topY);
    ctx.lineTo(cx + halfW, topY + 2);
    ctx.lineTo(cx, topY + flagH);
    ctx.closePath();
    ctx.fillStyle = flagColors[i % flagColors.length];
    ctx.fill();
  }

  // Subtle sample family/group silhouette in center
  const centerX = photoWidth / 2;
  const groundY = imageAreaHeight;
  const scaleUnit = Math.min(photoWidth, imageAreaHeight) * 0.0011;

  const people = [
    {dx: -175, headY: -320, r: 54, bodyW: 130, color: '#334155'},
    {dx: 170, headY: -310, r: 52, bodyW: 126, color: '#475569'},
    {dx: -55, headY: -225, r: 42, bodyW: 96, color: '#0284C7'},
    {dx: 62, headY: -205, r: 40, bodyW: 92, color: '#EA580C'},
  ];

  for (const person of people) {
    const px = centerX + person.dx * scaleUnit;
    const py = groundY + person.headY * scaleUnit;
    const hr = person.r * scaleUnit;
    const bw = person.bodyW * scaleUnit;

    ctx.fillStyle = person.color;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(px, py, hr, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(px, groundY, bw * 0.65, Math.abs(person.headY) * scaleUnit * 0.72, 0, Math.PI, 0);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Watermark label inside example photo
  ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
  ctx.font = `700 ${isLandscape ? 32 : 34}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Exemple de photo', photoWidth / 2, imageAreaHeight * 0.26);

  ctx.restore();

  drawBannerOnCanvas(ctx, {
    photoWidth,
    photoHeight,
    bannerText: event.bannerText,
    bannerDate: event.bannerDate,
    showBannerLogos: showLogos,
    leftLogo,
    rightLogo,
  });
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Impossible de charger la photo'));
    };
    img.src = url;
  });
}

export async function composeMiniatures4Blob(sourceBlob: Blob): Promise<Blob> {
  const img = await loadImageFromBlob(sourceBlob);
  const srcW = img.naturalWidth || 1800;
  const srcH = img.naturalHeight || 1200;
  const isPortrait = srcH > srcW;

  const sheetW = isPortrait ? 1200 : 1800;
  const sheetH = isPortrait ? 1800 : 1200;

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexte canvas indisponible');
  }

  // White paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, sheetW, sheetH);

  const cellW = sheetW / 2;
  const cellH = sheetH / 2;
  const margin = 24;
  const maxDrawW = cellW - margin * 2;
  const maxDrawH = cellH - margin * 2;

  const scale = Math.min(maxDrawW / srcW, maxDrawH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;

  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const cellX = col * cellW;
      const cellY = row * cellH;
      const dx = cellX + (cellW - drawW) / 2;
      const dy = cellY + (cellH - drawH) / 2;

      ctx.drawImage(img, dx, dy, drawW, drawH);

      // Very subtle hairline around the miniature so the white bottom banner stays crisp on white paper
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(dx, dy, drawW, drawH);
    }
  }

  // Discreet light-gray scissor cut lines between the 2x2 cells
  ctx.save();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.setLineDash([16, 12]);

  // Vertical center cut line
  ctx.beginPath();
  ctx.moveTo(sheetW / 2, 12);
  ctx.lineTo(sheetW / 2, sheetH - 12);
  ctx.stroke();

  // Horizontal center cut line
  ctx.beginPath();
  ctx.moveTo(12, sheetH / 2);
  ctx.lineTo(sheetW - 12, sheetH / 2);
  ctx.stroke();
  ctx.restore();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Échec de génération JPEG'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      0.92,
    );
  });
}
