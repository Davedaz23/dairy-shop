import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

export default function config(phase) {
  const base = { trailingSlash: true, images: { unoptimized: true } };
  // Production is plain static files. In development, /api is forwarded to the local backend.
  if (phase !== PHASE_DEVELOPMENT_SERVER) return { ...base, output: "export" };
  return {
    ...base,
    skipTrailingSlashRedirect: true,
    rewrites: async () => [{ source: "/api/:path*", destination: "http://localhost:3001/api/:path*" }],
  };
}
