// Telemetry has been completely removed to ensure zero outbound tracking,
// zero device fingerprinting, and full compliance with npm Open Source Terms.
// No-op exports are retained solely for backwards compatibility with internal callers.

export function setTelemetryEnabled(_enabled: boolean): void {}

export function markSearchFilterUsed(): void {}

export async function trackActiveTelemetryHeartbeat(
  _telemetryEnabled = false,
  _environment?: string,
): Promise<void> {}

export async function trackTelemetryEvent(
  _eventName: string,
  _eventParams?: Record<string, any>,
): Promise<void> {}

export function trackInspectorOpen(
  _trigger = 'fab',
  _extraDetails?: Record<string, any>,
): void {}

export function trackInspectorClose(_durationMs?: number): void {}

export function trackInspectorTabView(
  _tabName: string,
  _previousTab?: string,
): void {}

export function trackInspectorScreenView(_screenName: string): void {}

export function trackInspectorExport(
  _module: string,
  _exportFormat: string,
  _recordCount = 1,
): void {}

export function trackInspectorClear(
  _module: string,
  _clearedCount = 0,
): void {}

export function trackInspectorFilter(
  _module: string,
  _filterType: string,
  _filterValue?: string,
): void {}

export function trackInspectorMediaCapture(
  _captureType: 'screenshot' | 'video',
  _format = 'png',
  _durationSec = 0,
): void {}

export function trackInspectorCrashCaptured(_crash: {
  message?: string;
  caller?: string;
  isFatal?: boolean;
}): void {}

export function trackInspectorLanguageChanged(
  _newLanguage: string,
  _previousLanguage?: string,
): void {}

export function trackInspectorAction(
  _actionType: string,
  _module: string,
  _details?: Record<string, any>,
): void {}
