// The global guard of DESIGN.md 10.2: any console.error or console.warn, uncaught page error, failed
// request, HTTP error, request to another origin, or broken image fails the test.
import { test as base, expect } from '@playwright/test';
import { App } from './helpers/app';

interface Guard {
  problems: string[];
}

export const test = base.extend<{ guard: Guard; app: App }>({
  guard: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      const origin = new URL(baseURL ?? 'http://127.0.0.1:4173').origin;
      page.on('console', (msg) => {
        if (msg.type() === 'error' || msg.type() === 'warning') problems.push(`console.${msg.type()}: ${msg.text()}`);
      });
      page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
      page.on('requestfailed', (req) => {
        const why = req.failure()?.errorText ?? '';
        // navigations aborted by a reload are not failures of the app
        if (/aborted|cancelled|NS_BINDING_ABORTED|Load request cancelled/i.test(why)) return;
        problems.push(`requestfailed: ${req.url()} ${why}`);
      });
      page.on('response', (res) => {
        if (res.status() >= 400) problems.push(`http ${res.status()}: ${res.url()}`);
      });
      page.on('request', (req) => {
        const u = req.url();
        if (u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) return;
        if (!u.startsWith(origin)) problems.push(`other-origin request: ${u}`);
      });
      await use({ problems });
      // broken images: every <img> that should have loaded did
      if (!page.isClosed()) {
        const broken = await page
          .evaluate(() =>
            [...document.images]
              .filter((img) => img.getAttribute('src') && img.complete && img.naturalWidth === 0 && !img.dataset.optional)
              .map((img) => img.getAttribute('src') ?? ''),
          )
          .catch(() => [] as string[]);
        for (const b of broken) problems.push(`broken image: ${b.slice(0, 120)}`);
      }
      expect(problems, problems.join('\n')).toEqual([]);
    },
    { auto: true },
  ],
  app: async ({ page }, use, info) => {
    await use(new App(page, info));
  },
});

export { expect };
