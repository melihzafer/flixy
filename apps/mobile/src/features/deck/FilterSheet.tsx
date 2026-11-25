import {
  Brain,
  Check,
  Drama,
  Eye,
  Film,
  Flame,
  Ghost,
  Glasses,
  Heart,
  History,
  Hourglass,
  Laugh,
  Leaf,
  Lock,
  Moon,
  Mountain,
  Orbit,
  Rocket,
  Shuffle,
  Smile,
  Sofa,
  Sparkles,
  Timer,
  Waves,
  X,
} from 'lucide-react-native';
import { type ComponentType, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { genreLabel } from '../catalogue/genreLabels';

import type { MoodPreset } from '@flixy/shared';

import { Text } from '../../components/Text';
import { WebModal } from '../../components/WebModal';
import { useDeckFilters } from '../../features/deck/filterStore';
import { events } from '../../features/telemetry/events';
import { FALLBACK_GENRES_PARSED, FALLBACK_STREAMING_SERVICES } from '../../lib/fallbackCatalogue';
import { LANGUAGE_OPTIONS } from '../../lib/languageOptions';
import { colors, fonts } from '../../theme/tokens';
import { useUserPreferences } from '../onboarding/hooks';
import { useProfile } from '../profile/hooks';

type IconType = ComponentType<{ size?: number; strokeWidth?: number; color?: string }>;

// Mood: hazir "tarif" (tek dokunusla tur + sure + his). Vibe'lardan farkli ikonlar kullanilir.
const MOODS = [
  { id: 'feel_good', label: 'Quick laugh', Icon: Laugh },
  { id: 'edge_of_seat', label: 'Edge of seat', Icon: Eye },
  { id: 'cozy', label: 'Comfort watch', Icon: Sofa },
  { id: 'mind_bender', label: 'Mind bender', Icon: Brain },
  { id: 'short_pick', label: 'Short pick', Icon: Timer },
  { id: 'classic', label: 'Classic', Icon: Film },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'romantic', label: 'Romantic', Icon: Heart },
  { id: 'epic', label: 'Epic', Icon: Rocket },
  { id: 'chill', label: 'Chill', Icon: Waves },
] as const;

// Vibe: ince ayar (birden fazla secilebilir). Her birinin kendine ozgu ikonu var.
const VIBES = [
  { id: 'feel_good', label: 'Feel good', Icon: Smile },
  { id: 'dark', label: 'Dark', Icon: Ghost },
  { id: 'wholesome', label: 'Wholesome', Icon: Leaf },
  { id: 'intense', label: 'Intense', Icon: Flame },
  { id: 'slow_burn', label: 'Slow burn', Icon: Hourglass },
  { id: 'mind_bending', label: 'Mind bending', Icon: Orbit },
  { id: 'nostalgic', label: 'Nostalgic', Icon: History },
  { id: 'epic', label: 'Epic', Icon: Mountain },
  { id: 'offbeat', label: 'Offbeat', Icon: Shuffle },
  { id: 'emotional', label: 'Emotional', Icon: Drama },
  { id: 'funny', label: 'Funny', Icon: Sparkles },
  { id: 'surreal', label: 'Surreal', Icon: Glasses },
] as const;

const TYPES = ['Movies', 'Series'] as const;
const TYPE_I18N: Record<(typeof TYPES)[number], string> = {
  Movies: 'filters.kinds.movie',
  Series: 'filters.kinds.tv',
};

const LANGUAGES = LANGUAGE_OPTIONS;

const RUNTIME_RANGES = [
  { key: 'any', label: 'Any length', min: null, max: null },
  { key: 'short', label: 'Under 90 min', min: null, max: 89 },
  { key: 'feature', label: '90–150 min', min: 90, max: 150 },
  { key: 'long', label: 'Over 150 min', min: 151, max: null },
] as const;

