import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ADMIN_ROLES = new Set(["SUPER_ADMIN", "ADMIN"]);
const WORKSHOP_ASSIGNABLE_ROLES = new Set([
  "SERVICE_ADVISOR",
  "MECHANIC",
  "DENTER",
  "PAINTER",
  "DELIVERY_BOY",
]);
const ALL_STAFF_ROLES = new Set([
  "SUPER_ADMIN",
  "ADMIN",
  "FLOOR_MANAGER",
  ...WORKSHOP_ASSIGNABLE_ROLES,
]);

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return json({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const authHeader = req.headers.get("Authorization") || "";

    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      return json({ success: false, error: "Edge Function missing Supabase env configuration." }, 500);
    }

    if (!authHeader.startsWith("Bearer ")) {
      return json({ success: false, error: "Authentication required." }, 401);
    }

    const token = authHeader.replace("Bearer ", "").trim();
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerData, error: callerErr } = await userClient.auth.getUser(token);
    if (callerErr || !callerData?.user) {
      return json({ success: false, error: "Invalid or expired session token." }, 401);
    }

    const callerMeta = callerData.user.app_metadata || {};
    const callerRole = String(callerMeta.role || "").toUpperCase();
    const callerWorkshopId = callerMeta.workshop_id ? String(callerMeta.workshop_id) : null;

    const isAdmin = ADMIN_ROLES.has(callerRole);
    const isSuperAdmin = callerRole === "SUPER_ADMIN";
    const isManager = callerRole === "FLOOR_MANAGER";

    if (!isAdmin && !isManager) {
      return json({ success: false, error: "Forbidden: only Admins and Managers can manage staff." }, 403);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action || "upsert").toLowerCase();
    const emp = payload?.employee || {};
    const newPassword = typeof payload?.newPassword === "string" ? payload.newPassword.trim() : "";

    const empId = String(emp.id || "").trim() || `emp-${crypto.randomUUID().slice(0, 8)}`;
    const email = String(emp.email || emp.loginId || "").trim().toLowerCase();
    const name = String(emp.name || "").trim();
    const phone = String(emp.phone || "").trim();
    const role = String(emp.role || "MECHANIC").toUpperCase();
    let workshopId = emp.workshopId ? String(emp.workshopId).trim() : null;
    const workshopName = emp.workshopName ? String(emp.workshopName).trim() : null;
    const cityId = emp.cityId ? String(emp.cityId).trim() : null;
    const cityName = emp.cityName ? String(emp.cityName).trim() : null;
    const specializedTeam = String(emp.specializedTeam || "Mechanical").trim();
    const employmentType = emp.employmentType === "CONTRACT" ? "CONTRACT" : "PAYROLL";
    const baseSalary = Number(emp.baseSalary) || 0;
    const status = String(emp.status || "AVAILABLE").trim();

    if (action === "delete") {
      if (!isAdmin) {
        return json({ success: false, error: "Only Admins can delete employees." }, 403);
      }
      if (!emp.id) {
        return json({ success: false, error: "employee.id is required for delete." }, 400);
      }

      // Prevent removing SUPER_ADMIN unless caller is SUPER_ADMIN
      const { data: existingEmp } = await adminClient
        .from("employees")
        .select("id, email, role")
        .eq("id", emp.id)
        .maybeSingle();

      if (existingEmp?.role === "SUPER_ADMIN" && !isSuperAdmin) {
        return json({ success: false, error: "Only a Super Admin can delete another Super Admin." }, 403);
      }

      const targetEmail = (email || existingEmp?.email || "").toLowerCase();
      if (targetEmail) {
        const { data: listData } = await adminClient.auth.admin.listUsers({ perPage: 200 });
        const authUser = listData?.users?.find(
          (u) => u.email?.toLowerCase() === targetEmail || u.app_metadata?.employee_id === emp.id
        );
        if (authUser) {
          await adminClient.auth.admin.deleteUser(authUser.id);
        }
      }

      const { error: delErr } = await adminClient.from("employees").delete().eq("id", emp.id);
      if (delErr) {
        return json({ success: false, error: `Failed to delete employee: ${delErr.message}` }, 400);
      }
      return json({ success: true, id: emp.id, authSynced: true, message: "Employee removed from database & Auth." });
    }

    // CREATE / UPDATE validation
    if (!name || !email || !email.includes("@")) {
      return json({ success: false, error: "Name and a valid work email address are required." }, 400);
    }
    if (!ALL_STAFF_ROLES.has(role)) {
      return json({ success: false, error: `Invalid role: ${role}` }, 400);
    }
    if (role === "SUPER_ADMIN" && !isSuperAdmin) {
      return json({ success: false, error: "Only a Super Admin can assign the SUPER_ADMIN role." }, 403);
    }

    if (isManager) {
      if (!callerWorkshopId) {
        return json({ success: false, error: "Your manager account is not linked to a workshop." }, 403);
      }
      if (!WORKSHOP_ASSIGNABLE_ROLES.has(role)) {
        return json({ success: false, error: "Managers can only assign workshop roles (Service Advisor, Mechanic, Denter, Painter, Delivery)." }, 403);
      }
      workshopId = callerWorkshopId;

      if (action === "update" && emp.id) {
        const { data: targetRow } = await adminClient
          .from("employees")
          .select("workshop_id, role")
          .eq("id", emp.id)
          .maybeSingle();
        if (targetRow && (targetRow.workshop_id !== callerWorkshopId || ADMIN_ROLES.has(targetRow.role))) {
          return json({ success: false, error: "Managers can only edit non-admin staff inside their own workshop." }, 403);
        }
      }
    }

    // 1. Upsert public.employees first (source of truth for directory)
    const dbRecord = {
      id: empId,
      name,
      role,
      phone: phone || "N/A",
      email,
      specialized_team: specializedTeam,
      status,
      active_jobs_count: Number(emp.activeJobsCount) || 0,
      avatar_url: emp.avatarUrl || null,
      login_id: email,
      password_hash: null, // never store plaintext passwords
      base_salary: baseSalary,
      employment_type: employmentType,
      city_id: cityId || null,
      city_name: cityName || null,
      workshop_id: role === "SUPER_ADMIN" && !workshopId ? null : workshopId,
      workshop_name: role === "SUPER_ADMIN" && !workshopId ? "Global Oversight (All Hubs)" : workshopName,
      updated_at: new Date().toISOString(),
    };

    const { data: savedRow, error: dbErr } = await adminClient
      .from("employees")
      .upsert(dbRecord, { onConflict: "id" })
      .select()
      .single();

    if (dbErr) {
      return json({ success: false, error: `Database save failed: ${dbErr.message}` }, 400);
    }

    // 2. Sync Supabase Auth (auth.users) with trusted app_metadata claims
    let authSynced = false;
    let authMessage = "Saved to database table.";

    const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({ perPage: 200 });
    if (listErr) {
      return json({
        success: true,
        authSynced: false,
        employee: savedRow,
        message: `Saved to database, but Auth lookup failed: ${listErr.message}`,
      });
    }

    const existingAuthUser = listData?.users?.find(
      (u) => u.email?.toLowerCase() === email || u.app_metadata?.employee_id === empId
    );

    const appMetadata = {
      employee_id: empId,
      role,
      workshop_id: dbRecord.workshop_id,
      workshop_name: dbRecord.workshop_name,
      city_id: dbRecord.city_id,
      city_name: dbRecord.city_name,
      employment_type: employmentType,
    };
    const userMetadata = {
      name,
      phone,
      specialized_team: specializedTeam,
      login_id: email,
    };

    if (existingAuthUser) {
      const updateAttrs: Record<string, unknown> = {
        email,
        email_confirm: true,
        app_metadata: appMetadata,
        user_metadata: userMetadata,
      };
      if (newPassword.length >= 6) {
        updateAttrs.password = newPassword;
      }
      const { error: updErr } = await adminClient.auth.admin.updateUserById(
        existingAuthUser.id,
        updateAttrs
      );
      if (updErr) {
        authMessage = `Saved to database, but Auth update failed: ${updErr.message}`;
      } else {
        authSynced = true;
        authMessage = newPassword.length >= 6
          ? "Saved & Auth password/role updated."
          : "Saved & Auth profile/role synced.";
      }
    } else if (newPassword.length >= 6) {
      const { error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password: newPassword,
        email_confirm: true,
        app_metadata: appMetadata,
        user_metadata: userMetadata,
      });
      if (createErr) {
        authMessage = `Saved to database, but Auth account failed: ${createErr.message}`;
      } else {
        authSynced = true;
        authMessage = "Saved & login account created in Supabase Auth.";
      }
    } else {
      authMessage = "Saved to database. Enter a password (6+ chars) to create their login account.";
    }

    return json({
      success: true,
      id: empId,
      authSynced,
      employee: {
        id: savedRow.id,
        name: savedRow.name,
        role: savedRow.role,
        phone: savedRow.phone,
        email: savedRow.email,
        specializedTeam: savedRow.specialized_team,
        status: savedRow.status,
        activeJobsCount: savedRow.active_jobs_count || 0,
        avatarUrl: savedRow.avatar_url || undefined,
        loginId: savedRow.login_id,
        baseSalary: Number(savedRow.base_salary) || 0,
        employmentType: savedRow.employment_type || "PAYROLL",
        cityId: savedRow.city_id || undefined,
        cityName: savedRow.city_name || undefined,
        workshopId: savedRow.workshop_id || undefined,
        workshopName: savedRow.workshop_name || undefined,
      },
      message: authMessage,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ success: false, error: message }, 500);
  }
});
