/** How the desk answers the runtime's two questions: may this run, and may we contact them. */
import type { ConsentGate } from '../../../src/shared/consent.ts';
import { findPrivateContent } from '../../../src/shared/egress-guard.ts';
import type { ConsentInfo, ReviewItem } from '../../../src/shared/runtime-types.ts';
import type { SiteConfig } from '../../../src/shared/site-config.ts';
import { describeWrite, type Review } from './actions.ts';
import type { CareDesk } from './care-desk.ts';

/** The runtime's consent card shows this much of a request and no more. */
export const REVIEWABLE_CHARACTERS = 140;

export interface HookDeps {
  desk: CareDesk;
  consent: ConsentGate;
  config: SiteConfig;
  ownOrigin: string;
  /** Show the desk's confirmation dialog and report whether the visitor confirmed. */
  confirm: (review: Review) => Promise<boolean>;
  /** Tell the visitor something in the chat. */
  notify: (message: string) => void;
  runtimeReview: (items: ReviewItem[]) => Promise<boolean>;
  runtimeConsent: (info: ConsentInfo) => Promise<string>;
}

export function makeHooks(deps: HookDeps) {
  const { desk, consent, config, ownOrigin } = deps;
  // A partner's own agents may name further sites. The desk goes one hop and no further.
  const named = new Set(
    [...config.publishers.map((p) => p.base), ...config.partners.map((p) => p.url)].map(
      (url) => new URL(url).host,
    ),
  );
  const isOwnWrite = (item: ReviewItem) => item.origin === ownOrigin && describeWrite(item, desk) !== null;

  return {
    review: async (items: ReviewItem[]): Promise<boolean> => {
      // One dialog shows one change, so a bundle of our writes is refused outright.
      if (items.length > 1 && items.some(isOwnWrite)) {
        throw new Error(
          'Nothing ran. Each change to the record needs its own confirmation, so do them one at a time.',
        );
      }
      const [item] = items;
      const review =
        items.length === 1 && item && item.origin === ownOrigin ? describeWrite(item, desk) : null;
      if (!review) return deps.runtimeReview(items);
      const confirmed = await deps.confirm(review);
      // The dialog named the site it will contact, so that contact needs no second question.
      if (confirmed && review.contacts) consent.grantOnce(review.contacts);
      return confirmed;
    },

    /**
     * Whether a request may leave at all. It runs before every contact, also for sites the
     * visitor chose to always allow, when no question is asked.
     */
    screen: (info: ConsentInfo): boolean => {
      if (!named.has(info.peerOrigin)) {
        deps.notify(`Nothing was sent to ${info.peerLabel}: the desk contacts only the sites it names.`);
        return false;
      }
      const text = info.requestText ?? '';
      // Nothing may leave that the visitor could not read on the card.
      if (text.length > REVIEWABLE_CHARACTERS) {
        deps.notify(
          `Nothing was sent to ${info.peerLabel}: the request was longer than the ${REVIEWABLE_CHARACTERS} characters you can review.`,
        );
        return false;
      }
      // Nor anything that takes no space on screen: it can spell out a name unseen.
      if (/\p{Default_Ignorable_Code_Point}/u.test(text)) {
        deps.notify(
          `Nothing was sent to ${info.peerLabel}: the request held characters that could not be seen.`,
        );
        return false;
      }
      const found = findPrivateContent(text, desk.privateTerms());
      if (found.length === 0) return true;
      deps.notify(`Nothing was sent to ${info.peerLabel}: the request contained ${found.join(' and ')}.`);
      return false;
    },

    contact: async (info: ConsentInfo): Promise<string> => {
      const decision = await deps.runtimeConsent(info);
      if (decision === 'always') {
        const publisher = config.publishers.find((p) => new URL(p.base).host === info.peerOrigin);
        if (publisher) consent.grantSession(new URL(publisher.base).origin);
      }
      return decision;
    },
  };
}
