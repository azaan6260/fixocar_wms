import { FuelType, JobCard } from '../types';
import { getSupabaseClient } from './supabaseClient';
import { normalizeRegNo } from './storage';

export interface PublicServiceItem {
  id: string;
  title: string;
  category: string;
  description?: string;
  retailPrice: number;
  estimatedHours: number;
  gstRate: number;
  hsnSacCode?: string;
}

export interface PublicCityItem {
  id: string;
  name: string;
  state?: string;
}

export interface PublicWorkshopItem {
  id: string;
  cityId?: string;
  cityName?: string;
  name: string;
  address?: string;
  phone?: string;
  gstin?: string;
}

export interface PublicCarModelItem {
  id: string;
  make: string;
  model: string;
  category?: string;
  fuelTypes: string[];
  variants: string[];
}

export interface PublicCatalog {
  services: PublicServiceItem[];
  cities: PublicCityItem[];
  workshops: PublicWorkshopItem[];
  carModels: PublicCarModelItem[];
}

export interface CustomerProfileRow {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  gstin?: string;
  auth_user_id?: string;
}

export interface CustomerVehicleRow {
  id: string;
  registrationNumber: string;
  customerId?: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: FuelType;
  year?: number;
  color?: string;
  lastOdometer?: number;
  nextServiceDueDate?: string;
}

export interface ServiceBookingRow {
  id: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  cityId?: string;
  cityName?: string;
  workshopId?: string;
  workshopName?: string;
  registrationNumber: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: string;
  selectedServices: Array<{ id: string; title: string; price: number }>;
  estimatedTotal: number;
  preferredDate?: string;
  preferredSlot?: string;
  pickupRequested: boolean;
  pickupAddress?: string;
  notes?: string;
  status: 'PENDING' | 'CONFIRMED' | 'CONVERTED' | 'CANCELLED';
  jobCardId?: string;
  createdAt: string;
}

export interface ServiceEnquiryRow {
  id: string;
  name: string;
  phone: string;
  email?: string;
  cityName?: string;
  vehicleInfo?: string;
  message: string;
  status: 'OPEN' | 'CONTACTED' | 'RESOLVED';
  createdAt: string;
}

export interface CustomerPaymentRow {
  id: string;
  jobCardId: string;
  amount: number;
  paymentMode: string;
  transactionRef?: string;
  notes?: string;
  paidAt: string;
}

export interface PaymentSubmissionRow {
  id: string;
  jobCardId: string;
  workshopId?: string;
  customerId?: string;
  amount: number;
  paymentMode: string;
  utrRef?: string;
  notes?: string;
  status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED';
  createdAt: string;
  verifiedAt?: string;
}

export interface CustomerPortalSnapshot {
  customer: CustomerProfileRow | null;
  jobCards: JobCard[];
  payments: CustomerPaymentRow[];
  paymentSubmissions: PaymentSubmissionRow[];
}

export const DEFAULT_WORKSHOP_UPI_ID =
  (import.meta as any).env?.VITE_WORKSHOP_UPI_ID || '';

export const DEFAULT_WORKSHOP_UPI_NAME =
  (import.meta as any).env?.VITE_WORKSHOP_UPI_NAME || 'FixoCar Workshop';

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.payeeName.trim(),
    am: String(Math.max(1, Math.round(params.amount))),
    cu: 'INR',
    tn: params.note.slice(0, 60),
  });
  return `upi://pay?${qs.toString()}`;
}

function mapBookingRow(r: any): ServiceBookingRow {
  return {
    id: r.id,
    customerId: r.customer_id || undefined,
    customerName: r.customer_name || 'Customer',
    customerPhone: r.customer_phone || '',
    customerEmail: r.customer_email || undefined,
    cityId: r.city_id || undefined,
    cityName: r.city_name || undefined,
    workshopId: r.workshop_id || undefined,
    workshopName: r.workshop_name || undefined,
    registrationNumber: r.registration_number || '',
    make: r.make || '',
    model: r.model || '',
    variant: r.variant || undefined,
    fuelType: r.fuel_type || undefined,
    selectedServices: Array.isArray(r.selected_services) ? r.selected_services : [],
    estimatedTotal: Number(r.estimated_total) || 0,
    preferredDate: r.preferred_date || undefined,
    preferredSlot: r.preferred_slot || undefined,
    pickupRequested: Boolean(r.pickup_requested),
    pickupAddress: r.pickup_address || undefined,
    notes: r.notes || undefined,
    status: r.status || 'PENDING',
    jobCardId: r.job_card_id || undefined,
    createdAt: r.created_at,
  };
}

