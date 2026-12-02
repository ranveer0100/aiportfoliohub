import { PageHeader } from '../components/ui.tsx';

/** Placeholder for pages that still live in the classic dashboard. Each one is replaced by a React page when ported. */
export function ClassicPage({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} sub="This page has not been moved to the new app yet. It works in the classic dashboard." />
      <div className="block">
        <p>The classic dashboard has the full, working version of this page, including forms and approvals.</p>
        <p><a className="btn primary" href="/legacy">Open the classic dashboard</a></p>
      </div>
    </>
  );
}
