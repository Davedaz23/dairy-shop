import { api, ApiError, apiUpload } from "./api";

let accessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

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

export async function refreshAdminToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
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
