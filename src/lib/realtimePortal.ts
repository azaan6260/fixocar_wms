import { getSupabaseClient } from './supabaseClient';
import { dispatchToastNotification } from './storage';

export interface StaffInboxCounts {
  pendingBookings: number;
  openEnquiries: number;
  pendingClaims: number;
  total: number;
}

export async function fetchPendingInboxCounts(): Promise<StaffInboxCounts> {
  const client = getSupabaseClient();
  if (!client) {
    return { pendingBookings: 0, openEnquiries: 0, pendingClaims: 0, total: 0 };
  }

  try {
    const [bookingsRes, enquiriesRes, claimsRes] = await Promise.all([
      client
        .from('service_bookings')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'PENDING'),
      client
        .from('service_enquiries')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'OPEN'),
      client
        .from('payment_submissions')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'PENDING_VERIFICATION'),
    ]);

    const pendingBookings = bookingsRes.count ?? 0;
    const openEnquiries = enquiriesRes.count ?? 0;
    const pendingClaims = claimsRes.count ?? 0;
    return {
      pendingBookings,
      openEnquiries,
      pendingClaims,
      total: pendingBookings + openEnquiries + pendingClaims,
    };
  } catch (err) {
    console.warn('[REALTIME] Could not fetch inbox counts:', err);
    return { pendingBookings: 0, openEnquiries: 0, pendingClaims: 0, total: 0 };
  }
}

/**
 * Subscribes workshop staff to live customer website bookings, enquiries, and UPI payment claims.
 * Fires toast notifications on new INSERT events and calls `onChange` to refresh counts/lists.
 */
export function subscribeToStaffInboxRealtime(params: {
  onChange: () => void;
  showToasts?: boolean;
}): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const { onChange, showToasts = false } = params;
  const channelName = `wms-inbox-${Math.random().toString(36).slice(2, 8)}`;

  const channel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'service_bookings' },
      (payload: any) => {
        if (showToasts && payload.eventType === 'INSERT' && payload.new) {
          dispatchToastNotification({
            type: 'JOB_CARD_CREATED',
            title: 'New Online Booking',
            message: `${payload.new.customer_name || 'Customer'} booked ${payload.new.registration_number || 'a vehicle'}.`,
            vehicleReg: payload.new.registration_number,
          });
        }
        onChange();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'service_enquiries' },
      (payload: any) => {
        if (showToasts && payload.eventType === 'INSERT' && payload.new) {
          dispatchToastNotification({
            type: 'STATUS_CHANGE',
            title: 'New Website Enquiry',
            message: `${payload.new.name || 'Visitor'} (${payload.new.phone || ''}) sent an enquiry.`,
          });
        }
        onChange();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'payment_submissions' },
      (payload: any) => {
        if (showToasts && payload.eventType === 'INSERT' && payload.new) {
          dispatchToastNotification({
            type: 'SUCCESS',
            title: 'New UPI Payment Claim',
            message: `₹${Math.round(Number(payload.new.amount) || 0).toLocaleString('en-IN')} reported for ${payload.new.job_card_id || 'job card'}.`,
            jobCardId: payload.new.job_card_id,
          });
        }
        onChange();
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

/**
 * Subscribes signed-in customers in My Garage to live updates on their job cards,
 * tasks, proof uploads, bookings, and verified payments (debounced).
 */
export function subscribeToCustomerGarageRealtime(onRefresh: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const triggerRefresh = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onRefresh();
    }, 450);
  };

  const channelName = `customer-garage-${Math.random().toString(36).slice(2, 8)}`;
  const channel = client
    .channel(channelName)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'job_cards' }, triggerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'job_tasks' }, triggerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'service_bookings' }, triggerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_records' }, triggerRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_submissions' }, triggerRefresh)
    .subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    void client.removeChannel(channel);
  };
}
