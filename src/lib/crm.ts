import { FuelType, JobCard } from '../types';
import { getSupabaseClient } from './supabaseClient';
import { getJobCards, getVehicleCheckIns, normalizeRegNo } from './storage';

export interface CrmLookupMatch {
  source: 'supabase' | 'history';
  regNo?: string;
  make?: string;
  model?: string;
  variant?: string;
  fuelType?: FuelType;
  color?: string;
  year?: number;
  vin?: string;
  lastOdometer?: number;
  nextServiceDueDate?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  customerGstin?: string;
  isCars24?: boolean;
  previousVisits: number;
  lastVisitDate?: string;
}

function normalizePhone(phone?: string | null): string {
  return (phone || '').replace(/\D/g, '').slice(-10);
}

function isUsablePhone(phone?: string | null): boolean {
  const digits = normalizePhone(phone);
  return digits.length >= 10 && phone?.toUpperCase() !== 'N/A';
}

/**
 * Instant local CRM lookup across previous Job Cards and Gate Check-Ins.
 * Works completely offline with zero latency.
 */
export function findRepeatInLocalHistory(params: {
  regNo?: string;
  phone?: string;
}): CrmLookupMatch | null {
  const normReg = normalizeRegNo(params.regNo || '');
  const normPhone = normalizePhone(params.phone || '');
  if (normReg.length < 6 && normPhone.length < 10) return null;

  const cards = getJobCards();
  let matches: JobCard[] = [];

  if (normReg.length >= 6) {
    matches = cards.filter((c) => normalizeRegNo(c.vehicle?.registrationNumber || '') === normReg);
  }
  if (matches.length === 0 && normPhone.length >= 10) {
    matches = cards.filter((c) => normalizePhone(c.customer?.phone) === normPhone);
  }

  if (matches.length > 0) {
    const latest = [...matches].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    )[0];

    return {
      source: 'history',
      regNo: latest.vehicle.registrationNumber,
      make: latest.vehicle.make,
      model: latest.vehicle.model,
      variant: latest.vehicle.variant,
      fuelType: latest.vehicle.fuelType as FuelType | undefined,
      color: latest.vehicle.color,
      year: latest.vehicle.year,
      vin: latest.vehicle.vin,
      lastOdometer: latest.vehicle.mileage,
      customerId: latest.customer.id,
      customerName: latest.customer.name,
      customerPhone: isUsablePhone(latest.customer.phone) ? latest.customer.phone : undefined,
      customerEmail: latest.customer.email || undefined,
      customerAddress:
        latest.customer.address && latest.customer.address !== 'Workshop Counter Check-in'
          ? latest.customer.address
          : undefined,
      customerGstin: latest.customerGstin || undefined,
      isCars24: Boolean(latest.isCars24),
      previousVisits: matches.length,
      lastVisitDate: latest.createdAt,
    };
  }

  if (normReg.length >= 6) {
    const checkIns = getVehicleCheckIns().filter(
      (ci) => normalizeRegNo(ci.registrationNumber) === normReg
    );
    if (checkIns.length > 0) {
      const latestCi = checkIns[0];
      return {
        source: 'history',
        regNo: latestCi.registrationNumber,
        make: latestCi.make,
        model: latestCi.model,
        variant: latestCi.variant,
        fuelType: latestCi.fuelType as FuelType | undefined,
        color: latestCi.color,
        lastOdometer: latestCi.mileage,
        customerName: latestCi.customerName,
        customerPhone: isUsablePhone(latestCi.customerPhone) ? latestCi.customerPhone : undefined,
        customerEmail: latestCi.customerEmail || undefined,
        isCars24: Boolean(latestCi.isCars24),
        previousVisits: checkIns.length,
        lastVisitDate: latestCi.checkedInAt,
      };
    }
  }

  return null;
}

/**
 * Queries live Supabase `customers` and `vehicles` tables (with local history count).
 */
