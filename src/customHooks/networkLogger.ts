import axios from "axios";
import {setupGlobalCrashHandler} from "./crashHandler";
import {getActiveReduxAction, isReduxConnected} from "./reduxLogger";
import {NetworkLog, RouteInfo} from "../types";

const resolveReduxAction = (): string | undefined => {
  const direct = getActiveReduxAction();
  if (direct) return direct;
  if (!isReduxConnected()) return undefined;
  return getActiveReduxAction(new Error().stack || "");
};

let logs: NetworkLog[] = [];
let listeners: ((logs: NetworkLog[]) => void)[] = [];
let counter = 0;
let isNetworkModuleEnabled = true;
let currentRouteProvider: (() => RouteInfo | null) | null = null;

export const setRouteInfoProvider = (
  provider: (() => RouteInfo | null) | null,
) => {
  currentRouteProvider = provider;
};

export const setNetworkModuleEnabled = (enabled: boolean) => {
  isNetworkModuleEnabled = enabled;
};

export const getNetworkModuleEnabled = () => isNetworkModuleEnabled;

const ALLOWED_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
  "CONNECT",
  "TRACE",
];

const IGNORED_URL_PATTERNS: RegExp[] = [
  /\/symbolicate(?:\?|$)/i,
  /\/index\.bundle(?:\?|$)/i,
  /\/open-debugger(?:\?|$)/i,
  /:(?:8081|8082|8083|19000|19001)\/(?:index\.bundle|symbolicate|hot|message|status)/i,
  /google-analytics\.com\/mp\/collect/i,
  /analytics\.google\.com/i,
];

function shouldIgnoreUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return IGNORED_URL_PATTERNS.some((re) => re.test(url));
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseXHRResponseHeaders(
  headerStr: string | null | undefined,
): Record<string, string> | undefined {
  if (!headerStr || typeof headerStr !== "string") return undefined;
  const lines = headerStr.trim().split(/[\r\n]+/);
  const result: Record<string, string> = {};
  lines.forEach((line) => {
    const idx = line.indexOf(":");
    if (idx > 0) {
      const key = line.substring(0, idx).trim().toLowerCase();
      const val = line.substring(idx + 1).trim();
      result[key] = val;
    }
  });
  return Object.keys(result).length > 0 ? result : undefined;
}

function normaliseHeaders(
  raw: Headers | undefined | null,
): Record<string, string> | undefined {
  if (!raw) return undefined;

  if (typeof (raw as Headers).forEach === "function") {
    const result: Record<string, string> = {};
    (raw as Headers).forEach((value: string, key: string | number) => {
      result[key] = value;
    });
    return Object.keys(result).length > 0 ? result : undefined;
  }

  if (Array.isArray(raw)) {
    const result: Record<string, string> = {};
    (raw as string[][]).forEach(([key, value]) => {
      result[key] = value;
    });
    return Object.keys(result).length > 0 ? result : undefined;
  }

  const obj = raw as any as Record<string, string>;
  const result: Record<string, string> = {};
  Object.entries(obj).forEach(([key, value]) => {
    if (value != null) {
      result[key] = String(value);
    }
  });
  return Object.keys(result).length > 0 ? result : undefined;
}

// ✅ Parse FormData for File Upload previews
function parseRequestData(data: any): any {
  if (!data) return data;

  if (data && data._parts && Array.isArray(data._parts)) {
    const parsedFormData: any = {};
    data._parts.forEach((part: any) => {
      const key = part[0];
      const value = part[1];

      if (value && typeof value === "object" && value.uri) {
        parsedFormData[key] = {
          _isFile: true,
          name: value.name || "unknown",
          type: value.type || "unknown",
          uri: value.uri,
        };
      } else {
        parsedFormData[key] = value;
      }
    });
    return { _isFormData: true, ...parsedFormData };
  }

  return data;
}


// ─── Subscribe ────────────────────────────────────────────────────────────────

