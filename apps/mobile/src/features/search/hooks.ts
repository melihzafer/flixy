import type { Title } from '@flixy/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';

import { logger } from '../../lib/logger';
import { searchTmdbTitles, useTmdbLanguage } from '../../lib/tmdb';
import type { CatalogueDiagnostics, CatalogueFallbackReason } from '../catalogue/hooks';

export type SearchTitlesResult = {
  titles: Title[];
  diagnostics: CatalogueDiagnostics;
  catalogueV2Enabled: boolean;
};

export type SearchUiState =
  | 'idle'
  | 'searching'
  | 'results'
  | 'empty'
  | 'offline_fallback'
  | 'error';

function makeSearchResult(input: {
  titles: Title[];
  liveCandidateCount: number | null;
  fallbackReason: CatalogueFallbackReason | null;
  isFallback: boolean;
  catalogueV2Enabled: boolean;
}): SearchTitlesResult {
  return {
    titles: input.titles,
    catalogueV2Enabled: input.catalogueV2Enabled,
    diagnostics: {
      liveCandidateCount: input.liveCandidateCount,
      candidateCount: input.titles.length,
      afterServiceFilterCount: null,
      fallbackReason: input.fallbackReason,
      isFallback: input.isFallback,
      isNarrow: input.titles.length < 40,
      emptyReason: input.titles.length === 0 ? (input.fallbackReason ?? 'filtered_empty') : null,
    },
  };
}

export function getSearchUiState(input: {
  query: string;
  isFetching: boolean;
  isError?: boolean;
  result?: SearchTitlesResult | null;
}): SearchUiState {
  if (input.query.trim().length < 2) return 'idle';
  if (input.isFetching) return 'searching';
  if (input.isError) return 'error';
  const diagnostics = input.result?.diagnostics;
  if (diagnostics?.fallbackReason === 'query_failed') {
    return 'offline_fallback';
  }
  return (input.result?.titles.length ?? 0) > 0 ? 'results' : 'empty';
}

export function useSearchTitles(query: string) {
  const trimmed = query.trim();
  const lastGood = useRef<SearchTitlesResult | null>(null);
  const language = useTmdbLanguage();
  const result = useQuery({
    queryKey: ['search', language, trimmed],
    enabled: trimmed.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 30, // 30 minutes
    retry: 1,
    queryFn: async ({ signal }) => {
      try {
        const liveResults = await searchTmdbTitles(trimmed, { signal, language });
        return makeSearchResult({
          titles: liveResults,
          liveCandidateCount: liveResults.length,
          fallbackReason: null,
          isFallback: false,
          catalogueV2Enabled: false,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        // Hata "sonuç yok" gibi gösterilmemeli; UI error + Retry gösterir.
        logger.warn('search query failed', {
          query: trimmed,
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  });
  if (result.data && !result.isPlaceholderData) lastGood.current = result.data;
  // Hata durumunda önceki başarılı sonuçlar görünür kalsın.
  const staleData = result.data ?? lastGood.current;
  return { ...result, staleData };
}
