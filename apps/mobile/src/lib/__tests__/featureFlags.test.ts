const isFeatureEnabledMock = jest.fn();

jest.mock('../analytics', () => ({
  posthog: { isFeatureEnabled: (key: string) => isFeatureEnabledMock(key) },
}));

import { featureFlags, isFeatureEnabled } from '../featureFlags';

describe('isFeatureEnabled', () => {
  beforeEach(() => isFeatureEnabledMock.mockReset());

  it('returns sync boolean values as-is', async () => {
    isFeatureEnabledMock.mockReturnValue(true);
    await expect(isFeatureEnabled(featureFlags.newDetailPage)).resolves.toBe(true);
    isFeatureEnabledMock.mockReturnValue(false);
    await expect(isFeatureEnabled(featureFlags.newDetailPage, true)).resolves.toBe(false);
  });

  it('awaits promised values and falls back on undefined', async () => {
    isFeatureEnabledMock.mockResolvedValue(true);
    await expect(isFeatureEnabled(featureFlags.catalogueV2)).resolves.toBe(true);
    isFeatureEnabledMock.mockResolvedValue(undefined);
    await expect(isFeatureEnabled(featureFlags.catalogueV2, true)).resolves.toBe(true);
  });

  it('uses fallback when the client returns nothing', async () => {
    isFeatureEnabledMock.mockReturnValue(undefined);
    await expect(isFeatureEnabled(featureFlags.newProfileIa)).resolves.toBe(false);
    await expect(isFeatureEnabled(featureFlags.newProfileIa, true)).resolves.toBe(true);
  });
});
