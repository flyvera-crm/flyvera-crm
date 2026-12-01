import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingView } from "@/components/bookings/BookingView";
import { getBookingRef } from "@/lib/data/bookings";
import { getBookingTicketing } from "@/lib/data/ticketing";
import { getBookingInvoices, invoiceAccess } from "@/lib/data/invoices";
import { getSuppliers } from "@/lib/data/suppliers";
import { getCurrentUser } from "@/lib/auth";

// The booking itself comes from the CRM layout's shared list. This page only loads what is
// specific to one booking, by its code: a one-row lookup (cached per request) instead of every booking.
export async function generateMetadata({ params }: PageProps<"/bookings/[id]">): Promise<Metadata> {
  const { id } = await params;
  const b = /^FV-\d+$/.test(id) ? await getBookingRef(id) : null;
  return { title: b ? `${b.code} · ${b.title}` : `Booking ${id}` };
}

async function bookingInvoices(id: string) {
  const [user, ref] = await Promise.all([getCurrentUser(), getBookingRef(id)]);
  if (!invoiceAccess(user.membership?.role).canView) return null;
  return ref ? (await getBookingInvoices(ref.dbId)).invoices : [];
}

export default async function BookingPage({ params }: PageProps<"/bookings/[id]">) {
  const { id } = await params;
  if (!/^FV-\d+$/.test(id)) notFound();
  // Ticketing records and invoices are loaded for this booking only (not by the layout for every page).
  const [ticketing, invoices, suppliers] = await Promise.all([getBookingTicketing(id), bookingInvoices(id), getSuppliers()]);
  return (
    <BookingView
      id={id}
      ticketing={ticketing}
      invoices={invoices}
      suppliers={suppliers.access.canView ? suppliers.suppliers : null}
    />
  );
}
