jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Share: { share: jest.fn(), sharedAction: 'sharedAction', dismissedAction: 'dismissedAction' },
}));

import { Share } from 'react-native';

import { buildShareMessage, shareTitleMessage } from '../share';

describe('share helpers', () => {
  it('builds a localized message through the translator', () => {
    const t = (key: string, fallback: string, o?: Record<string, unknown>) =>
      key === 'share.message' ? `Secim: ${o?.title}` : `Fragman|${fallback}`;
    const msg = buildShareMessage(
      'Dune',
      2021,
      { webUrl: 'https://x/title/1', trailerUrl: 'https://yt/1' },
      t,
    );
    expect(msg).toBe('Secim: Dune (2021)\nhttps://x/title/1\nFragman|Watch trailer: https://yt/1');
  });

  it('reports a dismissed native sheet as dismissed', async () => {
    jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.dismissedAction });
    await expect(shareTitleMessage({ title: 't', message: 'm', url: 'u' })).resolves.toBe(
      'dismissed',
    );
  });
});
