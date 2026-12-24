import { useEffect } from 'react';
import { publicPage } from '@terafolio/shared';

// The installed PWA serves the same offline shell on navigation. Never leave a public
// canonical URL, index directive or schema on an account or workspace screen.
export function usePageMetadata(pathname: string) {
  useEffect(() => {
    let current = true;
    const page = publicPage(pathname);
    const robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) return;
    const clear = () => {
      document.head
        .querySelectorAll(
          'link[rel="canonical"], script[type="application/ld+json"], meta[property^="og:"], meta[name^="twitter:"],meta[name="description"]',
        )
        .forEach((el) => el.remove());
    };
    if (!page) {
      clear();
      document.title = 'Terafolio';
      robots.content = 'noindex,nofollow';
      return;
    }
    void import('./metadata')
      .then(({ metadata }) => {
        if (!current) return;
        const data = metadata(page, location.origin);
        if (
          document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ===
            data.url &&
          document.title === data.title
        )
          return;
        clear();
        document.title = data.title;
        const canonical = document.createElement('link');
        canonical.rel = 'canonical';
        canonical.href = data.url;
        document.head.append(canonical);
        for (const [name, content] of Object.entries(data.meta)) {
          if (name === 'robots') {
            robots.content = content;
            continue;
          }
          const tag = document.createElement('meta');
          tag.setAttribute(name.startsWith('og:') ? 'property' : 'name', name);
          tag.content = content;
          document.head.append(tag);
        }
        const script = document.createElement('script');
        script.type = 'application/ld+json';
        script.textContent = data.json;
        document.head.append(script);
      })
      .catch(() => {
        /* The app remains usable if an offline chunk is unavailable. */
      });
    return () => {
      current = false;
    };
  }, [pathname]);
}
