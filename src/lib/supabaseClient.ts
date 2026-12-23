import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Employee, AuthUser } from '../types';
import { getApiUrl } from './mobileBridge';

// Shadow localStorage with a safe fault-tolerant proxy wrapper to prevent Security/Quota exceptions on mobile devices
const inMemoryStore = new Map<string, string>();
const localStorageSafe = {
  getItem(key: string): string | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
    } catch (e) {
      console.warn(`[safeStorage] localStorage.getItem failed for key: ${key}`, e);
    }
    return inMemoryStore.get(key) || null;
  },
  setItem(key: string, value: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch (e) {
      console.warn(`[safeStorage] localStorage.setItem failed for key: ${key}`, e);
    }
    inMemoryStore.set(key, value);
  },
  removeItem(key: string): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
    } catch (e) {
      console.warn(`[safeStorage] localStorage.removeItem failed for key: ${key}`, e);
    }
    inMemoryStore.delete(key);
  }
};
const localStorage = localStorageSafe;


const STORAGE_KEY_URL = 'autocraft_supabase_url';
const STORAGE_KEY_ANON = 'autocraft_supabase_anon_key';
const STORAGE_KEY_MANUAL_OVERRIDE = 'autocraft_supabase_manual_override';

// Clean up any legacy service_role key previously stored in browser localStorage
if (typeof window !== 'undefined') {
  try {
    window.localStorage.removeItem('autocraft_supabase_service_role_key');
  } catch {
    // ignore storage access errors
  }
}

export function getStoredSupabaseConfig() {
  const metaEnv = (import.meta as any).env || {};
  const envUrl = (metaEnv.VITE_SUPABASE_URL || '').trim();
  const envAnon = (metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY || metaEnv.VITE_SUPABASE_ANON_KEY || '').trim();

  const hasManualOverride =
    typeof window !== 'undefined' && localStorage.getItem(STORAGE_KEY_MANUAL_OVERRIDE) === 'true';
  const localUrl = typeof window !== 'undefined' ? (localStorage.getItem(STORAGE_KEY_URL) || '').trim() : '';
  const localAnon = typeof window !== 'undefined' ? (localStorage.getItem(STORAGE_KEY_ANON) || '').trim() : '';

  // Prefer build-time env vars (e.g. Vercel) so stale/revoked localStorage keys don't break login
  const savedUrl = (hasManualOverride && localUrl ? localUrl : envUrl || localUrl).trim();
  const savedAnon = (hasManualOverride && localAnon ? localAnon : envAnon || localAnon).trim();

  return {
    supabaseUrl: savedUrl,
    supabaseAnonKey: savedAnon,
    // Browser clients must never hold or transmit a service_role key
    supabaseServiceKey: '',
    isConfigured: Boolean(savedUrl && savedAnon)
  };
}

let supabaseInstance: SupabaseClient | null = null;
let supabaseQuotaRestrictedUntil = 0;

export function isSupabaseQuotaRestricted(): boolean {
  return Date.now() < supabaseQuotaRestrictedUntil;
}

const customFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  if (Date.now() < supabaseQuotaRestrictedUntil) {
    return new Response(JSON.stringify({
      message: 'Supabase quota circuit breaker active (using Central Server Store).'
    }), {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'application/json' }
    });
  }
  try {
    const f = typeof window !== 'undefined' ? window.fetch : fetch;
    const response = await f(input, init);
    if (!response.ok && (response.status === 402 || response.status === 403 || response.status === 429 || response.status === 400 || response.status === 503)) {
      const cloned = response.clone();
      const text = await cloned.text().catch(() => '');
      if (text.includes('exceed_egress_quota') || text.includes('Service for this project is restricted')) {
        // Pause direct Supabase requests for 15 minutes so the app runs smoothly on the Central Server Store without generating log noise
        supabaseQuotaRestrictedUntil = Date.now() + 15 * 60 * 1000;
        console.warn('[SUPABASE_CIRCUIT_BREAKER] Supabase project is restricted due to exceed_egress_quota. Routing all data sync through Central Server Store.');
      }
    }
    return response;
  } catch (err) {
    console.warn('[SUPABASE_FETCH_SILENT] Failed to fetch. Supabase instance may be offline or unconfigured.', err);
    return new Response(JSON.stringify({
      error: {
        message: 'TypeError: Failed to fetch. Supabase server is unreachable or offline.',
        details: String(err),
        hint: 'Verify your internet connection and Supabase settings configuration.'
      }
    }), {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'application/json' }
    });
  }
};

