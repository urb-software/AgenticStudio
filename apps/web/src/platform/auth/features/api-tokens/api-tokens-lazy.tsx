'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/shared/ui/skeleton';

// The module's public entry: the route loads the screen's code only when it renders it.
export const ApiTokens = dynamic(() => import('./api-tokens').then((module) => module.ApiTokens), {
  ssr: false,
  loading: () => (
    <div role="status" aria-busy="true" aria-label="Loading the API tokens" className="py-2">
      <Skeleton className="h-3.5 w-64 max-w-full" />
    </div>
  ),
});