// Yil sabitleri modul yuklenirken degil, bilesen icinde hesaplanir (uzun omurlu PWA).
function buildYearRanges(year: number) {
  return [
    { key: 'any', label: 'Any year', min: null, max: null },
    { key: 'thisYear', label: 'This year', min: year, max: null },
    { key: 'last5', label: 'Last 5 years', min: year - 4, max: null },
    { key: 'y2020s', label: '2020s', min: 2020, max: null },
    { key: 'y2010s', label: '2010s', min: 2010, max: 2019 },
    { key: 'y2000s', label: '2000s', min: 2000, max: 2009 },
    { key: 'y1990s', label: '1990s', min: 1990, max: 1999 },
    { key: 'y1980s', label: '1980s', min: 1980, max: 1989 },
    { key: 'classics', label: 'Classics', min: null, max: 1979 },
  ] as const;
}

const COUNTRIES = [
  { id: 'US', label: 'filters.countries.US' },
  { id: 'GB', label: 'filters.countries.GB' },
  { id: 'TR', label: 'filters.countries.TR' },
  { id: 'KR', label: 'filters.countries.KR' },
  { id: 'JP', label: 'filters.countries.JP' },
  { id: 'IN', label: 'filters.countries.IN' },
  { id: 'DE', label: 'filters.countries.DE' },
  { id: 'ES', label: 'filters.countries.ES' },
  { id: 'FR', label: 'filters.countries.FR' },
  { id: 'IT', label: 'filters.countries.IT' },
  { id: 'BR', label: 'filters.countries.BR' },
  { id: 'MX', label: 'filters.countries.MX' },
] as const;

const SHEET_MAX_WIDTH = 720;
const LABEL_COLOR = 'rgba(245,245,240,0.6)';