export async function fetchPublicCatalog(): Promise<PublicCatalog> {
  const client = getSupabaseClient();
  if (!client) return { services: [], cities: [], workshops: [], carModels: [] };

  const [servicesRes, citiesRes, workshopsRes, modelsRes] = await Promise.all([
    client.from('public_services').select('*').eq('is_active', true).order('category').order('title'),
    client.from('cities').select('id,name,state').eq('is_active', true).order('name'),
    client.from('workshops').select('id,city_id,city_name,name,address,phone,gstin').eq('is_active', true).order('name'),
    client.from('car_models').select('id,make,model,category,fuel_types,variants').order('make').order('model'),
  ]);

  return {
    services: (servicesRes.data || []).map((s: any) => ({
      id: s.id,
      title: s.title,
      category: s.category || 'GENERAL',
      description: s.description || undefined,
      retailPrice: Number(s.retail_price) || 0,
      estimatedHours: Number(s.estimated_hours) || 1,
      gstRate: Number(s.gst_rate) || 18,
      hsnSacCode: s.hsn_sac_code || undefined,
    })),
    cities: (citiesRes.data || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      state: c.state || undefined,
    })),
    workshops: (workshopsRes.data || []).map((w: any) => ({
      id: w.id,
      cityId: w.city_id || undefined,
      cityName: w.city_name || undefined,
      name: w.name,
      address: w.address || undefined,
      phone: w.phone || undefined,
      gstin: w.gstin || undefined,
    })),
    carModels: (modelsRes.data || []).map((m: any) => ({
      id: m.id,
      make: m.make,
      model: m.model,
      category: m.category || undefined,
      fuelTypes: Array.isArray(m.fuel_types) ? m.fuel_types : [],
      variants: Array.isArray(m.variants) ? m.variants : [],
    })),
  };
}

export async function signInCustomerWithEmail(email: string, password: string) {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) {
    return { success: false, error: error?.message || 'Sign in failed.' };
  }
  await client.rpc('ensure_customer_profile', {});
  return { success: true, user: data.user };
}

export async function signUpCustomerWithEmail(params: {
  name: string;
  phone: string;
  email: string;
  password: string;
}) {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { data, error } = await client.auth.signUp({
    email: params.email.trim().toLowerCase(),
    password: params.password,
    options: {
      data: {
        full_name: params.name.trim(),
        phone: params.phone.trim(),
      },
    },
  });
  if (error) {
    return { success: false, error: error.message };
  }
  if (data.session) {
    await client.rpc('ensure_customer_profile', {
      p_name: params.name.trim(),
      p_phone: params.phone.trim(),
    });
  }
  return {
    success: true,
    user: data.user,
    needsEmailConfirm: !data.session,
  };
}

export async function signInCustomerWithGoogle() {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined;
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function ensureCustomerProfile(name?: string, phone?: string): Promise<CustomerProfileRow | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.rpc('ensure_customer_profile', {
    p_name: name || null,
    p_phone: phone || null,
  });
  if (error) {
    console.warn('[CUSTOMER_PORTAL] ensure_customer_profile error:', error.message);
    return null;
  }
  return data || null;
}

export async function fetchCustomerPortalSnapshot(): Promise<CustomerPortalSnapshot> {
  const client = getSupabaseClient();
  if (!client) return { customer: null, jobCards: [], payments: [], paymentSubmissions: [] };
  const { data, error } = await client.rpc('get_customer_portal_snapshot');
  if (error || !data) {
    throw new Error(error?.message || 'Unable to load customer portal data.');
  }
  return {
    customer: data.customer || null,
    jobCards: Array.isArray(data.jobCards) ? data.jobCards : [],
    payments: Array.isArray(data.payments) ? data.payments : [],
    paymentSubmissions: Array.isArray(data.paymentSubmissions) ? data.paymentSubmissions : [],
  };
}

