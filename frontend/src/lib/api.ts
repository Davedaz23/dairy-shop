export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  }).catch(() => {
    throw new ApiError(0, "No connection. Please try again.");
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new ApiError(res.status, json?.error?.message ?? "The shop is waking up. Please try again in a minute.");
  }
  return json.data as T;
}

export async function apiUpload<T>(path: string, blob: Blob, token: string): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: {
      "content-type": blob.type || "image/jpeg",
      authorization: `Bearer ${token}`,
    },
    body: blob,
  }).catch(() => {
    throw new ApiError(0, "No connection. Please try again.");
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new ApiError(res.status, json?.error?.message ?? "Upload failed.");
  }
  return json.data as T;
}
