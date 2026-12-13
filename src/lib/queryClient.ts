import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 1000 * 60 * 60 * 24 * 7, // keep a week so offline reloads can show previous data
      retry: (count, err) => count < 2 && !(err instanceof Error && /signed out|JWT/i.test(err.message)),
      refetchOnWindowFocus: true,
      networkMode: 'offlineFirst',
    },
    mutations: {
      // Writes are never queued silently: services throw when offline.
      networkMode: 'always',
      retry: 0,
    },
  },
});

export const persister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: 'ef-query-cache',
  throttleTime: 1500,
});
