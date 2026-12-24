import { useState, type SyntheticEvent } from 'react';

import type { VerifiedFeed } from '../../../src/kit/feed.ts';
import type { CareDesk, PublisherRef } from './care-desk.ts';
import type { CareRecord, Receipt } from './care-store.ts';
import { StepFields, type StepValues } from './step-fields.tsx';
import type { Run } from './use-run.ts';

export function AddOwn({
  desk,
  record,
  busy,
  run,
}: {
  desk: CareDesk;
  record: CareRecord;
  busy: boolean;
  run: Run;
}) {
  const publishers = desk.publishers();
  const [selected, setSelected] = useState(publishers[0]?.key ?? '');
  const [listing, setListing] = useState<{ publisher: PublisherRef; feed: VerifiedFeed } | null>(null);
  const [planning, setPlanning] = useState<Receipt | null>(null);
  const [address, setAddress] = useState('');

  const read = (key: string) =>
    void run(async () => {
      const result = await desk.readNotices(key);
      if (result.success) setListing(result.data);
      return result;
    });

  const follow = (event: SyntheticEvent) => {
    event.preventDefault();
    void run(
      async () => {
        const result = await desk.followSite(address);
        if (result.success) {
          setSelected(result.data.key);
          setListing(null);
          setAddress('');
        }
        return result;
      },
      (publisher) => `Now following ${publisher.name}.`,
    );
  };

  const plan = (noticeId: string) =>
    void run(async () => {
      const result = await desk.saveNotice(listing?.publisher.key ?? '', noticeId);
      if (result.success) setPlanning(result.data);
      return result;
    });

  const add = (values: StepValues) => {
    if (!planning) return;
    void run(
      () => desk.addStep({ ...values, publisherKey: planning.publisherKey, noticeId: planning.noticeId }),
      () => 'Added to your plan.',
    ).then((done) => done && setPlanning(null));
  };

  return (
    <section className="card" aria-labelledby="own-title">
      <h2 id="own-title">Add your own</h2>
      <div className="row">
        <label>
          Organisation
          <select
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setListing(null);
              setPlanning(null);
            }}
          >
            {publishers.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="button" disabled={busy} onClick={() => read(selected)}>
          Read its notices
        </button>
      </div>
      {listing?.feed.stale && (
        <p className="banner warn">
          These notices were not refreshed in the time promised. Confirm with the organisation directly.
        </p>
      )}
      {listing && !planning && (
        <ul className="stack">
          {listing.feed.notices.map((n) => (
            <li key={n.noticeId} className="notice-row">
              <span>
                <strong>{n.title}.</strong> {n.retracted ? 'Withdrawn.' : n.statement}
              </span>
              {!n.retracted && (
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  aria-label={`Plan around: ${n.title}`}
                  onClick={() => plan(n.noticeId)}
                >
                  Plan around this
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {planning && (
        <>
          <p>
            Saved: <strong>{planning.statement}</strong>
          </p>
          <StepFields
            key={planning.id}
            notice={planning}
            initial={{ title: '', actOn: '', eventOn: '', have: [] }}
            askTitle
            today={desk.calendarFor(planning.publisherKey).today}
            submitLabel="Add to my plan"
            busy={busy}
            onSubmit={add}
          >
            <button type="button" className="button" onClick={() => setPlanning(null)}>
              Done
            </button>
          </StepFields>
        </>
      )}
      <form className="row" onSubmit={follow}>
        <label>
          Follow another site that publishes errata.json
          <input
            type="url"
            required
            placeholder="https://example.org/"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <button type="submit" className="button" disabled={busy}>
          Follow
        </button>
      </form>
      {record.followed.length > 0 && (
        <ul className="stack" aria-label="Sites you follow">
          {record.followed.map((f) => (
            <li key={f.key} className="notice-row">
              <span className="muted">Following {f.name}</span>
              <button
                type="button"
                className="button quiet"
                disabled={busy}
                aria-label={`Stop following ${f.name}`}
                onClick={() => {
                  desk.unfollow(f.key);
                  setSelected(publishers[0]?.key ?? '');
                  setListing(null);
                  setPlanning(null);
                }}
              >
                Stop following
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
