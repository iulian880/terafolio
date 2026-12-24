import { PUBLIC_PAGES, type PageId } from '@terafolio/shared';
import { guides, questions, resources } from './guides';

const copy = {
  home: {
    title: 'Terafolio – dosare, protocol ACCPI și programări pentru psihoterapeuți',
    description:
      'Aplicație în română pentru psihoterapeuți. Dosare criptate, protocoale ACCPI, programări, plăți și scale clinice pe telefon și calculator. Gratuită în beta.',
  },
  ...guides,
  ...resources,
  terms: {
    title: 'Termeni și condiții',
    description:
      'Condițiile de utilizare a aplicației Terafolio în versiunea beta, responsabilitățile utilizatorilor și opțiunile de export al datelor.',
  },
  privacy: {
    title: 'Politica de confidențialitate',
    description:
      'Află ce date prelucrează Terafolio, ce se criptează pe dispozitiv, cât timp se păstrează datele și cum îți poți exercita drepturile.',
  },
  agreement: {
    title: 'Acord de prelucrare a datelor',
    description:
      'Rolurile și obligațiile cabinetului și ale furnizorului Terafolio, măsurile de protecție a datelor și lista subprocesatorilor.',
  },
};

export function metadata(id: PageId, origin: string) {
  const url = origin + PUBLIC_PAGES[id];
  const home = origin + PUBLIC_PAGES.home;
  const image = origin + '/preview.png';
  const page = copy[id];
  const guide = 'sections' in page;
  const title = page.title + (id === 'home' ? '' : ' | Terafolio');
  const description = page.description;
  const site = origin + '/#site';
  const graph: object[] = [
    { '@type': 'WebSite', '@id': site, name: 'Terafolio', url: origin + '/', inLanguage: 'ro-RO' },
    {
      '@type': guide ? 'Article' : 'WebPage',
      '@id': url + '#page',
      url,
      name: page.title,
      headline: page.title,
      description,
      image,
      inLanguage: 'ro-RO',
      isPartOf: { '@id': site },
      ...(guide
        ? {
            author: { '@type': 'Organization', name: 'Terafolio', url: home },
            articleSection: page.sections.map(([heading]) => heading),
            about: { '@type': 'WebApplication', name: 'Terafolio', url: home },
          }
        : {}),
    },
  ];
  if (id === 'home') {
    graph.push(
      {
        '@type': 'WebApplication',
        '@id': home + '#app',
        url: home,
        name: 'Terafolio',
        description,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'ro-RO',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'RON',
          description: 'Acces gratuit pe durata versiunii beta',
        },
        featureList: [
          'Dosare criptate',
          'Protocol ACCPI',
          'Programări recurente',
          'Plăți',
          'Scale clinice',
          'Supervizare',
        ],
        image,
      },
      {
        '@type': 'FAQPage',
        mainEntity: questions.map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text },
        })),
      },
    );
  }
  if (guide)
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Terafolio', item: home },
        { '@type': 'ListItem', position: 2, name: 'Ajutor', item: origin + PUBLIC_PAGES.help },
        { '@type': 'ListItem', position: 3, name: page.title, item: url },
      ],
    });
  return {
    title,
    url,
    description,
    meta: {
      description,
      robots: 'index,follow,max-image-preview:large',
      'og:type': guide ? 'article' : 'website',
      'og:site_name': 'Terafolio',
      'og:locale': 'ro_RO',
      'og:url': url,
      'og:title': title,
      'og:description': description,
      'og:image': image,
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': 'Terafolio, dosare și programări pentru psihoterapeuți',
      'twitter:card': 'summary_large_image',
      'twitter:title': title,
      'twitter:description': description,
      'twitter:image': image,
    },
    json: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replaceAll(
      '<',
      '\\u003c',
    ),
  };
}
