import {
  EventConfigExportFile,
  EventProfile,
  LogoSlotMode,
} from '../types';
import {
  DEFAULT_LEGACY_EVENT_ID,
  getEventLogo,
  saveEventLogo,
} from './db';
import {blobToDataUrl, dataUrlToBlob} from './logos';
import {
  formatFrenchDate,
  LEGACY_SETTINGS_KEY_V1,
  LEGACY_SETTINGS_KEY_V2,
} from './settings';

const EVENTS_KEY = 'photobooth_events_v1';
const ACTIVE_EVENT_KEY = 'photobooth_active_event_id_v1';

export function createEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeLogoMode(
  val: unknown,
  fallback: LogoSlotMode = 'default',
): LogoSlotMode {
  if (val === 'custom' || val === 'none' || val === 'default') {
    return val;
  }
  return fallback;
}

export function createDefaultEventProfile(
  overrides: Partial<EventProfile> = {},
): EventProfile {
  const now = Date.now();
  return {
    id: overrides.id || createEventId(),
    name: overrides.name?.trim() || 'Nouvel événement',
    homeTitle:
      overrides.homeTitle !== undefined
        ? overrides.homeTitle
        : 'Photobooth de la kermesse',
    homeSubtitle:
      overrides.homeSubtitle !== undefined
        ? overrides.homeSubtitle
        : 'École Saint-Pierre · Chemillé-en-Anjou',
    bannerText:
      overrides.bannerText !== undefined
        ? overrides.bannerText
        : 'Kermesse – École Saint-Pierre – Chemillé-en-Anjou',
    bannerDate:
      overrides.bannerDate !== undefined
        ? overrides.bannerDate
        : formatFrenchDate(new Date()),
    showBannerLogos:
      typeof overrides.showBannerLogos === 'boolean'
        ? overrides.showBannerLogos
        : true,
    leftLogoMode: normalizeLogoMode(overrides.leftLogoMode, 'default'),
    rightLogoMode: normalizeLogoMode(overrides.rightLogoMode, 'default'),
    createdAt: overrides.createdAt || now,
    updatedAt: overrides.updatedAt || now,
  };
}

interface LegacyBannerShape {
  bannerText?: unknown;
  bannerDate?: unknown;
  showBannerLogos?: unknown;
}

function buildInitialMigratedEvent(): EventProfile {
  let bannerText = 'Kermesse – École Saint-Pierre – Chemillé-en-Anjou';
  let bannerDate = formatFrenchDate(new Date());
  let showBannerLogos = true;

  try {
    const rawV2 = window.localStorage.getItem(LEGACY_SETTINGS_KEY_V2);
    const rawV1 = window.localStorage.getItem(LEGACY_SETTINGS_KEY_V1);
    const raw = rawV2 || rawV1;
    if (raw) {
      const parsed = JSON.parse(raw) as LegacyBannerShape;
      if (typeof parsed.bannerText === 'string') {
        bannerText = parsed.bannerText;
      }
      if (typeof parsed.bannerDate === 'string') {
        bannerDate = parsed.bannerDate;
      }
      if (typeof parsed.showBannerLogos === 'boolean') {
        showBannerLogos = parsed.showBannerLogos;
      }
    }
  } catch {
    // Ignore parse errors and keep defaults
  }

  return createDefaultEventProfile({
    id: DEFAULT_LEGACY_EVENT_ID,
    name: 'Kermesse 2027',
    homeTitle: 'Photobooth de la kermesse',
    homeSubtitle: 'École Saint-Pierre · Chemillé-en-Anjou',
    bannerText,
    bannerDate,
    showBannerLogos,
    leftLogoMode: 'default',
    rightLogoMode: 'default',
  });
}

export function loadEventState(): {
  events: EventProfile[];
  activeEventId: string;
} {
  try {
    const rawEvents = window.localStorage.getItem(EVENTS_KEY);
    if (rawEvents) {
      const parsed = JSON.parse(rawEvents);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const normalized = parsed.map((item) =>
          createDefaultEventProfile(item as Partial<EventProfile>),
        );
        const storedActive = window.localStorage.getItem(ACTIVE_EVENT_KEY);
        const activeValid = normalized.some((e) => e.id === storedActive);
        const activeEventId =
          activeValid && storedActive ? storedActive : normalized[0].id;
        return {events: normalized, activeEventId};
      }
    }
  } catch {
    // Fall through to migration
  }

  const initialEvent = buildInitialMigratedEvent();
  const state = {
    events: [initialEvent],
    activeEventId: initialEvent.id,
  };
  saveEvents(state.events);
  saveActiveEventId(state.activeEventId);
  return state;
}

