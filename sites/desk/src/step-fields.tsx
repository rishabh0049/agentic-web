/** The inputs a plan needs, which depend on the kind of notice it rests on. */
import { useState, type ReactNode, type SyntheticEvent } from 'react';

import type { Receipt } from './care-store.ts';

export interface StepValues {
  title: string;
  actOn: string;
  eventOn: string;
  have: string[];
}

interface Props {
  notice: Receipt;
  initial: StepValues;
  askTitle: boolean;
  /** The earliest date that can be planned. */
  today: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: StepValues) => void;
  children?: ReactNode;
}

export function StepFields({
  notice,
  initial,
  askTitle,
  today,
  submitLabel,
  busy,
  onSubmit,
  children,
}: Props) {
  const [values, setValues] = useState(initial);
  const set = (change: Partial<StepValues>) => setValues((v) => ({ ...v, ...change }));
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onSubmit(values);
  };
  const date = (label: string, key: 'actOn' | 'eventOn') => (
    <label>
      {label}
      <input
        type="date"
        required
        min={today}
        value={values[key]}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );

  return (
    <form className="step-form" onSubmit={submit}>
      {askTitle && (
        <label>
          What will you do?
          <input
            required
            maxLength={120}
            value={values.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
      )}
      {notice.kind === 'deadline' && date('Date you will act', 'actOn')}
      {notice.kind === 'lead-time' && (
        <>
          {date('Date you will book', 'actOn')}
          {date('Date you need it', 'eventOn')}
        </>
      )}
      {notice.kind === 'required-items' && (
        <fieldset>
          <legend>What you have ready</legend>
          {notice.value.items.map((item) => (
            <label key={item} className="check">
              <input
                type="checkbox"
                checked={values.have.includes(item)}
                onChange={(e) =>
                  set({
                    have: e.target.checked ? [...values.have, item] : values.have.filter((x) => x !== item),
                  })
                }
              />
              {item}
            </label>
          ))}
        </fieldset>
      )}
      <div className="row">
        <button type="submit" className="button primary" disabled={busy}>
          {submitLabel}
        </button>
        {children}
      </div>
    </form>
  );
}
