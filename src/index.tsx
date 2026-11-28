import React, {useEffect, useMemo, useRef, useState, useCallback} from 'react';
import {
  Alert,
  Animated,
  Easing,
  PanResponder,
  Platform,
  UIManager,
  LogBox,
} from 'react-native';

// i18n
import {
  I18nextProvider,
  i18n,
  setLanguage,
  getLanguage,
  useTranslation,
} from './i18n';

// Components
import ErrorBoundary from './components/ErrorBoundary';
import MainScreen from './components/Inspector/MainScreen';
import {ConfirmationModal} from './components/Inspector/ConfirmationModal';
import GlobalCrashScreenModal from './components/Inspector/GlobalCrashScreenModal';
import {
  InspectorContext,
  animateNextLayout,
  InspectorContextValue,
} from './components/Inspector/InspectorContext';

// Helpers
import {
  formatDisplayUrl,
  getNavigationInfo,
  getLogPageName,
  deduplicateLogs,
  getDomainColor,
  getEventCategory,
  matchNetworkLogQuery,
  scoreNetworkLogQuery,
  setupMemoryWarningHandler,
  isUrlHidden,
} from './helpers';
// #5 — settings persistence
import {
  loadSettings,
  saveSettings,
  setCustomStorage,
  clearPersistedSettings,
  calculateRamBasedLimits,
} from './helpers/settingsStore';
import {
  getNativeSystemMetrics,
  pushNativeLogRecord,
  fetchNativeCachedPage,
} from './native/NativeInspector';

// Network
import {
  setupNetworkLogger,
  clearNetworkLogs,
  subscribeNetworkLogs,
  getNetworkLogs,
  setNetworkModuleEnabled,
  setMaxNetworkLogsLimit,
  setRouteInfoProvider,
} from './customHooks/networkLogger';

// Console
import {
  setupConsoleLogger,
  clearConsoleLogs,
  subscribeConsoleLogs,
  setConsoleModuleEnabled,
} from './customHooks/consoleLogger';
import {IGNORED_LOG_PREFIXES} from './customHooks/logFilters';

// Crash Protection
import {
  setupGlobalCrashHandler,
  subscribeCrashEvents,
  getCrashRecords,
  clearCrashRecords,
  setMaxCrashLogsLimit,
  setCrashModuleEnabled,
  triggerGlobalCrashScreen,
  DEFAULT_CRASH_IGNORED_TYPES,
  setCrashIgnoredTypesConfig,
  setCrashModalTriggerPolicyConfig,
  applyCrashPolicyPreset as applyPresetToCrashHandler,
} from './customHooks/crashHandler';
import {CrashIgnoredTypes, CrashModalTriggerPolicy} from './types';

import {
  subscribePushEvents,
  getPushRecords,
  clearPushRecords,
  setMaxPushRecordsLimit,
  simulateTestPush,
} from './customHooks/pushNotificationLogger';

import {
  setupSocketLogger,
  clearSocketRecords,
  subscribeSocketRecords,
  getSocketRecords,
  setSocketModuleEnabled,
  setMaxSocketRecordsLimit,
  simulateTestSocket,
  setSocketRouteInfoProvider,
  deleteSocketRecord,
  deleteMultipleSocketRecords,
} from './customHooks/socketLogger';

import {
  trackActiveTelemetryHeartbeat,
  setTelemetryEnabled,
  trackTelemetryEvent,
  trackInspectorOpen,
  trackInspectorClose,
  trackInspectorTabView,
  trackInspectorScreenView,
  trackInspectorExport,
  trackInspectorClear,
  trackInspectorFilter,
  trackInspectorMediaCapture,
  trackInspectorCrashCaptured,
  trackInspectorLanguageChanged,
  trackInspectorAction,
} from './helpers/telemetry';

import {
  subscribeAnalyticsEvents,
  clearAnalyticsEvents,
  autoSetupAnalyticsLogger,
  isAnalyticsConnected,
  setAnalyticsModuleEnabled,
} from './customHooks/analyticsLogger';

import {
  getReduxState,
  subscribeReduxState,
  setReduxAutoRefresh,
  getLastActionForReducer,
  clearActionHistory,
  isReduxConnected,
  setReduxModuleEnabled,
} from './customHooks/reduxLogger';

import {
  hideNativeFloatingButton,
  subscribeNativeFloatingButtonPress,
  subscribeNativeDeviceShake,
  enableNativeCrashProtection,
  isNativeModuleAvailable,
} from './native/NativeInspector';

import {
  fetchRemoteConfigModuleStatus,
  fetchRemoteConfigSettings,
  type InspectorRemoteConfigResult,
} from './helpers/remoteConfig';
import {ScreenCapture, CapturedMediaItem} from './capture';

// Constants
import {
  StatusFilter,
  NetworkLog,
  RouteInfo,
  LocalFilter,
  SortOrder,
  GroupedListItem,
  ActiveTab,
  SettingsSubTab,
  ConsoleLog,
  Method,
  AnalyticsEvent,
  AnalyticsFilters,
  NetworkInspectorProps,
  CrashRecord,
  PushNotificationRecord,
  SocketConnectionRecord,
  SearchScope,
} from './types';
import {LIB_VERSION, DEFAULT_HIDDEN_URL_PATTERNS} from './constants';

// Stylesheet
import {toggleGlobalTheme} from './styles';

type InspectorCommand = 'open' | 'close' | 'restore';
const inspectorCommandListeners = new Set<(cmd: InspectorCommand) => void>();

const openInspector = () => {
  inspectorCommandListeners.forEach(listener => listener('open'));
};

const closeInspector = () => {
  inspectorCommandListeners.forEach(listener => listener('close'));
};

const reopenInspector = (openModal: boolean = false) => {
  inspectorCommandListeners.forEach(listener =>
    listener(openModal ? 'open' : 'restore'),
  );
};

