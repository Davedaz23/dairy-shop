import { api, ApiError, apiUpload } from "./api";

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let telegramInitData: string | null = null;

export type StaffProfile = {
  id: string;
  username: string;
  fullName: string;
  role: string;
  permissions: string[];
};

export function setAdminAccessToken(token: string | null) {
  accessToken = token;
}

export function getAdminAccessToken(): string | null {
  return accessToken;
}

/** Called by the admin page once Telegram's web app script has loaded. */
export function setTelegramInitData(data: string | null) {
  telegramInitData = data;
}

async function loginWithTelegram(): Promise<string | null> {
  if (!telegramInitData) return null;
  try {
    const data = await api<{ accessToken: string }>("/auth/admin/telegram", {
      method: "POST",
      body: { initData: telegramInitData },
    });
    accessToken = data.accessToken;
    return accessToken;
  } catch (e) {
    // Not linked to a staff account (or stale initData): fall back to cookie refresh.
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}

export async function refreshAdminToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const telegramToken = await loginWithTelegram();
      if (telegramToken) return telegramToken;
      const data = await api<{ accessToken: string }>("/auth/admin/refresh", { method: "POST" });
      accessToken = data.accessToken;
      return accessToken;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        accessToken = null;
        return null;
      }
      throw e;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function adminApi<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if (!accessToken) {
    const refreshed = await refreshAdminToken();
    if (!refreshed) throw new ApiError(401, "Please sign in");
  }
  try {
    return await api<T>(path, { ...init, token: accessToken! });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      const refreshed = await refreshAdminToken();
      if (!refreshed) throw e;
      return await api<T>(path, { ...init, token: refreshed });
    }
    throw e;
  }
}

export async function adminUpload<T>(path: string, blob: Blob): Promise<T> {
  if (!accessToken) {
    const refreshed = await refreshAdminToken();
    if (!refreshed) throw new ApiError(401, "Please sign in");
  }
  try {
    return await apiUpload<T>(path, blob, accessToken!);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      const refreshed = await refreshAdminToken();
      if (!refreshed) throw e;
      return await apiUpload<T>(path, blob, refreshed);
    }
    throw e;
  }
}
