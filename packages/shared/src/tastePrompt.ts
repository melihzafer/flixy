import type { ProfileEntry, TasteProfile } from './tasteProfile';

/** Headings are passed in so the prompt follows the app language. */
export type PromptStrings = {
  intro: string;
  request: string;
  context: string;
  region: string;
  services: string;
  genres: string;
  loved: string;
  liked: string;
  disliked: string;
  seen: string;
  saved: string;
  movie: string;
  series: string;
  instructions: string;
};

export type PromptOptions = {
  strings: PromptStrings;
  /** What the user wants right now. */
  request: string;
  region?: string | null | undefined;
  services?: readonly string[] | undefined;
  genreName: (id: string) => string;
};

// Strongest signals get the most room; keeps the prompt pasteable.
const LIMITS = { loved: 25, liked: 20, disliked: 15, seen: 30, saved: 20 } as const;

export function buildTastePrompt(profile: TasteProfile, options: PromptOptions): string {
  const { strings, request, region, services, genreName } = options;
  const line = (entry: ProfileEntry) => {
    const meta = [entry.year, entry.kind === 'tv' ? strings.series : strings.movie]
      .filter(Boolean)
      .join(', ');
    const score = entry.rating != null ? ` — ${entry.rating.toFixed(1)}/10` : '';
    return `- ${entry.title} (${meta})${score}`;
  };

  const context = [
    region ? `${strings.region}: ${region}` : null,
    services?.length ? `${strings.services}: ${services.join(', ')}` : null,
    profile.topGenres.length
      ? `${strings.genres}: ${profile.topGenres.map((g) => genreName(g.id)).join(', ')}`
      : null,
  ].filter(Boolean);

  const sections = [
    `# ${strings.intro}`,
    `## ${strings.request}\n${request}`,
    context.length ? `## ${strings.context}\n${context.join('\n')}` : null,
    ...(['loved', 'liked', 'disliked', 'seen', 'saved'] as const).map((key) =>
      profile[key].length
        ? `## ${strings[key]}\n${profile[key].slice(0, LIMITS[key]).map(line).join('\n')}`
        : null,
    ),
    strings.instructions,
  ];
  return sections.filter(Boolean).join('\n\n');
}
