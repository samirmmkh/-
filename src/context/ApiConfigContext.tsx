import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  checkBackendHealth,
  clearCustomApiUrl,
  fetchRemoteApiConfig,
  getActiveRemoteConfigJsonUrl,
  getLocalOriginApiUrl,
  getStoredApiConfig,
  getStoredOperationalConfig,
  isValidHttpUrl,
  normalizeApiUrl,
  saveCustomApiUrl,
  saveRemoteConfigJsonUrl,
  type ApiUrlSource,
  type HealthCheckResult,
  type RemoteSyncResult,
  type ServerOperationalConfig,
} from '@/src/lib/apiConfig';
import { requestBackendWithFallback } from '@/src/services/api.js';

interface ApiConfigContextValue {
  activeApiUrl: string;
  configJsonUrl: string;
  source: ApiUrlSource;
  health: HealthCheckResult | null;
  isCheckingHealth: boolean;
  isSyncingRemote: boolean;
  remoteSyncResult: RemoteSyncResult | null;
  remoteOperationalConfig: ServerOperationalConfig | null;
  serverUnavailable: boolean;
  dismissServerUnavailable: () => void;
  syncRemoteConfig: () => Promise<RemoteSyncResult>;
  saveCustomUrl: (url: string) => Promise<{ ok: boolean; message: string }>;
  updateConfigJsonUrl: (url: string) => Promise<RemoteSyncResult>;
  resetToGitHubUrl: () => Promise<void>;
  runHealthCheck: (urlOverride?: string) => Promise<HealthCheckResult>;
  safeBackendFetch: (path: string, init?: RequestInit) => Promise<Response | null>;
}

const ApiConfigContext = createContext<ApiConfigContextValue | null>(null);

export const ApiConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = getStoredApiConfig();

  const [activeApiUrl, setActiveApiUrl] = useState<string>(initial.url);
  const [configJsonUrl, setConfigJsonUrl] = useState<string>(getActiveRemoteConfigJsonUrl);
  const [source, setSource] = useState<ApiUrlSource>(initial.source);
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);
  const [isSyncingRemote, setIsSyncingRemote] = useState<boolean>(false);
  const [remoteSyncResult, setRemoteSyncResult] = useState<RemoteSyncResult | null>(null);
  const [remoteOperationalConfig, setRemoteOperationalConfig] =
    useState<ServerOperationalConfig | null>(getStoredOperationalConfig);
  const [serverUnavailable, setServerUnavailable] = useState<boolean>(false);

  const activeUrlRef = useRef<string>(initial.url);
  const hasCheckedInitialHealthRef = useRef<boolean>(false);

  useEffect(() => {
    activeUrlRef.current = activeApiUrl;
  }, [activeApiUrl]);

  const runHealthCheck = useCallback(
    async (urlOverride?: string): Promise<HealthCheckResult> => {
      const target = urlOverride ? normalizeApiUrl(urlOverride) : activeUrlRef.current;
      setIsCheckingHealth(true);
      const result = await checkBackendHealth(target);
      setHealth(result);
      setServerUnavailable(!result.ok);
      setIsCheckingHealth(false);
      return result;
    },
    []
  );

  const syncRemoteConfig = useCallback(async (): Promise<RemoteSyncResult> => {
    setIsSyncingRemote(true);
    const syncRes = await fetchRemoteApiConfig();
    setRemoteSyncResult(syncRes);
    if (syncRes.operationalConfig) {
      setRemoteOperationalConfig(syncRes.operationalConfig);
    }

    if (syncRes.ok && syncRes.url) {
      activeUrlRef.current = syncRes.url;
      setActiveApiUrl(syncRes.url);
      setSource('remote');
      console.log('[API Config] الرابط النشط الحالي:', syncRes.url, '(المصدر: village-api.json)');
      setIsSyncingRemote(false);
      await runHealthCheck(syncRes.url);
      return syncRes;
    }

    const fallback = getStoredApiConfig();
    activeUrlRef.current = fallback.url;
    setActiveApiUrl(fallback.url);
    setSource(fallback.source);
    setIsSyncingRemote(false);
    await runHealthCheck(fallback.url);
    return syncRes;
  }, [runHealthCheck]);

  // Check active server health on startup (local SQLite backend by default)
  useEffect(() => {
    if (!hasCheckedInitialHealthRef.current) {
      hasCheckedInitialHealthRef.current = true;
      void runHealthCheck(activeUrlRef.current);
    }
  }, [runHealthCheck]);

  const saveCustomUrl = useCallback(
    async (rawUrl: string): Promise<{ ok: boolean; message: string }> => {
      if (!isValidHttpUrl(rawUrl)) {
        return {
          ok: false,
          message: 'يرجى إدخال رابط صحيح يبدأ بـ http:// أو https://',
        };
      }
      const normalized = saveCustomApiUrl(rawUrl);
      activeUrlRef.current = normalized;
      setActiveApiUrl(normalized);
      setSource('manual');
      const result = await runHealthCheck(normalized);
      return {
        ok: true,
        message: result.ok
          ? 'تم حفظ الرابط في localStorage والاتصال بالسيرفر بنجاح.'
          : 'تم حفظ الرابط في localStorage، السيرفر لا يستجيب حالياً وسيعمل التطبيق بوضع المحاكاة.',
      };
    },
    [runHealthCheck]
  );

  const updateConfigJsonUrl = useCallback(
    async (rawUrl: string): Promise<RemoteSyncResult> => {
      saveRemoteConfigJsonUrl(rawUrl);
      setConfigJsonUrl(getActiveRemoteConfigJsonUrl());
      return syncRemoteConfig();
    },
    [syncRemoteConfig]
  );

  const resetToGitHubUrl = useCallback(async () => {
    clearCustomApiUrl();
    const localUrl = getLocalOriginApiUrl();
    activeUrlRef.current = localUrl;
    setActiveApiUrl(localUrl);
    setSource(localUrl ? 'local_sqlite' : 'none');
    await runHealthCheck(localUrl);
  }, [runHealthCheck]);

  const safeBackendFetch = useCallback(
    async (path: string, init?: RequestInit): Promise<Response | null> => {
      const response = await requestBackendWithFallback(activeUrlRef.current, path, init);
      if (!response) {
        setServerUnavailable(true);
        return null;
      }
      setServerUnavailable(false);
      return response;
    },
    []
  );

  const dismissServerUnavailable = useCallback(() => {
    setServerUnavailable(false);
  }, []);

  return (
    <ApiConfigContext.Provider
      value={{
        activeApiUrl,
        configJsonUrl,
        source,
        health,
        isCheckingHealth,
        isSyncingRemote,
        remoteSyncResult,
        remoteOperationalConfig,
        serverUnavailable,
        dismissServerUnavailable,
        syncRemoteConfig,
        saveCustomUrl,
        updateConfigJsonUrl,
        resetToGitHubUrl,
        runHealthCheck,
        safeBackendFetch,
      }}
    >
      {children}
    </ApiConfigContext.Provider>
  );
};

export function useApiConfig(): ApiConfigContextValue {
  const ctx = useContext(ApiConfigContext);
  if (!ctx) {
    throw new Error('useApiConfig must be used inside ApiConfigProvider');
  }
  return ctx;
}
