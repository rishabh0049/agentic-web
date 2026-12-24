/** Public settings written into each site at build time. */
export type PublisherKey = 'benefits' | 'clinic' | 'transit';

export interface PublisherSite {
  key: PublisherKey;
  name: string;
  /** Folder URL of the publisher's site, ending in "/". */
  base: string;
  network: string;
  noticeIds: string[];
}

export interface SiteConfig {
  deskUrl: string;
  repositoryUrl: string;
  /** "Today" for the fictional demo organisations. See demo-calendar.ts. */
  demoDate: string;
  publishers: PublisherSite[];
}
