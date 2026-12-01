import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QuoteEditor } from "@/components/quotations/QuoteEditor";
import { QuotationsNoAccess } from "@/components/quotations/QuotationsNoAccess";
import { quoteRoleAccess } from "@/lib/data/quotations";
import { getCurrentUser } from "@/lib/auth";

export async function generateMetadata({ params }: PageProps<"/quotations/[id]/edit">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Edit ${id}` };
}

export default async function EditQuotationPage({ params }: PageProps<"/quotations/[id]/edit">) {
  const { id } = await params;
  if (!/^QT-\d+$/.test(id)) notFound();
  const access = quoteRoleAccess((await getCurrentUser()).membership?.role);
  if (!access.canView) return <QuotationsNoAccess />;
  return <QuoteEditor mode="edit" quoteId={id} />;
}