function toggleInSet(current: Set<string>, id: string): Set<string> {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function withoutId(current: Set<string>, id: string): Set<string> {
  if (!current.has(id)) return current;
  const next = new Set(current);
  next.delete(id);
  return next;
}

/** Secili kume taban (profil tercihleri) ile ayniysa null; degilse dizi. */
function diffList(selected: Set<string>, base: readonly string[] | null | undefined) {
  const baseSet = new Set(base ?? []);
  if (selected.size === baseSet.size && Array.from(selected).every((id) => baseSet.has(id))) {
    return null;
  }
  return Array.from(selected);
}

// "See Premium" kapatir; taslak kaybolmasin diye modul seviyesinde kisa sure saklanir (DECK-08).
type SheetDraft = {
  at: number;
  forYou: boolean;
  types: Set<string>;
  services: Set<string>;
  genres: Set<string>;
  excludedGenres: Set<string>;
  languages: Set<string>;
  excludedLanguages: Set<string>;
  runtimeRange: string;
};
const DRAFT_TTL_MS = 10 * 60 * 1000;
let pendingDraft: SheetDraft | null = null;

export function FilterSheet({
  visible,
  onClose,
  advancedAllowed = true,
  onAdvancedBlocked,
}: {
  visible: boolean;
  onClose: () => void;
  advancedAllowed?: boolean;
  onAdvancedBlocked?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const {
    forYou,
    mood,
    vibes,
    country,
    kinds,
    minYear,
    maxYear,
    serviceIds,
    genres,
    excludedGenres,
    languages,
    excludedLanguages,
    minRuntime,
    maxRuntime,
    blindDate,
    apply: applyFilters,
  } = useDeckFilters();

  const { data: prefs } = useUserPreferences();
  const { data: profile } = useProfile();
  const region = profile?.region ?? 'US';

  const [selMood, setSelMood] = useState<string | null>(mood);
  const [selVibes, setSelVibes] = useState<Set<string>>(new Set(vibes ?? []));
  const [selCountry, setSelCountry] = useState<string | null>(country);
  const [selForYou, setSelForYou] = useState<boolean>(forYou);
  const [types, setTypes] = useState<Set<string>>(
    new Set(
      TYPES.filter((t) => {
        if (t === 'Movies') return kinds.includes('movie');
        if (t === 'Series') return kinds.includes('tv');
        return false;
      }),
    ),
  );
  const [yearRange, setYearRange] = useState<string>(() => `${minYear ?? ''}:${maxYear ?? ''}`);
  const [selServices, setSelServices] = useState<Set<string>>(new Set());
  const [selGenres, setSelGenres] = useState<Set<string>>(new Set());
  const [selExcludedGenres, setSelExcludedGenres] = useState<Set<string>>(new Set());
  const [selLanguages, setSelLanguages] = useState<Set<string>>(new Set());
  const [selExcludedLanguages, setSelExcludedLanguages] = useState<Set<string>>(new Set());
  const [runtimeRange, setRuntimeRange] = useState<string>(
    () => `${minRuntime ?? ''}:${maxRuntime ?? ''}`,
  );
  const [premiumNote, setPremiumNote] = useState(false);
  // Sheet ilk acilisa kadar agac olusturulmaz (60+ chip); sonra kapaninca da kalir.
  const [everOpened, setEverOpened] = useState(visible);
  const openHydratedRef = useRef(false);

  useEffect(() => {
    if (visible) setEverOpened(true);
  }, [visible]);

  useEffect(() => {
    if (!visible) {
      openHydratedRef.current = false;
      setPremiumNote(false);
      return;
    }
    if (openHydratedRef.current) return;
    if (!prefs && serviceIds == null && genres == null) return;

    const draft = pendingDraft && Date.now() - pendingDraft.at < DRAFT_TTL_MS ? pendingDraft : null;
    pendingDraft = null;

    setSelMood(mood);
    setSelVibes(new Set(vibes ?? []));
    setSelCountry(country);
    setSelForYou(forYou);
    setTypes(
      new Set(
        TYPES.filter((t) => {
          if (t === 'Movies') return kinds.includes('movie');
          if (t === 'Series') return kinds.includes('tv');
          return false;
        }),
      ),
    );
    setYearRange(`${minYear ?? ''}:${maxYear ?? ''}`);
    setSelServices(new Set(serviceIds ?? prefs?.selected_services ?? []));
    setSelGenres(new Set(genres ?? prefs?.selected_genres ?? []));
    setSelExcludedGenres(new Set(excludedGenres ?? prefs?.excluded_genres ?? []));
    setSelLanguages(new Set(languages ?? prefs?.preferred_languages ?? []));
    setSelExcludedLanguages(new Set(excludedLanguages ?? prefs?.excluded_languages ?? []));
    setRuntimeRange(`${minRuntime ?? ''}:${maxRuntime ?? ''}`);
    if (draft) {
      // Premium ekranindan donuldu: kaydedilmemis secimler geri gelir.
      setSelForYou(draft.forYou);
      setTypes(new Set(draft.types));
      setSelServices(new Set(draft.services));
      setSelGenres(new Set(draft.genres));
      setSelExcludedGenres(new Set(draft.excludedGenres));
      setSelLanguages(new Set(draft.languages));
      setSelExcludedLanguages(new Set(draft.excludedLanguages));
      setRuntimeRange(draft.runtimeRange);
    }
    openHydratedRef.current = true;
  }, [
    kinds,
    maxYear,
    minYear,
    mood,
    vibes,
    country,
    forYou,
    serviceIds,
    genres,
    excludedGenres,
    languages,
    excludedLanguages,
    minRuntime,
    maxRuntime,
    prefs,
    visible,
  ]);

  // Yil her acilista tazelenir (uzun omurlu PWA).
  const [currentYear, setCurrentYear] = useState(() => new Date().getFullYear());
  useEffect(() => {
    if (visible) setCurrentYear(new Date().getFullYear());
  }, [visible]);
  const yearRanges = useMemo(() => buildYearRanges(currentYear), [currentYear]);

  const visibleServices = useMemo(
    () => FALLBACK_STREAMING_SERVICES.filter((s) => s.regions.includes(region)),
    [region],
  );

  // Dil adlari cihaz/uygulama diline gore cevrilir; Intl yoksa Ingilizce etikete dus.
  const languageNames = useMemo(() => {
    let display: Intl.DisplayNames | null = null;
    try {
      display = new Intl.DisplayNames([i18n.language || 'en'], { type: 'language' });
    } catch {
      display = null;
    }
    const out: Record<string, string> = {};
    for (const language of LANGUAGES) {
      let name: string | undefined;
      try {
        name = display?.of(language.id) ?? undefined;
      } catch {
        name = undefined;
      }
      out[language.id] = name && name !== language.id ? name : language.label;
    }
    return out;
  }, [i18n.language]);

  const blockAdvanced = useCallback(() => setPremiumNote(true), []);

  // "See Premium": taslagi sakla, sonra paywall'a git (sheet kapanir).
  const openPremium = () => {
    pendingDraft = {
      at: Date.now(),
      forYou: selForYou,
      types: new Set(types),
      services: new Set(selServices),
      genres: new Set(selGenres),
      excludedGenres: new Set(selExcludedGenres),
      languages: new Set(selLanguages),
      excludedLanguages: new Set(selExcludedLanguages),
      runtimeRange,
    };
    onAdvancedBlocked?.();
  };

  const toggleType = useCallback((id: string) => {
    setTypes((cur) => toggleInSet(cur, id));
    setSelForYou(false);
  }, []);

  const toggleService = useCallback((id: string) => {
    setSelServices((cur) => toggleInSet(cur, id));
    setSelForYou(false);
  }, []);

  const toggleGenre = useCallback((id: string) => {
    setSelGenres((cur) => toggleInSet(cur, id));
    setSelExcludedGenres((cur) => withoutId(cur, id));
    setSelForYou(false);
  }, []);

  const toggleExcludedGenre = useCallback((id: string) => {
    setSelExcludedGenres((cur) => toggleInSet(cur, id));
    setSelGenres((cur) => withoutId(cur, id));
  }, []);

  const toggleLanguage = useCallback((id: string) => {
    setSelLanguages((cur) => toggleInSet(cur, id));
    setSelExcludedLanguages((cur) => withoutId(cur, id));
  }, []);

  const toggleExcludedLanguage = useCallback((id: string) => {
    setSelExcludedLanguages((cur) => toggleInSet(cur, id));
    setSelLanguages((cur) => withoutId(cur, id));
  }, []);

  const toggleVibe = useCallback(
    (id: string) => {
      if (!advancedAllowed) {
        blockAdvanced();
        return;
      }
      setSelVibes((cur) => toggleInSet(cur, id));
      setSelForYou(false);
    },
    [advancedAllowed, blockAdvanced],
  );

  const selectMood = useCallback(
    (id: string) => {
      if (!advancedAllowed) {
        blockAdvanced();
        return;
      }
      setSelMood((prev) => (prev === id ? null : id));
      setSelForYou(false);
    },
    [advancedAllowed, blockAdvanced],
  );

  const selectCountry = useCallback(
    (id: string) => {
      if (!advancedAllowed) {
        blockAdvanced();
        return;
      }
      setSelCountry((prev) => (prev === id ? null : id));
      setSelForYou(false);
    },
    [advancedAllowed, blockAdvanced],
  );

  const selectYear = useCallback(
    (id: string) => {
      if (!advancedAllowed) {
        blockAdvanced();
        return;
      }
      setYearRange(id);
      setSelForYou(false);
    },
    [advancedAllowed, blockAdvanced],
  );

  const selectRuntime = useCallback((id: string) => {
    setRuntimeRange(id);
    setSelForYou(false);
  }, []);

  const apply = () => {
    pendingDraft = null;
    const moodMatch = MOODS.find((m) => m.id === selMood);
    const nextMood: MoodPreset | null = moodMatch ? moodMatch.id : null;
    const knownVibes = VIBES.filter((v) => selVibes.has(v.id)).map((v) => v.id);

    const wantsMovies = types.has('Movies');
    const wantsSeries = types.has('Series');

    const selectedYear = yearRanges.find(
      (range) => `${range.min ?? ''}:${range.max ?? ''}` === yearRange,
    );
    const selectedRuntime = RUNTIME_RANGES.find(
      (range) => `${range.min ?? ''}:${range.max ?? ''}` === runtimeRange,
    );
    // Sadece profil tercihlerinden farkli alanlari yaz; esitse null (Ayarlar'daki degisim akmaya devam eder).
    applyFilters({
      forYou: selForYou,
      mood: nextMood,
      vibes: knownVibes.length > 0 ? knownVibes : null,
      country: selCountry,
      kinds: [
        ...(wantsMovies ? (['movie'] as const) : []),
        ...(wantsSeries ? (['tv'] as const) : []),
      ],
      minYear: selectedYear?.min ?? null,
      maxYear: selectedYear?.max ?? null,
      serviceIds: diffList(selServices, prefs?.selected_services),
      genres: diffList(selGenres, prefs?.selected_genres),
      excludedGenres: diffList(selExcludedGenres, prefs?.excluded_genres),
      languages: diffList(selLanguages, prefs?.preferred_languages),
      excludedLanguages: diffList(selExcludedLanguages, prefs?.excluded_languages),
      minRuntime: selectedRuntime?.min ?? null,
      maxRuntime: selectedRuntime?.max ?? null,
      blindDate,
    });

    events.filterApplied({
      forYou: selForYou,
      mood: nextMood,
      vibes: selVibes.size > 0 ? Array.from(selVibes) : null,
      country: selCountry,
      kinds: [...(wantsMovies ? ['movie'] : []), ...(wantsSeries ? ['tv'] : [])],
      minYear: selectedYear?.min ?? null,
      maxYear: selectedYear?.max ?? null,
    });

    onClose();
  };

  // Reset sadece taslagi sifirlar; sheet acik kalir, kaydetmek icin Apply gerekir.
  const resetDraft = () => {
    setSelForYou(true);
    setSelMood(null);
    setSelVibes(new Set());
    setSelCountry(null);
    setTypes(new Set(TYPES));
    setYearRange(':');
    setSelServices(new Set(prefs?.selected_services ?? []));
    setSelGenres(new Set(prefs?.selected_genres ?? []));
    setSelExcludedGenres(new Set(prefs?.excluded_genres ?? []));
    setSelLanguages(new Set(prefs?.preferred_languages ?? []));
    setSelExcludedLanguages(new Set(prefs?.excluded_languages ?? []));
    setRuntimeRange(':');
    setPremiumNote(false);
  };

  const activeCount =
    (selMood ? 1 : 0) +
    selVibes.size +
    (selCountry ? 1 : 0) +
    (yearRange !== ':' ? 1 : 0) +
    (runtimeRange !== ':' ? 1 : 0) +
    // Profil tercihleriyle ayni olan gruplar "filtre" sayilmaz.
    (diffList(selServices, prefs?.selected_services) ? 1 : 0) +
    (diffList(selGenres, prefs?.selected_genres) ? 1 : 0) +
    (diffList(selExcludedGenres, prefs?.excluded_genres) ? 1 : 0) +
    (diffList(selLanguages, prefs?.preferred_languages) ? 1 : 0) +
    (diffList(selExcludedLanguages, prefs?.excluded_languages) ? 1 : 0);

  const noType = types.size === 0;
  const locked = !advancedAllowed;

  if (!everOpened) return null;

  return (
    <WebModal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('filters.close', 'Close filters')}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.7)',
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: SHEET_MAX_WIDTH,
            alignSelf: 'center',
            backgroundColor: '#101010',
            borderWidth: 1,
            borderColor: 'rgba(255,77,28,0.12)',
            borderTopLeftRadius: 22,
            borderTopRightRadius: 22,
            paddingHorizontal: 16,
            maxHeight: '85%',
          }}
        >
          {/* Handle */}
          <View
            style={{
              alignSelf: 'center',
              width: 34,
              height: 4,
              borderRadius: 2,
              backgroundColor: 'rgba(255,255,255,0.18)',
              marginTop: 10,
            }}
          />

          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingTop: 12,
              paddingBottom: 10,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                flex: 1,
                fontFamily: fonts.display,
                fontSize: 21,
                color: colors.text,
              }}
            >
              {t('filters.sheetTitle', 'What are you in the mood for?')}
            </Text>
            <Pressable
              testID="filter-close-button"
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('filters.close', 'Close filters')}
              hitSlop={6}
              style={{
                width: 44,
                height: 44,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 22,
              }}
            >
              <X size={20} strokeWidth={2.2} color={colors.textMuted} />
            </Pressable>
          </View>

          {/* Banner scroll disinda: kullanici nerede olursa olsun gorunur */}
          {locked && premiumNote ? (
            <View
              accessibilityLiveRegion="polite"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.accentBorder,
                backgroundColor: 'rgba(255,77,28,0.10)',
                padding: 12,
                marginBottom: 10,
              }}
            >
              <Lock size={16} strokeWidth={2.2} color={colors.accent} />
              <Text
                style={{
                  flex: 1,
                  fontSize: 12,
                  fontFamily: fonts.body,
                  color: colors.text,
                }}
              >
                {t(
                  'filters.premiumNote',
                  'Mood, vibes, country and release window are Premium filters.',
                )}
              </Text>
              <Pressable
                testID="filter-premium-cta"
                accessibilityRole="button"
                onPress={openPremium}
                hitSlop={6}
                style={{
                  minHeight: 36,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontFamily: fonts.bodySemi, color: colors.onAccent }}>
                  {t('filters.premiumCta', 'See Premium')}
                </Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            style={{ flexShrink: 1 }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 12 }}
          >
            <SectionLabel>{t('filters.sectionForYou', 'For you')}</SectionLabel>
            <Pressable
              testID="filter-for-you"
              accessibilityRole="button"
              accessibilityState={{ selected: selForYou }}
              onPress={() => setSelForYou(!selForYou)}
              style={{
                width: '100%',
                minHeight: 48,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selForYou ? colors.accentBorder : colors.border,
                backgroundColor: selForYou ? 'rgba(255,77,28,0.14)' : 'rgba(245,245,240,0.035)',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 9,
                paddingHorizontal: 12,
                paddingVertical: 10,
                marginBottom: selForYou && (selVibes.size > 0 || selCountry) ? 8 : 18,
              }}
            >
              <Sparkles
                size={18}
                strokeWidth={2.2}
                color={selForYou ? colors.accent : 'rgba(245,245,240,0.55)'}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontFamily: fonts.bodySemi,
                    color: selForYou ? colors.text : colors.textMuted,
                  }}
                >
                  {t('filters.forYouLabel', 'For You')}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    fontFamily: fonts.body,
                    color: colors.textMuted,
                  }}
                >
                  {t('filters.forYouHint', 'Uses your swipes, saves, and taste to pick for you.')}
                </Text>
              </View>
              {selForYou ? <Check size={16} strokeWidth={2.6} color={colors.accent} /> : null}
            </Pressable>
            {selForYou && (selVibes.size > 0 || selCountry) ? (
              <Text
                style={{
                  fontSize: 12,
                  fontFamily: fonts.body,
                  color: colors.textMuted,
                  marginBottom: 18,
                }}
              >
                {t(
                  'filters.forYouIgnores',
                  'For You ignores your vibes and country. Turn it off to use them.',
                )}
              </Text>
            ) : null}

            <SectionLabel
              hint={t(
                'filters.sectionMoodHint',
                'Quick recipes: one tap sets the genre, length and feel.',
              )}
            >
              {t('filters.sectionMood', 'Mood presets')}
            </SectionLabel>
            <View style={chipGroupStyle}>
              {MOODS.map((m) => (
                <Chip
                  key={m.id}
                  id={m.id}
                  testID={`filter-mood-${m.id}`}
                  label={t(`filters.moods.${m.id}`, m.label)}
                  selected={selMood === m.id}
                  onPress={selectMood}
                  Icon={m.Icon}
                  locked={locked}
                  wide
                />
              ))}
            </View>

            <SectionLabel
              hint={t('filters.sectionVibesHint', 'Fine-tune the feel. Pick as many as you like.')}
            >
              {t('filters.sectionVibes', 'Vibes')}
            </SectionLabel>
            <View style={chipGroupStyle}>
              {VIBES.map((v) => (
                <Chip
                  key={v.id}
                  id={v.id}
                  testID={`filter-vibe-${v.id}`}
                  label={t(`filters.vibes.${v.id}`, v.label)}
                  selected={selVibes.has(v.id)}
                  onPress={toggleVibe}
                  Icon={v.Icon}
                  locked={locked}
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionCountry', 'Country')}</SectionLabel>
            <View style={chipGroupStyle}>
              {COUNTRIES.map((c) => (
                <Chip
                  key={c.id}
                  id={c.id}
                  testID={`filter-country-${c.id}`}
                  label={t(c.label, c.id)}
                  selected={selCountry === c.id}
                  onPress={selectCountry}
                  locked={locked}
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionType', 'Content type')}</SectionLabel>
            <View style={chipGroupStyle}>
              {TYPES.map((type) => (
                <Chip
                  key={type}
                  id={type}
                  testID={`filter-type-${type.toLowerCase()}`}
                  label={t(TYPE_I18N[type], type)}
                  selected={types.has(type)}
                  onPress={toggleType}
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionServices', 'Streaming services')}</SectionLabel>
            <View style={chipGroupStyle}>
              {visibleServices.map((s) => (
                <Chip
                  key={s.id}
                  id={s.id}
                  testID={`filter-service-${s.id}`}
                  label={s.name}
                  selected={selServices.has(s.id)}
                  onPress={toggleService}
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionGenres', 'Preferred genres')}</SectionLabel>
            <View style={chipGroupStyle}>
              {FALLBACK_GENRES_PARSED.map((g) => (
                <Chip
                  key={g.id}
                  id={g.id}
                  testID={`filter-genre-${g.id}`}
                  label={genreLabel(t, g.id)}
                  selected={selGenres.has(g.id)}
                  onPress={toggleGenre}
                  capitalize
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionHiddenGenres', 'Never show genres')}</SectionLabel>
            <View style={chipGroupStyle}>
              {FALLBACK_GENRES_PARSED.map((g) => (
                <Chip
                  key={g.id}
                  id={g.id}
                  testID={`filter-excluded-genre-${g.id}`}
                  label={genreLabel(t, g.id)}
                  selected={selExcludedGenres.has(g.id)}
                  onPress={toggleExcludedGenre}
                  danger
                  capitalize
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionLanguages', 'Original language')}</SectionLabel>
            <View style={chipGroupStyle}>
              {LANGUAGES.map((language) => (
                <Chip
                  key={language.id}
                  id={language.id}
                  testID={`filter-language-${language.id}`}
                  label={languageNames[language.id] ?? language.label}
                  selected={selLanguages.has(language.id)}
                  onPress={toggleLanguage}
                />
              ))}
            </View>

            <SectionLabel>
              {t('filters.sectionHiddenLanguages', 'Never show languages')}
            </SectionLabel>
            <View style={chipGroupStyle}>
              {LANGUAGES.map((language) => (
                <Chip
                  key={language.id}
                  id={language.id}
                  testID={`filter-excluded-language-${language.id}`}
                  label={languageNames[language.id] ?? language.label}
                  selected={selExcludedLanguages.has(language.id)}
                  onPress={toggleExcludedLanguage}
                  danger
                />
              ))}
            </View>

            <SectionLabel>{t('filters.sectionYears', 'Release window')}</SectionLabel>
            <View style={chipGroupStyle}>
              {yearRanges.map((range) => {
                const id = `${range.min ?? ''}:${range.max ?? ''}`;
                return (
                  <Chip
                    key={range.key}
                    id={id}
                    testID={`filter-year-${range.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    label={t(`filters.yearRanges.${range.key}`, range.label)}
                    selected={yearRange === id}
                    onPress={selectYear}
                    locked={locked}
                  />
                );
              })}
            </View>

            <SectionLabel>{t('filters.sectionRuntime', 'Runtime')}</SectionLabel>
            <View style={chipGroupStyle}>
              {RUNTIME_RANGES.map((range) => {
                const id = `${range.min ?? ''}:${range.max ?? ''}`;
                return (
                  <Chip
                    key={range.key}
                    id={id}
                    testID={`filter-runtime-${range.key}`}
                    label={t(`filters.runtimeRanges.${range.key}`, range.label)}
                    selected={runtimeRange === id}
                    onPress={selectRuntime}
                  />
                );
              })}
            </View>
          </ScrollView>

          {/* Sticky footer: Apply her zaman gorunur */}
          <View
            style={{
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 16),
              borderTopWidth: 1,
              borderTopColor: 'rgba(245,245,240,0.08)',
              gap: 6,
            }}
          >
            {noType ? (
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  fontSize: 12,
                  fontFamily: fonts.body,
                  color: colors.textMuted,
                  textAlign: 'center',
                }}
              >
                {t('filters.pickOneType', 'Pick at least one content type to continue.')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Pressable
                onPress={resetDraft}
                testID="filter-reset-button"
                accessibilityRole="button"
                accessibilityLabel={t('filters.resetButton', 'Reset filters')}
                style={({ pressed }) => ({
                  height: 50,
                  paddingHorizontal: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 13,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.textMuted }}>
                  {t('filters.resetButton', 'Reset filters')}
                </Text>
              </Pressable>
              <Pressable
                onPress={apply}
                testID="filter-apply-button"
                accessibilityRole="button"
                accessibilityLabel={
                  activeCount > 0
                    ? t('filters.applyWithCount', 'Apply filters ({{count}})', {
                        count: activeCount,
                      })
                    : t('filters.applyButton', 'Apply filters')
                }
                accessibilityState={{ disabled: noType }}
                disabled={noType}
                style={({ pressed }) => ({
                  flex: 1,
                  height: 50,
                  backgroundColor: colors.accent,
                  borderRadius: 13,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: noType ? 0.35 : pressed ? 0.85 : 1,
                })}
              >
                <Text
                  style={{
                    fontFamily: fonts.bodySemi,
                    fontSize: 15,
                    color: colors.onAccent,
                  }}
                >
                  {activeCount > 0
                    ? t('filters.applyWithCount', 'Apply filters ({{count}})', {
                        count: activeCount,
                      })
                    : t('filters.applyButton', 'Apply filters')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </WebModal>
  );
}

const chipGroupStyle = {
  flexDirection: 'row',
  flexWrap: 'wrap',
  gap: 8,
  marginBottom: 18,
} as const;

type ChipProps = {
  id: string;
  testID: string;
  label: string;
  selected: boolean;
  onPress: (id: string) => void;
  Icon?: IconType;
  /** Premium kilidi: kilit ikonu gosterir (secili degilse). */
  locked?: boolean;
  /** Dislama (kirmizi) varyanti. */
  danger?: boolean;
  /** Mood kartlari: iki sutun. */
  wide?: boolean;
  capitalize?: boolean;
};

// memo: bir chip degisince sadece o chip yeniden cizilir (id + paylasilan handler).
const Chip = memo(function Chip({
  id,
  testID,
  label,
  selected,
  onPress,
  Icon,
  locked,
  danger,
  wide,
  capitalize,
}: ChipProps) {
  const accent = danger ? 'rgba(244,91,91,0.65)' : colors.accentBorder;
  const fill = danger ? 'rgba(244,91,91,0.14)' : 'rgba(255,77,28,0.14)';
  const tint = danger ? 'rgb(244,91,91)' : colors.accent;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      // Gorsel yukseklik 36; hitSlop ile dokunma alani 44px.
      hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
      onPress={() => onPress(id)}
      style={{
        width: wide ? '48%' : undefined,
        height: wide ? 44 : 36,
        paddingHorizontal: wide ? 11 : 12,
        borderRadius: wide ? 14 : 11,
        borderWidth: 1,
        borderColor: selected ? accent : colors.border,
        backgroundColor: selected ? fill : 'rgba(245,245,240,0.035)',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: wide ? undefined : 'center',
        gap: 6,
        opacity: locked && !selected ? 0.75 : 1,
      }}
    >
      {Icon ? (
        <Icon
          size={wide ? 16 : 14}
          strokeWidth={2.2}
          color={selected ? tint : 'rgba(245,245,240,0.45)'}
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={{
          flexShrink: 1,
          fontSize: wide ? 13 : 12,
          fontFamily: fonts.bodyMedium,
          color: selected ? colors.text : colors.textMuted,
          textTransform: capitalize ? 'capitalize' : undefined,
        }}
      >
        {label}
      </Text>
      {selected ? <Check size={13} strokeWidth={2.8} color={tint} /> : null}
      {locked && !selected ? (
        <Lock size={11} strokeWidth={2.4} color="rgba(245,245,240,0.5)" />
      ) : null}
    </Pressable>
  );
});

function SectionLabel({ children, hint }: { children: string; hint?: string }) {
  return (
    <View style={{ marginBottom: 10, gap: 3 }}>
      <Text
        accessibilityRole="header"
        style={{
          fontSize: 12,
          fontFamily: fonts.bodySemi,
          letterSpacing: 1.1,
          textTransform: 'uppercase',
          color: LABEL_COLOR,
        }}
      >
        {children}
      </Text>
      {hint ? (
        <Text style={{ fontSize: 12, fontFamily: fonts.body, color: colors.textMuted }}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
