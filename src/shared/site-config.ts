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

/** Another team's agent network that the desk may ask, after the visitor agrees. */
export interface PartnerSite {
  name: string;
  /** The network's address: the site's folder, then the network name. */
  url: string;
}

export interface SiteConfig {
  deskUrl: string;
  repositoryUrl: string;
  /** "Today" for the fictional demo organisations. See demo-calendar.ts. */
  demoDate: string;
  publishers: PublisherSite[];
  partners: PartnerSite[];
}
