import type { Metadata } from 'next';
import { ApiTokens } from '../../../../platform/auth';

export const metadata: Metadata = { title: 'API tokens · AI Agent Studio' };

export default function ApiTokensPage() {
  // The Studio Shell provides the `main` landmark and the breadcrumb.
  return (
    <div className="flex flex-col gap-5">
      <ApiTokens />
    </div>
  );
}
