import {PhotoboothSettings} from '../types';

const GENERAL_SETTINGS_KEY = 'photobooth_general_settings_v1';
export const LEGACY_SETTINGS_KEY_V2 = 'kermesse_photobooth_settings_v2';
export const LEGACY_SETTINGS_KEY_V1 = 'kermesse_photobooth_settings_v1';

export function formatFrenchDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function getDefaultSettings(): PhotoboothSettings {
  return {
    countdownSeconds: 3,
    previewTimeoutSeconds: 120,
    otherTimeoutSeconds: 30,
    captureMode: 'classic',
    cameraFacing: 'environment',
    cameraDeviceId: '',
    selfieCameraDeviceId: '',
    photoOrientation: 'landscape',
    defaultPhotoFormat: 'single',
    adminPin: '1234',
  };
}

interface LegacySettingsShape {
  bannerText?: unknown;
  bannerDate?: unknown;
  showBannerLogos?: unknown;
  countdownSeconds?: unknown;
  previewTimeoutSeconds?: unknown;
  otherTimeoutSeconds?: unknown;
  captureMode?: unknown;
  cameraFacing?: unknown;
  cameraDeviceId?: unknown;
  selfieCameraDeviceId?: unknown;
  photoOrientation?: unknown;
  defaultPhotoFormat?: unknown;
  adminPin?: unknown;
}

function normalizeGeneralSettings(
  parsed: LegacySettingsShape,
  isLegacyV1 = false,
): PhotoboothSettings {
  const defaults = getDefaultSettings();
  const captureMode =
    !isLegacyV1 && parsed.captureMode === 'selfie' ? 'selfie' : 'classic';
  const rawCountdown =
    typeof parsed.countdownSeconds === 'number' &&
    parsed.countdownSeconds >= 0 &&
    parsed.countdownSeconds <= 15
      ? parsed.countdownSeconds
      : defaults.countdownSeconds;

  return {
    countdownSeconds:
      captureMode === 'selfie' ? Math.max(3, rawCountdown) : rawCountdown,
    previewTimeoutSeconds:
      typeof parsed.previewTimeoutSeconds === 'number' &&
      parsed.previewTimeoutSeconds >= 10 &&
      parsed.previewTimeoutSeconds <= 600
        ? parsed.previewTimeoutSeconds
        : defaults.previewTimeoutSeconds,
    otherTimeoutSeconds:
      typeof parsed.otherTimeoutSeconds === 'number' &&
      parsed.otherTimeoutSeconds >= 10 &&
      parsed.otherTimeoutSeconds <= 300
        ? parsed.otherTimeoutSeconds
        : defaults.otherTimeoutSeconds,
    captureMode,
    cameraFacing:
      !isLegacyV1 && parsed.cameraFacing === 'user' ? 'user' : 'environment',
    cameraDeviceId:
      !isLegacyV1 && typeof parsed.cameraDeviceId === 'string'
        ? parsed.cameraDeviceId
        : '',
    selfieCameraDeviceId:
      !isLegacyV1 && typeof parsed.selfieCameraDeviceId === 'string'
        ? parsed.selfieCameraDeviceId
        : '',
    photoOrientation:
      !isLegacyV1 && parsed.photoOrientation === 'portrait'
        ? 'portrait'
        : 'landscape',
    defaultPhotoFormat:
      !isLegacyV1 && parsed.defaultPhotoFormat === 'miniatures4'
        ? 'miniatures4'
        : 'single',
    adminPin:
      typeof parsed.adminPin === 'string' && /^\d{4,8}$/.test(parsed.adminPin)
        ? parsed.adminPin
        : defaults.adminPin,
  };
}

export function loadSettings(): PhotoboothSettings {
  const defaults = getDefaultSettings();
  try {
    const rawGeneral = window.localStorage.getItem(GENERAL_SETTINGS_KEY);
    if (rawGeneral) {
      const parsed = JSON.parse(rawGeneral) as LegacySettingsShape;
      return normalizeGeneralSettings(parsed, false);
    }

    // First run after update: migrate general preferences from v2 or v1
    const rawV2 = window.localStorage.getItem(LEGACY_SETTINGS_KEY_V2);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as LegacySettingsShape;
      const migrated = normalizeGeneralSettings(parsed, false);
      saveSettings(migrated);
      return migrated;
    }

    const rawV1 = window.localStorage.getItem(LEGACY_SETTINGS_KEY_V1);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as LegacySettingsShape;
      const migrated = normalizeGeneralSettings(parsed, true);
      saveSettings(migrated);
      return migrated;
    }

    return defaults;
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: PhotoboothSettings): void {
  try {
    window.localStorage.setItem(GENERAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues on settings
  }
}