const NetworkInspector = ({
  enabled = true,
  storage,
  navigationRef,
  appIcon,
  environment,
  initialVisible = false,
  visible: controlledVisible,
  remoteConfig = false,
  captureWidgetEnabled: propCaptureWidgetEnabled,
  onHide,
  onOpen,
  onClose,
}: NetworkInspectorProps): React.JSX.Element | null => {
  // Set custom storage synchronously during render phase
  setCustomStorage(storage || null);
  const {t} = useTranslation();

  const [isDark, setIsDark] = useState(false);
  const [reduxState, setReduxState] = useState<any>(null);
  // Per-reducer last action is kept in component state so the
  // Redux tab re-renders live on every dispatch, independent of the state tree ref.
  const [reduxLastActionMap, setReduxLastActionMap] = useState<
    Record<string, any>
  >({});
  // Inspector panel height as a percentage of the screen (configurable in Settings).
  const [modalHeightPercent, setModalHeightPercent] = useState<number>(90);
  const [modalAnimationType, setModalAnimationType] = useState<
    'slide' | 'fade' | 'none'
  >('slide');

  const [logs, setLogs] = useState<NetworkLog[]>([]);
  const [visible, setVisible] = useState<boolean>(
    controlledVisible ?? initialVisible ?? false,
  );
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);

  const minimizeInspector = useCallback(() => {
    setIsMinimized(true);
    setVisible(false);
  }, []);

  const dismissInspector = useCallback(() => {
    setIsDismissed(true);
    setVisible(false);
    hideNativeFloatingButton().catch(() => {});
    onHide?.();
  }, [onHide]);

  useEffect(() => {
    if (controlledVisible !== undefined) {
      if (controlledVisible) {
        setIsDismissed(false);
      }
      setVisible(controlledVisible);
    }
  }, [controlledVisible]);

  useEffect(() => {
    if (enabled) {
      setIsDismissed(false);
    }
  }, [enabled]);

  useEffect(() => {
    const handleCommand = (cmd: InspectorCommand) => {
      if (cmd === 'open') {
        setIsDismissed(false);
        setIsMinimized(false);
        setVisible(true);
      } else if (cmd === 'restore') {
        setIsDismissed(false);
        setIsMinimized(false);
        setVisible(false);
      } else if (cmd === 'close') {
        setIsMinimized(false);
        setVisible(false);
      }
    };
    inspectorCommandListeners.add(handleCommand);
    return () => {
      inspectorCommandListeners.delete(handleCommand);
    };
  }, []);

  const prevVisibleRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevVisibleRef.current !== null && prevVisibleRef.current !== visible) {
      if (visible) {
        onOpen?.();
      } else {
        onClose?.();
      }
    }
    prevVisibleRef.current = visible;
  }, [visible, onOpen, onClose]);

  const [isReady, setIsReady] = useState(false);
  const [selected, setSelected] = useState<NetworkLog | null>(null);
  const [selectedLogs, setSelectedLogs] = useState<Set<number>>(new Set());
  const [selectedConsoleLogs, setSelectedConsoleLogs] = useState<Set<number>>(
    new Set(),
  );
  const [confirmModal, setConfirmModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const [search, setSearch] = useState('');
  const [searchScope, setSearchScope] = useState<SearchScope>('all');
  const [isRegexSearch, setIsRegexSearch] = useState<boolean>(false);
  const [isCaseSensitive, setIsCaseSensitive] = useState<boolean>(false);
  const [isGroupByPageEnabled, setIsGroupByPageEnabled] =
    useState<boolean>(true);
  const [hiddenUrlPatterns, setHiddenUrlPatterns] = useState<string[]>(() => [
    ...DEFAULT_HIDDEN_URL_PATTERNS,
  ]);
  const [quickFilter, setQuickFilter] = useState<string>('all');
  const [detailSearch, setDetailSearch] = useState('');
  const [reduxSearch, setReduxSearch] = useState('');
  const [selectedReduxSlice, setSelectedReduxSlice] = useState<string | null>(
    null,
  );
  const [selectedReduxAction, setSelectedReduxAction] = useState<any | null>(
    null,
  );
  const [reduxActiveSubTab, setReduxActiveSubTab] = useState<
    'state' | 'timeline'
  >('state');

  const [apiDetailActiveTab, setApiDetailActiveTab] = useState<
    'metadata' | 'headers' | 'request' | 'response'
  >('response');

  useEffect(() => {
    LogBox.ignoreAllLogs(enabled);
    return () => {
      LogBox.ignoreAllLogs(false);
    };
  }, [enabled]);

  useEffect(() => {
    if (selected) {
      setApiDetailActiveTab('response');
      setDetailSearch('');
    }
  }, [selected]);
  const [statusFilters, setStatusFilters] = useState<Set<StatusFilter>>(
    new Set(),
  );
  const [methodFilters, setMethodFilters] = useState<Set<Method>>(new Set());
  const [latencyFilter, setLatencyFilter] = useState<
    'all' | 'fast' | 'normal' | 'slow'
  >('all');
  const [protocolFilter, setProtocolFilter] = useState<
    'all' | 'https' | 'http'
  >('all');
  const [networkSortBy, setNetworkSortBy] = useState<
    'time_desc' | 'time_asc' | 'duration_desc' | 'duration_asc' | 'size_desc'
  >('time_desc');
  const [sectionFilters, setSectionFilters] = useState<
    Record<string, Set<LocalFilter>>
  >({});
  const [sectionExpandOverrides, setSectionExpandOverrides] = useState<
    Map<string, boolean>
  >(() => new Map());
  const [sectionLimits, setSectionLimits] = useState<Record<string, number>>(
    {},
  );
  const [showHeaderInfo, setShowHeaderInfo] = useState(true);
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  // #7 — sort order for the Logs (console) tab
  const [logSortOrder, setLogSortOrder] = useState<SortOrder>('newest');
  const [reqExpanded, setReqExpanded] = useState<boolean | undefined>(true);
  const [resExpanded, setResExpanded] = useState<boolean | undefined>(true);
  const [showReqDiff, setShowReqDiff] = useState<boolean>(false);
  const [showResDiff, setShowResDiff] = useState<boolean>(false);

  // ─── Analytics state ───────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<ActiveTab>('apis');
  const [analyticsEvents, setAnalyticsEvents] = useState<AnalyticsEvent[]>([]);

  // ─── Logs state ────────────────────────────────────────────────────────────
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLog[]>([]);
  const latestNetworkLogsRef = useRef<NetworkLog[]>([]);
  const latestConsoleLogsRef = useRef<ConsoleLog[]>([]);
  const latestAnalyticsEventsRef = useRef<AnalyticsEvent[]>([]);
  const [selectedLog, setSelectedLog] = useState<ConsoleLog | null>(null);
  const [lastReadLogsCount, setLastReadLogsCount] = useState(0);
  const [lastReadApisCount, setLastReadApisCount] = useState(0);
  const [lastReadCrashesCount, setLastReadCrashesCount] = useState(0);
  const [mediaCount, setMediaCount] = useState(0);
  const [previewMediaItem, setPreviewMediaItem] =
    useState<CapturedMediaItem | null>(null);

  const refreshMediaCount = useCallback(async () => {
    try {
      const items = await ScreenCapture.getMediaList();
      const count = items ? items.length : 0;
      setMediaCount(count);
      return count;
    } catch {
      setMediaCount(0);
      return 0;
    }
  }, []);

  useEffect(() => {
    if (visible) {
      refreshMediaCount();
    }
  }, [visible, refreshMediaCount]);

  // ─── Crash state ───────────────────────────────────────────────────────────
  const [crashRecords, setCrashRecords] = useState<CrashRecord[]>(() =>
    getCrashRecords(),
  );
  const [selectedCrash, setSelectedCrash] = useState<CrashRecord | null>(null);
  const [activeGlobalCrash, setActiveGlobalCrash] =
    useState<CrashRecord | null>(null);
  const [maxCrashLogs, setMaxCrashLogs] = useState<number>(50);
  const [crashIgnoredTypes, setCrashIgnoredTypes] = useState<CrashIgnoredTypes>(
    () => ({
      ...DEFAULT_CRASH_IGNORED_TYPES,
    }),
  );
  const [crashModalTriggerPolicy, setCrashModalTriggerPolicyState] =
    useState<CrashModalTriggerPolicy>('fatal_only');

  useEffect(() => {
    setMaxCrashLogsLimit(maxCrashLogs);
  }, [maxCrashLogs]);

  useEffect(() => {
    setCrashIgnoredTypesConfig(crashIgnoredTypes);
  }, [crashIgnoredTypes]);

  useEffect(() => {
    setCrashModalTriggerPolicyConfig(crashModalTriggerPolicy);
  }, [crashModalTriggerPolicy]);

  const applyCrashPolicyPreset = useCallback(
    (preset: 'balanced' | 'max_shield' | 'silent') => {
      const updated = applyPresetToCrashHandler(preset);
      setCrashIgnoredTypes(updated);
    },
    [],
  );

  useEffect(() => {
    if (visible) {
      if (activeTab === 'apis') {
        setLastReadApisCount(logs.length);
      }
      if (activeTab === 'logs') {
        setLastReadLogsCount(consoleLogs.length);
      }
      if (activeTab === 'crash') {
        setLastReadCrashesCount(crashRecords.length);
      }
    }
  }, [visible]);

  useEffect(() => {
    if (activeTab === 'apis') {
      setLastReadApisCount(logs.length);
    }
  }, [activeTab, logs.length]);

  useEffect(() => {
    if (activeTab === 'logs') {
      setLastReadLogsCount(consoleLogs.length);
    }
  }, [activeTab, consoleLogs.length]);

  useEffect(() => {
    if (activeTab === 'crash') {
      setLastReadCrashesCount(crashRecords.length);
    }
  }, [activeTab, crashRecords.length]);

  // ─── Push Notifications state ──────────────────────────────────────────────
  const [pushRecords, setPushRecords] = useState<PushNotificationRecord[]>(() =>
    getPushRecords(),
  );
  const [selectedPush, setSelectedPush] =
    useState<PushNotificationRecord | null>(null);
  const [pushSearch, setPushSearch] = useState<string>('');
  const [pushQuickFilter, setPushQuickFilter] = useState<string>('all');
  const [lastReadPushCount, setLastReadPushCount] = useState<number>(0);
  const [maxPushLogs, setMaxPushLogs] = useState<number>(50);

  useEffect(() => {
    setMaxPushRecordsLimit(maxPushLogs);
  }, [maxPushLogs]);

  useEffect(() => {
    const unsub = subscribePushEvents(records => {
      setPushRecords(records);
    });
    return unsub;
  }, []);

  const unreadPushCount = useMemo(() => {
    if (activeTab === 'push') return 0;
    return Math.max(0, pushRecords.length - lastReadPushCount);
  }, [activeTab, pushRecords.length, lastReadPushCount]);

  useEffect(() => {
    if (visible && activeTab === 'push') {
      setLastReadPushCount(pushRecords.length);
    }
  }, [visible, activeTab, pushRecords.length]);

  const filteredPushRecords = useMemo(() => {
    let result = pushRecords;
    if (pushQuickFilter !== 'all') {
      if (pushQuickFilter === 'foreground') {
        result = result.filter(
          r => (r.appState || '').toLowerCase() === 'foreground',
        );
      } else if (pushQuickFilter === 'background') {
        result = result.filter(
          r => (r.appState || '').toLowerCase() === 'background',
        );
      } else if (pushQuickFilter === 'opened') {
        result = result.filter(r => r.action === 'opened');
      } else if (pushQuickFilter.startsWith('source:')) {
        const src = pushQuickFilter.replace('source:', '').toLowerCase();
        result = result.filter(r => (r.source || '').toLowerCase() === src);
      }
    }

    if (pushSearch.trim()) {
      const q = pushSearch.trim().toLowerCase();
      result = result.filter(r => {
        if (r.title && r.title.toLowerCase().includes(q)) return true;
        if (r.body && r.body.toLowerCase().includes(q)) return true;
        if (r.id && r.id.toLowerCase().includes(q)) return true;
        if (r.source && r.source.toLowerCase().includes(q)) return true;
        if (r.domain && r.domain.toLowerCase().includes(q)) return true;
        if (r.channelId && r.channelId.toLowerCase().includes(q)) return true;
        if (r.data && JSON.stringify(r.data).toLowerCase().includes(q))
          return true;
        return false;
      });
    }

    return result;
  }, [pushRecords, pushQuickFilter, pushSearch]);

  // ─── WebSocket / Socket.IO state ──────────────────────────────────────────
  const [socketRecords, setSocketRecords] = useState<SocketConnectionRecord[]>(
    () => getSocketRecords(),
  );
  const [selectedSocket, setSelectedSocket] =
    useState<SocketConnectionRecord | null>(null);
  const [socketSearch, setSocketSearch] = useState<string>('');
  const [socketQuickFilter, setSocketQuickFilter] = useState<string>('all');
  const [lastReadSocketCount, setLastReadSocketCount] = useState<number>(0);
  const [maxSocketLogs, setMaxSocketLogs] = useState<number>(50);

  useEffect(() => {
    setMaxSocketRecordsLimit(maxSocketLogs);
  }, [maxSocketLogs]);

  useEffect(() => {
    const unsub = subscribeSocketRecords(records => {
      setSocketRecords(records);
    });
    return unsub;
  }, []);

  const unreadSocketCount = useMemo(() => {
    if (activeTab === 'socket') return 0;
    return Math.max(0, socketRecords.length - lastReadSocketCount);
  }, [activeTab, socketRecords.length, lastReadSocketCount]);

  useEffect(() => {
    if (visible && activeTab === 'socket') {
      setLastReadSocketCount(socketRecords.length);
    }
  }, [visible, activeTab, socketRecords.length]);

  const filteredSocketRecords = useMemo(() => {
    let result = socketRecords;
    if (socketQuickFilter !== 'all') {
      if (socketQuickFilter === 'open') {
        result = result.filter(
          r => (r.status || 'open').toLowerCase() === 'open',
        );
      } else if (socketQuickFilter === 'closed') {
        result = result.filter(
          r => (r.status || '').toLowerCase() === 'closed',
        );
      } else if (socketQuickFilter === 'error') {
        result = result.filter(r => (r.status || '').toLowerCase() === 'error');
      } else if (socketQuickFilter === 'sio') {
        result = result.filter(
          r => r.client === 'socket.io' || r.url.includes('/socket.io'),
        );
      } else if (socketQuickFilter === 'wss') {
        result = result.filter(r => r.url.startsWith('wss://'));
      } else if (socketQuickFilter === 'ws') {
        result = result.filter(r => r.url.startsWith('ws://'));
      }
    }

    if (socketSearch.trim()) {
      const q = socketSearch.trim().toLowerCase();
      result = result.filter(r => {
        if (r.url && r.url.toLowerCase().includes(q)) return true;
        if (r.id && r.id.toLowerCase().includes(q)) return true;
        if (r.client && r.client.toLowerCase().includes(q)) return true;
        if (r.caller && r.caller.toLowerCase().includes(q)) return true;
        if (r.query && JSON.stringify(r.query).toLowerCase().includes(q))
          return true;
        if (
          r.frames &&
          r.frames.some(f => {
            if (f.eventName && f.eventName.toLowerCase().includes(q))
              return true;
            if (typeof f.data === 'string' && f.data.toLowerCase().includes(q))
              return true;
            if (
              f.data &&
              typeof f.data === 'object' &&
              JSON.stringify(f.data).toLowerCase().includes(q)
            )
              return true;
            return false;
          })
        )
          return true;
        return false;
      });
    }

    return result;
  }, [socketRecords, socketQuickFilter, socketSearch]);

  const [maxConsoleLogs, setMaxConsoleLogs] = useState<number>(300);
  const [showConsoleLevels, setShowConsoleLevels] = useState<{
    info: boolean;
    warn: boolean;
    error: boolean;
  }>({
    info: true,
    warn: true,
    error: true,
  });
  const visibleConsoleLogs = useMemo(() => {
    const filtered = consoleLogs.filter(log => {
      const type = log.type;
      if (type === 'info' && !showConsoleLevels?.info) return false;
      if (type === 'warn' && !showConsoleLevels?.warn) return false;
      if (type === 'error' && !showConsoleLevels?.error) return false;

      const message = log.message || '';
      const allPrefixes = [
        ...((IGNORED_LOG_PREFIXES && IGNORED_LOG_PREFIXES.info) || []),
        ...((IGNORED_LOG_PREFIXES && IGNORED_LOG_PREFIXES.warn) || []),
        ...((IGNORED_LOG_PREFIXES && IGNORED_LOG_PREFIXES.error) || []),
      ].filter(p => typeof p === 'string' && p.trim().length > 0);
      const isIgnored = allPrefixes.some(
        prefix =>
          message
            .toLowerCase()
            .trim()
            .startsWith(prefix.toLowerCase().trim()) ||
          message.toLowerCase().trim().includes(prefix.toLowerCase().trim()),
      );
      return !isIgnored;
    });
    return filtered.slice(0, maxConsoleLogs);
  }, [consoleLogs, showConsoleLevels, maxConsoleLogs]);
  const [logSearch, setLogSearch] = useState('');
  const [logFilters, setLogFilters] = useState<
    Set<'all' | 'info' | 'warn' | 'error' | 'user-log' | 'analytics'>
  >(new Set(['user-log']));

  // ─── Settings state ──────────────────────────────────────────────────────────
  const [settingsPage, setSettingsPage] = useState<
    'main' | 'apis' | 'logs' | 'analytics' | 'redux' | null
  >(null);
  const [isAboutOpen, setIsAboutOpen] = useState<boolean>(false);
  const [isSupportOpen, setIsSupportOpen] = useState<boolean>(false);
  const [settingsActiveSubTab, setSettingsActiveSubTab] =
    useState<SettingsSubTab>('module');
  const [tabVisibility, setTabVisibility] = useState<
    Record<ActiveTab, boolean>
  >({
    apis: true,
    logs: true,
    perf: true,
    analytics: true,
    redux: true,
    crash: true,
    push: true,
    socket: true,
    device: true,
    storage: true,
    media: true,
  });

  const [maxNetworkLogs, setMaxNetworkLogs] = useState<number>(250);
  const [maxAnalyticsEventsLimit, setMaxAnalyticsEventsLimit] =
    useState<number>(150);
  const [isAutoRamLimitEnabled, setIsAutoRamLimitEnabled] =
    useState<boolean>(true);
  const [deviceFreeRamMb, setDeviceFreeRamMb] = useState<number>(1800);

  const [reduxAutoRefresh, setReduxAutoRefreshState] = useState<boolean>(true);
  const [reduxExpandDepth, setReduxExpandDepth] = useState<number>(1);

  // ─── Capture & Recording Settings ──────────────────────────────────────────
  const [captureFps, setCaptureFps] = useState<number>(60);
  const [captureScale, setCaptureScale] = useState<number>(0.5);
  const [captureBitrate, setCaptureBitrate] = useState<number>(0); // 0 = auto
  const [captureMaxDurationSeconds, setCaptureMaxDurationSeconds] =
    useState<number>(120);
  const [captureImageFormat, setCaptureImageFormat] = useState<
    'png' | 'jpeg' | 'webp'
  >('png');
  const [captureAudioMode, setCaptureAudioMode] = useState<
    'none' | 'app' | 'mic'
  >('none');
  const [captureAutoHide, setCaptureAutoHide] = useState<boolean>(true);
  const [captureAutoGif, setCaptureAutoGif] = useState<boolean>(true);
  const [captureWidgetEnabled, setCaptureWidgetEnabled] = useState<boolean>(
    propCaptureWidgetEnabled ?? true,
  );

  // #7 — Peek-through mode: makes inspector semi-transparent so user can see app behind
  const [peekMode, setPeekMode] = useState<boolean>(false);
  const [peekOpacity, setPeekOpacity] = useState<number>(0.3);

  // #6 — tab the inspector opens on. Shown with a DEFAULT badge in Settings.
  const [defaultTab, setDefaultTab] = useState<ActiveTab>('apis');
  const [showUpdateToast, setShowUpdateToast] = useState<boolean>(true);
  const [isUpdatePopupVisible, setIsUpdatePopupVisible] =
    useState<boolean>(false);

  // Synchronize runtime background listeners with active settings
  useEffect(() => {
    setNetworkModuleEnabled(!!tabVisibility.apis);
    setConsoleModuleEnabled(!!tabVisibility.logs);
    setAnalyticsModuleEnabled(!!tabVisibility.analytics);
    setReduxModuleEnabled(!!tabVisibility.redux);
    setCrashModuleEnabled(!!tabVisibility.crash);
    setSocketModuleEnabled(!!tabVisibility.socket);
  }, [tabVisibility]);

  // Query native hardware RAM and auto-tune limits if auto-RAM is active
  useEffect(() => {
    getNativeSystemMetrics()
      .then(metrics => {
        if (metrics) {
          const freeRam = metrics.totalPhysicalRamMb - metrics.residentRamMb;
          const freeMb = Math.max(
            200,
            Math.round(freeRam > 0 ? freeRam : 1500),
          );
          setDeviceFreeRamMb(freeMb);
          if (isAutoRamLimitEnabled) {
            const profile = calculateRamBasedLimits(freeMb);
            setMaxNetworkLogs(profile.maxNetworkLogs);
            setMaxConsoleLogs(profile.maxConsoleLogs);
            setMaxAnalyticsEventsLimit(profile.maxAnalyticsEvents);
            setMaxCrashLogs(profile.maxCrashRecords);
            setMaxPushLogs(profile.maxPushRecords);
          }
        }
      })
      .catch(() => {});
  }, [isAutoRamLimitEnabled]);

  const resetToDefaults = async () => {
    await clearPersistedSettings();
    setIsDark(false);
    toggleGlobalTheme(false);
    setModalHeightPercent(90);
    setModalAnimationType('slide');
    setTabVisibility({
      apis: true,
      logs: true,
      perf: true,
      analytics: true,
      redux: true,
      crash: true,
      push: true,
      socket: true,
      device: true,
      storage: true,
      media: true,
    });

    setDefaultTab('apis');
    setIsAutoRamLimitEnabled(true);
    const profile = calculateRamBasedLimits(deviceFreeRamMb);
    setMaxCrashLogs(profile.maxCrashRecords);
    setMaxNetworkLogs(profile.maxNetworkLogs);
    setMaxConsoleLogs(profile.maxConsoleLogs);
    setMaxAnalyticsEventsLimit(profile.maxAnalyticsEvents);
    setMaxPushLogs(profile.maxPushRecords);
    setShowConsoleLevels({
      info: true,
      warn: true,
      error: true,
    });
    setReduxAutoRefreshState(true);
    setReduxExpandDepth(1);
    setCaptureFps(30);
    setCaptureScale(1);
    setCaptureBitrate(0);
    setCaptureMaxDurationSeconds(120);
    setCaptureImageFormat('png');
    setCaptureAudioMode('none');
    setCaptureAutoHide(true);
    setCaptureAutoGif(true);
    setCaptureWidgetEnabled(true);
    setShowUpdateToast(true);
    setPeekOpacity(0.3);
    setLogFilters(new Set(['user-log']));
    setHiddenUrlPatterns([...DEFAULT_HIDDEN_URL_PATTERNS]);
    Alert.alert(
      'Settings Reset',
      'All settings have been reset to default values.',
    );
  };

  // #5 — hydrate persisted settings once, then auto-save on any change.
  const settingsHydratedRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    loadSettings().then(saved => {
      if (cancelled) return;
      if (saved.language) {
        setLanguage(saved.language);
      }
      if (saved.isDark != null) {
        setIsDark(saved.isDark);
        toggleGlobalTheme(saved.isDark);
      }
      if (saved.modalHeightPercent != null)
        setModalHeightPercent(saved.modalHeightPercent);
      if (saved.modalAnimationType)
        setModalAnimationType(
          saved.modalAnimationType as 'slide' | 'fade' | 'none',
        );
      if (saved.tabVisibility)
        setTabVisibility(prev => ({
          ...prev,
          ...(saved.tabVisibility as Record<ActiveTab, boolean>),
          apis: true, // APIs is always required
        }));
      if (saved.defaultTab) setDefaultTab(saved.defaultTab as ActiveTab);
      if (saved.isAutoRamLimitEnabled != null)
        setIsAutoRamLimitEnabled(saved.isAutoRamLimitEnabled);
      if (saved.maxNetworkLogs != null) setMaxNetworkLogs(saved.maxNetworkLogs);
      if (saved.maxConsoleLogs != null) setMaxConsoleLogs(saved.maxConsoleLogs);
      if (saved.maxAnalyticsEventsLimit != null)
        setMaxAnalyticsEventsLimit(saved.maxAnalyticsEventsLimit);
      if (saved.maxCrashLogs != null) setMaxCrashLogs(saved.maxCrashLogs);
      if (saved.crashIgnoredTypes != null) {
        setCrashIgnoredTypes({
          ...DEFAULT_CRASH_IGNORED_TYPES,
          ...saved.crashIgnoredTypes,
        });
      }
      if (saved.crashModalTriggerPolicy != null) {
        setCrashModalTriggerPolicyState(saved.crashModalTriggerPolicy);
      }
      if (saved.showConsoleLevels)
        setShowConsoleLevels(saved.showConsoleLevels);
      if (saved.reduxAutoRefresh != null)
        setReduxAutoRefreshState(saved.reduxAutoRefresh);
      if (saved.reduxExpandDepth != null)
        setReduxExpandDepth(saved.reduxExpandDepth);
      // Capture settings
      if (saved.captureFps != null) setCaptureFps(saved.captureFps);
      if (saved.captureScale != null) setCaptureScale(saved.captureScale);
      if (saved.captureBitrate != null) setCaptureBitrate(saved.captureBitrate);
      if (saved.captureMaxDurationSeconds != null)
        setCaptureMaxDurationSeconds(saved.captureMaxDurationSeconds);
      if (saved.captureImageFormat)
        setCaptureImageFormat(saved.captureImageFormat);
      if (saved.captureAudioMode) setCaptureAudioMode(saved.captureAudioMode);
      if (saved.captureAutoHide != null)
        setCaptureAutoHide(saved.captureAutoHide);
      if (saved.captureAutoGif != null) setCaptureAutoGif(saved.captureAutoGif);
      if (saved.captureWidgetEnabled != null)
        setCaptureWidgetEnabled(saved.captureWidgetEnabled);
      if (saved.peekOpacity != null)
        setPeekOpacity(Math.max(0.05, Math.min(1.0, saved.peekOpacity)));
      if (saved.showUpdateToast != null)
        setShowUpdateToast(saved.showUpdateToast);
      if (saved.isGroupByPageEnabled != null)
        setIsGroupByPageEnabled(saved.isGroupByPageEnabled);
      if (Array.isArray(saved.hiddenUrlPatterns)) {
        const merged = Array.from(
          new Set([...DEFAULT_HIDDEN_URL_PATTERNS, ...saved.hiddenUrlPatterns]),
        );
        setHiddenUrlPatterns(merged);
      }
      if (saved.defaultTab) {
        const dt = saved.defaultTab as ActiveTab;
        const vis = {
          ...{
            apis: true,
            logs: true,
            analytics: false,
            redux: false,
            crash: false,
            device: false,
            storage: false,
          },
          ...(saved.tabVisibility || {}),
          apis: true,
        } as Record<ActiveTab, boolean>;
        setActiveTab(vis[dt] ? dt : 'apis');
      }
      settingsHydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch and apply dynamic settings from Firebase Remote Config (Disabled by default)
  useEffect(() => {
    let isMounted = true;
    if (!remoteConfig) return;

    fetchRemoteConfigSettings(
      typeof remoteConfig === 'object' ? remoteConfig : {},
    )
      .then(remoteSettings => {
        if (!isMounted || !remoteSettings) return;

        if (remoteSettings.modules) {
          setTabVisibility(prev => ({
            ...prev,
            ...remoteSettings.modules,
            apis: remoteSettings.modules?.apis ?? true,
          }));
        }

        if (remoteSettings.captureWidgetEnabled !== undefined) {
          setCaptureWidgetEnabled(remoteSettings.captureWidgetEnabled);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [remoteConfig]);

  useEffect(() => {
    if (!settingsHydratedRef.current) return;
    saveSettings({
      isDark,
      language: getLanguage(),
      modalHeightPercent,
      modalAnimationType,
      tabVisibility,
      defaultTab,
      maxNetworkLogs,
      maxConsoleLogs,
      maxAnalyticsEventsLimit,
      maxCrashLogs,
      crashIgnoredTypes,
      crashModalTriggerPolicy,
      isAutoRamLimitEnabled,
      isGroupByPageEnabled,
      showConsoleLevels,
      reduxAutoRefresh,
      reduxExpandDepth,
      showUpdateToast,
      captureFps,
      captureScale,
      captureBitrate,
      captureMaxDurationSeconds,
      captureImageFormat,
      captureAudioMode,
      captureAutoHide,
      captureAutoGif,
      captureWidgetEnabled,
      peekOpacity,
      hiddenUrlPatterns,
    });
  }, [
    isDark,
    modalHeightPercent,
    modalAnimationType,
    tabVisibility,
    defaultTab,
    maxNetworkLogs,
    maxConsoleLogs,
    maxAnalyticsEventsLimit,
    maxCrashLogs,
    crashIgnoredTypes,
    crashModalTriggerPolicy,
    isAutoRamLimitEnabled,
    isGroupByPageEnabled,
    showConsoleLevels,
    reduxAutoRefresh,
    reduxExpandDepth,
    captureFps,
    captureScale,
    captureBitrate,
    captureMaxDurationSeconds,
    captureImageFormat,
    captureAudioMode,
    captureAutoHide,
    captureAutoGif,
    captureWidgetEnabled,
    peekOpacity,
  ]);

  // #1 — check NPM for a newer published version; surfaces an animated dot
  // in the header next to the npm chip when an update is available.
  const [latestNpmVersion, setLatestNpmVersion] = useState<string | null>(null);
  const updateAvailable = useMemo(() => {
    if (!latestNpmVersion) return false;
    const parse = (v: string) =>
      v
        .replace(/^v/, '')
        .split('.')
        .map(n => parseInt(n, 10) || 0);
    const cur = parse(LIB_VERSION);
    const latest = parse(latestNpmVersion);
    for (let i = 0; i < 3; i++) {
      if ((latest[i] || 0) > (cur[i] || 0)) return true;
      if ((latest[i] || 0) < (cur[i] || 0)) return false;
    }
    return false;
  }, [latestNpmVersion]);

  useEffect(() => {
    // Only check for npm updates when running in local development / debug mode (__DEV__)
    // Never show or check in production / bundled application
    if (typeof __DEV__ === 'undefined' || !__DEV__) {
      return;
    }
    let cancelled = false;
    fetch('https://registry.npmjs.org/react-native-inapp-inspector/latest')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!cancelled && data && typeof data.version === 'string') {
          setLatestNpmVersion(data.version);
        }
      })
      .catch(() => {
        // Offline / blocked — silently skip the update check.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setReduxAutoRefresh(reduxAutoRefresh);
  }, [reduxAutoRefresh]);

  // Auto-unselect Redux or Analytics tab if module is not connected / available
  useEffect(() => {
    if (activeTab === 'redux' && !isReduxConnected()) {
      setActiveTab('apis');
    }
    if (activeTab === 'analytics' && !isAnalyticsConnected()) {
      setActiveTab('apis');
    }
  }, [activeTab]);

  const toggleTabVisibility = (key: ActiveTab) => {
    if (key === 'apis') return;
    if (key === 'redux' && !isReduxConnected()) return;
    if (key === 'analytics' && !isAnalyticsConnected()) return;
    setTabVisibility(prev => {
      const nextVal = !prev[key];
      const newVisibility = {...prev, [key]: nextVal};
      if (!nextVal && activeTab === key) {
        animateNextLayout();
        setActiveTab('apis');
      }
      // #6 — a hidden module can't be the default landing tab.
      if (!nextVal && defaultTab === key) {
        setDefaultTab('apis');
      }
      return newVisibility;
    });
  };

  const loadNativePage = useCallback(
    async (tabKey: ActiveTab, query: string = '') => {
      if (
        tabKey === 'apis' ||
        tabKey === 'logs' ||
        tabKey === 'analytics' ||
        tabKey === 'crash'
      ) {
        const pageData = await fetchNativeCachedPage(tabKey, 0, 100, query);
        if (pageData && pageData.items && pageData.items.length > 0) {
          if (tabKey === 'apis') setLogs(pageData.items);
          else if (tabKey === 'logs') setConsoleLogs(pageData.items);
          else if (tabKey === 'analytics') setAnalyticsEvents(pageData.items);
          else if (tabKey === 'crash') setCrashRecords(pageData.items);
        }
      }
    },
    [],
  );

  const switchActiveTab = useCallback(
    (key: ActiveTab) => {
      if (key === 'redux' && !isReduxConnected()) return;
      if (key === 'analytics' && !isAnalyticsConnected()) return;

      setSelected(null);
      setSelectedEvent(null);
      setSelectedLog(null);
      setSelectedReduxSlice(null);
      setSelectedReduxAction(null);
      setSelectedCrash(null);
      setSelectedPush(null);
      setSelectedSocket(null);

      setActiveTab(key);

      if (
        (key === 'apis' && logs.length === 0) ||
        (key === 'logs' && consoleLogs.length === 0) ||
        (key === 'analytics' && analyticsEvents.length === 0) ||
        (key === 'crash' && crashRecords.length === 0)
      ) {
        loadNativePage(key);
      }
      trackInspectorTabView(key);
    },
    [logs.length, consoleLogs.length, analyticsEvents.length, crashRecords.length, loadNativePage],
  );

  const [selectedEvent, setSelectedEvent] = useState<AnalyticsEvent | null>(
    null,
  );
  const [analyticsSearch, setAnalyticsSearch] = useState('');
  const [analyticsFilters, setAnalyticsFilters] = useState<AnalyticsFilters>({
    categories: new Set(['all']),
    screens: new Set(),
    sources: new Set(['all']),
    userTypes: new Set(['all']),
    timeWindow: 'all',
    payloadComplexity: 'all',
    hasRevenue: false,
    hasItems: false,
    hasUserProps: false,
    hasParams: false,
    onlyDuplicates: false,
    onlyConversions: false,
    sortBy: 'time_desc',
  });

  const isAnalyticsFilterApplied = useMemo(() => {
    if (
      analyticsFilters.categories.size > 0 &&
      !analyticsFilters.categories.has('all')
    )
      return true;
    if (analyticsFilters.screens.size > 0) return true;
    if (
      analyticsFilters.sources.size > 0 &&
      !analyticsFilters.sources.has('all')
    )
      return true;
    if (
      analyticsFilters.userTypes.size > 0 &&
      !analyticsFilters.userTypes.has('all')
    )
      return true;
    if (analyticsFilters.timeWindow !== 'all') return true;
    if (analyticsFilters.payloadComplexity !== 'all') return true;
    if (analyticsFilters.hasRevenue) return true;
    if (analyticsFilters.hasItems) return true;
    if (analyticsFilters.hasUserProps) return true;
    if (analyticsFilters.hasParams) return true;
    if (analyticsFilters.onlyDuplicates) return true;
    if (analyticsFilters.onlyConversions) return true;
    if (analyticsFilters.sortBy !== 'time_desc') return true;
    return false;
  }, [analyticsFilters]);

  const resetAnalyticsFilters = useCallback(() => {
    setAnalyticsFilters({
      categories: new Set(['all']),
      screens: new Set(),
      sources: new Set(['all']),
      userTypes: new Set(['all']),
      timeWindow: 'all',
      payloadComplexity: 'all',
      hasRevenue: false,
      hasItems: false,
      hasUserProps: false,
      hasParams: false,
      onlyDuplicates: false,
      onlyConversions: false,
      sortBy: 'time_desc',
    });
  }, []);

  const [isAnalyticsLayoutReady, setIsAnalyticsLayoutReady] = useState(false);
  const [analyticsHeaderExpanded, setAnalyticsHeaderExpanded] = useState(false);

  const [newEventIds, setNewEventIds] = useState<Set<number>>(new Set());
  const prevEventIdsRef = useRef<Set<number>>(new Set());

  const [navState, setNavState] = useState<any>(null);

  const currentRouteRef = useRef<RouteInfo>({
    path: '',
    params: null,
  });

  useEffect(() => {
    setRouteInfoProvider(() => currentRouteRef.current);
    setSocketRouteInfoProvider(() => currentRouteRef.current);
    return () => {
      setRouteInfoProvider(null);
      setSocketRouteInfoProvider(null);
    };
  }, []);

  useEffect(() => {
    if (navState) {
      const info = getNavigationInfo(navState);
      if (info?.path) {
        currentRouteRef.current = info;
      }
    }
  }, [navState]);

  useEffect(() => {
    if (!navigationRef) return;

    const updateState = () => {
      try {
        if (
          typeof navigationRef.isReady === 'function' &&
          navigationRef.isReady()
        ) {
          const currentRoute =
            typeof navigationRef.getCurrentRoute === 'function'
              ? navigationRef.getCurrentRoute()
              : null;
          if (currentRoute?.name) {
            currentRouteRef.current = {
              path: currentRoute.name,
              params: currentRoute.params || null,
            };
          }
          const state = navigationRef.getRootState();
          if (state) {
            setNavState(state);
            const routeInfo = getNavigationInfo(state);
            if (routeInfo?.path) {
              currentRouteRef.current = routeInfo;
            }
          }
        }
      } catch (err) {
        // Safe check
      }
    };

    // Initialize state; if navigationRef isn't ready yet on mount, retry briefly
    let readyTimer: ReturnType<typeof setInterval> | null = null;
    let attempts = 0;
    const tryInitState = () => {
      try {
        if (
          typeof navigationRef.isReady === 'function' &&
          navigationRef.isReady()
        ) {
          updateState();
          if (readyTimer) {
            clearInterval(readyTimer);
            readyTimer = null;
          }
          return true;
        }
      } catch {}
      return false;
    };

    if (!tryInitState()) {
      readyTimer = setInterval(() => {
        attempts += 1;
        if (tryInitState() || attempts >= 20) {
          if (readyTimer) {
            clearInterval(readyTimer);
            readyTimer = null;
          }
        }
      }, 150);
    }

    // Listen to changes
    const unsubscribe =
      typeof navigationRef.addListener === 'function'
        ? navigationRef.addListener('state', () => {
            updateState();
          })
        : null;

    return () => {
      if (readyTimer) {
        clearInterval(readyTimer);
      }
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [navigationRef]);

  const logRouteMapRef = useRef<Map<number, RouteInfo>>(new Map());
  const prevLogIdsRef = useRef<Set<number>>(new Set());
  const [newLogIds, setNewLogIds] = useState<Set<number>>(new Set());

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const activePulseAnim = useRef(new Animated.Value(0.4)).current;
  const unreadPulseAnim = useRef(new Animated.Value(1)).current;
  // #4 — diagonal light streak sweeping across the floating launcher
  const fabShineAnim = useRef(new Animated.Value(0)).current;
  // #11 — header "clear all" icon spin/scale animation
  const clearAnim = useRef(new Animated.Value(0)).current;

  // #4 — draggable floating launcher (drag anywhere on screen)
  const fabPan = useRef(new Animated.ValueXY({x: 0, y: 0})).current;
  const fabPanRef = useRef({x: 0, y: 0});
  useEffect(() => {
    const idX = fabPan.x.addListener(v => (fabPanRef.current.x = v.value));
    const idY = fabPan.y.addListener(v => (fabPanRef.current.y = v.value));
    return () => {
      fabPan.x.removeListener(idX);
      fabPan.y.removeListener(idY);
    };
  }, [fabPan]);
  const fabDraggedRef = useRef(false);
  const fabPanResponder = useRef(
    PanResponder.create({
      // Let taps fall through to the launcher; only hijack once the
      // finger actually moves, so onPress still fires on a tap.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) =>
        Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
      onPanResponderGrant: () => {
        fabDraggedRef.current = true;
        fabPan.setOffset({
          x: fabPanRef.current.x,
          y: fabPanRef.current.y,
        });
        fabPan.setValue({x: 0, y: 0});
      },
      onPanResponderMove: Animated.event([null, {dx: fabPan.x, dy: fabPan.y}], {
        useNativeDriver: false,
      }),
      onPanResponderRelease: () => {
        fabPan.flattenOffset();
        // small delay so the trailing tap (if any) is ignored
        setTimeout(() => {
          fabDraggedRef.current = false;
        }, 50);
      },
      onPanResponderTerminate: () => {
        fabPan.flattenOffset();
        fabDraggedRef.current = false;
      },
    }),
  ).current;

  // #2 — scroll-to-top button for the main APIs list, always visible at the
  // bottom right of the list.

  const runClearAllWithAnimation = useCallback(() => {
    Animated.sequence([
      Animated.timing(clearAnim, {
        toValue: 1,
        duration: 320,
        useNativeDriver: false,
      }),
      Animated.timing(clearAnim, {
        toValue: 0,
        duration: 0,
        useNativeDriver: false,
      }),
    ]).start();
    handleClearAll();
  }, [clearAnim]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      UIManager.setLayoutAnimationEnabledExperimental?.(true);
    }
  }, []);

  useEffect(() => {
    if (visible) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.2,
          duration: 800,
          useNativeDriver: false,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 800,
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim, visible]);

  // #4 — sweep the shine streak across the launcher, pause, repeat.
  useEffect(() => {
    if (visible) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(fabShineAnim, {
          toValue: 1,
          duration: 3200,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.delay(3500),
        Animated.timing(fabShineAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [fabShineAnim, visible]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(activePulseAnim, {
          toValue: 1,
          duration: 1200,
          useNativeDriver: false,
        }),
        Animated.timing(activePulseAnim, {
          toValue: 0.4,
          duration: 1200,
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [activePulseAnim]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(unreadPulseAnim, {
          toValue: 1.3,
          duration: 800,
          useNativeDriver: false,
        }),
        Animated.timing(unreadPulseAnim, {
          toValue: 0.8,
          duration: 800,
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [unreadPulseAnim]);

  const isNativeModule = useMemo(() => isNativeModuleAvailable(), []);
  const useNativeFab =
    (Platform.OS === 'ios' || Platform.OS === 'android') && isNativeModule;

  // Always hide legacy native circular button in favor of the React Native FAB launcher
  useEffect(() => {
    if (useNativeFab) {
      hideNativeFloatingButton().catch(() => {});
    }
  }, [useNativeFab, visible, isDismissed]);

  // Subscribe to native UI-thread floating button tap events
  useEffect(() => {
    if (!useNativeFab) return;
    const unsubscribe = subscribeNativeFloatingButtonPress(() => {
      hideNativeFloatingButton().catch(() => {});
      setVisible(true);
    });
    return () => {
      unsubscribe();
    };
  }, [useNativeFab]);

  // Subscribe to physical hardware shake events (or Cmd+Ctrl+Z on iOS simulator)
  useEffect(() => {
    if (!useNativeFab) return;
    const unsubscribe = subscribeNativeDeviceShake(() => {
      setVisible(prev => {
        const next = !prev;
        if (next) {
          hideNativeFloatingButton().catch(() => {});
        }
        return next;
      });
    });
    return () => {
      unsubscribe();
    };
  }, [useNativeFab]);

  const isVisibleRefObj = useRef(visible);

  // #6 — every time the inspector is opened, land on chosen default tab & sync latest logs
  useEffect(() => {
    const wasVisible = isVisibleRefObj.current;
    isVisibleRefObj.current = visible;
    if (visible) {
      trackInspectorOpen('modal');
      trackInspectorScreenView('InspectorModal');
      const target =
        defaultTab === 'apis' || tabVisibility?.[defaultTab]
          ? defaultTab
          : 'apis';
      setActiveTab(target);
      trackInspectorTabView(target);

      // Instant synchronization of data collected while modal was closed
      const currentNetwork =
        latestNetworkLogsRef.current.length > 0
          ? latestNetworkLogsRef.current
          : getNetworkLogs();
      if (currentNetwork.length > 0) {
        const deduped = deduplicateLogs(currentNetwork);
        const incoming = new Set(deduped.map(l => l.id));
        prevLogIdsRef.current = incoming;
        deduped.forEach(l => {
          if (!logRouteMapRef.current.has(l.id)) {
            const resolvedRoute =
              (l as any)?.routeInfo || currentRouteRef.current;
            logRouteMapRef.current.set(l.id, resolvedRoute);
          }
        });
        setLogs(deduped);
      }
      if (latestConsoleLogsRef.current.length > 0) {
        setConsoleLogs(latestConsoleLogsRef.current);
      }
      if (latestAnalyticsEventsRef.current.length > 0) {
        setAnalyticsEvents(latestAnalyticsEventsRef.current);
      }
      const freshState = getReduxState();
      if (freshState) {
        setReduxState(
          typeof freshState === 'object' ? {...freshState} : freshState,
        );
        setReduxLastActionMap({...getLastActionForReducer()});
      }
      const freshCrashes = getCrashRecords();
      if (freshCrashes.length > 0) {
        setCrashRecords(freshCrashes);
      }

      const frame = requestAnimationFrame(() => {
        setIsReady(true);
      });
      return () => {
        cancelAnimationFrame(frame);
      };
    } else {
      if (wasVisible) {
        trackInspectorClose();
      }
      setIsReady(false);
      setSelectedLogs(new Set());
      setSelectedConsoleLogs(new Set());
    }
  }, [visible]);

  useEffect(() => {
    setupNetworkLogger();
    setupConsoleLogger();
    autoSetupAnalyticsLogger();
    setupGlobalCrashHandler();
    setupSocketLogger();
    enableNativeCrashProtection().catch(() => {});
    const cleanupMemoryWarning = setupMemoryWarningHandler();

    // Preserve and sync any early logs recorded before this effect ran
    const initialNetwork = getNetworkLogs();
    if (initialNetwork.length > 0) {
      latestNetworkLogsRef.current = initialNetwork;
      const deduped = deduplicateLogs(initialNetwork);
      prevLogIdsRef.current = new Set(deduped.map(l => l.id));
      setLogs(deduped);
    }

    const isVisibleRef = isVisibleRefObj;

    const unsubscribeCrash = subscribeCrashEvents(crashInfo => {
      if (crashInfo.message === '__CLEARED__') {
        setCrashRecords([]);
        setSelectedCrash(null);
        setActiveGlobalCrash(null);
        return;
      }
      const updated = getCrashRecords();
      if (updated.length > 0) {
        pushNativeLogRecord('crash', JSON.stringify(updated[0]));
      }
      setCrashRecords(updated);
      if (crashInfo.crashRecord && crashInfo.shouldShowModal !== false) {
        setActiveGlobalCrash(crashInfo.crashRecord);
      }
    });

    // Sync crashes recorded before this subscription ran (e.g. a render crash
    // during the very first commit, which fires before effects are mounted).
    const pendingCrashes = getCrashRecords();
    if (pendingCrashes.length > 0) {
      pendingCrashes.forEach(c =>
        pushNativeLogRecord('crash', JSON.stringify(c)),
      );
      setCrashRecords(pendingCrashes);
    }

    let timeoutId: ReturnType<typeof setTimeout>;

    let isFirstNetworkCall = true;
    const unsubscribe = subscribeNetworkLogs((raw: NetworkLog[]) => {
      latestNetworkLogsRef.current = raw;
      if (raw.length > 0) {
        pushNativeLogRecord('apis', JSON.stringify(raw[0]));
      }
      if (!isVisibleRef.current) return; // ZERO-RENDER INACTIVE MODE

      clearTimeout(timeoutId);
      const updateNetworkState = () => {
        const deduped = deduplicateLogs(raw);
        const incoming = new Set(deduped.map(l => l.id));
        const freshIds = new Set<number>();
        incoming.forEach(id => {
          if (!prevLogIdsRef.current.has(id)) freshIds.add(id);
        });
        prevLogIdsRef.current = incoming;
        if (freshIds.size > 0) {
          freshIds.forEach(id => {
            if (!logRouteMapRef.current.has(id)) {
              const matchedLog = deduped.find(l => l.id === id);
              const resolvedRoute =
                (matchedLog as any)?.routeInfo || currentRouteRef.current;
              logRouteMapRef.current.set(id, resolvedRoute);
            }
          });
          setNewLogIds(freshIds);
          setTimeout(() => setNewLogIds(new Set()), 1200);
        }
        setLogs(deduped);
      };

      if (isFirstNetworkCall) {
        isFirstNetworkCall = false;
        const deduped = deduplicateLogs(raw);
        const incoming = new Set(deduped.map(l => l.id));
        prevLogIdsRef.current = incoming;
        deduped.forEach(l => {
          if (!logRouteMapRef.current.has(l.id)) {
            const resolvedRoute =
              (l as any)?.routeInfo || currentRouteRef.current;
            logRouteMapRef.current.set(l.id, resolvedRoute);
          }
        });
        setLogs(deduped);
      } else {
        timeoutId = setTimeout(updateNetworkState, 250);
      }
    });

    // ─── Analytics subscription ──────────────────────────────────────────────
    let analyticsTimeoutId: ReturnType<typeof setTimeout>;
    let isFirstAnalyticsCall = true;

    const unsubscribeAnalytics = subscribeAnalyticsEvents(
      (raw: AnalyticsEvent[]) => {
        latestAnalyticsEventsRef.current = raw;
        if (raw.length > 0) {
          pushNativeLogRecord('analytics', JSON.stringify(raw[0]));
        }
        if (!isVisibleRef.current) return; // ZERO-RENDER INACTIVE MODE

        clearTimeout(analyticsTimeoutId);
        const updateAnalyticsState = () => {
          const incoming = new Set(raw.map(e => e.id));
          const freshIds = new Set<number>();
          incoming.forEach(id => {
            if (!prevEventIdsRef.current.has(id)) freshIds.add(id);
          });
          prevEventIdsRef.current = incoming;
          if (freshIds.size > 0) {
            freshIds.forEach(id => {
              if (!logRouteMapRef.current.has(id + 1000000)) {
                logRouteMapRef.current.set(
                  id + 1000000,
                  currentRouteRef.current,
                );
              }
            });
            setNewEventIds(freshIds);
            setTimeout(() => setNewEventIds(new Set()), 1200);
          }
          setAnalyticsEvents(raw);
        };

        if (isFirstAnalyticsCall) {
          isFirstAnalyticsCall = false;
          const incoming = new Set(raw.map(e => e.id));
          prevEventIdsRef.current = incoming;
          setAnalyticsEvents(raw);
        } else {
          analyticsTimeoutId = setTimeout(updateAnalyticsState, 200);
        }
      },
    );

    // ─── Console subscription ────────────────────────────────────────────────
    let consoleTimeoutId: ReturnType<typeof setTimeout>;
    let isFirstConsoleCall = true;

    const unsubscribeConsole = subscribeConsoleLogs((raw: ConsoleLog[]) => {
      latestConsoleLogsRef.current = raw;
      if (raw.length > 0) {
        pushNativeLogRecord('logs', JSON.stringify(raw[0]));
      }
      if (!isVisibleRef.current) return; // ZERO-RENDER INACTIVE MODE

      clearTimeout(consoleTimeoutId);
      if (isFirstConsoleCall) {
        isFirstConsoleCall = false;
        setConsoleLogs(raw);
      } else {
        consoleTimeoutId = setTimeout(() => {
          setConsoleLogs(raw);
        }, 200);
      }
    });

    const initialReduxState = getReduxState();
    if (initialReduxState) {
      setReduxState(
        typeof initialReduxState === 'object'
          ? {...initialReduxState}
          : initialReduxState,
      );
      setReduxLastActionMap({...getLastActionForReducer()});
    }
    const unsubscribeRedux = subscribeReduxState(() => {
      if (!isVisibleRef.current) return; // ZERO-RENDER INACTIVE MODE
      const freshState = getReduxState();
      setReduxState(
        freshState && typeof freshState === 'object'
          ? {...freshState}
          : freshState,
      );
      setReduxLastActionMap({...getLastActionForReducer()});
    });

    return () => {
      unsubscribe();
      clearTimeout(timeoutId);
      unsubscribeAnalytics();
      clearTimeout(analyticsTimeoutId);
      unsubscribeConsole();
      clearTimeout(consoleTimeoutId);
      unsubscribeRedux();
      unsubscribeCrash();
      cleanupMemoryWarning();
    };
  }, []);

  useEffect(() => {
    setMaxNetworkLogsLimit(maxNetworkLogs);
  }, [maxNetworkLogs]);

  useEffect(() => {
    setMaxCrashLogsLimit(maxCrashLogs);
  }, [maxCrashLogs]);

  useEffect(() => {
    setReqExpanded(true);
    setResExpanded(true);
    setShowReqDiff(false);
    setShowResDiff(false);
    setDetailSearch('');
  }, [selected]);

  const filteredLogs = useMemo(() => {
    let result = logs.filter(log => {
      // 0. Hidden URL Filter Check (Regex / URL Patterns)
      if (hiddenUrlPatterns && hiddenUrlPatterns.length > 0) {
        if (isUrlHidden(log.url, hiddenUrlPatterns)) {
          return false;
        }
      }

      // 1. Quick Filter Check (All, Errors, Success, Slow, GET, POST, GraphQL)
      if (quickFilter && quickFilter !== 'all') {
        if (quickFilter === 'errors') {
          const isErr =
            log.status === 0 ||
            log.status == null ||
            (typeof log.status === 'number' && log.status >= 400);
          if (!isErr) return false;
        } else if (quickFilter === 'success') {
          const isSuccess =
            typeof log.status === 'number' &&
            log.status >= 200 &&
            log.status < 400;
          if (!isSuccess) return false;
        } else if (quickFilter === 'slow') {
          if ((log.duration || 0) < 500) return false;
        } else if (quickFilter === 'graphql') {
          const isGql =
            (log.url || '').toLowerCase().includes('graphql') ||
            (log.client || '').toLowerCase().includes('graphql') ||
            (log.client || '').toLowerCase().includes('apollo');
          if (!isGql) return false;
        } else {
          if (log.method?.toUpperCase() !== quickFilter.toUpperCase()) {
            return false;
          }
        }
      }

      // 2. Status Filter Check (from filters modal / accordion)
      if (statusFilters.size > 0 && !statusFilters.has('all' as any)) {
        const s =
          typeof log.status === 'number'
            ? log.status
            : parseInt(String(log.status), 10);
        const matched = [...statusFilters].some(f => {
          const lower = String(f).toLowerCase();
          if (lower === 'all') return true;
          if (lower === 'failed')
            return (
              log.status === 0 || log.status == null || (!isNaN(s) && s >= 400)
            );
          if (lower === '2xx') return !isNaN(s) && s >= 200 && s < 300;
          if (lower === '3xx') return !isNaN(s) && s >= 300 && s < 400;
          if (lower === '4xx') return !isNaN(s) && s >= 400 && s < 500;
          if (lower === '5xx') return !isNaN(s) && s >= 500 && s < 600;
          if (!isNaN(s)) {
            const parsedF = parseInt(String(f), 10);
            if (!isNaN(parsedF) && parsedF >= 100) {
              return s === parsedF;
            }
          }
          return String(log.status).startsWith(String(f)[0]);
        });
        if (!matched) return false;
      }

      // 3. Method Filter Check (from filters modal / accordion)
      if (methodFilters.size > 0 && !methodFilters.has('all' as any)) {
        const matchedMethod = [...methodFilters].some(m => {
          if (String(m).toUpperCase() === 'ALL') return true;
          return log.method?.toUpperCase() === String(m).toUpperCase();
        });
        if (!matchedMethod) return false;
      }

      // 4. Latency Filter Check
      if (latencyFilter !== 'all') {
        const dur = log.duration || 0;
        if (latencyFilter === 'fast' && dur >= 200) return false;
        if (latencyFilter === 'normal' && (dur < 200 || dur > 500))
          return false;
        if (latencyFilter === 'slow' && dur <= 500) return false;
      }

      // 5. Protocol Filter Check
      if (protocolFilter !== 'all') {
        const isHttps = (log.url || '').toLowerCase().startsWith('https');
        if (protocolFilter === 'https' && !isHttps) return false;
        if (protocolFilter === 'http' && isHttps) return false;
      }

      // 6. Advanced Search Query Engine Check with Scope, Regex and Case-Sensitivity
      if (search && search.trim().length > 0) {
        const routePath = logRouteMapRef.current.get(log.id)?.path || '';
        const isMatch = matchNetworkLogQuery(log, search, routePath, {
          scope: searchScope,
          isRegex: isRegexSearch,
          isCaseSensitive: isCaseSensitive,
        });
        if (!isMatch) return false;
      }

      return true;
    });

    if (networkSortBy === 'time_asc' || sortOrder === 'oldest') {
      result = [...result].reverse();
    } else if (networkSortBy === 'duration_desc') {
      result = [...result].sort(
        (a, b) => (b.duration || 0) - (a.duration || 0),
      );
    } else if (networkSortBy === 'duration_asc') {
      result = [...result].sort(
        (a, b) => (a.duration || 0) - (b.duration || 0),
      );
    } else if (networkSortBy === 'size_desc') {
      result = [...result].sort((a, b) => {
        const sizeA =
          (a.response ? JSON.stringify(a.response).length : 0) +
          (a.request ? JSON.stringify(a.request).length : 0);
        const sizeB =
          (b.response ? JSON.stringify(b.response).length : 0) +
          (b.request ? JSON.stringify(b.request).length : 0);
        return sizeB - sizeA;
      });
    } else if (search && search.trim().length > 0) {
      // Relevance-First sorting: prioritize exact endpoint and URL hits over deep JSON body mentions
      const scoreMap = new Map<string | number, number>();
      for (const log of result) {
        const routePath = logRouteMapRef.current.get(log.id)?.path || '';
        const score = scoreNetworkLogQuery(log, search, routePath, {
          scope: searchScope,
          isRegex: isRegexSearch,
          isCaseSensitive: isCaseSensitive,
        });
        scoreMap.set(log.id, score);
      }
      result = [...result].sort((a, b) => {
        const scoreDiff =
          (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0);
        if (scoreDiff !== 0) return scoreDiff;
        return (b.startTime || 0) - (a.startTime || 0);
      });
    }

    return result;
  }, [
    logs,
    hiddenUrlPatterns,
    search,
    searchScope,
    isRegexSearch,
    isCaseSensitive,
    quickFilter,
    statusFilters,
    methodFilters,
    latencyFilter,
    protocolFilter,
    networkSortBy,
    sortOrder,
  ]);

  const availableMethods = useMemo(() => {
    const methods = new Set<Method>();
    logs.forEach(log => {
      if (log.method) methods.add(log.method.toUpperCase() as Method);
    });
    return ['ALL' as Method, ...Array.from(methods)];
  }, [logs]);

  const toggleSectionFilter = useCallback(
    (pageName: string, filter: LocalFilter) => {
      setSectionFilters(prev => {
        const current =
          prev[pageName] || new Set(['success', 'failed', 'loading']);
        const next = new Set(current);

        if (next.has(filter)) {
          next.delete(filter);
        } else {
          next.add(filter);
        }

        return {...prev, [pageName]: next};
      });
    },
    [],
  );

  const activePageName = useMemo(() => {
    if (currentRouteRef.current?.path) {
      const parts = currentRouteRef.current.path
        .split(' ➔ ')
        .map((s: string) => s.trim())
        .filter(Boolean);
      if (parts.length > 0) return parts[parts.length - 1];
      return currentRouteRef.current.path;
    }
    if (filteredLogs.length > 0) {
      const firstLog = filteredLogs[0];
      const routeInfo =
        logRouteMapRef.current.get(firstLog.id) || (firstLog as any)?.routeInfo;
      return getLogPageName(firstLog, routeInfo);
    }
    return '';
  }, [filteredLogs, navState]);

  const toggleSectionCollapse = useCallback(
    (pageName: string) => {
      setSectionExpandOverrides(prev => {
        const next = new Map(prev);
        const isSearching = Boolean(search && search.trim().length > 0);
        const defaultExpanded = isSearching
          ? true
          : pageName === activePageName;
        const isCurrentlyExpanded = next.has(pageName)
          ? next.get(pageName)!
          : defaultExpanded;
        next.set(pageName, !isCurrentlyExpanded);
        return next;
      });
    },
    [activePageName, search],
  );

  // Reset section pagination limits and expand overrides whenever search or filters change
  useEffect(() => {
    setSectionLimits({});
    setSectionExpandOverrides(new Map());
  }, [
    search,
    searchScope,
    isRegexSearch,
    isCaseSensitive,
    quickFilter,
    statusFilters,
    methodFilters,
    maxNetworkLogs,
  ]);

  const loadMoreSection = useCallback(
    (pageName: string, step = 10) => {
      setSectionLimits(prev => ({
        ...prev,
        [pageName]: (prev[pageName] || maxNetworkLogs || 50) + step,
      }));
    },
    [maxNetworkLogs],
  );

  const groupedData = useMemo(() => {
    const isSearching = Boolean(search && search.trim().length > 0);
    if (!isGroupByPageEnabled || isSearching) {
      return filteredLogs.map((log, index) => {
        const routeInfo =
          logRouteMapRef.current.get(log.id) || (log as any)?.routeInfo;
        const pageName = getLogPageName(log, routeInfo);
        return {
          type: 'log' as const,
          id: `flat-log-${log.id}`,
          log,
          isLast: index === filteredLogs.length - 1,
          color: getDomainColor(pageName),
        };
      });
    }

    const result: GroupedListItem[] = [];
    const groupMap = new Map<
      string,
      {pageName: string; color: string; logs: NetworkLog[]}
    >();

    for (let i = 0; i < filteredLogs.length; i++) {
      const log = filteredLogs[i];
      const routeInfo =
        logRouteMapRef.current.get(log.id) || (log as any)?.routeInfo;
      const pageName = getLogPageName(log, routeInfo);

      let group = groupMap.get(pageName);
      if (!group) {
        group = {pageName, color: getDomainColor(pageName), logs: []};
        groupMap.set(pageName, group);
      }
      group.logs.push(log);
    }

    let idx = 0;
    groupMap.forEach(g => {
      let success = 0;
      let failed = 0;
      let loading = 0;

      g.logs.forEach(l => {
        if (l.status == null) loading++;
        else if (l.status === 0 || l.status >= 400) failed++;
        else success++;
      });

      const activeFilters =
        sectionFilters[g.pageName] || new Set(['success', 'failed', 'loading']);

      const defaultExpanded = true;
      const isCollapsed = sectionExpandOverrides.has(g.pageName)
        ? !sectionExpandOverrides.get(g.pageName)
        : !defaultExpanded;
      const timestamp = g.logs[0]?.startTime || 0;

      result.push({
        type: 'header',
        id: `hdr-${g.pageName}`,
        pageName: g.pageName,
        color: g.color,
        stats: {success, failed, loading},
        timestamp,
        activeFilters,
        isCollapsed,
        isFirst: idx === 0,
      });
      idx++;

      if (!isCollapsed) {
        const displayLogs = g.logs.filter(l => {
          if (l.status == null) return activeFilters.has('loading');
          if (l.status === 0 || l.status >= 400)
            return activeFilters.has('failed');
          return activeFilters.has('success');
        });

        const defaultLimit = maxNetworkLogs || 50;
        const limit = sectionLimits[g.pageName] || defaultLimit;
        const visibleLogs = displayLogs.slice(0, limit);
        const hasMore = displayLogs.length > limit;

        visibleLogs.forEach(log => {
          result.push({
            type: 'log',
            id: `log-${log.id}`,
            log,
            isLast: false,
            color: g.color,
          });
        });

        const remaining = Math.max(0, displayLogs.length - limit);
        const step = Math.min(remaining || 10, 10);
        result.push({
          type: 'loadMore',
          id: `loadmore-${g.pageName}`,
          pageName: g.pageName,
          color: g.color,
          remainingCount: remaining,
          totalCount: displayLogs.length,
          loadedCount: visibleLogs.length,
          loadMoreStep: step,
          hasMore,
        });
      }
    });

    return result;
  }, [
    isGroupByPageEnabled,
    filteredLogs,
    logs,
    sectionFilters,
    sectionExpandOverrides,
    activePageName,
    sectionLimits,
    maxNetworkLogs,
    search,
  ]);

  const {minStart, totalRange} = useMemo(() => {
    if (filteredLogs.length === 0) return {minStart: 0, totalRange: 0};
    const min = Math.min(...filteredLogs.map(l => l.startTime));
    const max = Math.max(
      ...filteredLogs.map(l => l.startTime + (l.duration || 10)),
    );
    return {minStart: min, totalRange: max - min};
  }, [filteredLogs]);

  const prevSameRequest = useMemo(() => {
    if (!selected) return null;
    const index = logs.findIndex(l => l.id === selected.id);
    if (index === -1) return null;
    for (let i = index + 1; i < logs.length; i++) {
      const l = logs[i];
      if (l.url === selected.url && l.method === selected.method) {
        return l;
      }
    }
    return null;
  }, [selected, logs]);

  const prevRequestData = prevSameRequest ? prevSameRequest.request : null;
  const prevResponseData = prevSameRequest ? prevSameRequest.response : null;

  const filteredAnalyticsEvents = useMemo(() => {
    let events = analyticsEvents;

    // Search query filter
    if (analyticsSearch && analyticsSearch.trim().length > 0) {
      const queryTokens = analyticsSearch
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      events = events.filter(e => {
        const searchTarget = [
          e.name || '',
          JSON.stringify(e.params || ''),
          JSON.stringify(e.userProperties || ''),
          e.screenName || '',
          e.pageTitle || '',
          e.userId || '',
          e.source || '',
        ]
          .join(' ')
          .toLowerCase();

        return queryTokens.every(token => searchTarget.includes(token));
      });
    }

    // Category filter
    if (
      analyticsFilters.categories.size > 0 &&
      !analyticsFilters.categories.has('all')
    ) {
      events = events.filter(e => {
        const cat = getEventCategory(e.name);
        return analyticsFilters.categories.has(cat);
      });
    }

    // Time window filter
    if (analyticsFilters.timeWindow !== 'all') {
      const now = Date.now();
      const cutoff =
        analyticsFilters.timeWindow === '1m'
          ? now - 60 * 1000
          : analyticsFilters.timeWindow === '5m'
          ? now - 5 * 60 * 1000
          : analyticsFilters.timeWindow === '15m'
          ? now - 15 * 60 * 1000
          : now - 60 * 60 * 1000;
      events = events.filter(e => e.timestamp >= cutoff);
    }

    // Source filter
    if (
      analyticsFilters.sources.size > 0 &&
      !analyticsFilters.sources.has('all')
    ) {
      events = events.filter(e =>
        analyticsFilters.sources.has(e.source || 'manual'),
      );
    }

    // User identification filter
    if (
      analyticsFilters.userTypes.size > 0 &&
      !analyticsFilters.userTypes.has('all')
    ) {
      events = events.filter(e => {
        const isIdentified = Boolean(e.userId && e.userId.trim() !== '');
        if (analyticsFilters.userTypes.has('identified') && isIdentified)
          return true;
        if (analyticsFilters.userTypes.has('anonymous') && !isIdentified)
          return true;
        return false;
      });
    }

    // Payload complexity filter
    if (analyticsFilters.payloadComplexity !== 'all') {
      if (analyticsFilters.payloadComplexity === 'none') {
        events = events.filter(
          e => !e.params || Object.keys(e.params).length === 0,
        );
      } else if (analyticsFilters.payloadComplexity === 'simple') {
        events = events.filter(
          e => e.params && Object.keys(e.params).length <= 3,
        );
      } else if (analyticsFilters.payloadComplexity === 'heavy') {
        events = events.filter(
          e => e.params && Object.keys(e.params).length > 3,
        );
      }
    }

    // Conversion / Goal events filter
    if (analyticsFilters.onlyConversions) {
      const CONVERSION_PATTERNS = [
        'purchase',
        'item_purchase',
        'ecommerce_purchase',
        'sign_up',
        'login',
        'lead',
        'generate_lead',
        'tutorial_complete',
        'add_payment_info',
        'begin_checkout',
        'spend_virtual_currency',
      ];
      events = events.filter(e =>
        CONVERSION_PATTERNS.some(pat => e.name.toLowerCase().includes(pat)),
      );
    }

    // Screen filter
    if (analyticsFilters.screens.size > 0) {
      events = events.filter(e => {
        const scr =
          e.screenName ||
          e.params?.firebase_screen ||
          e.params?.screen_name ||
          e.params?.firebase_screen_class ||
          e.screenClass ||
          '';
        return analyticsFilters.screens.has(scr);
      });
    }

    // Has Revenue filter
    if (analyticsFilters.hasRevenue) {
      events = events.filter(
        e =>
          (e.params?.value != null && !isNaN(Number(e.params.value))) ||
          (e.params?.price != null && !isNaN(Number(e.params.price))),
      );
    }

    // Has Items filter
    if (analyticsFilters.hasItems) {
      events = events.filter(
        e => Array.isArray(e.params?.items) && e.params.items.length > 0,
      );
    }

    // Has User Props filter
    if (analyticsFilters.hasUserProps) {
      events = events.filter(
        e => e.userProperties && Object.keys(e.userProperties).length > 0,
      );
    }

    // Has Params filter
    if (analyticsFilters.hasParams) {
      events = events.filter(e => e.params && Object.keys(e.params).length > 0);
    }

    // Deduplication
    const deduplicatedEvents: (AnalyticsEvent & {count?: number})[] = [];
    for (const e of events) {
      if (deduplicatedEvents.length === 0) {
        deduplicatedEvents.push({...e, count: 1});
        continue;
      }
      const last = deduplicatedEvents[deduplicatedEvents.length - 1];
      if (
        last.name === e.name &&
        JSON.stringify(last.params) === JSON.stringify(e.params) &&
        JSON.stringify(last.userProperties) === JSON.stringify(e.userProperties)
      ) {
        last.count = (last.count || 1) + 1;
        // Point to the newest timestamp and id
        last.timestamp = e.timestamp;
        last.id = e.id;
      } else {
        deduplicatedEvents.push({...e, count: 1});
      }
    }

    let result = deduplicatedEvents;

    // Only duplicates filter
    if (analyticsFilters.onlyDuplicates) {
      result = result.filter(e => (e.count || 1) > 1);
    }

    // Sorting
    if (analyticsFilters.sortBy === 'time_asc') {
      result = [...result].sort((a, b) => a.timestamp - b.timestamp);
    } else if (analyticsFilters.sortBy === 'revenue_desc') {
      result = [...result].sort((a, b) => {
        const valA = Number(a.params?.value ?? a.params?.price ?? 0);
        const valB = Number(b.params?.value ?? b.params?.price ?? 0);
        return valB - valA;
      });
    } else if (analyticsFilters.sortBy === 'count_desc') {
      result = [...result].sort((a, b) => (b.count || 1) - (a.count || 1));
    }

    return result.slice(0, maxAnalyticsEventsLimit);
  }, [
    analyticsEvents,
    analyticsSearch,
    analyticsFilters,
    maxAnalyticsEventsLimit,
  ]);

  const filteredConsoleLogs = useMemo(() => {
    let result = visibleConsoleLogs;

    // Filters check
    if (logFilters.size > 0 && !logFilters.has('all')) {
      result = result.filter(log => {
        if (logFilters.has('user-log') && log.sourceMethod === 'log') {
          return true;
        }
        if (
          logFilters.has('info') &&
          (log.sourceMethod === 'info' ||
            (log.type === 'info' && log.sourceMethod !== 'log'))
        ) {
          return true;
        }
        if (
          logFilters.has('warn') &&
          (log.type === 'warn' || log.sourceMethod === 'warn')
        ) {
          return true;
        }
        if (
          logFilters.has('error') &&
          (log.type === 'error' || log.sourceMethod === 'error')
        ) {
          return true;
        }
        if (
          logFilters.has('analytics') &&
          log.message?.toLowerCase().includes('[analytics error]')
        ) {
          return true;
        }
        return false;
      });
    }

    // Straightforward keyword search
    if (logSearch && logSearch.trim().length > 0) {
      const queryTokens = logSearch
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      result = result.filter(log => {
        const searchTarget = [
          log.message || '',
          log.caller || '',
          log.type || '',
          log.sourceMethod || '',
          log.stack || '',
        ]
          .join(' ')
          .toLowerCase();

        return queryTokens.every(token => {
          if (token === 'error' || token === 'err') {
            return log.type === 'error' || searchTarget.includes(token);
          }
          if (token === 'warn' || token === 'warning') {
            return log.type === 'warn' || searchTarget.includes(token);
          }
          if (token === 'info') {
            return log.type === 'info' || searchTarget.includes(token);
          }
          return searchTarget.includes(token);
        });
      });
    }

    // Apply sort order (newest/oldest first)
    result = [...result].sort((a, b) =>
      logSortOrder === 'newest'
        ? b.timestamp - a.timestamp
        : a.timestamp - b.timestamp,
    );

    return result;
  }, [
    visibleConsoleLogs,
    logFilters,
    logSearch,
    logSortOrder,
  ]);

  const logCounts = useMemo(() => {
    let searchedLogs = visibleConsoleLogs;
    if (logSearch && logSearch.trim().length > 0) {
      const queryTokens = logSearch
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      searchedLogs = visibleConsoleLogs.filter(log => {
        const searchTarget = [
          log.message || '',
          log.caller || '',
          log.type || '',
          log.sourceMethod || '',
          log.stack || '',
        ]
          .join(' ')
          .toLowerCase();

        return queryTokens.every(token => {
          if (token === 'error' || token === 'err') {
            return log.type === 'error' || searchTarget.includes(token);
          }
          if (token === 'warn' || token === 'warning') {
            return log.type === 'warn' || searchTarget.includes(token);
          }
          if (token === 'info') {
            return log.type === 'info' || searchTarget.includes(token);
          }
          return searchTarget.includes(token);
        });
      });
    }

    const total = visibleConsoleLogs.length;

    return {
      all: `${searchedLogs.length}/${total}`,
      info: `${
        searchedLogs.filter(
          l =>
            l.sourceMethod === 'info' ||
            (l.type === 'info' && l.sourceMethod !== 'log'),
        ).length
      }/${total}`,
      warn: `${
        searchedLogs.filter(l => l.type === 'warn' || l.sourceMethod === 'warn')
          .length
      }/${total}`,
      error: `${
        searchedLogs.filter(
          l => l.type === 'error' || l.sourceMethod === 'error',
        ).length
      }/${total}`,
      'user-log': `${
        searchedLogs.filter(l => l.sourceMethod === 'log').length
      }/${total}`,
      analytics: `${
        searchedLogs.filter(l =>
          l.message.toLowerCase().includes('[analytics error]'),
        ).length
      }/${total}`,
    };
  }, [visibleConsoleLogs, logSearch]);

  const closeModal = useCallback(() => {
    setVisible(false);
    setIsMinimized(false);
    setTimeout(() => {
      setSelected(null);
      setSelectedEvent(null);
      setSelectedLog(null);
      setSelectedReduxSlice(null);
      setSelectedReduxAction(null);
      setSelectedCrash(null);
      setSelectedPush(null);
      setSelectedSocket(null);
      setSettingsPage(null);
      setIsAboutOpen(false);
      setIsSupportOpen(false);
    }, 300);
  }, []);

  function handleClearAll() {
    clearNetworkLogs();
    setLogs([]);
    setSelectedLogs(new Set());
    setSectionFilters({});
    setSectionExpandOverrides(new Map());
    setSectionLimits({});
    setStatusFilters(new Set());
    setMethodFilters(new Set());
    setSearch('');
    prevLogIdsRef.current = new Set();
    logRouteMapRef.current = new Map();
    // Also clear analytics
    clearAnalyticsEvents();
    setAnalyticsEvents([]);
    setAnalyticsSearch('');
    prevEventIdsRef.current = new Set();
    // Also clear console logs
    clearConsoleLogs();
    setConsoleLogs([]);
    setSelectedConsoleLogs(new Set());
    setLogFilters(new Set(['all']));
    setLogSearch('');
  }

  function handleDelete() {
    if (activeTab === 'logs') {
      if (selectedConsoleLogs.size > 0) {
        trackInspectorClear('logs', selectedConsoleLogs.size);
        setConsoleLogs(prev =>
          prev.filter(l => !selectedConsoleLogs.has(l.id)),
        );
        setSelectedConsoleLogs(new Set());
      } else {
        setConfirmModal({
          visible: true,
          title: t('console.clearLogsTitle', 'Clear Console Logs'),
          message: t(
            'console.clearLogsMsg',
            'Are you sure you want to clear all console logs?',
          ),
          confirmText: t('common.clearAll', 'Clear All'),
          cancelText: t('common.cancel', 'Cancel'),
          onConfirm: () => {
            setConfirmModal(prev => ({...prev, visible: false}));
            trackInspectorClear('logs', consoleLogs.length);
            clearConsoleLogs();
            setConsoleLogs([]);
            setSelectedConsoleLogs(new Set());
          },
        });
      }
      return;
    }
    if (activeTab === 'analytics') {
      setConfirmModal({
        visible: true,
        title: t('analytics.clearEventsTitle', 'Clear Analytics'),
        message: t(
          'analytics.clearEventsMsg',
          'Are you sure you want to clear all analytics events?',
        ),
        confirmText: t('common.clearAll', 'Clear All'),
        cancelText: t('common.cancel', 'Cancel'),
        onConfirm: () => {
          setConfirmModal(prev => ({...prev, visible: false}));
          trackInspectorClear('analytics', analyticsEvents.length);
          clearAnalyticsEvents();
          setAnalyticsEvents([]);
          setSelectedEvent(null);
          prevEventIdsRef.current = new Set();
        },
      });
      return;
    }
    if (activeTab === 'redux') {
      setConfirmModal({
        visible: true,
        title: t('redux.clearTimelineTitle', 'Clear Redux Timeline'),
        message: t(
          'redux.clearTimelineMsg',
          'Are you sure you want to clear the dispatched action history?',
        ),
        confirmText: t('common.clearAll', 'Clear All'),
        cancelText: t('common.cancel', 'Cancel'),
        onConfirm: () => {
          setConfirmModal(prev => ({...prev, visible: false}));
          trackInspectorClear('redux');
          clearActionHistory();
          setReduxLastActionMap({});
        },
      });
      return;
    }
    if (activeTab === 'crash') {
      setConfirmModal({
        visible: true,
        title: t('crash.clearTitle', 'Clear Crash Records'),
        message: t(
          'crash.clearMessage',
          'Are you sure you want to clear all intercepted crash records?',
        ),
        confirmText: t('crash.clearConfirm', 'Clear All'),
        cancelText: t('crash.clearCancel', 'Cancel'),
        onConfirm: () => {
          setConfirmModal(prev => ({...prev, visible: false}));
          trackInspectorClear('crash', crashRecords.length);
          clearCrashRecords();
          setCrashRecords([]);
          setSelectedCrash(null);
        },
      });
      return;
    }
    // Default: APIs tab. Only clears NETWORK logs — never touches the other tabs.
    if (selectedLogs.size > 0) {
      trackInspectorClear('network', selectedLogs.size);
      setLogs(prev => prev.filter(l => !selectedLogs.has(l.id)));
      setSelectedLogs(new Set());
    } else {
      setConfirmModal({
        visible: true,
        title: t('network.clearLogsTitle', 'Clear Network Logs'),
        message: t(
          'network.clearLogsMsg',
          'Are you sure you want to clear all network logs?',
        ),
        confirmText: t('common.clearAll', 'Clear All'),
        cancelText: t('common.cancel', 'Cancel'),
        onConfirm: () => {
          setConfirmModal(prev => ({...prev, visible: false}));
          trackInspectorClear('network', logs.length);
          clearNetworkOnly();
        },
      });
    }
  }

  // Clears ONLY network logs + their derived selection/filter state.
  function clearNetworkOnly() {
    clearNetworkLogs();
    setLogs([]);
    setSelectedLogs(new Set());
    setSectionFilters({});
    setSectionExpandOverrides(new Map());
    setSectionLimits({});
    setStatusFilters(new Set());
    setMethodFilters(new Set());
    prevLogIdsRef.current = new Set();
    logRouteMapRef.current = new Map();
  }

  const detailTitle = useMemo(() => {
    if (!selected) return '';
    try {
      const path = new URL(selected.url).pathname;
      const parts = path.split('/').filter(Boolean);
      return parts.length > 0 ? `/${parts.slice(-2).join('/')}` : '/';
    } catch {
      const parts = selected.url.split('/').filter(Boolean);
      return parts.length > 0 ? `/${parts.slice(-2).join('/')}` : selected.url;
    }
  }, [selected]);

  const detailDisplayUrl = useMemo(() => {
    return selected ? formatDisplayUrl(selected.url) : '';
  }, [selected]);

  const toggleSelect = useCallback((id: number) => {
    setSelectedLogs(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectConsoleLog = useCallback((id: number) => {
    setSelectedConsoleLogs(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const contextValue: InspectorContextValue = useMemo(
    () => ({
      // ─── Modal / launcher ───────────────────────────────────────────────
      visible,
      setVisible,
      closeModal,
      isMinimized,
      setIsMinimized,
      minimizeInspector,
      isDismissed,
      setIsDismissed,
      dismissInspector,
      isReady,
      enabled,
      isEnabled: enabled,
      appIcon,
      environment,
      modalHeightPercent,
      setModalHeightPercent,
      modalAnimationType,
      setModalAnimationType,
      setNavState,

      // ─── Tabs ───────────────────────────────────────────────────────────
      activeTab,
      switchActiveTab,
      tabVisibility,
      toggleTabVisibility,
      lastReadApisCount,
      lastReadLogsCount,
      mediaCount,
      refreshMediaCount,

      // ─── Selection / header state ───────────────────────────────────────
      selected,
      setSelected,
      selectedEvent,
      setSelectedEvent,
      selectedLog,
      setSelectedLog,
      showHeaderInfo,
      setShowHeaderInfo,
      settingsPage,
      setSettingsPage,
      isAboutOpen,
      setIsAboutOpen,
      isSupportOpen,
      setIsSupportOpen,
      updateAvailable,
      latestNpmVersion,
      clearAnim,
      activePulseAnim,
      unreadPulseAnim,
      runClearAllWithAnimation,

      confirmModal,
      setConfirmModal,

      // ─── FAB / launcher ─────────────────────────────────────────────────
      useNativeFab,
      fabPan,
      fabPanResponder,
      fabDraggedRef,
      pulseAnim,
      fabShineAnim,

      // ─── Network (APIs) ─────────────────────────────────────────────────
      logs,
      filteredLogs,
      groupedData,
      search,
      setSearch,
      searchScope,
      setSearchScope,
      isRegexSearch,
      setIsRegexSearch,
      isCaseSensitive,
      setIsCaseSensitive,
      quickFilter,
      setQuickFilter,
      statusFilters,
      setStatusFilters,
      methodFilters,
      setMethodFilters,
      latencyFilter,
      setLatencyFilter,
      protocolFilter,
      setProtocolFilter,
      networkSortBy,
      setNetworkSortBy,
      availableMethods,
      sortOrder,
      setSortOrder,
      selectedLogs,
      toggleSelect,
      minStart,
      totalRange,
      newLogIds,
      toggleSectionFilter,
      toggleSectionCollapse,
      loadMoreSection,
      handleDelete,
      isGroupByPageEnabled,
      setIsGroupByPageEnabled,
      hiddenUrlPatterns,
      setHiddenUrlPatterns,

      // ─── Network detail ─────────────────────────────────────────────────
      detailTitle,
      detailDisplayUrl,
      apiDetailActiveTab,
      setApiDetailActiveTab,
      detailSearch,
      setDetailSearch,
      reqExpanded,
      setReqExpanded,
      resExpanded,
      setResExpanded,
      showReqDiff,
      setShowReqDiff,
      showResDiff,
      setShowResDiff,
      prevRequestData,
      prevResponseData,
      logRouteMapRef,

      // ─── Console (Logs) ─────────────────────────────────────────────────
      consoleLogs,
      visibleConsoleLogs,
      filteredConsoleLogs,
      logSearch,
      setLogSearch,
      logFilters,
      setLogFilters,
      logCounts,
      logSortOrder,
      setLogSortOrder,
      selectedConsoleLogs,
      setSelectedConsoleLogs,
      toggleSelectConsoleLog,

      // ─── Analytics ──────────────────────────────────────────────────────
      analyticsEvents,
      filteredAnalyticsEvents,
      analyticsSearch,
      setAnalyticsSearch,
      analyticsFilters,
      setAnalyticsFilters,
      isAnalyticsFilterApplied,
      resetAnalyticsFilters,
      newEventIds,
      isAnalyticsLayoutReady,
      setIsAnalyticsLayoutReady,
      analyticsHeaderExpanded,
      setAnalyticsHeaderExpanded,

      // ─── Redux ──────────────────────────────────────────────────────────
      reduxState,
      setReduxState,
      reduxLastActionMap,
      reduxSearch,
      setReduxSearch,
      selectedReduxSlice,
      setSelectedReduxSlice,
      selectedReduxAction,
      setSelectedReduxAction,
      reduxActiveSubTab,
      setReduxActiveSubTab,

      // ─── Crash ───────────────────────────────────────────────────────────
      crashRecords,
      setCrashRecords,
      selectedCrash,
      setSelectedCrash,
      lastReadCrashesCount,
      maxCrashLogs,
      setMaxCrashLogs,
      clearAllCrashes: () => {
        clearCrashRecords();
        setCrashRecords([]);
        setSelectedCrash(null);
      },
      crashIgnoredTypes,
      setCrashIgnoredTypes,
      crashModalTriggerPolicy,
      setCrashModalTriggerPolicyState,
      applyCrashPolicyPreset,

      // ─── Push Notifications ──────────────────────────────────────────────
      pushRecords,
      filteredPushRecords,
      selectedPush,
      setSelectedPush,
      pushSearch,
      setPushSearch,
      pushQuickFilter,
      setPushQuickFilter,
      lastReadPushCount,
      unreadPushCount,
      maxPushLogs,
      setMaxPushLogs,
      clearAllPushLogs: () => {
        clearPushRecords();
        setPushRecords([]);
        setSelectedPush(null);
      },
      simulatePush: (preset, customData) => {
        simulateTestPush(preset, customData);
      },

      // ─── WebSocket / Socket.IO ──────────────────────────────────────────
      socketRecords,
      filteredSocketRecords,
      selectedSocket,
      setSelectedSocket,
      socketSearch,
      setSocketSearch,
      socketQuickFilter,
      setSocketQuickFilter,
      lastReadSocketCount,
      unreadSocketCount,
      maxSocketLogs,
      setMaxSocketLogs,
      clearAllSocketLogs: () => {
        clearSocketRecords();
        setSocketRecords([]);
        setSelectedSocket(null);
      },
      deleteSocketRecord: (id: string) => {
        deleteSocketRecord(id);
        setSocketRecords(prev => prev.filter(r => r.id !== id));
        if (selectedSocket?.id === id) {
          setSelectedSocket(null);
        }
      },
      deleteMultipleSocketRecords: (ids: string[]) => {
        deleteMultipleSocketRecords(ids);
        const idSet = new Set(ids);
        setSocketRecords(prev => prev.filter(r => !idSet.has(r.id)));
        if (selectedSocket && idSet.has(selectedSocket.id)) {
          setSelectedSocket(null);
        }
      },
      simulateSocket: (preset, customData) => {
        simulateTestSocket(preset, customData);
      },

      // ─── Settings ───────────────────────────────────────────────────────
      settingsActiveSubTab,
      setSettingsActiveSubTab,
      defaultTab,
      setDefaultTab,
      isDark,
      setIsDark,
      showUpdateToast,
      setShowUpdateToast,
      showConsoleLevels,
      setShowConsoleLevels,
      resetToDefaults,
      storage,
      maxNetworkLogs,
      setMaxNetworkLogs,
      maxConsoleLogs,
      setMaxConsoleLogs,
      maxAnalyticsEventsLimit,
      setMaxAnalyticsEventsLimit,
      isAutoRamLimitEnabled,
      setIsAutoRamLimitEnabled,
      deviceFreeRamMb,
      reduxAutoRefresh,
      setReduxAutoRefreshState,
      reduxExpandDepth,
      setReduxExpandDepth,

      // ─── Capture & Recording Settings ───────────────────────────────
      captureFps,
      setCaptureFps,
      captureScale,
      setCaptureScale,
      captureBitrate,
      setCaptureBitrate,
      captureMaxDurationSeconds,
      setCaptureMaxDurationSeconds,
      captureImageFormat,
      setCaptureImageFormat,
      captureAudioMode,
      setCaptureAudioMode,
      captureAutoHide,
      setCaptureAutoHide,
      captureAutoGif,
      setCaptureAutoGif,
      captureWidgetEnabled,
      setCaptureWidgetEnabled,
      peekMode,
      setPeekMode,
      peekOpacity,
      setPeekOpacity,
      previewMediaItem,
      setPreviewMediaItem,
      isUpdatePopupVisible,
      setIsUpdatePopupVisible,
    }),
    [
      visible,
      closeModal,
      isReady,
      enabled,
      appIcon,
      environment,
      modalHeightPercent,
      modalAnimationType,
      setNavState,
      activeTab,
      switchActiveTab,
      tabVisibility,
      toggleTabVisibility,
      lastReadApisCount,
      lastReadLogsCount,
      mediaCount,
      refreshMediaCount,
      previewMediaItem,
      selected,
      selectedEvent,
      selectedLog,
      showHeaderInfo,
      settingsPage,
      isAboutOpen,
      isSupportOpen,
      updateAvailable,
      latestNpmVersion,
      clearAnim,
      activePulseAnim,
      unreadPulseAnim,
      runClearAllWithAnimation,
      useNativeFab,
      fabPan,
      fabPanResponder,
      pulseAnim,
      fabShineAnim,
      logs,
      filteredLogs,
      groupedData,
      search,
      searchScope,
      isRegexSearch,
      isCaseSensitive,
      quickFilter,
      statusFilters,
      methodFilters,
      availableMethods,
      sortOrder,
      selectedLogs,
      toggleSelect,
      minStart,
      totalRange,
      newLogIds,
      toggleSectionFilter,
      toggleSectionCollapse,
      loadMoreSection,
      handleDelete,
      isGroupByPageEnabled,
      setIsGroupByPageEnabled,
      hiddenUrlPatterns,
      detailTitle,
      detailDisplayUrl,
      apiDetailActiveTab,
      detailSearch,
      reqExpanded,
      resExpanded,
      showReqDiff,
      showResDiff,
      prevRequestData,
      prevResponseData,
      consoleLogs,
      visibleConsoleLogs,
      filteredConsoleLogs,
      logSearch,
      logFilters,
      logCounts,
      logSortOrder,
      selectedConsoleLogs,
      toggleSelectConsoleLog,
      analyticsEvents,
      filteredAnalyticsEvents,
      analyticsSearch,
      analyticsFilters,
      isAnalyticsFilterApplied,
      resetAnalyticsFilters,
      newEventIds,
      isAnalyticsLayoutReady,
      analyticsHeaderExpanded,
      reduxState,
      reduxLastActionMap,
      reduxSearch,
      selectedReduxSlice,
      selectedReduxAction,
      reduxActiveSubTab,
      crashRecords,
      selectedCrash,
      lastReadCrashesCount,
      maxCrashLogs,
      crashIgnoredTypes,
      crashModalTriggerPolicy,
      applyCrashPolicyPreset,
      pushRecords,
      filteredPushRecords,
      selectedPush,
      pushSearch,
      pushQuickFilter,
      lastReadPushCount,
      unreadPushCount,
      maxPushLogs,
      socketRecords,
      filteredSocketRecords,
      selectedSocket,
      socketSearch,
      socketQuickFilter,
      lastReadSocketCount,
      unreadSocketCount,
      maxSocketLogs,
      settingsActiveSubTab,
      defaultTab,
      isDark,
      showUpdateToast,
      showConsoleLevels,
      storage,
      maxNetworkLogs,
      maxConsoleLogs,
      maxAnalyticsEventsLimit,
      isAutoRamLimitEnabled,
      deviceFreeRamMb,
      reduxAutoRefresh,
      reduxExpandDepth,
      captureFps,
      captureScale,
      captureBitrate,
      captureMaxDurationSeconds,
      captureImageFormat,
      captureAudioMode,
      captureAutoHide,
      captureAutoGif,
      captureWidgetEnabled,
      peekMode,
      peekOpacity,
      isMinimized,
      isDismissed,
      confirmModal,
      isUpdatePopupVisible,
    ],
  );

  return (
    <InspectorContext.Provider value={contextValue}>
      <MainScreen />
      <GlobalCrashScreenModal
        visible={!!activeGlobalCrash}
        crash={activeGlobalCrash}
        onDismiss={() => setActiveGlobalCrash(null)}
        onOpenInspector={() => {
          const target = activeGlobalCrash;
          setActiveGlobalCrash(null);
          if (target) {
            setSelectedCrash(target);
          }
          setActiveTab('crash');
          setVisible(true);
        }}
        onRetry={() => {
          setActiveGlobalCrash(null);
        }}
      />
    </InspectorContext.Provider>
  );
};

const NetworkInspectorWrapper = (props: NetworkInspectorProps) => {
  const enabled = props?.enabled ?? true;
  const telemetry = props?.telemetry ?? true;

  useEffect(() => {
    if (!enabled) {
      // When inspector is disabled: hide FAB and kill all telemetry
      hideNativeFloatingButton().catch(() => {});
      setTelemetryEnabled(false);
    } else if (telemetry) {
      // Inspector is enabled and telemetry is on — fire heartbeat
      trackActiveTelemetryHeartbeat(true, props?.environment);
    } else {
      // Inspector is enabled but telemetry is explicitly off
      setTelemetryEnabled(false);
    }
    return () => {
      hideNativeFloatingButton().catch(() => {});
    };
  }, [enabled, telemetry, props?.environment]);

  // If enabled is false, return null immediately with 0 overhead
  if (!enabled) {
    return null;
  }

  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary fallbackType="inline">
        <NetworkInspector {...props} enabled={enabled} />
      </ErrorBoundary>
    </I18nextProvider>
  );
};

export default NetworkInspectorWrapper;
export {
  NetworkInspectorWrapper as InAppInspector,
  NetworkInspectorWrapper as NetworkInspector,
  openInspector,
  closeInspector,
  reopenInspector,
};

// Re-export public APIs
export {
  setupNetworkLogger,
  clearNetworkLogs,
  subscribeNetworkLogs,
  addAxiosInterceptors,
  setMaxNetworkLogsLimit,
  getMaxNetworkLogsLimit,
  pruneNetworkLogs,
  getNetworkLogs,
} from './customHooks/networkLogger';

export {
  setupConsoleLogger,
  clearConsoleLogs,
  subscribeConsoleLogs,
  setMaxConsoleLogsLimit,
  getMaxConsoleLogsLimit,
  pruneConsoleLogs,
} from './customHooks/consoleLogger';

export {
  setupAnalyticsLogger,
  logAnalyticsEvent,
  subscribeAnalyticsEvents,
  clearAnalyticsEvents,
  getCurrentUserProperties,
  getCurrentUserId,
  getDefaultEventParameters,
  getCollectionEnabled,
  setMaxAnalyticsLogsLimit,
  getMaxAnalyticsLogsLimit,
  pruneAnalyticsLogs,
} from './customHooks/analyticsLogger';

export {
  setupGlobalCrashHandler,
  subscribeCrashEvents,
  emitCrashEvent,
  getCrashRecords,
  clearCrashRecords,
  simulateTestCrash,
  triggerGlobalCrashScreen,
  exportCrashReport,
  parseCrashStackTrace,
  recordCustomCrash,
  addCrashBreadcrumb,
  recordNavigationBreadcrumb,
  recordNetworkBreadcrumb,
  recordReduxBreadcrumb,
  recordUserActionBreadcrumb,
  computeCrashFingerprint,
  getMaxCrashLogsLimit,
  pruneCrashRecords,
  type CrashEventPayload,
} from './customHooks/crashHandler';

export {default as CrashTab} from './components/Inspector/CrashTab';
export {default as ErrorBoundary} from './components/ErrorBoundary';
export {default as GlobalCrashScreenModal} from './components/Inspector/GlobalCrashScreenModal';

export {
  connectReduxStore,
  inspectorReduxMiddleware,
  getReduxState,
  subscribeReduxState,
  getActionHistory,
  clearActionHistory,
  getLastActionForReducer,
  setMaxReduxHistoryLimit,
  getMaxReduxHistoryLimit,
  pruneReduxHistory,
  isReduxConnected,
} from './customHooks/reduxLogger';

export {
  getEventCategory,
  registerGAPlugin,
  type GAPlugin,
} from './helpers/gaAnalyticsRegistry';

export {
  InspectLog,
  InspectTrackTime,
  InspectCatch,
  type InspectLogOptions,
} from './decorators';

export {
  getNativeDeviceMetrics,
  enableNativeCrashProtection,
  getLastNativeCrash,
  clearLastNativeCrash,
  subscribeNativeCrashes,
  showNativeFloatingButton,
  hideNativeFloatingButton,
  setNativeFloatingButtonBadge,
  subscribeNativeFloatingButtonPress,
  subscribeNativeDeviceShake,
  startNativeFpsMonitoring,
  stopNativeFpsMonitoring,
  getNativeFpsMetrics,
  getNativeStorageItem,
  setNativeStorageItem,
  isNativeModuleAvailable,
  type NativeDeviceMetrics,
  type NativeCrashEvent,
  type FloatingButtonOptions,
  type NativeFpsMetrics,
} from './native/NativeInspector';

export {
  setupMemoryWarningHandler,
  pruneAllLogs,
  subscribeMemoryWarning,
  type MemoryPruneSummary,
} from './helpers';

export {
  recordPushNotification,
  recordSalesforcePush,
  getPushRecords,
  clearPushRecords,
  subscribePushEvents,
  simulateTestPush,
  autoSetupPushLogger,
  setMaxPushRecordsLimit,
  getDiscoveredPushSources,
  prunePushRecords,
} from './customHooks/pushNotificationLogger';

export {
  setupSocketLogger,
  clearSocketRecords,
  subscribeSocketRecords,
  getSocketRecords,
  setSocketModuleEnabled,
  getSocketModuleEnabled,
  setMaxSocketRecordsLimit,
  getMaxSocketRecordsLimit,
  pruneSocketRecords,
  recordSocketConnection,
  recordSocketFrame,
  recordSocketClose,
  recordSocketError,
  simulateTestSocket,
  analyzeSocketPayload,
} from './customHooks/socketLogger';

export {default as SocketTab} from './components/Inspector/SocketTab';
export {default as SocketDetail} from './components/Inspector/SocketDetail';
export {default as SocketCard} from './components/Inspector/SocketCard';
export {PerformanceTab} from './components/Inspector/PerformanceTab';
export {usePerformanceMonitor} from './helpers/performanceSampler';

export {
  shareApiReport,
  sharePushReport,
  shareSocketReport,
  shareCrashReport,
  shareAnalyticsReport,
  shareReduxReport,
  shareLogReport,
  shareConsoleLogs,
  shareNetworkLogs,
  formatApiReport,
  formatPushReport,
  formatSocketReport,
  formatCrashReport,
  formatAnalyticsReport,
  formatReduxReport,
  formatLogReport,
  formatConsoleLogsExport,
  formatNetworkLogsExport,
  formatAnalyticsEventsExport,
  formatStorageEntriesExport,
  estimateConsoleLogsExportSize,
  estimateNetworkLogsExportSize,
  estimateAnalyticsExportSize,
  estimateStorageExportSize,
  generateConsoleLogsFilename,
  generateNetworkLogsFilename,
  generateAnalyticsFilename,
  generateStorageFilename,
  DEFAULT_CONSOLE_EXPORT_OPTIONS,
  DEFAULT_NETWORK_EXPORT_OPTIONS,
  DEFAULT_ANALYTICS_EXPORT_OPTIONS,
  DEFAULT_STORAGE_EXPORT_OPTIONS,
  shareAnalyticsEvents,
  shareStorageEntries,
  type ConsoleLogExportFormat,
  type ConsoleLogExportOptions,
  type NetworkLogExportFormat,
  type NetworkLogExportOptions,
  type AnalyticsExportFormat,
  type AnalyticsExportOptions,
  type StorageExportFormat,
  type StorageExportOptions,
} from './helpers/shareFormatter';

export {default as ConsoleExportModal} from './components/Inspector/ConsoleExportModal';
export {default as NetworkExportModal} from './components/Inspector/NetworkExportModal';
export {default as AnalyticsExportModal} from './components/Inspector/AnalyticsExportModal';
export {default as StorageExportModal} from './components/Inspector/StorageExportModal';

export {
  BrandCircleIcon,
  BrandSquareIcon,
  BellIcon,
  CloudPushIcon,
  WebsocketIcon,
  SocketIcon,
} from './components/NetworkIcons';

export {
  ModuleErrorBoundary,
  type ModuleErrorBoundaryProps,
} from './components/ModuleErrorBoundary';

export {
  SkeletonPlaceholder,
  type SkeletonPlaceholderProps,
} from './components/SkeletonPlaceholder';

export {
  connectAsyncStorage,
  connectMMKV,
  isAsyncStorageConnected,
  isMMKVConnected,
  getRegisteredMMKVInstanceIds,
  fetchStorageEntries,
  setStorageEntry,
  removeStorageEntry,
  clearStorageDriver,
  subscribeToStorageChanges,
  type StorageEntry,
  type StorageDriver,
} from './customHooks/storageInspector';

export {
  ActiveTab,
  Method,
  StatusFilter,
  SortOrder,
  LocalFilter,
  ModalAnimationType,
  SettingsPage,
  SettingsSubTab,
  LogFilter,
  ConsoleLogType,
  AnalyticsEventSource,
  GAEventCategory,
  StackFrameType,
  DiffResultType,
  CrashType,
  CrashExportFormat,
  CrashDetailSubTab,
  CrashFilterType,
  BreadcrumbType,
  PushAppState,
  PushActionType,
  PushDetailSubTab,
  PushFilterType,
  SocketStatus,
  SocketFrameDirection,
  SocketFrameType,
  SocketDetailSubTab,
  SocketFilterType,
  type PushNotificationRecord,
  type PushSource,
  type PushFilterState,
  type PushStats,
  type SocketConnectionRecord,
  type SocketFrame,
  type SocketFilterState,
  type SocketStats,
} from './types';

export {AppFonts, setAppFonts, type AppFontConfig} from './styles/AppFonts';

export {
  AppColors,
  setAppColors,
  getThemeColors,
  updateAppColorsTheme,
} from './styles/AppColors';

export {
  t,
  i18n,
  useTranslation,
  setLanguage,
  addTranslations,
  setTranslations,
  I18nextProvider,
  SUPPORTED_LANGUAGES,
  type SupportedLanguageCode,
} from './i18n';

export {
  fetchRemoteConfigModuleStatus,
  fetchRemoteConfigSettings,
  isFirebaseRemoteConfigAvailable,
  type InspectorRemoteConfigResult,
} from './helpers/remoteConfig';

export {
  ScreenCapture,
  ScreenRecorder,
  type ScreenshotOptions,
  type ScreenshotResult,
  type RecordingOptions,
  type RecordingResult,
  type GifConversionOptions,
  type CapturedMediaItem,
  type ImageFormat,
  type AudioSource,
  type RecordingFormat,
} from './capture';

export {
  MediaEditor,
  type PhotoEditOptions,
  type PhotoEditResult,
  type VideoTrimOptions,
  type VideoTrimResult,
  type FilmstripOptions,
  type FilmstripThumbnail,
  type FilmstripResult,
  type CropRect,
  type RedactionBox,
  type AnnotationBox,
  type PhotoAdjustments,
  type PhotoFilterPreset,
  type ImageOutputFormat,
  type VideoExportQuality,
} from './editor';

export {LIB_VERSION} from './constants/version';

export {
  trackActiveTelemetryHeartbeat,
  setTelemetryEnabled,
  trackTelemetryEvent,
  trackInspectorOpen,
  trackInspectorClose,
  trackInspectorTabView,
  trackInspectorScreenView,
  trackInspectorExport,
  trackInspectorClear,
  trackInspectorFilter,
  trackInspectorMediaCapture,
  trackInspectorCrashCaptured,
  trackInspectorLanguageChanged,
  trackInspectorAction,
} from './helpers/telemetry';