export function saveEvents(events: EventProfile[]): void {
  try {
    window.localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
  } catch {
    // Ignore storage quota issues
  }
}

export function saveActiveEventId(eventId: string): void {
  try {
    window.localStorage.setItem(ACTIVE_EVENT_KEY, eventId);
  } catch {
    // Ignore storage errors
  }
}

export function sanitizeFilenamePart(name: string): string {
  const cleaned = name
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'evenement';
}

export async function exportEventConfig(event: EventProfile): Promise<void> {
  let leftDataUrl: string | null = null;
  let rightDataUrl: string | null = null;

  if (event.leftLogoMode === 'custom') {
    const blob = await getEventLogo(event.id, 'left');
    if (blob) {
      leftDataUrl = await blobToDataUrl(blob);
    }
  }
  if (event.rightLogoMode === 'custom') {
    const blob = await getEventLogo(event.id, 'right');
    if (blob) {
      rightDataUrl = await blobToDataUrl(blob);
    }
  }

  const payload: EventConfigExportFile = {
    version: 1,
    type: 'photobooth-event-config',
    exportedAt: Date.now(),
    event: {
      name: event.name,
      homeTitle: event.homeTitle,
      homeSubtitle: event.homeSubtitle,
      bannerText: event.bannerText,
      bannerDate: event.bannerDate,
      showBannerLogos: event.showBannerLogos,
      leftLogoMode: leftDataUrl ? 'custom' : event.leftLogoMode,
      rightLogoMode: rightDataUrl ? 'custom' : event.rightLogoMode,
    },
    logos: {
      left: leftDataUrl,
      right: rightDataUrl,
    },
  };

  const jsonBlob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(jsonBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitizeFilenamePart(event.name)}-reglages.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function importEventConfigFile(file: File): Promise<EventProfile> {
  const text = await file.text();
  let parsed: Partial<EventConfigExportFile>;
  try {
    parsed = JSON.parse(text) as Partial<EventConfigExportFile>;
  } catch {
    throw new Error('Le fichier sélectionné n’est pas un fichier JSON valide.');
  }

  if (
    parsed.type !== 'photobooth-event-config' ||
    !parsed.event ||
    typeof parsed.event !== 'object'
  ) {
    throw new Error(
      'Ce fichier ne correspond pas à un export de réglages d’événement.',
    );
  }

  const newId = createEventId();
  const evt = parsed.event;
  let leftLogoMode = normalizeLogoMode(evt.leftLogoMode, 'default');
  let rightLogoMode = normalizeLogoMode(evt.rightLogoMode, 'default');

  if (leftLogoMode === 'custom') {
    const leftData = parsed.logos?.left;
    if (typeof leftData === 'string' && leftData.startsWith('data:image/')) {
      const blob = dataUrlToBlob(leftData);
      await saveEventLogo(newId, 'left', blob);
    } else {
      leftLogoMode = 'default';
    }
  }

  if (rightLogoMode === 'custom') {
    const rightData = parsed.logos?.right;
    if (typeof rightData === 'string' && rightData.startsWith('data:image/')) {
      const blob = dataUrlToBlob(rightData);
      await saveEventLogo(newId, 'right', blob);
    } else {
      rightLogoMode = 'default';
    }
  }

  return createDefaultEventProfile({
    id: newId,
    name:
      typeof evt.name === 'string' && evt.name.trim()
        ? evt.name.trim()
        : 'Événement importé',
    homeTitle:
      typeof evt.homeTitle === 'string'
        ? evt.homeTitle
        : 'Photobooth de la kermesse',
    homeSubtitle:
      typeof evt.homeSubtitle === 'string'
        ? evt.homeSubtitle
        : 'École Saint-Pierre · Chemillé-en-Anjou',
    bannerText: typeof evt.bannerText === 'string' ? evt.bannerText : '',
    bannerDate: typeof evt.bannerDate === 'string' ? evt.bannerDate : '',
    showBannerLogos:
      typeof evt.showBannerLogos === 'boolean' ? evt.showBannerLogos : true,
    leftLogoMode,
    rightLogoMode,
  });
}
