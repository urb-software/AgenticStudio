import type { Metadata } from 'next';
import { McpServers } from '../../../modules/mcp';

export const metadata: Metadata = { title: 'MCP · AI Agent Studio' };

export default function McpPage() {
  // The Studio Shell provides the `main` landmark and the breadcrumb.
  return (
    <div className="flex flex-col gap-5">
      <McpServers />
    </div>
  );
}
