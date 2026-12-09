export const env = {
  appEnv: import.meta.env.VITE_APP_ENV ?? 'development',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  socketUrl: import.meta.env.VITE_SOCKET_URL ?? '',
  /** Gurusish Music Platform — voice assessments are sung there and the score comes back here. */
  musicPlatformUrl: (import.meta.env.VITE_MUSIC_PLATFORM_URL ?? 'https://gurusish-music-platform.vercel.app').replace(/\/$/, ''),
  idleTimeoutMinutes: Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES ?? 30),
}
