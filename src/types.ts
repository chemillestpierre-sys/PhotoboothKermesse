export type AppScreen = 'home' | 'camera' | 'preview' | 'admin';

export type CameraFacing = 'user' | 'environment';

export type PhotoOrientation = 'landscape' | 'portrait';

export type PrintFormat = 'single' | 'miniatures4';

export type CaptureMode = 'classic' | 'selfie';

export type LogoSide = 'left' | 'right';

export type LogoSlotMode = 'default' | 'custom' | 'none';

export interface EventProfile {
  id: string;
  name: string;
  homeTitle: string;
  homeSubtitle: string;
  bannerText: string;
  bannerDate: string;
  showBannerLogos: boolean;
  leftLogoMode: LogoSlotMode;
  rightLogoMode: LogoSlotMode;
  createdAt: number;
  updatedAt: number;
}

export interface PhotoboothSettings {
  countdownSeconds: number;
  previewTimeoutSeconds: number;
  otherTimeoutSeconds: number;
  captureMode: CaptureMode;
  cameraFacing: CameraFacing;
  cameraDeviceId: string;
  selfieCameraDeviceId: string;
  photoOrientation: PhotoOrientation;
  defaultPhotoFormat: PrintFormat;
  adminPin: string;
}

export interface PhotoRecord {
  id: string;
  eventId: string;
  createdAt: number;
  blob: Blob;
  printCount: number;
  miniaturesPrintCount?: number;
  shareCount?: number;
}

export interface PendingPhoto {
  id: string;
  createdAt: number;
  blob: Blob;
  url: string;
  printCount: number;
  miniaturesPrintCount: number;
  shareCount: number;
}

export interface EventConfigExportFile {
  version: 1;
  type: 'photobooth-event-config';
  exportedAt: number;
  event: {
    name: string;
    homeTitle: string;
    homeSubtitle: string;
    bannerText: string;
    bannerDate: string;
    showBannerLogos: boolean;
    leftLogoMode: LogoSlotMode;
    rightLogoMode: LogoSlotMode;
  };
  logos: {
    left?: string | null;
    right?: string | null;
  };
}
