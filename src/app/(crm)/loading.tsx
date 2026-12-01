import { Card } from "@/components/ui/Card";

// Shown inside the CRM shell (the sidebar and top bar stay put) the moment a tab is clicked, while the
// page's data loads on the server. Having this file also lets Next.js prefetch each sidebar link ahead
// of the click: without a loading boundary, dynamic pages aren't prefetched at all, so every click
// waited for the full server response with no feedback.
// See node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md.
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      {/* Same spacing as PageHeader */}
      <div className="mb-6 lg:mb-8">
        <div className="h-3 w-24 rounded bg-gold-500/20" />
        <div className="mt-3 h-7 w-52 rounded-lg bg-navy-100/80 sm:h-8" />
        <div className="mt-3 h-4 w-full max-w-md rounded bg-navy-50" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="flex items-center gap-4 p-4 sm:p-5">
            <div className="size-11 shrink-0 rounded-xl bg-navy-50" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 w-24 rounded bg-navy-50" />
              <div className="h-5 w-16 rounded bg-navy-100/80" />
            </div>
          </Card>
        ))}
      </div>
      <Card className="mt-6 overflow-hidden">
        <div className="border-b border-navy-50 p-4 sm:p-5">
          <div className="h-8 w-full max-w-sm rounded-lg bg-navy-50" />
        </div>
        <ul className="divide-y divide-navy-50">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className="flex items-center gap-4 px-4 py-4 sm:px-6">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-1/3 rounded bg-navy-100/80" />
                <div className="h-3 w-1/4 rounded bg-navy-50" />
              </div>
              <div className="h-5 w-20 rounded-full bg-navy-50" />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
