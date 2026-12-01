import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CustomerProfile } from "@/components/customers/CustomerProfile";
import { getCustomerName } from "@/lib/data/customers";
import { getInvoices } from "@/lib/data/invoices";

// The customer comes from the CRM layout's shared list; the title needs only their name (one small row).
export async function generateMetadata({ params }: PageProps<"/customers/[id]">): Promise<Metadata> {
  const { id } = await params;
  const name = /^CU-\d+$/.test(id) ? await getCustomerName(id) : null;
  return { title: name ?? "Customer profile" };
}

export default async function CustomerProfilePage({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params;
  // Customer codes look like "CU-1025"; anything else is a genuine 404.
  if (!/^CU-\d+$/.test(id)) notFound();
  const { invoices, access } = await getInvoices();
  return <CustomerProfile id={id} invoices={access.canView ? invoices.filter((i) => i.customerCode === id) : null} />;
}
