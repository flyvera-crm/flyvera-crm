import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QuoteView } from "@/components/quotations/QuoteView";
import { QuotationsNoAccess } from "@/components/quotations/QuotationsNoAccess";
import { getQuoteRef, quoteRoleAccess } from "@/lib/data/quotations";
import { getCurrentUser } from "@/lib/auth";

// The quotation comes from the CRM layout's shared list; here we only need a title and the role check.
export async function generateMetadata({ params }: PageProps<"/quotations/[id]">): Promise<Metadata> {
  const { id } = await params;
  const q = /^QT-\d+$/.test(id) ? await getQuoteRef(id) : null;
  return { title: q ? `${q.code} · ${q.title}` : `Quotation ${id}` };
}

export default async function QuotationPage({ params }: PageProps<"/quotations/[id]">) {
  const { id } = await params;
  if (!/^QT-\d+$/.test(id)) notFound();
  const access = quoteRoleAccess((await getCurrentUser()).membership?.role);
  if (!access.canView) return <QuotationsNoAccess />;
  return <QuoteView id={id} />;
}
