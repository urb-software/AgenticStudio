'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  type CreateMcpServerRequest,
  type McpServerListOutput,
  type UpdateMcpServerRequest,
} from '../../../platform/api';

/** The one cache entry for the registered servers; TanStack Query owns this server state. */
const SERVERS_KEY = ['mcp', 'servers'] as const;

/** The registered servers by name, as the API lists them. */
export function useMcpServers() {
  return useQuery({ queryKey: SERVERS_KEY, queryFn: api.listMcpServers });
}

/** Registers a server, then reads the list again so it shows the new server. */
export function useCreateMcpServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateMcpServerRequest) => api.createMcpServer(request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SERVERS_KEY }),
  });
}

/** Changes a server's name and/or address; a new address clears its last check. */
export function useUpdateMcpServer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: UpdateMcpServerRequest) => api.updateMcpServer(id, request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SERVERS_KEY }),
  });
}

export function useRemoveMcpServer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.removeMcpServer(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SERVERS_KEY }),
  });
}

/**
 * Contacts the server from Studio. The API keeps the result as the server's last check, so the
 * list shows it at once from the answer and is then read again.
 */
export function useCheckMcpServer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.checkMcpServer(id),
    onSuccess: (check) => {
      queryClient.setQueryData<McpServerListOutput>(SERVERS_KEY, (list) =>
        list
          ? {
              items: list.items.map((item) =>
                item.id === id ? { ...item, lastCheck: check } : item,
              ),
            }
          : list,
      );
      return queryClient.invalidateQueries({ queryKey: SERVERS_KEY });
    },
  });
}