export async function fetchCustomerVehicles(): Promise<CustomerVehicleRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('vehicles')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error || !data) return [];
  return data.map((v: any) => ({
    id: v.id,
    registrationNumber: v.registration_number,
    customerId: v.customer_id || undefined,
    make: v.make,
    model: v.model,
    variant: v.variant || undefined,
    fuelType: (v.fuel_type as FuelType) || undefined,
    year: v.year ?? undefined,
    color: v.color || undefined,
    lastOdometer: v.last_odometer ?? undefined,
    nextServiceDueDate: v.next_service_due_date || undefined,
  }));
}

export async function saveCustomerVehicle(
  customerId: string,
  payload: Omit<CustomerVehicleRow, 'id' | 'customerId'> & { id?: string }
): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const regUpper = payload.registrationNumber.trim().toUpperCase();
  const norm = normalizeRegNo(regUpper);
  if (norm.length < 6) {
    return { success: false, error: 'Please enter a valid registration number.' };
  }
  const nowIso = new Date().toISOString();

  if (payload.id) {
    const { error } = await client
      .from('vehicles')
      .update({
        registration_number: regUpper,
        make: payload.make.trim(),
        model: payload.model.trim(),
        variant: payload.variant?.trim() || null,
        fuel_type: payload.fuelType || null,
        year: payload.year || null,
        color: payload.color?.trim() || null,
        last_odometer: payload.lastOdometer || null,
        updated_at: nowIso,
      })
      .eq('id', payload.id);
    if (error) return { success: false, error: error.message };
    return { success: true };
  }

  const newId = `veh-${crypto.randomUUID()}`;
  const { error } = await client.from('vehicles').insert({
    id: newId,
    registration_number: regUpper,
    customer_id: customerId,
    make: payload.make.trim(),
    model: payload.model.trim(),
    variant: payload.variant?.trim() || null,
    fuel_type: payload.fuelType || null,
    year: payload.year || null,
    color: payload.color?.trim() || null,
    last_odometer: payload.lastOdometer || null,
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (error) {
    return {
      success: false,
      error: error.message.includes('duplicate key')
        ? 'This vehicle registration number is already saved.'
        : error.message,
    };
  }
  return { success: true };
}

export async function deleteCustomerVehicleRow(vehicleId: string): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { error } = await client.from('vehicles').delete().eq('id', vehicleId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function submitServiceBooking(params: {
  customerId?: string | null;
  authUserId?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  cityId?: string;
  cityName?: string;
  workshopId?: string;
  workshopName?: string;
  registrationNumber: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: string;
  selectedServices: Array<{ id: string; title: string; price: number }>;
  estimatedTotal: number;
  preferredDate?: string;
  preferredSlot?: string;
  pickupRequested?: boolean;
  pickupAddress?: string;
  notes?: string;
}): Promise<{ success: boolean; bookingId?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const id = `BK-${Date.now().toString().slice(-8)}`;
  const { error } = await client.from('service_bookings').insert({
    id,
    customer_id: params.customerId || null,
    auth_user_id: params.authUserId || null,
    customer_name: params.customerName.trim(),
    customer_phone: params.customerPhone.trim(),
    customer_email: params.customerEmail?.trim() || null,
    city_id: params.cityId || null,
    city_name: params.cityName || null,
    workshop_id: params.workshopId || null,
    workshop_name: params.workshopName || null,
    registration_number: params.registrationNumber.trim().toUpperCase(),
    make: params.make.trim(),
    model: params.model.trim(),
    variant: params.variant?.trim() || null,
    fuel_type: params.fuelType || null,
    selected_services: params.selectedServices,
    estimated_total: Math.round(params.estimatedTotal),
    preferred_date: params.preferredDate || null,
    preferred_slot: params.preferredSlot || null,
    pickup_requested: Boolean(params.pickupRequested),
    pickup_address: params.pickupAddress?.trim() || null,
    notes: params.notes?.trim() || null,
    status: 'PENDING',
  });
  if (error) return { success: false, error: error.message };
  return { success: true, bookingId: id };
}

export async function fetchCustomerBookings(): Promise<ServiceBookingRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('service_bookings')
    .select('*')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data.map(mapBookingRow);
}

export async function submitServiceEnquiry(params: {
  name: string;
  phone: string;
  email?: string;
  cityName?: string;
  vehicleInfo?: string;
  message: string;
}): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const id = `ENQ-${Date.now().toString().slice(-8)}`;
  const { error } = await client.from('service_enquiries').insert({
    id,
    name: params.name.trim(),
    phone: params.phone.trim(),
    email: params.email?.trim() || null,
    city_name: params.cityName?.trim() || null,
    vehicle_info: params.vehicleInfo?.trim() || null,
    message: params.message.trim(),
    status: 'OPEN',
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function respondAdditionalWorkAsCustomer(params: {
  jobCardId: string;
  taskId: string;
  approved: boolean;
  note?: string;
}): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { error } = await client.rpc('customer_respond_additional_work', {
    p_job_card_id: params.jobCardId,
    p_task_id: params.taskId,
    p_approved: params.approved,
    p_note: params.note || null,
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function submitUpiPaymentClaim(params: {
  jobCardId: string;
  workshopId?: string;
  customerId?: string;
  authUserId: string;
  amount: number;
  utrRef?: string;
  notes?: string;
}): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const id = `ps-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const { error } = await client.from('payment_submissions').insert({
    id,
    job_card_id: params.jobCardId,
    workshop_id: params.workshopId || null,
    customer_id: params.customerId || null,
    auth_user_id: params.authUserId,
    amount: params.amount,
    payment_mode: 'UPI',
    utr_ref: params.utrRef?.trim() || null,
    notes: params.notes?.trim() || null,
    status: 'PENDING_VERIFICATION',
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

// ============================================================
// STAFF WMS INBOX HELPERS (Bookings, Enquiries, UPI Claims)
// ============================================================

export async function fetchAllBookingsForStaff(): Promise<ServiceBookingRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('service_bookings')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map(mapBookingRow);
}

export async function updateBookingStatusForStaff(
  bookingId: string,
  status: ServiceBookingRow['status'],
  jobCardId?: string
): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { error } = await client
    .from('service_bookings')
    .update({
      status,
      ...(jobCardId ? { job_card_id: jobCardId } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', bookingId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchAllEnquiriesForStaff(): Promise<ServiceEnquiryRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('service_enquiries')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !data) return [];
  return data.map((r: any) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    email: r.email || undefined,
    cityName: r.city_name || undefined,
    vehicleInfo: r.vehicle_info || undefined,
    message: r.message,
    status: r.status || 'OPEN',
    createdAt: r.created_at,
  }));
}

export async function updateEnquiryStatusForStaff(
  enquiryId: string,
  status: ServiceEnquiryRow['status']
): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { error } = await client
    .from('service_enquiries')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', enquiryId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function fetchPendingPaymentSubmissionsForStaff(): Promise<PaymentSubmissionRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('payment_submissions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !data) return [];
  return data.map((r: any) => ({
    id: r.id,
    jobCardId: r.job_card_id,
    workshopId: r.workshop_id || undefined,
    customerId: r.customer_id || undefined,
    amount: Number(r.amount) || 0,
    paymentMode: r.payment_mode || 'UPI',
    utrRef: r.utr_ref || undefined,
    notes: r.notes || undefined,
    status: r.status || 'PENDING_VERIFICATION',
    createdAt: r.created_at,
    verifiedAt: r.verified_at || undefined,
  }));
}

export async function updatePaymentSubmissionStatus(
  submissionId: string,
  status: 'VERIFIED' | 'REJECTED'
): Promise<{ success: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { success: false, error: 'Database not connected.' };
  const { error } = await client
    .from('payment_submissions')
    .update({
      status,
      verified_at: new Date().toISOString(),
    })
    .eq('id', submissionId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}
