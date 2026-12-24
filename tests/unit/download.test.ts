import { afterEach, describe, expect, it, vi } from 'vitest';

import { download, subscribeUrl } from '../../src/shared/download.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('files the page makes', () => {
  it('saves text under a name and releases it', () => {
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link });
    const release = vi.spyOn(URL, 'revokeObjectURL');
    download('a.ics', 'text', 'text/calendar');
    expect(link.download).toBe('a.ics');
    expect(link.click).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledWith(link.href);
  });

  it('turns a calendar address into a subscription', () => {
    expect(subscribeUrl('https://a.example/errata.ics')).toBe('webcal://a.example/errata.ics');
  });
});
