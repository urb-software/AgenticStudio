'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CreateApiTokenRequest } from '../../../api';

/** The one cache entry for the tokens; TanStack Query owns this server state. */
const TOKENS_KEY = ['api-tokens'] as const;

/** The Projects a token can name, read when the create dialog opens. */
const PROJECT_CHOICES_KEY = ['api-tokens', 'project-choices'] as const;

/** The API tokens, newest first. The answer never holds a value. */
export function useApiTokens() {
  return useQuery({ queryKey: TOKENS_KEY, queryFn: api.listApiTokens });
}

/** The Projects the operator can pick for a token. */
export function useProjectChoices(enabled: boolean) {
  return useQuery({
    queryKey: PROJECT_CHOICES_KEY,
    queryFn: api.listProjects,
    enabled,
    select: (list) => list.items.map((project) => ({ id: project.id, name: project.name })),
  });
}

/**
 * Creates a token, then reads the list again so it shows the new row. The answer holds the
 * value, so the mutation keeps no result once nothing observes it (`gcTime: 0`); the dialog also
 * resets it when it closes.
 */
export function useCreateApiToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateApiTokenRequest) => api.createApiToken(request),
    gcTime: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

/** Revokes one token, then reads the list again so it shows the token as revoked. */
export function useRevokeApiToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeApiToken(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

/** Revokes every active token, then reads the list again. */
export function useRevokeAllApiTokens() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.revokeAllApiTokens(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

/**
 * One token's history, newest first, a page at a time. It reads only once `enabled` (the row is
 * open), and it sits under the tokens' key, so a revoke reads it again.
 */
export function useApiTokenHistory(id: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [...TOKENS_KEY, id, 'history'],
    queryFn: ({ pageParam }) => api.listApiTokenHistory(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled,
  });
}