export const subscribeNetworkLogs = (
  callback: (logs: NetworkLog[]) => void,
) => {
  listeners.push(callback);
  callback([...logs]);
  return () => {
    listeners = listeners.filter((l) => l !== callback);
  };
};

export const clearNetworkLogs = () => {
  logs = [];
  notify();
};

export const getNetworkLogs = () => [...logs];

let maxNetworkLogsLimit = Infinity;

export const setMaxNetworkLogsLimit = (limit: number): void => {
  maxNetworkLogsLimit = limit;
};

export const getMaxNetworkLogsLimit = (): number => maxNetworkLogsLimit;

export const pruneNetworkLogs = (targetCount?: number): number => {
  const countToKeep = targetCount !== undefined ? Math.max(0, targetCount) : Math.floor(logs.length / 2);
  const pruned = logs.length - countToKeep;
  if (pruned > 0) {
    logs = logs.slice(0, countToKeep);
    notify();
  }
  return Math.max(0, pruned);
};

// ─── Internal ─────────────────────────────────────────────────────────────────

const notify = () => {
  const snapshot = [...logs];
  listeners.forEach((cb) => cb(snapshot));
};

const addOrUpdateLog = (log: NetworkLog) => {
  if (!isNetworkModuleEnabled) return;
  const method = (log.method || "GET").toUpperCase();

  if (method && !ALLOWED_METHODS.includes(method)) return;

  if (shouldIgnoreUrl(log.url)) return;

  const sanitizedLog: NetworkLog = { ...log, method };
  const index = logs.findIndex((l) => l.id === log.id);

  if (index >= 0) {
    logs[index] = { ...logs[index], ...sanitizedLog };
  } else {
    logs.unshift(sanitizedLog);
    if (logs.length > maxNetworkLogsLimit) {
      logs = logs.slice(0, maxNetworkLogsLimit);
    }
  }

  notify();
};

let insideFetchDepth = 0;

interface PendingAxiosRequest {
  method: string;
  url: string;
  fallbackUrl: string;
  ts: number;
}

const PENDING_AXIOS_TTL_MS = 5000;
const pendingAxiosRequests: PendingAxiosRequest[] = [];

function pruneExpiredAxiosRequests(now: number) {
  while (
    pendingAxiosRequests.length > 0 &&
    now - pendingAxiosRequests[0].ts > PENDING_AXIOS_TTL_MS
  ) {
    pendingAxiosRequests.shift();
  }
}

function consumePendingAxiosRequest(method: string, url: string): boolean {
  const now = Date.now();
  pruneExpiredAxiosRequests(now);
  const idx = pendingAxiosRequests.findIndex(
    (entry) =>
      entry.method === method &&
      (entry.url === url || entry.fallbackUrl === url),
  );
  if (idx >= 0) {
    pendingAxiosRequests.splice(idx, 1);
    return true;
  }
  return false;
}

function removePendingAxiosEntry(entry: PendingAxiosRequest | undefined) {
  if (!entry) return;
  const idx = pendingAxiosRequests.indexOf(entry);
  if (idx >= 0) {
    pendingAxiosRequests.splice(idx, 1);
  }
}

// ─── Setup ────────────────────────────────────────────────────────────────────

