import {useEffect, useState} from 'react';
import themeLogoUrl from '../assets/images/logo_graines_artistes_1795511260781.jpg';
import {EventProfile, LogoSide, LogoSlotMode} from '../types';
import {getEventLogo} from './db';

export const DEFAULT_LEFT_LOGO_URL = '/logo-ecole.svg';
export const DEFAULT_RIGHT_LOGO_URL = themeLogoUrl;

const MAX_LOGO_DIMENSION = 800;

export function isSupportedLogoFile(file: File): boolean {
  if (file.type === 'image/png' || file.type === 'image/jpeg') {
    return true;
  }
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg')
  );
}

export async function resizeLogoImage(file: File): Promise<Blob> {
  if (!isSupportedLogoFile(file)) {
    throw new Error('Format non pris en charge. Choisissez une image PNG ou JPEG.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('Impossible de lire le fichier image sélectionné.'));
      image.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('Dimensions de l’image invalides.');
    }

    const maxSide = Math.max(natW, natH);
    const scale = maxSide > MAX_LOGO_DIMENSION ? MAX_LOGO_DIMENSION / maxSide : 1;
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexte graphique indisponible.');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const isPng =
      file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    const outputMime = isPng ? 'image/png' : 'image/jpeg';

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Impossible de redimensionner le logo.'));
            return;
          }
          resolve(blob);
        },
        outputMime,
        isPng ? undefined : 0.9,
      );
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Conversion impossible'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du logo'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/i);
  if (!match) {
    throw new Error('Format de logo intégré invalide');
  }
  const mimeType = match[1].toLowerCase();
  const base64 = match[2];
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {type: mimeType});
}

export async function resolveLogoSrc(
  eventId: string,
  side: LogoSide,
  mode: LogoSlotMode,
): Promise<{src: string | null; revoke: boolean}> {
  if (mode === 'none') {
    return {src: null, revoke: false};
  }
  if (mode === 'custom') {
    const blob = await getEventLogo(eventId, side);
    if (blob) {
      return {src: URL.createObjectURL(blob), revoke: true};
    }
    return {src: null, revoke: false};
  }
  return {
    src: side === 'left' ? DEFAULT_LEFT_LOGO_URL : DEFAULT_RIGHT_LOGO_URL,
    revoke: false,
  };
}

export interface ResolvedEventLogos {
  leftUrl: string | null;
  rightUrl: string | null;
}

export function useEventLogoUrls(
  event: Pick<EventProfile, 'id' | 'leftLogoMode' | 'rightLogoMode'>,
  version = 0,
): ResolvedEventLogos {
  const [urls, setUrls] = useState<ResolvedEventLogos>(() => ({
    leftUrl:
      event.leftLogoMode === 'default' ? DEFAULT_LEFT_LOGO_URL : null,
    rightUrl:
      event.rightLogoMode === 'default' ? DEFAULT_RIGHT_LOGO_URL : null,
  }));

  useEffect(() => {
    let cancelled = false;
    const toRevoke: string[] = [];

    Promise.all([
      resolveLogoSrc(event.id, 'left', event.leftLogoMode),
      resolveLogoSrc(event.id, 'right', event.rightLogoMode),
    ])
      .then(([leftRes, rightRes]) => {
        if (leftRes.revoke && leftRes.src) toRevoke.push(leftRes.src);
        if (rightRes.revoke && rightRes.src) toRevoke.push(rightRes.src);

        if (cancelled) {
          toRevoke.forEach((u) => URL.revokeObjectURL(u));
          return;
        }

        setUrls({
          leftUrl: leftRes.src,
          rightUrl: rightRes.src,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setUrls({
            leftUrl:
              event.leftLogoMode === 'default' ? DEFAULT_LEFT_LOGO_URL : null,
            rightUrl:
              event.rightLogoMode === 'default' ? DEFAULT_RIGHT_LOGO_URL : null,
          });
        }
      });

    return () => {
      cancelled = true;
      toRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [event.id, event.leftLogoMode, event.rightLogoMode, version]);

  return urls;
}