export function getSupabaseClient(): SupabaseClient | null {
  if (Date.now() < supabaseQuotaRestrictedUntil) return null;
  const config = getStoredSupabaseConfig();
  if (!config.isConfigured) return null;

  if (!supabaseInstance) {
    try {
      supabaseInstance = createClient(config.supabaseUrl, config.supabaseAnonKey, {
        global: {
          fetch: customFetch
        }
      });
    } catch (err) {
      console.warn('Failed to initialize Supabase client:', err);
      return null;
    }
  }
  return supabaseInstance;
}

export async function fetchServerSupabaseConfig(): Promise<{
  configured: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  hasServerServiceKey?: boolean;
}> {
  try {
    const res = await fetch(getApiUrl(`/api/supabase/config?_t=${Date.now()}`), {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache'
      }
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.configured && data.supabaseUrl && data.supabaseAnonKey) {
        localStorage.setItem(STORAGE_KEY_URL, data.supabaseUrl.trim());
        localStorage.setItem(STORAGE_KEY_ANON, data.supabaseAnonKey.trim());
        supabaseInstance = null;
        return {
          configured: true,
          supabaseUrl: data.supabaseUrl.trim(),
          supabaseAnonKey: data.supabaseAnonKey.trim(),
          hasServerServiceKey: Boolean(data.hasServerServiceKey)
        };
      }
    }
  } catch (err) {
    console.warn('Could not fetch server Supabase config:', err);
  }
  const local = getStoredSupabaseConfig();
  return {
    configured: local.isConfigured,
    supabaseUrl: local.supabaseUrl,
    supabaseAnonKey: local.supabaseAnonKey,
    hasServerServiceKey: false
  };
}

export async function saveSupabaseConfig(url: string, anonKey: string, _serviceKey?: string) {
  const cleanUrl = url.trim();
  const cleanAnon = anonKey.trim();

  localStorage.setItem(STORAGE_KEY_URL, cleanUrl);
  localStorage.setItem(STORAGE_KEY_ANON, cleanAnon);
  localStorage.setItem(STORAGE_KEY_MANUAL_OVERRIDE, 'true');
  localStorage.removeItem('autocraft_supabase_service_role_key');
  supabaseInstance = null; // reset instance so next get creates fresh client

  // Note: Server-side credentials (including SUPABASE_SERVICE_ROLE_KEY) are managed via server env vars.
  // Only sync public URL/anon key if an admin server endpoint is explicitly configured.
  try {
    const res = await fetch(getApiUrl('/api/supabase/config'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supabaseUrl: cleanUrl,
        supabaseAnonKey: cleanAnon
      })
    });
    if (res.ok) {
      await res.json().catch(() => null);
    }
  } catch (err) {
    console.warn('Failed to sync Supabase config to server:', err);
  }
}

export function clearSupabaseConfig() {
  localStorage.removeItem(STORAGE_KEY_URL);
  localStorage.removeItem(STORAGE_KEY_ANON);
  localStorage.removeItem(STORAGE_KEY_MANUAL_OVERRIDE);
  localStorage.removeItem('autocraft_supabase_service_role_key');
  supabaseInstance = null;
}

/**
 * Utility to convert base64 data URL to Blob and upload to Supabase Storage bucket ('job-attachments').
 * Replaces large base64 strings with lightweight public CDN URLs to drastically lower database egress & payload size!
 */
