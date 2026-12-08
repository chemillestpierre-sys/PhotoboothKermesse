import {
  Archive,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ImagePlus,
  Images,
  LayoutGrid,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Settings,
  Smile,
  Smartphone,
  Square,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useOfflineReady, usePWAInstall} from '../hooks/usePWAInstall';
import {renderExamplePreviewCanvas} from '../lib/canvas';
import {
  clearPhotosForEvent,
  deleteEventLogo,
  deletePhoto,
  getPhotoCountByEvent,
  getPhotosByEvent,
  saveEventLogo,
} from '../lib/db';
import {exportEventConfig, importEventConfigFile} from '../lib/events';
import {ResolvedEventLogos, resizeLogoImage} from '../lib/logos';
import {formatFrenchDate, getDefaultSettings} from '../lib/settings';
import {exportPhotosAsZip} from '../lib/zipExport';
import {
  CaptureMode,
  EventProfile,
  LogoSide,
  PhotoRecord,
  PhotoboothSettings,
  PrintFormat,
} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface AdminScreenProps {
  settings: PhotoboothSettings;
  events: EventProfile[];
  activeEvent: EventProfile;
  logoUrls: ResolvedEventLogos;
  onUpdateSettings: (next: PhotoboothSettings) => void;
  onSelectEvent: (eventId: string) => void;
  onUpdateEvent: (updated: EventProfile) => void;
  onCreateEvent: (name: string) => EventProfile;
  onDuplicateEvent: (source: EventProfile) => Promise<EventProfile>;
  onDeleteEvent: (eventId: string) => Promise<void>;
  onImportEvent: (imported: EventProfile) => void;
  onLogosChanged: () => void;
  onPrintPhoto: (photo: PhotoRecord, format: PrintFormat) => Promise<void>;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
}

interface PhotoWithUrl extends PhotoRecord {
  url: string;
}

