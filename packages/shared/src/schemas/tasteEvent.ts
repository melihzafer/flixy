import { z } from 'zod';

export const TasteEventTypeSchema = z.enum([
  'open_details',
  'watch_trailer',
  'share_title',
  // How long the card was looked at before the swipe.
  'quick_pass',
  'considered_pass',
  'considered_save',
  // Explicit "never show me this" from the deck or title screen.
  'not_interested',
  // Feed-quality pulse responses (adjust session exploration, no genre weight).
  'feed_pulse_good',
  'feed_pulse_bad',
  'feed_pulse_variety',
]);
export type TasteEventType = z.infer<typeof TasteEventTypeSchema>;

export const TasteEventSchema = z.object({
  eventId: z.string(),
  itemId: z.string(),
  itemType: z.enum(['movie', 'tv']),
  genres: z.array(z.string()),
  occurredAt: z.string(),
  eventType: TasteEventTypeSchema,
});
export type TasteEvent = z.infer<typeof TasteEventSchema>;
