import { Text } from './Text';

/**
 * Calm sentence-case section label used above grouped lists and filter sections.
 */
export function SectionLabel({ children }: { children: string }) {
  return (
    <Text variant="overline" tone="muted">
      {children}
    </Text>
  );
}
