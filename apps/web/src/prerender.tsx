import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { pageIds, PUBLIC_PAGES } from '@dc/shared';
import { GuideScreen } from './features/landing/GuideScreen';
import { LandingScreen } from './features/landing/LandingScreen';
import { LegalScreen } from './features/legal/LegalScreen';
import { guides } from './features/landing/guides';
import { metadata } from './features/landing/metadata';

// Substituted at startup from PUBLIC_ORIGIN, never from a request header.
const base = 'https://terafolio.invalid';
export function prerender() {
  return Object.fromEntries(
    pageIds.map((id) => {
      const { title, url, description, meta, json } = metadata(id, base);
      const head = renderToStaticMarkup(
        <>
          <title>{title}</title>
          <link rel="canonical" href={url} />
          {Object.entries(meta).map(([name, content]) =>
            name.startsWith('og:') ? (
              <meta key={name} property={name} content={content} />
            ) : (
              <meta key={name} name={name} content={content} />
            ),
          )}
          <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
        </>,
      );
      const body = renderToStaticMarkup(
        <StaticRouter location={PUBLIC_PAGES[id]}>
          {id === 'home' ? (
            <LandingScreen />
          ) : id === 'protocol' || id === 'calendar' || id === 'offline' ? (
            <GuideScreen id={id} />
          ) : (
            <LegalScreen />
          )}
        </StaticRouter>,
      );
      return [
        id,
        {
          head,
          body,
          title,
          description,
          css: id === 'home' || id in guides ? 'landing' : 'legal',
        },
      ];
    }),
  );
}
