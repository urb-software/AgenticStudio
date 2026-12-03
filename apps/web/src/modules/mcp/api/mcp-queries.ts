'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  type CreateMcpServerRequest,
  type McpServerListOutput,
  type ProjectMcpServersOutput,
  type UpdateMcpServerRequest,
} from '../../../platform/api';

/** The one cache entry for the registered servers; TanStack Query owns this server state. */
const SERVERS_KEY = ['mcp', 'servers'] as const;

/** The cache entries of the servers switched on per project; one per project. */
const PROJECT_SERVERS_KEY = ['mcp', 'project-servers'] as const;
const projectServersKey = (projectId: string) => [...PROJECT_SERVERS_KEY, projectId] as const;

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

/** Removes a server; every project it was switched on for then has it off, so those are read again. */
export function useRemoveMcpServer(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.removeMcpServer(id),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: SERVERS_KEY }),
        queryClient.invalidateQueries({ queryKey: PROJECT_SERVERS_KEY }),
      ]),
  });
}

/** The ids of the registered servers switched on for the project. */
export function useProjectMcpServers(projectId: string) {
  return useQuery({
    queryKey: projectServersKey(projectId),
    queryFn: () => api.getProjectMcpServers(projectId),
  });
}

/** Makes the servers switched on for the project exactly `serverIds`; the answer is the new set. */
export function useSetProjectMcpServers(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (serverIds: string[]) => api.setProjectMcpServers(projectId, { serverIds }),
    onSuccess: (saved) =>
      queryClient.setQueryData<ProjectMcpServersOutput>(projectServersKey(projectId), saved),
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