export async function uploadBase64ToSupabaseStorage(
  base64DataUrl: string,
  folderName: string = 'checkin-photos',
  fileNamePrefix: string = 'photo'
): Promise<string | null> {
  if (!base64DataUrl || !base64DataUrl.startsWith('data:image')) {
    return null;
  }

  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const parts = base64DataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    const blob = new Blob([u8arr], { type: mimeType });

    const ext = mimeType.split('/')[1] || 'jpg';
    const filePath = `${folderName}/${fileNamePrefix}_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;

    const { data, error } = await client.storage
      .from('job-attachments')
      .upload(filePath, blob, {
        cacheControl: '3600',
        upsert: true,
        contentType: mimeType
      });

    if (error) {
      console.warn('[STORAGE_UPLOAD] Supabase storage upload warning:', error.message);
      return null;
    }

    const { data: publicUrlData } = client.storage.from('job-attachments').getPublicUrl(filePath);
    if (publicUrlData && publicUrlData.publicUrl) {
      console.log('[STORAGE_UPLOAD] Uploaded base64 photo to Supabase Storage CDN URL:', publicUrlData.publicUrl);
      return publicUrlData.publicUrl;
    }
  } catch (err) {
    console.warn('[STORAGE_UPLOAD] Exception uploading base64 to Supabase Storage:', err);
  }

  return null;
}

/**
 * Sync employee profile and login credentials directly to Supabase Auth & Database
 */
export async function triggerPostSignUpHook(
  authUser: any
): Promise<{ success: boolean; employee?: Employee; message?: string }> {
  try {
    const res = await fetch(getApiUrl('/api/supabase/auth/post-signup-hook'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user: authUser
      })
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data) return data;
    }
  } catch (err: any) {
    console.warn('Post-signup hook API failed:', err);
  }

  return { success: false, message: 'Could not push signed-up user to employees table' };
}

export async function signUpAndSyncEmployee(
  payload: {
    email: string;
    password: string;
    name?: string;
    role?: string;
    phone?: string;
    specializedTeam?: string;
    workshopId?: string;
    cityName?: string;
  }
): Promise<{ success: boolean; user?: any; employee?: Employee; message?: string; error?: string }> {
  try {
    const res = await fetch(getApiUrl('/api/supabase/auth/signup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data) return data;
    }
    const errData = await res.json().catch(() => ({}));
    return { success: false, error: errData.error || 'Signup request failed' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function syncEmployeeToSupabaseAuth(
  employee: Employee,
  newPassword?: string,
  action: 'create' | 'update' | 'delete' = 'update'
): Promise<{ success: boolean; authSynced?: boolean; employee?: Employee; message?: string; error?: string }> {
  // Primary path: Supabase Edge Function (works identically on Vercel, Android APK, iOS, and localhost)
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data: sessionData } = await client.auth.getSession();
      if (sessionData?.session?.access_token) {
        const { data, error } = await client.functions.invoke('manage-employee', {
          body: {
            action,
            employee,
            newPassword: newPassword || undefined,
          },
        });
        if (data && typeof data === 'object' && 'success' in data) {
          return {
            success: Boolean((data as any).success),
            authSynced: Boolean((data as any).authSynced),
            employee: (data as any).employee,
            message: (data as any).message,
            error: (data as any).error,
          };
        }
        if (error) {
          // Extract real JSON error message from FunctionsHttpError if available
          let msg = error.message || 'Edge Function request failed';
          const ctx: any = (error as any).context;
          if (ctx && typeof ctx.json === 'function') {
            const errJson = await ctx.json().catch(() => null);
            if (errJson?.error) msg = errJson.error;
          }
          return { success: false, authSynced: false, error: msg, message: msg };
        }
      }
    } catch (fnErr: any) {
      console.warn('[MANAGE_EMPLOYEE] Edge Function invoke error:', fnErr);
    }
  }

  // Secondary path: self-hosted Express server (only when running server.ts locally/VPS)
  try {
    const res = await fetch(getApiUrl('/api/supabase/admin/sync-user'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        employee,
        newPassword
      })
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && (data.message || data.error || data.success !== undefined)) {
        return {
          success: Boolean(data.success),
          authSynced: Boolean(data.authSynced),
          message: data.message || data.error,
          error: data.success ? undefined : (data.error || data.message)
        };
      }
    }
  } catch (err: any) {
    console.warn('Server sync endpoint exception:', err);
  }

  return {
    success: false,
    authSynced: false,
    error: 'Please sign in with an Admin or Manager Supabase account to save staff to the database.',
    message: 'Failed to sync employee to Supabase.'
  };
}

/**
 * Authenticate via backend server or Supabase Auth (no hardcoded passwords or plaintext table scans)
 */
export async function authenticateViaSupabase(
  identifier: string,
  password?: string
): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  if (!password || !password.trim()) {
    return { success: false, error: 'Password required' };
  }

  // Try server endpoint first (uses server-side env credentials only)
  try {
    const res = await fetch(getApiUrl('/api/supabase/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier,
        password
      })
    });

    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.success && data.user) {
        return { success: true, user: data.user };
      }
      if (data && data.error) {
        return { success: false, error: data.error };
      }
    }
  } catch (err: any) {
    console.warn('[AUTH_TRACE] Supabase login API fetch error, checking client Supabase Auth:', err);
  }

  // Direct Supabase Auth sign-in fallback (strictly via Supabase Auth, never plaintext employees scan)
  const client = getSupabaseClient();
  if (!client) {
    return {
      success: false,
      error: 'Database not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Vercel and redeploy.'
    };
  }

  try {
    const cleanId = identifier.trim().toLowerCase();
    const candidateEmails = cleanId.includes('@')
      ? [cleanId]
      : [`${cleanId}@fixocar.com`, `${cleanId}@workshop.fixocar.com`];

    let lastError: string | undefined;
    for (const candidateEmail of candidateEmails) {
      const { data: authData, error: authErr } = await client.auth.signInWithPassword({
        email: candidateEmail,
        password
      });

      if (!authErr && authData.user) {
        const appMeta = authData.user.app_metadata || {};
        const userMeta = authData.user.user_metadata || {};
        const verifiedUser: AuthUser = {
          id: appMeta.employee_id || authData.user.id,
          name: userMeta.name || candidateEmail.split('@')[0],
          loginId: userMeta.login_id || authData.user.email || candidateEmail,
          email: authData.user.email || candidateEmail,
          // Authorization role must come from trusted app_metadata, never user-editable user_metadata
          role: appMeta.role || 'MECHANIC',
          workshopId: appMeta.workshop_id || undefined,
          workshopName: appMeta.workshop_name || undefined,
          cityId: appMeta.city_id || undefined,
          cityName: appMeta.city_name || undefined,
          userType: 'EMPLOYEE'
        };
        return {
          success: true,
          user: verifiedUser
        };
      }

      if (authErr?.message) {
        lastError = authErr.message;
        // Stop early on non-credential errors (e.g. invalid API key, network/quota)
        if (!authErr.message.toLowerCase().includes('invalid login credentials')) {
          break;
        }
      }
    }

    return {
      success: false,
      error: lastError || 'Invalid login ID or password. Please verify credentials.'
    };
  } catch (clientAuthErr: any) {
    console.warn('[AUTH_TRACE] Client direct Supabase Auth exception:', clientAuthErr);
    return {
      success: false,
      error: clientAuthErr?.message || 'Unable to reach Supabase authentication service.'
    };
  }
}

/**
 * Bulk sync all employees to Supabase Auth & Database
 */
export async function syncAllEmployeesToSupabase(
  employees: Employee[]
): Promise<{ total: number; dbSynced: number; authSynced: number; messages: string[] }> {
  let dbSynced = 0;
  let authSynced = 0;
  const messages: string[] = [];

  for (const emp of employees) {
    try {
      const res = await syncEmployeeToSupabaseAuth(emp, emp.password, 'update');
      if (res.success) {
        dbSynced++;
      }
      if (res.authSynced) {
        authSynced++;
      }
      if (res.message) {
        messages.push(`${emp.name}: ${res.message}`);
      }
    } catch (err: any) {
      messages.push(`${emp.name}: Failed (${err.message})`);
    }
  }

  return { total: employees.length, dbSynced, authSynced, messages };
}

export interface SupabaseSyncDiagnostic {
  success: boolean;
  timestamp: string;
  isConfigured: boolean;
  hasServiceRoleKey: boolean;
  canQueryAuthUsers: boolean;
  localEmployeesCount: number;
  dbEmployeesCount: number;
  authUsersCount: number;
  syncedCount: number;
  unsyncedCount: number;
  matchedAccounts: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    authUserId: string;
    lastSignIn: string;
    emailConfirmed: boolean;
  }>;
  missingInAuth: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    inDatabaseTable: boolean;
  }>;
  warnings: string[];
  recommendations: string[];
  error?: string;
}

/**
 * Diagnostic utility function to verify if Supabase 'auth.users' table
 * is correctly in sync with local 'employees' data after signup/modifications.
 */
export async function diagnoseSupabaseAuthSync(
  localEmployees: Employee[] = []
): Promise<SupabaseSyncDiagnostic> {
  const config = getStoredSupabaseConfig();

  try {
    const res = await fetch(getApiUrl('/api/supabase/admin/diagnose-sync'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localEmployees
      })
    });

    if (res.ok) {
      const data = await res.json();
      return data;
    }
  } catch (err: any) {
    console.warn('Backend diagnostic endpoint error:', err);
  }

  // Fallback client-side diagnostic check if API endpoint fails
  const client = getSupabaseClient();
  const warnings: string[] = [];
  const recommendations: string[] = [];

  if (!config.isConfigured || !client) {
    return {
      success: false,
      timestamp: new Date().toISOString(),
      isConfigured: false,
      hasServiceRoleKey: false,
      canQueryAuthUsers: false,
      localEmployeesCount: localEmployees.length,
      dbEmployeesCount: 0,
      authUsersCount: 0,
      syncedCount: 0,
      unsyncedCount: localEmployees.length,
      matchedAccounts: [],
      missingInAuth: localEmployees.map(e => ({
        id: e.id,
        name: e.name,
        email: e.email || `${e.loginId || e.id}@workshop.fixocar.com`,
        role: e.role,
        inDatabaseTable: false
      })),
      warnings: ['Supabase URL and Anon Key are not configured.'],
      recommendations: ['Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (and SUPABASE_SERVICE_ROLE_KEY on the server).']
    };
  }

  let dbEmployeesCount = 0;
  try {
    const { data } = await client.from('employees').select('id');
    dbEmployeesCount = data?.length || 0;
  } catch {
    warnings.push('Could not query public.employees table.');
  }

  warnings.push('Backend diagnostic endpoint unavailable. Checking auth.users requires server-side SUPABASE_SERVICE_ROLE_KEY.');
  recommendations.push('Ensure SUPABASE_SERVICE_ROLE_KEY is configured in the backend server environment.');

  return {
    success: true,
    timestamp: new Date().toISOString(),
    isConfigured: true,
    hasServiceRoleKey: false,
    canQueryAuthUsers: false,
    localEmployeesCount: localEmployees.length,
    dbEmployeesCount,
    authUsersCount: 0,
    syncedCount: 0,
    unsyncedCount: localEmployees.length,
    matchedAccounts: [],
    missingInAuth: localEmployees.map(e => ({
      id: e.id,
      name: e.name,
      email: e.email || `${e.loginId || e.id}@workshop.fixocar.com`,
      role: e.role,
      inDatabaseTable: true
    })),
    warnings,
    recommendations
  };
}

