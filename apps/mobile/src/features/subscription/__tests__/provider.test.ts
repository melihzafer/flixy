import { unavailableSubscriptionProvider } from '../provider';

describe('unavailableSubscriptionProvider', () => {
  it('rejects purchases so no entitlement is ever granted client-side', async () => {
    await expect(unavailableSubscriptionProvider.purchase('plus' as never)).rejects.toThrow(
      'Purchases are not configured yet.',
    );
  });

  it('rejects restore', async () => {
    await expect(unavailableSubscriptionProvider.restore()).rejects.toThrow(
      'Purchases are not configured yet.',
    );
  });
});
