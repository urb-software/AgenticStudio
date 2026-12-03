const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type McpServerId = string & { readonly __mcpServerId: unique symbol };

export function isMcpServerId(value: string): value is McpServerId {
  return UUID.test(value);
}