export const AdminScreen: React.FC<AdminScreenProps> = ({
  settings,
  events,
  activeEvent,
  logoUrls,
  onUpdateSettings,
  onSelectEvent,
  onUpdateEvent,
  onCreateEvent,
  onDuplicateEvent,
  onDeleteEvent,
  onImportEvent,
  onLogosChanged,
  onPrintPhoto,
  onClose,
  onBusyChange,
}) => {
  const [activeTab, setActiveTab] = useState<'gallery' | 'event' | 'settings'>(
    'gallery',
  );
  const [photos, setPhotos] = useState<PhotoWithUrl[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(true);
  const [isExporting, setIsExporting] = useState(false);

  // Confirmations & modals
  const [reprintTarget, setReprintTarget] = useState<PhotoWithUrl | null>(null);
  const [isReprinting, setIsReprinting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PhotoWithUrl | null>(null);
  const [clearStep, setClearStep] = useState<0 | 1 | 2>(0);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoWithUrl | null>(null);

  // Event modals & state
  const [eventDraft, setEventDraft] = useState<EventProfile>(activeEvent);
  const [eventSavedNotice, setEventSavedNotice] = useState<string | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newEventName, setNewEventName] = useState('');
  const [deleteEventTarget, setDeleteEventTarget] =
    useState<EventProfile | null>(null);
  const [deleteEventPhotoCount, setDeleteEventPhotoCount] = useState(0);
  const [isEventBusy, setIsEventBusy] = useState(false);

  // General settings draft
  const [draft, setDraft] = useState<PhotoboothSettings>(settings);
  const [pinError, setPinError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  // Available cameras enumeration
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>(
    [],
  );
  const [loadingCameras, setLoadingCameras] = useState(false);
  const [cameraListError, setCameraListError] = useState('');

  const {isOfflineReady, checking: checkingOffline, refresh: refreshOffline} =
    useOfflineReady();
  const {isInstalled: isInstalledAppMode} = usePWAInstall();

  const activeUrlsRef = useRef<string[]>([]);
  const leftLogoInputRef = useRef<HTMLInputElement | null>(null);
  const rightLogoInputRef = useRef<HTMLInputElement | null>(null);
  const importConfigInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadGallery = useCallback(async (eventId: string) => {
    setLoadingPhotos(true);
    try {
      const records = await getPhotosByEvent(eventId);
      activeUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      const withUrls = records.map((r) => ({
        ...r,
        url: URL.createObjectURL(r.blob),
      }));
      activeUrlsRef.current = withUrls.map((p) => p.url);
      setPhotos(withUrls);
    } finally {
      setLoadingPhotos(false);
    }
  }, []);

  useEffect(() => {
    void loadGallery(activeEvent.id);
  }, [activeEvent.id, loadGallery]);

  useEffect(() => {
    return () => {
      activeUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      activeUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setEventDraft(activeEvent);
  }, [activeEvent]);

  // Live example preview canvas render
  useEffect(() => {
    if (activeTab !== 'event') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    void renderExamplePreviewCanvas(
      canvas,
      settings.photoOrientation,
      eventDraft,
      logoUrls,
    ).then(() => {
      if (cancelled) return;
    });

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    eventDraft.bannerText,
    eventDraft.bannerDate,
    eventDraft.showBannerLogos,
    logoUrls,
    settings.photoOrientation,
  ]);

  const refreshCameras = useCallback(
    async (requestPermission = false) => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.enumerateDevices
      ) {
        setCameraListError(
          'La détection des caméras n’est pas prise en charge par ce navigateur.',
        );
        return;
      }

      setLoadingCameras(true);
      setCameraListError('');
      try {
        let devices = await navigator.mediaDevices.enumerateDevices();
        let videoInputs = devices.filter((d) => d.kind === 'videoinput');

        const hasLabels = videoInputs.some((d) => Boolean(d.label));
        if (
          requestPermission &&
          !hasLabels &&
          navigator.mediaDevices.getUserMedia
        ) {
          try {
            const tempStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: {
                  ideal:
                    draft.captureMode === 'selfie' ? 'user' : 'environment',
                },
              },
              audio: false,
            });
            tempStream.getTracks().forEach((t) => t.stop());
            devices = await navigator.mediaDevices.enumerateDevices();
            videoInputs = devices.filter((d) => d.kind === 'videoinput');
          } catch {
            setCameraListError(
              'Autorisez l’accès à la caméra pour afficher le nom de chaque objectif.',
            );
          }
        }

        setAvailableCameras(videoInputs);
      } catch {
        setCameraListError('Impossible de lister les caméras disponibles.');
      } finally {
        setLoadingCameras(false);
      }
    },
    [draft.captureMode],
  );

  useEffect(() => {
    if (activeTab === 'settings') {
      void refreshCameras(false);
    }
  }, [activeTab, refreshCameras]);

  useEffect(() => {
    onBusyChange?.(isExporting || isEventBusy);
  }, [isExporting, isEventBusy, onBusyChange]);

  const totalSinglePrints = useMemo(
    () => photos.reduce((acc, p) => acc + (p.printCount || 0), 0),
    [photos],
  );

  const totalMiniaturesPrints = useMemo(
    () => photos.reduce((acc, p) => acc + (p.miniaturesPrintCount || 0), 0),
    [photos],
  );

  const totalShares = useMemo(
    () => photos.reduce((acc, p) => acc + (p.shareCount || 0), 0),
    [photos],
  );

  const formatTime = (ts: number) =>
    new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ts));

  const formatDay = (ts: number) =>
    new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(ts));

  const showEventToast = (msg: string) => {
    setEventError(null);
    setEventSavedNotice(msg);
    window.setTimeout(() => setEventSavedNotice(null), 2800);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await deletePhoto(deleteTarget.id);
    URL.revokeObjectURL(deleteTarget.url);
    setPhotos((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    setDeleteTarget(null);
  };

  const handleConfirmClearAll = async () => {
    await clearPhotosForEvent(activeEvent.id);
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setClearStep(0);
  };

  const handleExportZip = async () => {
    if (photos.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      await exportPhotosAsZip(photos, activeEvent.name);
    } finally {
      setIsExporting(false);
    }
  };

  const handleReprint = async (photo: PhotoWithUrl, format: PrintFormat) => {
    if (isReprinting) return;
    setIsReprinting(true);
    try {
      await onPrintPhoto(photo, format);
      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== photo.id) return p;
          if (format === 'miniatures4') {
            return {
              ...p,
              miniaturesPrintCount: (p.miniaturesPrintCount || 0) + 1,
            };
          }
          return {...p, printCount: (p.printCount || 0) + 1};
        }),
      );
      setReprintTarget(null);
    } finally {
      setIsReprinting(false);
    }
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = eventDraft.name.trim() || activeEvent.name;
    const nextEvent: EventProfile = {
      ...eventDraft,
      name: cleanedName,
    };
    setEventDraft(nextEvent);
    onUpdateEvent(nextEvent);
    showEventToast('Réglages de l’événement enregistrés');
  };

  const handleLogoUpload = async (
    side: LogoSide,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsEventBusy(true);
    setEventError(null);
    try {
      const resizedBlob = await resizeLogoImage(file);
      await saveEventLogo(activeEvent.id, side, resizedBlob);
      const nextEvent: EventProfile = {
        ...eventDraft,
        leftLogoMode: side === 'left' ? 'custom' : eventDraft.leftLogoMode,
        rightLogoMode: side === 'right' ? 'custom' : eventDraft.rightLogoMode,
      };
      setEventDraft(nextEvent);
      onUpdateEvent(nextEvent);
      onLogosChanged();
      showEventToast(
        side === 'left'
          ? 'Logo de gauche mis à jour'
          : 'Logo de droite mis à jour',
      );
    } catch (err) {
      setEventError(
        err instanceof Error
          ? err.message
          : 'Impossible d’importer ce logo.',
      );
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleRemoveLogo = async (side: LogoSide) => {
    setIsEventBusy(true);
    setEventError(null);
    try {
      await deleteEventLogo(activeEvent.id, side);
      const nextEvent: EventProfile = {
        ...eventDraft,
        leftLogoMode: side === 'left' ? 'none' : eventDraft.leftLogoMode,
        rightLogoMode: side === 'right' ? 'none' : eventDraft.rightLogoMode,
      };
      setEventDraft(nextEvent);
      onUpdateEvent(nextEvent);
      onLogosChanged();
      showEventToast(
        side === 'left' ? 'Logo de gauche retiré' : 'Logo de droite retiré',
      );
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleRestoreDefaultLogo = async (side: LogoSide) => {
    setIsEventBusy(true);
    setEventError(null);
    try {
      await deleteEventLogo(activeEvent.id, side);
      const nextEvent: EventProfile = {
        ...eventDraft,
        leftLogoMode: side === 'left' ? 'default' : eventDraft.leftLogoMode,
        rightLogoMode: side === 'right' ? 'default' : eventDraft.rightLogoMode,
      };
      setEventDraft(nextEvent);
      onUpdateEvent(nextEvent);
      onLogosChanged();
      showEventToast('Logo par défaut rétabli');
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleConfirmCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newEventName.trim();
    if (!trimmed) return;
    const created = onCreateEvent(trimmed);
    setNewEventName('');
    setShowCreateModal(false);
    showEventToast(`Événement « ${created.name} » créé`);
  };

  const handleDuplicateActive = async () => {
    setIsEventBusy(true);
    try {
      const cleanedName = eventDraft.name.trim() || activeEvent.name;
      const toDuplicate = {...eventDraft, name: cleanedName};
      onUpdateEvent(toDuplicate);
      const copy = await onDuplicateEvent(toDuplicate);
      showEventToast(`Événement dupliqué : « ${copy.name} »`);
    } finally {
      setIsEventBusy(false);
    }
  };

  const openDeleteEventModal = async (target: EventProfile) => {
    if (events.length <= 1) return;
    const count = await getPhotoCountByEvent(target.id);
    setDeleteEventPhotoCount(count);
    setDeleteEventTarget(target);
  };

  const handleConfirmDeleteEvent = async () => {
    if (!deleteEventTarget || events.length <= 1) return;
    setIsEventBusy(true);
    try {
      const deletedName = deleteEventTarget.name;
      await onDeleteEvent(deleteEventTarget.id);
      setDeleteEventTarget(null);
      showEventToast(`Événement « ${deletedName} » supprimé`);
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleExportEventConfig = async () => {
    setIsEventBusy(true);
    setEventError(null);
    try {
      const cleanedName = eventDraft.name.trim() || activeEvent.name;
      const toExport = {...eventDraft, name: cleanedName};
      onUpdateEvent(toExport);
      await exportEventConfig(toExport);
      showEventToast('Fichier de réglages exporté');
    } catch {
      setEventError('Impossible d’exporter les réglages de cet événement.');
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleImportEventConfig = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsEventBusy(true);
    setEventError(null);
    try {
      const imported = await importEventConfigFile(file);
      onImportEvent(imported);
      showEventToast(`Réglages importés : « ${imported.name} »`);
    } catch (err) {
      setEventError(
        err instanceof Error
          ? err.message
          : 'Impossible d’importer ce fichier de réglages.',
      );
    } finally {
      setIsEventBusy(false);
    }
  };

  const handleSelectCaptureMode = (mode: CaptureMode) => {
    const next: PhotoboothSettings = {
      ...draft,
      captureMode: mode,
      countdownSeconds:
        mode === 'selfie'
          ? Math.max(3, draft.countdownSeconds)
          : draft.countdownSeconds,
    };
    setDraft(next);
    onUpdateSettings(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(draft.adminPin)) {
      setPinError('Le code PIN doit contenir entre 4 et 8 chiffres.');
      return;
    }
    const normalized: PhotoboothSettings = {
      ...draft,
      countdownSeconds:
        draft.captureMode === 'selfie'
          ? Math.max(3, draft.countdownSeconds)
          : draft.countdownSeconds,
    };
    setPinError('');
    setDraft(normalized);
    onUpdateSettings(normalized);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleResetDefaults = () => {
    const def = getDefaultSettings();
    setDraft(def);
    onUpdateSettings(def);
    setPinError('');
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div className="app-viewport flex flex-col bg-[#FAF8F4] text-slate-900">
      {/* Top Bar */}
      <header
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white pb-3 sm:pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-slate-900 px-3.5 py-2 text-sm font-bold text-white transition hover:bg-slate-800 active:scale-95 whitespace-nowrap sm:min-h-[48px] sm:px-4 sm:text-base">
            <ArrowLeft className="h-5 w-5" />
            <span>Retour au photobooth</span>
          </button>
          <h1 className="font-display text-xl font-extrabold text-slate-900 sm:text-3xl">
            Espace bénévole
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Active event indicator */}
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold sm:px-3.5 sm:text-sm">
            <Calendar className="h-4 w-4 shrink-0 text-emerald-600 sm:h-5 sm:w-5" />
            <span className="text-slate-700">
              Événement actif :{' '}
              <strong className="text-slate-900">{activeEvent.name}</strong>
            </span>
          </div>

          {/* Active capture mode indicator */}
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold sm:px-3.5 sm:text-sm">
            {settings.captureMode === 'selfie' ? (
              <Smile className="h-4 w-4 shrink-0 text-[#FF5A36] sm:h-5 sm:w-5" />
            ) : (
              <Camera className="h-4 w-4 shrink-0 text-sky-600 sm:h-5 sm:w-5" />
            )}
            <span className="text-slate-700">
              Mode actuel :{' '}
              <strong className="text-slate-900">
                {settings.captureMode === 'selfie' ? 'Selfie' : 'Classique'}
              </strong>
            </span>
          </div>

          {/* Installed standalone/fullscreen mode indicator */}
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold sm:px-3.5 sm:text-sm">
            <Smartphone
              className={`h-4 w-4 shrink-0 sm:h-5 sm:w-5 ${
                isInstalledAppMode ? 'text-emerald-600' : 'text-amber-600'
              }`}
            />
            <span className="text-slate-700">
              Mode application installée :{' '}
              <strong
                className={
                  isInstalledAppMode ? 'text-emerald-700' : 'text-amber-700'
                }>
                {isInstalledAppMode ? 'oui' : 'non'}
              </strong>
            </span>
          </div>

          {/* Offline readiness indicator */}
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold sm:px-3.5 sm:text-sm">
            {isOfflineReady ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 sm:h-5 sm:w-5" />
            ) : (
              <WifiOff className="h-4 w-4 shrink-0 text-amber-600 sm:h-5 sm:w-5" />
            )}
            <span className="text-slate-700">
              Prête pour le hors ligne :{' '}
              <strong
                className={
                  isOfflineReady ? 'text-emerald-700' : 'text-amber-700'
                }>
                {checkingOffline ? 'Vérification…' : isOfflineReady ? 'Oui' : 'Non'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => void refreshOffline()}
              title="Vérifier à nouveau"
              aria-label="Vérifier la disponibilité hors ligne"
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200 hover:text-slate-800">
              <RefreshCw
                className={`h-4 w-4 ${checkingOffline ? 'animate-spin' : ''}`}
              />
            </button>
          </div>

          <PWAInstallButton variant="admin" />
        </div>
      </header>

      {/* Navigation tabs */}
      <div
        style={{
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white py-2.5 sm:py-3">
        <div className="inline-flex rounded-2xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:gap-2 sm:px-5 sm:text-base whitespace-nowrap ${
              activeTab === 'gallery'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}>
            <Images className="h-4 w-4 sm:h-5 sm:w-5" />
            <span>Galerie ({photos.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('event')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:gap-2 sm:px-5 sm:text-base whitespace-nowrap ${
              activeTab === 'event'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}>
            <Calendar className="h-4 w-4 sm:h-5 sm:w-5" />
            <span>Événement</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition sm:gap-2 sm:px-5 sm:text-base whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}>
            <Settings className="h-4 w-4 sm:h-5 sm:w-5" />
            <span>Réglages</span>
          </button>
        </div>

        <div className="hidden text-sm font-medium text-slate-600 sm:flex sm:items-center sm:gap-2 tabular-nums">
          <span>
            <strong className="text-slate-900">{photos.length}</strong>{' '}
            {photos.length > 1 ? 'photos' : 'photo'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-900">{totalSinglePrints}</strong>{' '}
            « 1 photo »
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-900">{totalMiniaturesPrints}</strong>{' '}
            « 4 min. »
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-slate-900">{totalShares}</strong>{' '}
            {totalShares > 1 ? 'partages' : 'partage'}
          </span>
        </div>
      </div>

      {/* Main scrollable content */}
      <div
        style={{
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
          paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
        }}
        className="min-h-0 flex-1 overflow-y-auto pt-4 sm:pt-6">
        {activeTab === 'gallery' && (
          <div className="mx-auto max-w-6xl space-y-6">
            {/* Gallery summary + bulk actions */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-base font-medium text-slate-600 tabular-nums">
                <strong className="text-slate-900">{photos.length}</strong>{' '}
                {photos.length > 1 ? 'photos enregistrées' : 'photo enregistrée'}
                {' · '}
                <strong className="text-slate-900">
                  {totalSinglePrints}
                </strong>{' '}
                {totalSinglePrints > 1
                  ? 'impressions « 1 photo »'
                  : 'impression « 1 photo »'}
                {' · '}
                <strong className="text-slate-900">
                  {totalMiniaturesPrints}
                </strong>{' '}
                {totalMiniaturesPrints > 1
                  ? 'impressions « 4 miniatures »'
                  : 'impression « 4 miniatures »'}
                {' · '}
                <strong className="text-slate-900">{totalShares}</strong>{' '}
                {totalShares > 1 ? 'partages' : 'partage'}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleExportZip()}
                  disabled={photos.length === 0 || isExporting}
                  className="inline-flex min-h-[48px] items-center gap-2.5 rounded-2xl bg-sky-600 px-5 py-2.5 text-base font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-45 active:scale-95 whitespace-nowrap">
                  <Archive className="h-5 w-5 shrink-0" />
                  <span>
                    {isExporting
                      ? 'Préparation du ZIP…'
                      : 'Exporter tout en ZIP'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setClearStep(1)}
                  disabled={photos.length === 0}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-red-200 bg-white px-5 py-2.5 text-base font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-45 active:scale-95 whitespace-nowrap">
                  <Trash2 className="h-5 w-5 shrink-0" />
                  <span>Tout effacer</span>
                </button>
              </div>
            </div>

            {loadingPhotos ? (
              <div className="py-20 text-center text-lg font-medium text-slate-500">
                Chargement des photos…
              </div>
            ) : photos.length === 0 ? (
              <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center">
                <Images className="mx-auto h-12 w-12 text-slate-300" />
                <p className="mt-4 font-display text-xl font-bold text-slate-800">
                  Aucune photo enregistrée pour « {activeEvent.name} »
                </p>
                <p className="mt-1 text-base text-slate-500">
                  Les photos validées pour cet événement apparaîtront ici.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {photos.map((photo) => (
                  <article
                    key={photo.id}
                    className="flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                    <button
                      type="button"
                      onClick={() => setLightboxPhoto(photo)}
                      className={`${
                        settings.photoOrientation === 'portrait'
                          ? 'aspect-[2/3]'
                          : 'aspect-[3/2]'
                      } w-full overflow-hidden bg-slate-100 focus:outline-none`}>
                      <img
                        src={photo.url}
                        alt={`Photo prise à ${formatTime(photo.createdAt)}`}
                        className="h-full w-full object-contain transition hover:scale-[1.02]"
                      />
                    </button>

                    <div className="flex flex-col gap-3 p-4">
                      <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
                        <span className="font-bold text-slate-900">
                          {formatTime(photo.createdAt)}
                        </span>
                        <span className="text-slate-500">
                          {formatDay(photo.createdAt)}
                        </span>
                      </div>

                      <div className="space-y-0.5 text-xs font-medium text-slate-600 tabular-nums sm:text-sm">
                        <div>
                          Impressions « 1 photo » :{' '}
                          <strong className="text-slate-900">
                            {photo.printCount || 0}
                          </strong>
                        </div>
                        <div>
                          Impressions « 4 miniatures » :{' '}
                          <strong className="text-slate-900">
                            {photo.miniaturesPrintCount || 0}
                          </strong>
                        </div>
                        <div>
                          Partages :{' '}
                          <strong className="text-slate-900">
                            {photo.shareCount || 0}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setReprintTarget(photo)}
                          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-sky-700 transition hover:bg-sky-100 active:scale-95">
                          <Printer className="h-4 w-4 shrink-0" />
                          <span>Réimprimer</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(photo)}
                          aria-label="Supprimer cette photo"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-red-50 text-red-600 transition hover:bg-red-100 active:scale-95">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'event' && (
          <div className="mx-auto max-w-4xl space-y-6 pb-12">
            {/* Hidden file inputs for logos & JSON config import */}
            <input
              ref={leftLogoInputRef}
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => void handleLogoUpload('left', e)}
            />
            <input
              ref={rightLogoInputRef}
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => void handleLogoUpload('right', e)}
            />
            <input
              ref={importConfigInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImportEventConfig(e)}
            />

            {eventError && (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {eventError}
              </div>
            )}

            {eventSavedNotice && (
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
                <Check className="h-5 w-5 shrink-0" />
                <span>{eventSavedNotice}</span>
              </div>
            )}

            {/* Profils d'événements */}
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    Profils d’événements
                  </h2>
                  <p className="text-sm text-slate-500">
                    Chaque événement conserve ses propres réglages, ses logos et
                    sa galerie de photos.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewEventName('');
                      setShowCreateModal(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#FF5A36] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#F34F2B] active:scale-95">
                    <Plus className="h-4 w-4" />
                    <span>Nouvel événement</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDuplicateActive()}
                    disabled={isEventBusy}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-800 transition hover:bg-slate-200 active:scale-95 disabled:opacity-50">
                    <Copy className="h-4 w-4" />
                    <span>Dupliquer</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {events.map((evt) => {
                  const isActive = evt.id === activeEvent.id;
                  return (
                    <div
                      key={evt.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition ${
                        isActive
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-800'
                      }`}>
                      <button
                        type="button"
                        onClick={() => onSelectEvent(evt.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                            isActive
                              ? 'border-emerald-400 bg-emerald-500 text-white'
                              : 'border-slate-300 bg-white'
                          }`}>
                          {isActive && <Check className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-display text-base font-bold">
                            {evt.name}
                          </div>
                          <div
                            className={`truncate text-xs ${
                              isActive ? 'text-slate-300' : 'text-slate-500'
                            }`}>
                            {evt.homeTitle || 'Sans titre'} ·{' '}
                            {evt.bannerDate || 'Sans date'}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center gap-2">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => onSelectEvent(evt.id)}
                            className="min-h-[40px] rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-slate-100">
                            Activer
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={events.length <= 1 || isEventBusy}
                          onClick={() => void openDeleteEventModal(evt)}
                          title={
                            events.length <= 1
                              ? 'Impossible de supprimer le dernier événement'
                              : `Supprimer ${evt.name}`
                          }
                          aria-label={`Supprimer l’événement ${evt.name}`}
                          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition disabled:cursor-not-allowed disabled:opacity-35 ${
                            isActive
                              ? 'bg-white/10 text-red-300 hover:bg-white/20'
                              : 'bg-red-50 text-red-600 hover:bg-red-100'
                          }`}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Paramètres de l'événement actif */}
            <form
              onSubmit={handleSaveEvent}
              className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Réglages de l’événement : {activeEvent.name}
                </h2>
                <button
                  type="submit"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-2xl bg-[#10B981] px-5 py-2 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#059669] active:scale-95">
                  <Check className="h-4 w-4" />
                  <span>Enregistrer l’événement</span>
                </button>
              </div>

              <div>
                <label
                  htmlFor="eventName"
                  className="block text-sm font-semibold text-slate-700">
                  Nom de l’événement
                </label>
                <input
                  id="eventName"
                  type="text"
                  value={eventDraft.name}
                  onChange={(e) =>
                    setEventDraft({...eventDraft, name: e.target.value})
                  }
                  placeholder="Ex. Marché de Noël 2027"
                  className="mt-2 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="homeTitle"
                    className="block text-sm font-semibold text-slate-700">
                    Titre sur l’écran d’accueil
                  </label>
                  <input
                    id="homeTitle"
                    type="text"
                    value={eventDraft.homeTitle}
                    onChange={(e) =>
                      setEventDraft({...eventDraft, homeTitle: e.target.value})
                    }
                    placeholder="Ex. Photobooth de la kermesse"
                    className="mt-2 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="homeSubtitle"
                    className="block text-sm font-semibold text-slate-700">
                    Sous-titre de l’accueil
                  </label>
                  <input
                    id="homeSubtitle"
                    type="text"
                    value={eventDraft.homeSubtitle}
                    onChange={(e) =>
                      setEventDraft({
                        ...eventDraft,
                        homeSubtitle: e.target.value,
                      })
                    }
                    placeholder="Ex. École Saint-Pierre · Chemillé-en-Anjou"
                    className="mt-2 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="bannerText"
                  className="block text-sm font-semibold text-slate-700">
                  Texte du bandeau de la photo
                </label>
                <input
                  id="bannerText"
                  type="text"
                  value={eventDraft.bannerText}
                  onChange={(e) =>
                    setEventDraft({...eventDraft, bannerText: e.target.value})
                  }
                  placeholder="Ex. Kermesse – École Saint-Pierre – Chemillé-en-Anjou"
                  className="mt-2 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bannerDate"
                  className="block text-sm font-semibold text-slate-700">
                  Date affichée sous le texte du bandeau
                </label>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="bannerDate"
                    type="text"
                    value={eventDraft.bannerDate}
                    onChange={(e) =>
                      setEventDraft({...eventDraft, bannerDate: e.target.value})
                    }
                    placeholder="Ex. 20 juin 2027"
                    className="flex-1 min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEventDraft({
                        ...eventDraft,
                        bannerDate: formatFrenchDate(new Date()),
                      })
                    }
                    className="min-h-[48px] rounded-2xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200 whitespace-nowrap">
                    Date du jour
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Afficher les logos dans le bandeau
                  </div>
                  <div className="text-sm text-slate-500">
                    Logo de gauche et logo de droite autour du texte centré
                  </div>
                </div>
                <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEventDraft({...eventDraft, showBannerLogos: true})
                    }
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2 text-sm font-bold transition ${
                      eventDraft.showBannerLogos !== false
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}>
                    Oui
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEventDraft({...eventDraft, showBannerLogos: false})
                    }
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2 text-sm font-bold transition ${
                      eventDraft.showBannerLogos === false
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}>
                    Non
                  </button>
                </div>
              </div>

              {/* Logos gauche et droite */}
              <div className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
                {/* Logo de gauche */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div>
                    <div className="text-base font-bold text-slate-900">
                      Logo de gauche
                    </div>
                    <div className="text-xs text-slate-500">
                      Affiché au-dessus du titre sur l’accueil et à gauche du
                      bandeau (PNG ou JPEG, max 800 px)
                    </div>
                  </div>

                  <div className="flex h-28 items-center justify-center rounded-2xl border border-slate-200 bg-white p-3">
                    {logoUrls.leftUrl ? (
                      <img
                        src={logoUrls.leftUrl}
                        alt="Aperçu du logo de gauche"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-sm font-medium text-slate-400">
                        Aucun logo
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isEventBusy}
                      onClick={() => leftLogoInputRef.current?.click()}
                      className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                      <ImagePlus className="h-4 w-4 shrink-0" />
                      <span>Changer le logo</span>
                    </button>
                    {eventDraft.leftLogoMode !== 'none' && (
                      <button
                        type="button"
                        disabled={isEventBusy}
                        onClick={() => void handleRemoveLogo('left')}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>Retirer le logo</span>
                      </button>
                    )}
                    {eventDraft.leftLogoMode !== 'default' && (
                      <button
                        type="button"
                        disabled={isEventBusy}
                        onClick={() => void handleRestoreDefaultLogo('left')}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>Par défaut</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Logo de droite */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div>
                    <div className="text-base font-bold text-slate-900">
                      Logo de droite
                    </div>
                    <div className="text-xs text-slate-500">
                      Affiché en grand sur l’accueil et à droite du bandeau (PNG
                      ou JPEG, max 800 px)
                    </div>
                  </div>

                  <div className="flex h-28 items-center justify-center rounded-2xl border border-slate-200 bg-white p-3">
                    {logoUrls.rightUrl ? (
                      <img
                        src={logoUrls.rightUrl}
                        alt="Aperçu du logo de droite"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <span className="text-sm font-medium text-slate-400">
                        Aucun logo
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isEventBusy}
                      onClick={() => rightLogoInputRef.current?.click()}
                      className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                      <ImagePlus className="h-4 w-4 shrink-0" />
                      <span>Changer le logo</span>
                    </button>
                    {eventDraft.rightLogoMode !== 'none' && (
                      <button
                        type="button"
                        disabled={isEventBusy}
                        onClick={() => void handleRemoveLogo('right')}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>Retirer le logo</span>
                      </button>
                    )}
                    {eventDraft.rightLogoMode !== 'default' && (
                      <button
                        type="button"
                        disabled={isEventBusy}
                        onClick={() => void handleRestoreDefaultLogo('right')}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 active:scale-95 disabled:opacity-50 whitespace-nowrap">
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>Par défaut</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-2xl bg-[#10B981] px-7 py-2.5 text-base font-extrabold text-white shadow-sm transition hover:bg-[#059669] active:scale-95">
                  <Check className="h-5 w-5" />
                  <span>Enregistrer l’événement</span>
                </button>
              </div>
            </form>

            {/* Aperçu en direct d'une photo d'exemple */}
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Aperçu en direct de la photo finale
                </h2>
                <p className="text-sm text-slate-500">
                  Vérifiez la mise en page du bandeau et des logos au format{' '}
                  {settings.photoOrientation === 'portrait'
                    ? 'portrait (10 × 15 cm)'
                    : 'paysage (15 × 10 cm)'}
                  .
                </p>
              </div>

              <div className="flex justify-center rounded-2xl bg-slate-100 p-4">
                <canvas
                  ref={previewCanvasRef}
                  className={`max-h-[380px] max-w-full rounded-xl bg-white object-contain shadow-md ring-1 ring-slate-900/10 ${
                    settings.photoOrientation === 'portrait'
                      ? 'aspect-[2/3]'
                      : 'aspect-[3/2]'
                  }`}
                />
              </div>
            </section>

            {/* Sauvegarde / Export / Import des réglages */}
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Sauvegarde et transfert des réglages
                </h2>
                <p className="text-sm text-slate-500">
                  Exportez la configuration et les logos de l’événement actif
                  (sans les photos) pour préparer un événement à l’avance ou le
                  transférer vers une autre tablette.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={isEventBusy}
                  onClick={() => void handleExportEventConfig()}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700 active:scale-95 disabled:opacity-50 sm:text-base">
                  <Download className="h-5 w-5 shrink-0" />
                  <span>Exporter les réglages de l’événement</span>
                </button>

                <button
                  type="button"
                  disabled={isEventBusy}
                  onClick={() => importConfigInputRef.current?.click()}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50 active:scale-95 disabled:opacity-50 sm:text-base">
                  <Upload className="h-5 w-5 shrink-0" />
                  <span>Importer des réglages</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'settings' && (
          <form
            onSubmit={handleSaveSettings}
            className="mx-auto max-w-3xl space-y-6 pb-12">
            {/* Caméra & déclenchement */}
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Caméra et compte à rebours
                </h2>
                <p className="text-sm text-slate-500">
                  Réglages généraux communs à tous les événements.
                </p>
              </div>

              {/* Mode de prise de vue */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Mode de prise de vue
                  </div>
                  <div className="text-sm text-slate-500">
                    {draft.captureMode === 'selfie'
                      ? 'Tablette sur pied : caméra frontale, aperçu miroir, gros bouton centré'
                      : 'Tenu par un bénévole : caméra arrière sans miroir'}
                  </div>
                </div>
                <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => handleSelectCaptureMode('classic')}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.captureMode !== 'selfie'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}>
                    <Camera className="h-4 w-4" />
                    <span>Classique</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectCaptureMode('selfie')}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.captureMode === 'selfie'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}>
                    <Smile className="h-4 w-4" />
                    <span>Selfie</span>
                  </button>
                </div>
              </div>

              {/* Orientation de la photo */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Orientation de la photo
                  </div>
                  <div className="text-sm text-slate-500">
                    S’applique à la photo finale, au cadre de visée et à
                    l’impression
                  </div>
                </div>
                <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({...draft, photoOrientation: 'landscape'})
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.photoOrientation !== 'portrait'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}>
                    <span className="inline-block h-3.5 w-5 rounded-[3px] border-2 border-current" />
                    <span>Paysage</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({...draft, photoOrientation: 'portrait'})
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.photoOrientation === 'portrait'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}>
                    <span className="inline-block h-5 w-3.5 rounded-[3px] border-2 border-current" />
                    <span>Portrait</span>
                  </button>
                </div>
              </div>

              {/* Format par défaut */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Format par défaut
                  </div>
                  <div className="text-sm text-slate-500">
                    Sélectionné automatiquement pour chaque nouvelle photo
                  </div>
                </div>
                <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({...draft, defaultPhotoFormat: 'single'})
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.defaultPhotoFormat !== 'miniatures4'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}>
                    <Square className="h-4 w-4" />
                    <span>1 photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({...draft, defaultPhotoFormat: 'miniatures4'})
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                      draft.defaultPhotoFormat === 'miniatures4'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}>
                    <LayoutGrid className="h-4 w-4" />
                    <span>4 miniatures</span>
                  </button>
                </div>
              </div>

              {/* Camera facing (Classic mode) or front camera info (Selfie mode) */}
              {draft.captureMode !== 'selfie' ? (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      Caméra par défaut (mode Classique)
                    </div>
                    <div className="text-sm text-slate-500">
                      Caméra arrière recommandée pour photographier les familles
                    </div>
                  </div>
                  <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          cameraFacing: 'environment',
                          cameraDeviceId: '',
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                        draft.cameraFacing === 'environment'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}>
                      <Camera className="h-4 w-4" />
                      <span>Arrière</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          cameraFacing: 'user',
                          cameraDeviceId: '',
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                        draft.cameraFacing === 'user'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}>
                      <Camera className="h-4 w-4" />
                      <span>Frontale</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-base font-semibold text-slate-900">
                      Caméra utilisée (mode Selfie)
                    </div>
                    <div className="text-sm text-slate-500">
                      Caméra frontale sélectionnée automatiquement pour le mode
                      Selfie
                    </div>
                  </div>
                  <span className="inline-flex min-h-[40px] items-center gap-2 rounded-2xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-800">
                    <Camera className="h-4 w-4" />
                    <span>Frontale</span>
                  </span>
                </div>
              )}

              {/* Specific camera device selector (stored separately per mode) */}
              {(() => {
                const isSelfieMode = draft.captureMode === 'selfie';
                const currentDeviceId = isSelfieMode
                  ? draft.selfieCameraDeviceId
                  : draft.cameraDeviceId;
                const setDeviceIdForMode = (deviceId: string) =>
                  setDraft(
                    isSelfieMode
                      ? {...draft, selfieCameraDeviceId: deviceId}
                      : {...draft, cameraDeviceId: deviceId},
                  );

                return (
                  <div className="border-t border-slate-100 pt-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold text-slate-900">
                          Objectif / caméra précise (mode{' '}
                          {isSelfieMode ? 'Selfie' : 'Classique'})
                        </div>
                        <div className="text-sm text-slate-500">
                          Choix mémorisé séparément pour le mode{' '}
                          {isSelfieMode ? 'Selfie' : 'Classique'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void refreshCameras(true)}
                        disabled={loadingCameras}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-bold text-slate-700 hover:bg-slate-200 active:scale-95 disabled:opacity-50">
                        <RefreshCw
                          className={`h-4 w-4 ${loadingCameras ? 'animate-spin' : ''}`}
                        />
                        <span>Détecter les caméras</span>
                      </button>
                    </div>

                    {cameraListError && (
                      <p className="text-sm font-medium text-amber-700">
                        {cameraListError}
                      </p>
                    )}

                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setDeviceIdForMode('')}
                        className={`flex w-full min-h-[48px] items-center justify-between rounded-2xl border px-4 py-2.5 text-left text-sm font-semibold transition ${
                          currentDeviceId === ''
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}>
                        <span>
                          Automatique (
                          {isSelfieMode || draft.cameraFacing === 'user'
                            ? 'caméra frontale'
                            : 'caméra arrière'}
                          )
                        </span>
                        {currentDeviceId === '' && (
                          <Check className="h-4 w-4 shrink-0" />
                        )}
                      </button>

                      {availableCameras.map((cam, index) => {
                        const selected = currentDeviceId === cam.deviceId;
                        const label =
                          cam.label.trim() || `Caméra détectée ${index + 1}`;
                        return (
                          <button
                            key={cam.deviceId || `cam-${index}`}
                            type="button"
                            onClick={() => setDeviceIdForMode(cam.deviceId)}
                            className={`flex w-full min-h-[48px] items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-left text-sm font-semibold transition ${
                              selected
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}>
                            <span className="truncate">{label}</span>
                            {selected && <Check className="h-4 w-4 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Countdown duration (0s allowed in Classic, min 3s in Selfie) */}
              {(() => {
                const minCountdown = draft.captureMode === 'selfie' ? 3 : 0;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
                    <div>
                      <div className="text-base font-semibold text-slate-900">
                        Durée du compte à rebours
                      </div>
                      <div className="text-sm text-slate-500">
                        {draft.captureMode === 'selfie'
                          ? 'Minimum 3 s en mode Selfie pour laisser le temps de prendre la pose (défaut : 3 s)'
                          : '0 s = déclenchement immédiat sans attente (défaut : 3 s)'}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={draft.countdownSeconds <= minCountdown}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            countdownSeconds: Math.max(
                              minCountdown,
                              draft.countdownSeconds - 1,
                            ),
                          })
                        }
                        aria-label="Diminuer"
                        className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40">
                        <Minus className="h-5 w-5" />
                      </button>
                      <span className="min-w-[6.5rem] text-center font-display text-xl font-bold tabular-nums">
                        {draft.countdownSeconds === 0
                          ? '0 s (immédiat)'
                          : `${draft.countdownSeconds} s`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            countdownSeconds: Math.min(
                              10,
                              draft.countdownSeconds + 1,
                            ),
                          })
                        }
                        aria-label="Augmenter"
                        className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95">
                        <Plus className="h-5 w-5" />
                      </button>
                    </div>
                  </div>
                );
              })()}
            </section>

            {/* Délais d'inactivité & sécurité */}
            <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Délais d’inactivité et sécurité
              </h2>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Retour automatique (Visualisation)
                  </div>
                  <div className="text-sm text-slate-500">
                    Enregistre la photo et revient à l’accueil (défaut : 120 s)
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        previewTimeoutSeconds: Math.max(
                          15,
                          draft.previewTimeoutSeconds - 15,
                        ),
                      })
                    }
                    aria-label="Diminuer"
                    className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95">
                    <Minus className="h-5 w-5" />
                  </button>
                  <span className="w-20 text-center font-display text-xl font-bold tabular-nums">
                    {draft.previewTimeoutSeconds} s
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        previewTimeoutSeconds: Math.min(
                          600,
                          draft.previewTimeoutSeconds + 15,
                        ),
                      })
                    }
                    aria-label="Augmenter"
                    className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95">
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
                <div>
                  <div className="text-base font-semibold text-slate-900">
                    Retour automatique (Autres écrans)
                  </div>
                  <div className="text-sm text-slate-500">
                    Caméra et code PIN sans action (défaut : 30 s)
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        otherTimeoutSeconds: Math.max(
                          10,
                          draft.otherTimeoutSeconds - 5,
                        ),
                      })
                    }
                    aria-label="Diminuer"
                    className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95">
                    <Minus className="h-5 w-5" />
                  </button>
                  <span className="w-20 text-center font-display text-xl font-bold tabular-nums">
                    {draft.otherTimeoutSeconds} s
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        otherTimeoutSeconds: Math.min(
                          300,
                          draft.otherTimeoutSeconds + 5,
                        ),
                      })
                    }
                    aria-label="Augmenter"
                    className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-800 hover:bg-slate-200 active:scale-95">
                    <Plus className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-5">
                <label
                  htmlFor="adminPin"
                  className="block text-base font-semibold text-slate-900">
                  Code PIN bénévole (4 à 8 chiffres)
                </label>
                <input
                  id="adminPin"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{4,8}"
                  maxLength={8}
                  value={draft.adminPin}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      adminPin: e.target.value.replace(/\D/g, ''),
                    })
                  }
                  className="mt-2 w-48 min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 font-display text-xl font-bold tracking-widest text-slate-900 tabular-nums focus:border-slate-900 focus:outline-none"
                />
                {pinError && (
                  <p className="mt-2 text-sm font-semibold text-red-600">
                    {pinError}
                  </p>
                )}
              </div>
            </section>

            {/* Save actions */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 py-3 text-base font-bold text-slate-700 hover:bg-slate-50 active:scale-95">
                <RotateCcw className="h-4 w-4" />
                <span>Valeurs par défaut</span>
              </button>

              <div className="flex items-center gap-4">
                {savedNotice && (
                  <span className="inline-flex items-center gap-1.5 text-base font-bold text-emerald-700">
                    <Check className="h-5 w-5" />
                    Réglages enregistrés
                  </span>
                )}
                <button
                  type="submit"
                  className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-[#10B981] px-8 py-3 text-lg font-extrabold text-white shadow-sm transition hover:bg-[#059669] active:scale-95">
                  <Check className="h-5 w-5" />
                  <span>Enregistrer</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Create new event modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
          onClick={() => setShowCreateModal(false)}>
          <form
            onSubmit={handleConfirmCreateEvent}
            className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl font-bold text-slate-900">
              Nouvel événement
            </h3>
            <p className="mt-1.5 text-sm text-slate-600">
              Donnez un nom à cet événement pour le distinguer dans la liste.
            </p>
            <input
              type="text"
              autoFocus
              required
              value={newEventName}
              onChange={(e) => setNewEventName(e.target.value)}
              placeholder="Ex. Marché de Noël 2027"
              className="mt-4 w-full min-h-[48px] rounded-2xl border border-slate-300 px-4 py-2.5 text-base text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200">
                Annuler
              </button>
              <button
                type="submit"
                disabled={!newEventName.trim()}
                className="flex-1 min-h-[48px] rounded-2xl bg-[#FF5A36] font-bold text-white hover:bg-[#F34F2B] disabled:opacity-50">
                Créer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete event confirmation */}
      {deleteEventTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
          onClick={() => !isEventBusy && setDeleteEventTarget(null)}>
          <div
            className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl font-bold text-slate-900">
              Supprimer « {deleteEventTarget.name} » ?
            </h3>
            <p className="mt-2 text-base text-slate-600">
              {deleteEventPhotoCount > 0
                ? `Cet événement contient ${deleteEventPhotoCount} ${
                    deleteEventPhotoCount > 1 ? 'photos' : 'photo'
                  }. L’événement, ses réglages, ses logos et toutes ses photos seront définitivement supprimés.`
                : 'Cet événement, ses réglages et ses logos seront définitivement supprimés.'}
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                disabled={isEventBusy}
                onClick={() => setDeleteEventTarget(null)}
                className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200">
                Annuler
              </button>
              <button
                type="button"
                disabled={isEventBusy}
                onClick={() => void handleConfirmDeleteEvent()}
                className="flex-1 min-h-[48px] rounded-2xl bg-red-600 font-bold text-white hover:bg-red-700">
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reprint format chooser */}
      {reprintTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
          onClick={() => !isReprinting && setReprintTarget(null)}>
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl sm:p-7"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl font-bold text-slate-900">
              Réimprimer cette photo
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 sm:text-base">
              Choisissez le format d’impression pour la photo prise à{' '}
              {formatTime(reprintTarget.createdAt)} :
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isReprinting}
                onClick={() => void handleReprint(reprintTarget, 'single')}
                className="flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-2xl bg-[#0EA5E9] px-4 py-3 font-display text-base font-extrabold text-white shadow-sm transition hover:bg-[#0284C7] active:scale-95 disabled:opacity-60">
                <Square className="h-6 w-6" />
                <span>1 photo</span>
              </button>
              <button
                type="button"
                disabled={isReprinting}
                onClick={() =>
                  void handleReprint(reprintTarget, 'miniatures4')
                }
                className="flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 font-display text-base font-extrabold text-white shadow-sm transition hover:bg-slate-800 active:scale-95 disabled:opacity-60">
                <LayoutGrid className="h-6 w-6" />
                <span>4 miniatures</span>
              </button>
            </div>
            <button
              type="button"
              disabled={isReprinting}
              onClick={() => setReprintTarget(null)}
              className="mt-4 w-full min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200 disabled:opacity-60">
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* Single photo delete confirmation */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
          onClick={() => setDeleteTarget(null)}>
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-2xl font-bold text-slate-900">
              Supprimer cette photo ?
            </h3>
            <p className="mt-2 text-base text-slate-600">
              La photo prise à {formatTime(deleteTarget.createdAt)} sera
              définitivement effacée de la tablette.
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200">
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="flex-1 min-h-[48px] rounded-2xl bg-red-600 font-bold text-white hover:bg-red-700">
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear all double confirmation (scoped to active event) */}
      {clearStep > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
          onClick={() => setClearStep(0)}>
          <div
            className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            {clearStep === 1 ? (
              <>
                <h3 className="font-display text-2xl font-bold text-slate-900">
                  Tout effacer ?
                </h3>
                <p className="mt-2 text-base text-slate-600">
                  Vous êtes sur le point de supprimer les{' '}
                  <strong>{photos.length}</strong> photos de l’événement{' '}
                  <strong>« {activeEvent.name} »</strong>. Pensez à exporter le
                  fichier ZIP avant !
                </p>
                <div className="mt-6 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setClearStep(0)}
                    className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200">
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearStep(2)}
                    className="flex-1 min-h-[48px] rounded-2xl bg-red-600 font-bold text-white hover:bg-red-700">
                    Continuer
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="font-display text-2xl font-bold text-red-700">
                  Confirmation définitive
                </h3>
                <p className="mt-2 text-base text-slate-700">
                  Cette action est irréversible. Toutes les photos de{' '}
                  <strong>« {activeEvent.name} »</strong> seront perdues
                  définitivement.
                </p>
                <div className="mt-6 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setClearStep(0)}
                    className="flex-1 min-h-[48px] rounded-2xl bg-slate-100 font-bold text-slate-700 hover:bg-slate-200">
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmClearAll()}
                    className="flex-1 min-h-[48px] rounded-2xl bg-red-700 font-bold text-white hover:bg-red-800">
                    Oui, tout supprimer
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Lightbox preview */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6"
          onClick={() => setLightboxPhoto(null)}>
          <button
            type="button"
            onClick={() => setLightboxPhoto(null)}
            aria-label="Fermer"
            style={{
              top: 'max(1rem, env(safe-area-inset-top))',
              right: 'max(1rem, env(safe-area-inset-right))',
            }}
            className="fixed flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-900 shadow-lg">
            <X className="h-6 w-6" />
          </button>
          <img
            src={lightboxPhoto.url}
            alt="Aperçu"
            className="max-h-[90dvh] max-w-[90vw] rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
