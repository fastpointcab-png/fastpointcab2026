import { PUBLISHED_SEO_PAGES, SeoPageCandidate } from './seoPageCandidates';

export interface SeoRelatedLink {
  path: string;
  label: string;
}

const categoryHub: Partial<Record<SeoPageCandidate['category'], SeoRelatedLink>> = {
  'coimbatore-service': { path: '/taxi-service-in-coimbatore', label: 'Taxi service in Coimbatore' },
  area: { path: '/local-taxi-coimbatore', label: 'Local taxi in Coimbatore' },
  'airport-route': { path: '/airport-taxi-coimbatore', label: 'Airport taxi in Coimbatore' },
  'outstation-route': { path: '/outstation-taxi-coimbatore', label: 'Outstation taxi from Coimbatore' },
  'vehicle-rental': { path: '/fleet', label: 'Explore the FastPointCab fleet' },
};

const contextualLinks: Record<string, SeoRelatedLink[]> = {
  '/cab-booking-coimbatore': [{ path: '/local-taxi-coimbatore', label: 'Local taxi in Coimbatore' }, { path: '/airport-taxi-coimbatore', label: 'Coimbatore airport taxi' }],
  '/local-taxi-coimbatore': [{ path: '/gandhipuram-taxi-service', label: 'Taxi pickup in Gandhipuram' }, { path: '/rs-puram-taxi-service', label: 'Taxi pickup in RS Puram' }],
  '/call-taxi-coimbatore': [{ path: '/cab-booking-coimbatore', label: 'Book a cab online in Coimbatore' }, { path: '/taxi-near-me-coimbatore', label: 'Find a taxi near your pickup' }],
  '/taxi-near-me-coimbatore': [{ path: '/local-taxi-coimbatore', label: 'Local taxi in Coimbatore' }, { path: '/cab-booking-coimbatore', label: 'Book a Coimbatore cab online' }],
  '/airport-taxi-coimbatore': [{ path: '/coimbatore-airport-to-ooty-taxi', label: 'Airport to Ooty taxi' }, { path: '/coimbatore-airport-to-palakkad-taxi', label: 'Airport to Palakkad taxi' }],
  '/outstation-taxi-coimbatore': [{ path: '/coimbatore-to-ooty-taxi', label: 'Coimbatore to Ooty taxi' }, { path: '/coimbatore-to-munnar-taxi', label: 'Coimbatore to Munnar taxi' }],
  '/coimbatore-to-ooty-taxi': [{ path: '/outstation-taxi-coimbatore', label: 'Explore outstation taxi trips' }],
  '/coimbatore-to-munnar-taxi': [{ path: '/outstation-taxi-coimbatore', label: 'Explore outstation taxi trips' }],
  '/tempo-traveller-rental-coimbatore': [{ path: '/outstation-taxi-coimbatore', label: 'Plan an outstation group trip' }, { path: '/fleet', label: 'Compare vehicle options' }],
};

export const getSeoRelatedLinks = (
  page: SeoPageCandidate,
  pages: SeoPageCandidate[] = PUBLISHED_SEO_PAGES,
): SeoRelatedLink[] => {
  const links: SeoRelatedLink[] = [
    { path: '/', label: 'Start a booking' },
    ...(categoryHub[page.category] ? [categoryHub[page.category] as SeoRelatedLink] : []),
  ];
  if (contextualLinks[page.path]) {
    links.push(...contextualLinks[page.path].filter((link) => pages.some((candidate) => candidate.path === link.path) || link.path === '/fleet'));
    return links.filter((link, index, all) => link.path !== page.path && all.findIndex((item) => item.path === link.path) === index).slice(0, 4);
  }
  const sameCategory = pages.filter((candidate) => candidate.category === page.category && candidate.path !== page.path);
  const currentIndex = pages.filter((candidate) => candidate.category === page.category).findIndex((candidate) => candidate.path === page.path);

  if (sameCategory.length > 0) {
    const previous = sameCategory[(currentIndex - 1 + sameCategory.length) % sameCategory.length];
    const next = sameCategory[currentIndex % sameCategory.length];
    links.push({ path: previous.path, label: previous.heading });
    if (next.path !== previous.path) links.push({ path: next.path, label: next.heading });
  }

  return links.filter((link, index, all) => link.path !== page.path && all.findIndex((item) => item.path === link.path) === index).slice(0, 4);
};