export const setupNetworkLogger = () => {
  if ((globalThis as any).__NETWORK_LOGGER_INITIALIZED__) return;
  (globalThis as any).__NETWORK_LOGGER__ = addOrUpdateLog;

  // 1. Hook XMLHttpRequest
  const globalXHR = (globalThis as any).XMLHttpRequest;
  if (globalXHR && globalXHR.prototype && !(globalThis as any).__XHR_LOGGER_INITIALIZED__) {
    (globalThis as any).__XHR_LOGGER_INITIALIZED__ = true;
    const originalOpen = globalXHR.prototype.open;
    const originalSend = globalXHR.prototype.send;
    const originalSetRequestHeader = globalXHR.prototype.setRequestHeader;

    globalXHR.prototype.open = function (
      method: string,
      url: string | any,
      async?: boolean,
      user?: string | null,
      password?: string | null,
    ) {
      this.__logMethod = (method || "GET").toUpperCase();
      this.__logUrl = typeof url === "string" ? url : String(url);
      this.__logRequestHeaders = {};
      this.__logStartTime = Date.now();
      this.__logFinished = false;

      return originalOpen.apply(this, [method, url, async !== false, user, password]);
    };

    globalXHR.prototype.setRequestHeader = function (header: string, value: string) {
      if (header && value != null) {
        if (!this.__logRequestHeaders) this.__logRequestHeaders = {};
        this.__logRequestHeaders[header.toLowerCase()] = String(value);
      }
      return originalSetRequestHeader.apply(this, [header, value]);
    };

    globalXHR.prototype.send = function (body?: any) {
      if (!isNetworkModuleEnabled || insideFetchDepth > 0 || this.__inAppInspectorTracked) {
        return originalSend.apply(this, [body]);
      }

      const url = this.__logUrl || "";
      const method = this.__logMethod || "GET";

      if (consumePendingAxiosRequest(method, url)) {
        this.__inAppInspectorTracked = true;
        return originalSend.apply(this, [body]);
      }

      if (shouldIgnoreUrl(url)) {
        return originalSend.apply(this, [body]);
      }

      const id = counter++;
      this.__logId = id;
      const start = this.__logStartTime || Date.now();
      const requestHeaders = this.__logRequestHeaders;

      let client = "xhr";
      if (
        requestHeaders?.["apollographql-client-name"] ||
        url.toLowerCase().includes("/graphql")
      ) {
        client = "apollo";
      }

      const currentRoute = currentRouteProvider ? currentRouteProvider() : null;

      addOrUpdateLog({
        id,
        url,
        method,
        startTime: start,
        client,
        routeInfo: currentRoute || undefined,
        reduxAction: resolveReduxAction(),
        request: method === "GET" ? undefined : parseRequestData(body),
        requestHeaders:
          Object.keys(requestHeaders || {}).length > 0 ? requestHeaders : undefined,
      });

      const onFinished = () => {
        if (this.__logFinished) return;
        this.__logFinished = true;
        const duration = Date.now() - start;
        let responseData: any = null;

        try {
          if (this.responseType === "" || this.responseType === "text") {
            const raw = this.responseText;
            try {
              responseData = JSON.parse(raw);
            } catch {
              responseData = raw;
            }
          } else if (this.responseType === "json") {
            responseData = this.response;
          } else if (this.responseType === "blob") {
            responseData = `[Blob: ${this.response?.size || 0} bytes]`;
          } else {
            responseData = `[${this.responseType || "Unknown"} Data]`;
          }
        } catch {
          responseData = this.response || null;
        }

        const rawRespHeaders = this.getAllResponseHeaders
          ? this.getAllResponseHeaders()
          : "";
        const responseHeaders = parseXHRResponseHeaders(rawRespHeaders);

        addOrUpdateLog({
          id,
          url,
          method,
          status: this.status,
          response: responseData,
          duration,
          startTime: start,
          client,
          responseHeaders,
        });
      };

      const onErrorOrAbort = () => {
        if (this.__logFinished) return;
        this.__logFinished = true;
        const duration = Date.now() - start;

        addOrUpdateLog({
          id,
          url,
          method,
          status: this.status || 0,
          response: "Network request failed",
          duration,
          startTime: start,
          client,
        });
      };

      // Ensure listeners for all possible completion/failure states
      if (typeof this.addEventListener === "function") {
        this.addEventListener("load", onFinished);
        this.addEventListener("error", onErrorOrAbort);
        this.addEventListener("abort", onErrorOrAbort);
        this.addEventListener("timeout", onErrorOrAbort);
        this.addEventListener("loadend", () => {
          if (this.status >= 200) {
            onFinished();
          } else {
            onErrorOrAbort();
          }
        });
      }

      // React Native XMLHttpRequest hook for onreadystatechange and handlers
      const prevOnReadyStateChange = this.onreadystatechange;
      this.onreadystatechange = function (...args: any[]) {
        if (this.readyState === 4) {
          if (this.status >= 200) {
            onFinished();
          } else {
            onErrorOrAbort();
          }
        }
        if (typeof prevOnReadyStateChange === "function") {
          return prevOnReadyStateChange.apply(this, args);
        }
      };

      // Intercept onloadend property (supporting assignment before or after send)
      let customOnLoadEnd = this.onloadend;
      const handleLoadEnd = function (this: any, ...args: any[]) {
        if (this.status >= 200) {
          onFinished();
        } else {
          onErrorOrAbort();
        }
        if (typeof customOnLoadEnd === "function") {
          return customOnLoadEnd.apply(this, args);
        }
      };

      try {
        Object.defineProperty(this, "onloadend", {
          configurable: true,
          enumerable: true,
          get() {
            return handleLoadEnd;
          },
          set(fn) {
            customOnLoadEnd = fn;
          },
        });
      } catch {
        this.onloadend = handleLoadEnd;
      }

      return originalSend.apply(this, [body]);
    };
  }

  // 2. Hook fetch
  const originalFetch = (globalThis as any).fetch;

  if (originalFetch) {
    (globalThis as any).fetch = async (url: any, options: any = {}) => {
      if (!isNetworkModuleEnabled) return originalFetch(url, options);
      const method = (options?.method || "GET").toUpperCase();

      const id = counter++;
      const start = Date.now();
      const finalUrl =
        typeof url === "string"
          ? url
          : url?.url || url?.href || (url ? String(url) : "");

      if (shouldIgnoreUrl(finalUrl)) return originalFetch(url, options);

      let requestHeaders: Record<string, string> | undefined;
      let client = "fetch";

      try {
        requestHeaders = normaliseHeaders(options?.headers);

        if (
          requestHeaders?.["apollographql-client-name"] ||
          finalUrl?.toLowerCase().includes("/graphql")
        ) {
          client = "apollo";
        } else if (
          requestHeaders?.["x-requested-with"]?.toLowerCase().includes("xmlhttprequest")
        ) {
          client = "xhr";
        }

        const currentRoute = currentRouteProvider ? currentRouteProvider() : null;

        addOrUpdateLog({
          id,
          url: finalUrl,
          method,
          startTime: start,
          client,
          routeInfo: currentRoute || undefined,
          reduxAction: resolveReduxAction(),
          request: method === "GET" ? undefined : parseRequestData(options?.body),
          requestHeaders,
        });
      } catch {}

      try {
        insideFetchDepth++;
        let response: any;
        try {
          response = await originalFetch(url, options);
        } finally {
          insideFetchDepth = Math.max(0, insideFetchDepth - 1);
        }
        const duration = Date.now() - start;

        try {
          const responseHeaders = normaliseHeaders(response.headers);
          let data: any = null;
          const contentType =
            responseHeaders?.["content-type"] ||
            responseHeaders?.["Content-Type"] ||
            "";
          if (contentType.includes("image/")) {
            data = "[Image Data]";
          } else {
            try {
              const clone = response.clone();
              const text = await clone.text();
              try {
                data = JSON.parse(text);
              } catch {
                data = text;
              }
            } catch {}
          }

          addOrUpdateLog({
            id,
            url: finalUrl,
            method,
            status: response.status,
            response: data,
            duration,
            startTime: start,
            client,
            responseHeaders,
          });
        } catch {}

        return response;
      } catch (error) {
        try {
          const errorMsg =
            error instanceof Error
              ? error.message || error.name || "Network request failed"
              : String(error || "Network request failed");
          addOrUpdateLog({
            id,
            url: finalUrl,
            method,
            status: 0,
            startTime: start,
            response: errorMsg,
            client,
            duration: Date.now() - start,
          });
        } catch {}
        throw error;
      }
    };
  }

  // 3. Hook Axios — patches default instance and future axios.create() instances
  try {
    if (axios) {
      addAxiosInterceptors(axios);
      const originalCreate = axios.create;
      if (typeof originalCreate === "function") {
        axios.create = function (...args: any[]) {
          const instance = originalCreate.apply(this, args);
          addAxiosInterceptors(instance);
          return instance;
        };
      }
    }
  } catch (_e) {
    // Axios not available — fetch/XHR mode
  }

  try {
    setupGlobalCrashHandler();
  } catch {}

  (globalThis as any).__NETWORK_LOGGER_INITIALIZED__ = true;
};

