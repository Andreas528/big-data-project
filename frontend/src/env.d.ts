// Tells TypeScript which VITE_* settings exist (see .env.example).
// Vite copies every VITE_* variable into the app when it starts or builds.
interface ImportMetaEnv {
  readonly VITE_API_MODE?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_REFRESH_SECONDS?: string;
  readonly VITE_RETRY_SECONDS?: string;
  readonly VITE_STALE_AFTER_SECONDS?: string;
  readonly VITE_BASEMAP?: string;
  readonly VITE_CARTO_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