export async function findRepeatInSupabaseCrm(params: {
  regNo?: string;
  phone?: string;
}): Promise<CrmLookupMatch | null> {
  const localMatch = findRepeatInLocalHistory(params);
  const client = getSupabaseClient();
  if (!client) return localMatch;

  const normReg = normalizeRegNo(params.regNo || '');
  const normPhone = normalizePhone(params.phone || '');

  try {
    let matchedVehicle: any = null;
    let matchedCustomer: any = null;

    if (normReg.length >= 6) {
      const { data: vRows } = await client
        .from('vehicles')
        .select('*')
        .ilike('registration_number', `%${normReg.slice(-4)}%`)
        .limit(20);
      if (Array.isArray(vRows)) {
        matchedVehicle =
          vRows.find((v: any) => normalizeRegNo(v.registration_number || '') === normReg) || null;
      }
      if (matchedVehicle?.customer_id) {
        const { data: cRow } = await client
          .from('customers')
          .select('*')
          .eq('id', matchedVehicle.customer_id)
          .maybeSingle();
        if (cRow) matchedCustomer = cRow;
      }
    }

    if (!matchedCustomer && normPhone.length >= 10) {
      const { data: cRows } = await client
        .from('customers')
        .select('*')
        .ilike('phone', `%${normPhone}`)
        .limit(5);
      if (Array.isArray(cRows) && cRows.length > 0) {
        matchedCustomer =
          cRows.find((c: any) => normalizePhone(c.phone) === normPhone) || cRows[0];
        if (!matchedVehicle && matchedCustomer?.id) {
          const { data: vRows } = await client
            .from('vehicles')
            .select('*')
            .eq('customer_id', matchedCustomer.id)
            .order('updated_at', { ascending: false })
            .limit(1);
          if (Array.isArray(vRows) && vRows.length > 0) matchedVehicle = vRows[0];
        }
      }
    }

    if (!matchedCustomer && !matchedVehicle) return localMatch;

    return {
      source: 'supabase',
      regNo: matchedVehicle?.registration_number || localMatch?.regNo,
      make: matchedVehicle?.make || localMatch?.make,
      model: matchedVehicle?.model || localMatch?.model,
      variant: matchedVehicle?.variant || localMatch?.variant,
      fuelType: (matchedVehicle?.fuel_type as FuelType) || localMatch?.fuelType,
      color: matchedVehicle?.color || localMatch?.color,
      year: matchedVehicle?.year ?? localMatch?.year,
      vin: matchedVehicle?.vin_chassis || localMatch?.vin,
      lastOdometer: matchedVehicle?.last_odometer ?? localMatch?.lastOdometer,
      nextServiceDueDate: matchedVehicle?.next_service_due_date || undefined,
      customerId: matchedCustomer?.id || localMatch?.customerId,
      customerName: matchedCustomer?.name || localMatch?.customerName,
      customerPhone: matchedCustomer?.phone || localMatch?.customerPhone,
      customerEmail: matchedCustomer?.email || localMatch?.customerEmail,
      customerAddress: matchedCustomer?.address || localMatch?.customerAddress,
      customerGstin: matchedCustomer?.gstin || localMatch?.customerGstin,
      isCars24:
        typeof matchedCustomer?.is_cars24 === 'boolean'
          ? matchedCustomer.is_cars24
          : localMatch?.isCars24,
      previousVisits: Math.max(localMatch?.previousVisits || 0, 1),
      lastVisitDate: matchedVehicle?.updated_at || matchedCustomer?.updated_at || localMatch?.lastVisitDate,
    };
  } catch (err) {
    console.warn('[CRM] Lookup fallback to local history:', err);
    return localMatch;
  }
}

/**
 * Non-blocking upsert into live Supabase `public.customers` and `public.vehicles`.
 * Handles the expression unique index on `vehicles` via select-then-update-or-insert.
 */