// ─── Axios interceptor helper ─────────────────────────────────────────────────
export const addAxiosInterceptors = (axiosInstance: any) => {
  if (!axiosInstance || axiosInstance.__inAppInspectorAttached) return;
  axiosInstance.__inAppInspectorAttached = true;

  axiosInstance.interceptors.request.use(async (config: any) => {
    const method = (config.method || "GET").toUpperCase();

    const id = counter++;
    const start = Date.now();

    let url = config.url ?? "";
    if (!url.startsWith("http")) url = `${config.baseURL ?? ""}${url}`;

    let resolvedUrl = url;
    try {
      if (typeof axiosInstance.getUri === "function") {
        const uri = axiosInstance.getUri(config);
        if (uri) resolvedUrl = uri;
      }
    } catch {}

    // ✅ Leave config untagged so the response interceptor skips it too.
    if (shouldIgnoreUrl(resolvedUrl) || shouldIgnoreUrl(url)) return config;

    config.__logId = id;
    config.__logStart = start;
    config.__logUrl = resolvedUrl;

    const pendingEntry: PendingAxiosRequest = {
      method,
      url: resolvedUrl,
      fallbackUrl: url,
      ts: start,
    };
    config.__pendingAxiosEntry = pendingEntry;
    pruneExpiredAxiosRequests(start);
    pendingAxiosRequests.push(pendingEntry);

    const currentRoute = currentRouteProvider ? currentRouteProvider() : null;

    addOrUpdateLog({
      id,
      url: resolvedUrl,
      method,
      startTime: start,
      client: "axios",
      routeInfo: currentRoute || undefined,
      reduxAction: resolveReduxAction(),
      request: method === "GET" ? undefined : parseRequestData(config.data),
      requestHeaders: normaliseHeaders(config.headers),
    });

    return config;
  });

  axiosInstance.interceptors.response.use(
    (response: any) => {
      const config = response.config || {};
      removePendingAxiosEntry(config.__pendingAxiosEntry);
      const id = config.__logId;
      const start = config.__logStart;
      const method = (config.method || "GET").toUpperCase();

      if (id == null) return response;

      let url = config.__logUrl ?? config.url ?? "";
      if (!url.startsWith("http")) url = `${config.baseURL ?? ""}${url}`;

      addOrUpdateLog({
        id,
        url,
        method,
        status: response.status,
        response: response.data,
        startTime: start || Date.now(),
        duration: start != null ? Date.now() - start : undefined,
        client: "axios",
        responseHeaders: normaliseHeaders(response.headers),
      });

      return response;
    },
    (error: any) => {
      const config = error.config || {};
      removePendingAxiosEntry(config.__pendingAxiosEntry);
      const id = config.__logId;
      const start = config.__logStart;
      const method = (config.method || "GET").toUpperCase();

      if (id != null) {
        let url = config.__logUrl ?? config.url ?? "";
        if (!url.startsWith("http")) url = `${config.baseURL ?? ""}${url}`;

        addOrUpdateLog({
          id,
          url,
          method,
          status: error.response?.status ?? 0,
          response:
            error.response?.data ??
            (error instanceof Error
              ? error.message
              : String(error || "Network request failed")),
          startTime: start || Date.now(),
          duration: start != null ? Date.now() - start : undefined,
          client: "axios",
          responseHeaders: normaliseHeaders(error.response?.headers),
        });
      }
      return Promise.reject(error);
    },
  );
};

// Auto-initialize logger on module load so startup requests are never missed
if (typeof globalThis !== "undefined") {
  try {
    setupNetworkLogger();
  } catch {}
}
