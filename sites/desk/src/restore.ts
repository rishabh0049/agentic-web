/**
 * Reading a record saved with "Download my record". The file may have been edited, so only
 * the visitor's own choices are taken from it. Every notice is rebuilt from the feed.
 */
import { replay, type VerifiedFeed } from '../../../src/kit/feed.ts';
import { isSafeText } from '../../../src/kit/text.ts';
import { LIMITS } from '../../../src/kit/validate.ts';
import { parseSiteBase } from '../../../src/shared/safe-fetch.ts';
import { emptyRecord, isCareRecord, type CareRecord, type Receipt, type Step } from './care-store.ts';
import { receiptFor } from './receipt.ts';

const MAX_FILE_CHARACTERS = 1_000_000;

export function parseSavedRecord(text: string): CareRecord | null {
  if (text.length > MAX_FILE_CHARACTERS) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return isCareRecord(parsed) ? { ...emptyRecord(), ...parsed } : null;
  } catch {
    return null;
  }
}

/** The followed sites a file names, rebuilt from their addresses alone. */
export function savedSites(saved: CareRecord, builtInBases: string[], most: number) {
  const bases = saved.followed.flatMap((site) => {
    const parsed = parseSiteBase(site.base);
    return parsed.success && !builtInBases.includes(parsed.data) ? [parsed.data] : [];
  });
  return [...new Set(bases)].slice(0, most).map((base) => ({
    key: `site:${base}`,
    name: new URL(base).host,
    base,
    origin: new URL(base).origin,
    builtIn: false,
  }));
}

/** The notice as the publisher signed it at the saved entry, or null when it never did. */
export function rebuildReceipt(
  saved: Receipt,
  publisher: { key: string; name: string },
  feed: VerifiedFeed,
): Receipt | null {
  const index = feed.entries.findIndex((entry) => entry.hash === saved.entryHash);
  const entry = feed.entries[index];
  if (!entry || entry.type === 'rotate-key' || entry.noticeId !== saved.noticeId) return null;
  const then = replay(feed.entries.slice(0, index + 1));
  const notice = then.success ? then.data.find((n) => n.noticeId === saved.noticeId) : undefined;
  return notice && !notice.retracted
    ? receiptFor(publisher, notice, feed.keyFingerprint, saved.savedAt)
    : null;
}

/** Steps that still rest on a rebuilt receipt, with fresh ids. */
export function rebuildSteps(
  saved: Step[],
  receipts: Map<string, Receipt>,
  newId: () => string,
  most: number,
): Step[] {
  return saved
    .flatMap((step) => {
      const receipt = receipts.get(step.receiptId);
      const fits =
        receipt?.kind === step.check.kind &&
        isSafeText(step.title, LIMITS.title) &&
        (step.check.kind !== 'required-items' ||
          (step.check.have.length <= LIMITS.items &&
            step.check.have.every((item) => isSafeText(item, LIMITS.item))));
      return fits ? [{ ...step, id: newId(), receiptId: receipt.id }] : [];
    })
    .slice(0, most);
}
