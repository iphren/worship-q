import { describe, expect, it, vi } from 'vitest';
import { followLinks, type LinkSources } from './links';

const settle = () => new Promise((done) => setTimeout(done, 0));

function harness(
  sources: Partial<LinkSources> = {},
  load: () => Promise<unknown> = async () => {},
) {
  let listener: ((urls: string[]) => void) | null = null;
  const stopped = vi.fn(() => {
    listener = null;
  });
  const seen: (string | null)[] = [];
  const stop = followLinks(
    {
      getCurrent: async () => null,
      launchLink: async () => null,
      onOpenUrl: async (open) => {
        listener = open;
        return stopped;
      },
      ...sources,
    },
    load,
    (link) => seen.push(link),
    (link) => seen.push(link),
  );
  return { seen, stop, stopped, arrive: (link: string) => listener?.([link]) };
}

describe('invitation links (native apps M2.11, M3.7 A)', () => {
  it('opens the link that started the app when the plugin was not given it', async () => {
    const h = harness({ launchLink: async () => 'cold' });
    await settle();
    expect(h.seen).toEqual(['cold']);
  });

  it('keeps a link that arrives while the app is starting, and opens it last', async () => {
    let loaded = () => undefined as void;
    const h = harness({}, () => new Promise<void>((done) => (loaded = done)));
    await settle();
    h.arrive('early');
    loaded();
    await settle();
    expect(h.seen).toEqual([null, 'early']);
  });

  it('uses the plugin’s link, opens later ones, and stops', async () => {
    const h = harness({ getCurrent: async () => ['first'] });
    await settle();
    h.arrive('second');
    expect(h.seen).toEqual(['first', 'second']);
    h.stop();
    expect(h.stopped).toHaveBeenCalledTimes(1);
    h.arrive('third');
    expect(h.seen).toEqual(['first', 'second']);
  });

  it('starts with no link when neither source answers', async () => {
    const fail = async () => Promise.reject(new Error('no'));
    const h = harness({ getCurrent: fail, launchLink: fail });
    await settle();
    expect(h.seen).toEqual([null]);
  });
});
