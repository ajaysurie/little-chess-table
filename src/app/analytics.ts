// Page-view counts for the hosted site, through Vercel Web Analytics. Off unless the build sets
// VITE_WEB_ANALYTICS=1, so copies and local builds send nothing.

/** The address without its query or hash: `?name=` can hold a child's name. */
export function plainUrl(url: string): string {
  return url.split(/[?#]/, 1)[0];
}

export function startAnalytics(): void {
  if (import.meta.env.VITE_WEB_ANALYTICS !== '1') return;
  void import('@vercel/analytics')
    .then(({ inject }) => inject({ mode: 'production', beforeSend: (event) => ({ ...event, url: plainUrl(event.url) }) }))
    .catch(() => {
      // the game never depends on this
    });
}