export async function syncCustomerAndVehicleToCrm(params: {
  regNo: string;
  make: string;
  model: string;
  variant?: string;
  fuelType?: string;
  year?: number;
  color?: string;
  vin?: string;
  odometer?: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerAddress?: string;
  customerGstin?: string;
  isCars24?: boolean;
  workshopId?: string;
}): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  const normReg = normalizeRegNo(params.regNo);
  const formattedReg = params.regNo.toUpperCase().trim();
  const cleanPhone = params.customerPhone.trim();
  const nowIso = new Date().toISOString();

  try {
    let customerId: string | null = null;

    if (!params.isCars24 && isUsablePhone(cleanPhone)) {
      const digits = normalizePhone(cleanPhone);
      const { data: existingCusts } = await client
        .from('customers')
        .select('id, phone')
        .ilike('phone', `%${digits}`)
        .limit(5);
      const existingCust = Array.isArray(existingCusts)
        ? existingCusts.find((c: any) => normalizePhone(c.phone) === digits)
        : null;

      if (existingCust?.id) {
        customerId = existingCust.id;
        await client
          .from('customers')
          .update({
            name: params.customerName.trim(),
            email: params.customerEmail?.trim() || null,
            address:
              params.customerAddress && params.customerAddress !== 'Workshop Counter Check-in'
                ? params.customerAddress.trim()
                : null,
            gstin: params.customerGstin?.trim() || null,
            workshop_id: params.workshopId || null,
            updated_at: nowIso,
          })
          .eq('id', existingCust.id);
      } else {
        const newCustId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `cust-${crypto.randomUUID()}`
            : `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const { error: custErr } = await client.from('customers').insert({
          id: newCustId,
          name: params.customerName.trim(),
          phone: cleanPhone,
          email: params.customerEmail?.trim() || null,
          address:
            params.customerAddress && params.customerAddress !== 'Workshop Counter Check-in'
              ? params.customerAddress.trim()
              : null,
          gstin: params.customerGstin?.trim() || null,
          is_cars24: false,
          workshop_id: params.workshopId || null,
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (!custErr) {
          customerId = newCustId;
        } else {
          console.warn('[CRM] Customer insert skipped:', custErr.message);
        }
      }
    }

    if (normReg.length >= 6) {
      const { data: existingVehs } = await client
        .from('vehicles')
        .select('id, registration_number, customer_id')
        .ilike('registration_number', `%${normReg.slice(-4)}%`)
        .limit(20);
      const existingVeh = Array.isArray(existingVehs)
        ? existingVehs.find((v: any) => normalizeRegNo(v.registration_number || '') === normReg)
        : null;

      if (existingVeh?.id) {
        await client
          .from('vehicles')
          .update({
            customer_id: customerId || existingVeh.customer_id || null,
            make: params.make,
            model: params.model,
            variant: params.variant?.trim() || null,
            fuel_type: params.fuelType || null,
            year: params.year || null,
            color: params.color || null,
            vin_chassis: params.vin?.trim() || null,
            last_odometer: params.odometer || null,
            workshop_id: params.workshopId || null,
            updated_at: nowIso,
          })
          .eq('id', existingVeh.id);
      } else {
        const newVehId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `veh-${crypto.randomUUID()}`
            : `veh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const { error: vehErr } = await client.from('vehicles').insert({
          id: newVehId,
          registration_number: formattedReg,
          customer_id: customerId,
          make: params.make,
          model: params.model,
          variant: params.variant?.trim() || null,
          fuel_type: params.fuelType || null,
          year: params.year || null,
          color: params.color || null,
          vin_chassis: params.vin?.trim() || null,
          last_odometer: params.odometer || null,
          workshop_id: params.workshopId || null,
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (vehErr) {
          console.warn('[CRM] Vehicle insert skipped:', vehErr.message);
        }
      }
    }
  } catch (err) {
    console.warn('[CRM] Sync failed:', err);
  }
}
