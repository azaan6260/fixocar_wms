-- AutoCraft / FixoCar Workshop Management System - Complete Executable SQL Schema
-- Run this script in the Supabase SQL Editor (https://app.supabase.com/project/_/sql)

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ==========================================
-- 1. ENUM TYPES
-- ==========================================
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM (
      'SUPER_ADMIN', 'ADMIN', 'FLOOR_MANAGER', 'SERVICE_ADVISOR', 'MECHANIC', 
      'PAINTER', 'DENTER', 'DELIVERY_BOY', 'AC_SPECIALIST', 'ELECTRICIAN', 'TIRE_SPECIALIST',
      'VENDOR', 'CUSTOMER'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE vendor_category AS ENUM (
      'PARTS_SUPPLIER', 'LUBRICANT_SUPPLIER', 'OUTSOURCE_WORKSHOP', 'GENERAL'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE job_card_status AS ENUM (
      'CREATED', 'PDI_IN_PROGRESS', 'AWAITING_CUSTOMER_APPROVAL', 'APPROVAL_PENDING', 
      'IN_PROGRESS', 'WORK_COMPLETED', 'QUALITY_CHECK_PENDING', 'QUALITY_CHECK_PASSED', 
      'READY_FOR_DELIVERY', 'INVOICED', 'DELIVERED', 'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE task_status AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE task_category AS ENUM (
      'MECHANICAL', 'DENTING', 'PAINT', 'SUBLET_VENDOR', 'WASHING', 'INSPECTION', 'PARTS', 'ACCESSORIES'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
    CREATE TYPE delivery_status AS ENUM (
      'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'
    );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- ==========================================
-- 2. MASTER LOCATION TABLES (CITIES & WORKSHOPS)
-- ==========================================
CREATE TABLE IF NOT EXISTS public.cities (
  id text NOT NULL,
  name text NOT NULL,
  state text NOT NULL,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT cities_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.workshops (
  id text NOT NULL,
  city_id text NOT NULL,
  city_name text NOT NULL,
  name text NOT NULL,
  code text NOT NULL DEFAULT 'WS',
  address text NOT NULL,
  gstin text,
  phone text,
  is_cars24_partner boolean DEFAULT false,
  manager_name text,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT workshops_pkey PRIMARY KEY (id),
  CONSTRAINT workshops_city_id_fkey FOREIGN KEY (city_id) REFERENCES public.cities(id) ON DELETE CASCADE
);

-- Migrations for existing workshops table
ALTER TABLE public.workshops ADD COLUMN IF NOT EXISTS is_cars24_partner boolean DEFAULT false;
ALTER TABLE public.workshops ADD COLUMN IF NOT EXISTS manager_name text;
ALTER TABLE public.workshops ADD COLUMN IF NOT EXISTS code text DEFAULT 'WS';

-- ==========================================
-- 3. EMPLOYEES & VENDORS
-- ==========================================
CREATE TABLE IF NOT EXISTS public.employees (
  id text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'MECHANIC'::text,
  phone text NOT NULL,
  email text UNIQUE,
  specialized_team text NOT NULL,
  status text NOT NULL DEFAULT 'AVAILABLE'::text,
  active_jobs_count integer DEFAULT 0,
  avatar_url text,
  login_id text,
  password_hash text,
  base_salary numeric DEFAULT 0,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  employment_type text DEFAULT 'PAYROLL'::text,
  city_id text,
  city_name text,
  workshop_id text,
  workshop_name text,
  CONSTRAINT employees_pkey PRIMARY KEY (id),
  CONSTRAINT fk_employees_city FOREIGN KEY (city_id) REFERENCES public.cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_employees_workshop FOREIGN KEY (workshop_id) REFERENCES public.workshops(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.vendors (
  id text NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'PARTS_SUPPLIER'::text,
  contact_person text NOT NULL,
  phone text NOT NULL,
  email text,
  address text,
  outstanding_balance numeric DEFAULT 0,
  rating numeric DEFAULT 5.0,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT vendors_pkey PRIMARY KEY (id)
);

-- ==========================================
-- 4. MASTER DATA (STANDARD JOBS, VEHICLE PANELS & CAR MODELS)
-- ==========================================
CREATE TABLE IF NOT EXISTS public.standard_jobs (
  id text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  hsn_sac_code text DEFAULT '998729'::text,
  default_price numeric DEFAULT 0,
  estimated_hours numeric DEFAULT 1.0,
  gst_rate numeric DEFAULT 18.0,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  retail_price numeric DEFAULT 0,
  cars24_price numeric DEFAULT 0,
  is_contract_basis boolean DEFAULT false,
  painter_payout numeric DEFAULT 0,
  denter_payout numeric DEFAULT 0,
  contractor_payout numeric DEFAULT 0,
  description text,
  requires_customer_approval boolean DEFAULT false,
  panel_key text,
  panel_name_en text,
  paint_scope text,
  retail_partial_price numeric DEFAULT 0,
  cars24_partial_price numeric DEFAULT 0,
  retail_inside_price numeric DEFAULT 0,
  cars24_inside_price numeric DEFAULT 0,
  retail_full_outer_inside_price numeric DEFAULT 0,
  cars24_full_outer_inside_price numeric DEFAULT 0,
  retail_painter_payout numeric DEFAULT 0,
  retail_denter_payout numeric DEFAULT 0,
  retail_contractor_payout numeric DEFAULT 0,
  cars24_painter_payout numeric DEFAULT 0,
  cars24_denter_payout numeric DEFAULT 0,
  cars24_contractor_payout numeric DEFAULT 0,
  CONSTRAINT standard_jobs_pkey PRIMARY KEY (id)
);

-- Idempotent migrations for standard_jobs
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS panel_key text;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS panel_name_en text;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS paint_scope text;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_partial_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_partial_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_inside_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_inside_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_full_outer_inside_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_full_outer_inside_price numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_painter_payout numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_denter_payout numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS retail_contractor_payout numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_painter_payout numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_denter_payout numeric DEFAULT 0;
ALTER TABLE public.standard_jobs ADD COLUMN IF NOT EXISTS cars24_contractor_payout numeric DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.vehicle_panels (
  id text NOT NULL,
  code text NOT NULL,
  name_en text NOT NULL,
  name_hi text NOT NULL,
  standard_job_id text,
  cars24_standard_job_id text,
  view text NOT NULL,
  svg_shape jsonb NOT NULL,
  label_pos jsonb NOT NULL,
  badge_pos jsonb,
  default_price numeric DEFAULT 0,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT vehicle_panels_pkey PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.car_models (
  id text NOT NULL,
  make text NOT NULL,
  model text NOT NULL,
  category text NOT NULL,
  fuel_types jsonb DEFAULT '["Petrol"]'::jsonb,
  variants jsonb DEFAULT '[]'::jsonb,
  engine_oil_spec text,
  coolant_spec text,
  recommended_psi text,
  notes text,
  is_popular boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT car_models_pkey PRIMARY KEY (id)
);

-- ==========================================
-- 5. INVENTORY & WORKSHOP EXPENSES
-- ==========================================
CREATE TABLE IF NOT EXISTS public.inventory_items (
  id text NOT NULL,
  name text NOT NULL,
  part_number text,
  category text NOT NULL,
  stock_quantity integer DEFAULT 0,
  unit text NOT NULL DEFAULT 'Pcs'::text,
  min_stock_alert integer DEFAULT 5,
  unit_cost numeric DEFAULT 0,
  selling_price numeric DEFAULT 0,
  supplier_vendor_id text,
  supplier_vendor_name text,
  shelf_location text,
  workshop_id text,
  workshop_name text,
  last_restocked_at timestamp with time zone DEFAULT now(),
  CONSTRAINT inventory_items_pkey PRIMARY KEY (id),
  CONSTRAINT inventory_items_supplier_vendor_id_fkey FOREIGN KEY (supplier_vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL,
  CONSTRAINT fk_inventory_workshop FOREIGN KEY (workshop_id) REFERENCES public.workshops(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.workshop_expenses (
  id text NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  amount numeric NOT NULL CHECK (amount >= 0::numeric),
  date date NOT NULL DEFAULT CURRENT_DATE,
  workshop_id text,
  workshop_name text,
  payment_mode text NOT NULL DEFAULT 'UPI'::text,
  paid_by_name text NOT NULL,
  vendor_name text,
  receipt_number text,
  notes text,
  is_approved boolean DEFAULT true,
  approved_by_name text,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT workshop_expenses_pkey PRIMARY KEY (id),
  CONSTRAINT workshop_expenses_workshop_id_fkey FOREIGN KEY (workshop_id) REFERENCES public.workshops(id) ON DELETE SET NULL
);

-- ==========================================
-- 6. JOB CARDS & AUDIT HISTORY
-- ==========================================
CREATE TABLE IF NOT EXISTS public.job_cards (
  id text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  estimated_completion_date timestamp with time zone,
  registration_number text NOT NULL,
  vehicle_make text NOT NULL,
  vehicle_model text NOT NULL,
  vehicle_year integer,
  vehicle_color text,
  vehicle_vin text,
  fuel_level integer DEFAULT 50,
  mileage integer DEFAULT 0,
  vehicle_photo_url text,
  customer_id text,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  customer_email text,
  customer_address text,
  status text NOT NULL DEFAULT 'CREATED'::text,
  service_type text NOT NULL DEFAULT 'CUSTOM_REPAIR'::text,
  package_name text,
  floor_manager_id text,
  floor_manager_name text,
  discount numeric DEFAULT 0,
  tax_rate numeric DEFAULT 18.0,
  advance_paid numeric DEFAULT 0,
  qc_passed boolean DEFAULT false,
  qc_notes text,
  qc_passed_at timestamp with time zone,
  pickup_requested boolean DEFAULT false,
  delivery_requested boolean DEFAULT false,
  delivery_record_id text,
  notes text,
  is_urgent boolean DEFAULT false,
  is_cars24 boolean DEFAULT false,
  cars24_ref_no text,
  city_id text,
  city_name text,
  workshop_id text,
  workshop_name text,
  qc_checklist jsonb DEFAULT '[]'::jsonb,
  comments jsonb DEFAULT '[]'::jsonb,
  invoice_number text,
  invoice_date date,
  workshop_gstin text,
  customer_gstin text,
  custom_item_tax_rates jsonb DEFAULT '{}'::jsonb,
  vehicle_variant text,
  fuel_type text DEFAULT 'Petrol'::text,
  engine_oil_spec text,
  CONSTRAINT job_cards_pkey PRIMARY KEY (id),
  CONSTRAINT job_cards_floor_manager_id_fkey FOREIGN KEY (floor_manager_id) REFERENCES public.employees(id) ON DELETE SET NULL,
  CONSTRAINT fk_job_cards_city FOREIGN KEY (city_id) REFERENCES public.cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_job_cards_workshop FOREIGN KEY (workshop_id) REFERENCES public.workshops(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.job_card_history (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_card_id text NOT NULL,
  previous_status text,
  new_status text NOT NULL,
  action_type text NOT NULL DEFAULT 'STATUS_CHANGE'::text,
  changed_by_id text,
  changed_by_name text DEFAULT 'System'::text,
  changed_by_role user_role,
  notes text,
  metadata jsonb,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT job_card_history_pkey PRIMARY KEY (id),
  CONSTRAINT job_card_history_job_card_id_fkey FOREIGN KEY (job_card_id) REFERENCES public.job_cards(id) ON DELETE CASCADE
);

-- Idempotent migrations to convert existing columns from job_card_status enum to text
ALTER TABLE public.job_cards ALTER COLUMN status TYPE text USING status::text;
ALTER TABLE public.job_cards ALTER COLUMN status SET DEFAULT 'CREATED'::text;
ALTER TABLE public.job_card_history ALTER COLUMN previous_status TYPE text USING previous_status::text;
ALTER TABLE public.job_card_history ALTER COLUMN new_status TYPE text USING new_status::text;

-- Idempotent migrations to convert remaining enum columns to text
ALTER TABLE public.employees ALTER COLUMN role TYPE text USING role::text;
ALTER TABLE public.employees ALTER COLUMN role SET DEFAULT 'MECHANIC'::text;
ALTER TABLE public.job_card_history ALTER COLUMN changed_by_role TYPE text USING changed_by_role::text;
ALTER TABLE public.vendors ALTER COLUMN category TYPE text USING category::text;
ALTER TABLE public.vendors ALTER COLUMN category SET DEFAULT 'PARTS_SUPPLIER'::text;
ALTER TABLE public.job_tasks ALTER COLUMN status TYPE text USING status::text;
ALTER TABLE public.job_tasks ALTER COLUMN status SET DEFAULT 'PENDING'::text;
ALTER TABLE public.delivery_records ALTER COLUMN status TYPE text USING status::text;
ALTER TABLE public.delivery_records ALTER COLUMN status SET DEFAULT 'ASSIGNED'::text;

-- ==========================================
-- 7. JOB TASKS & REQUISITIONS
-- ==========================================
CREATE TABLE IF NOT EXISTS public.job_tasks (
  id text NOT NULL,
  job_card_id text NOT NULL,
  title text NOT NULL,
  category text NOT NULL DEFAULT 'MECHANICAL'::text,
  assigned_to_id text,
  assigned_to_name text,
  assigned_type text NOT NULL DEFAULT 'EMPLOYEE'::text,
  estimated_cost numeric DEFAULT 0,
  customer_price numeric DEFAULT 0,
  status text DEFAULT 'PENDING'::text,
  requires_customer_approval boolean DEFAULT false,
  is_customer_approved boolean,
  rejection_reason text,
  notes text,
  completed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now(),
  standard_job_id text,
  is_contract_basis boolean DEFAULT false,
  contractor_payout numeric DEFAULT 0,
  painter_payout numeric DEFAULT 0,
  denter_payout numeric DEFAULT 0,
  paired_denter_id text,
  paired_denter_name text,
  is_additional_work boolean DEFAULT false,
  additional_work_requested_by text,
  additional_work_requested_at timestamp with time zone,
  approval_status text,
  parts_list jsonb DEFAULT '[]'::jsonb,
  requisitions jsonb DEFAULT '[]'::jsonb,
  concerns jsonb DEFAULT '[]'::jsonb,
  CONSTRAINT job_tasks_pkey PRIMARY KEY (id),
  CONSTRAINT job_tasks_job_card_id_fkey FOREIGN KEY (job_card_id) REFERENCES public.job_cards(id) ON DELETE CASCADE,
  CONSTRAINT job_tasks_paired_denter_id_fkey FOREIGN KEY (paired_denter_id) REFERENCES public.employees(id) ON DELETE SET NULL
);

-- Idempotent migration to convert existing columns from task_category enum to text
ALTER TABLE public.job_tasks ALTER COLUMN category TYPE text USING category::text;
ALTER TABLE public.job_tasks ALTER COLUMN category SET DEFAULT 'MECHANICAL'::text;


-- ==========================================
-- 8. LOGISTICS, PURCHASING & VEHICLE CHECK-INS
-- ==========================================
CREATE TABLE IF NOT EXISTS public.delivery_records (
  id text NOT NULL,
  job_card_id text NOT NULL,
  vehicle_reg text NOT NULL,
  customer_name text NOT NULL,
  customer_phone text NOT NULL,
  delivery_boy_id text,
  delivery_boy_name text,
  delivery_boy_phone text,
  type text NOT NULL DEFAULT 'DELIVERY'::text,
  pickup_address text,
  delivery_address text,
  status text DEFAULT 'ASSIGNED'::text,
  total_amount_due numeric DEFAULT 0,
  payment_status text DEFAULT 'PENDING'::text,
  payment_method text,
  collected_at timestamp with time zone,
  current_lat numeric,
  current_lng numeric,
  destination_lat numeric,
  destination_lng numeric,
  eta_minutes integer DEFAULT 20,
  notes text,
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT delivery_records_pkey PRIMARY KEY (id),
  CONSTRAINT delivery_records_job_card_id_fkey FOREIGN KEY (job_card_id) REFERENCES public.job_cards(id) ON DELETE CASCADE,
  CONSTRAINT delivery_records_delivery_boy_id_fkey FOREIGN KEY (delivery_boy_id) REFERENCES public.employees(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id text NOT NULL,
  job_card_id text NOT NULL,
  vehicle_reg text NOT NULL,
  vendor_id text NOT NULL,
  vendor_name text NOT NULL,
  category text NOT NULL,
  item_description text NOT NULL,
  amount numeric NOT NULL,
  status text DEFAULT 'ISSUED'::text,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT purchase_orders_pkey PRIMARY KEY (id),
  CONSTRAINT purchase_orders_job_card_id_fkey FOREIGN KEY (job_card_id) REFERENCES public.job_cards(id) ON DELETE CASCADE,
  CONSTRAINT purchase_orders_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.vehicle_check_ins (
  id text NOT NULL DEFAULT ('GATE-'::text || (floor(EXTRACT(epoch FROM now())))::text),
  registration_number text NOT NULL,
  check_in_time timestamp with time zone DEFAULT now(),
  status text NOT NULL DEFAULT 'CHECKED_IN'::text CHECK (status = ANY (ARRAY['CHECKED_IN'::text, 'PDI_IN_PROGRESS'::text, 'IDLE_AWAITING_PI'::text, 'AWAITING_JOB_CARD'::text, 'JOB_CARD_CREATED'::text, 'INVOICED'::text, 'READY_PENDING_DISPATCH'::text, 'DELIVERED'::text, 'CHECKED_OUT'::text])),
  driver_photo_url text,
  workshop_id text,
  make text,
  model text,
  color text,
  fuel_level integer,
  mileage integer,
  is_cars24 boolean DEFAULT false,
  cars24_ref_no text,
  customer_name text,
  customer_phone text,
  check_in_driver_name text,
  check_in_driver_phone text,
  check_in_notes text,
  job_card_id text,
  check_out_time timestamp with time zone,
  check_out_driver_name text,
  check_out_driver_phone text,
  check_out_driver_photo_url text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  variant text,
  fuel_type text DEFAULT 'Petrol'::text,
  year integer,
  CONSTRAINT vehicle_check_ins_pkey PRIMARY KEY (id),
  CONSTRAINT vehicle_check_ins_job_card_id_fkey FOREIGN KEY (job_card_id) REFERENCES public.job_cards(id) ON DELETE SET NULL,
  CONSTRAINT fk_checkins_workshop FOREIGN KEY (workshop_id) REFERENCES public.workshops(id) ON DELETE SET NULL
);

-- ==========================================
-- 9. ATTENDANCE & PAYROLL
-- ==========================================
CREATE TABLE IF NOT EXISTS public.attendance_records (
  id text NOT NULL,
  employee_id text NOT NULL,
  date date NOT NULL,
  clock_in_time text,
  clock_out_time text,
  status text NOT NULL DEFAULT 'PRESENT'::text,
  clock_in_location text,
  clock_out_location text,
  photo_url text,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT attendance_records_pkey PRIMARY KEY (id),
  CONSTRAINT attendance_records_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.salary_records (
  id text NOT NULL,
  employee_id text NOT NULL,
  month text NOT NULL,
  base_salary numeric DEFAULT 0,
  deductions numeric DEFAULT 0,
  bonuses numeric DEFAULT 0,
  net_pay numeric DEFAULT 0,
  status text NOT NULL DEFAULT 'PENDING'::text,
  transfer_date timestamp with time zone,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT salary_records_pkey PRIMARY KEY (id),
  CONSTRAINT salary_records_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees(id) ON DELETE CASCADE
);

-- ==========================================
-- 10. INDEXES FOR FOREIGN KEYS & RLS LOOKUPS
-- ==========================================
CREATE INDEX IF NOT EXISTS idx_workshops_city_id ON public.workshops (city_id);
CREATE INDEX IF NOT EXISTS idx_employees_city_id ON public.employees (city_id);
CREATE INDEX IF NOT EXISTS idx_employees_workshop_id ON public.employees (workshop_id);
CREATE INDEX IF NOT EXISTS idx_employees_email ON public.employees (lower(email));
CREATE INDEX IF NOT EXISTS idx_inventory_items_vendor_id ON public.inventory_items (supplier_vendor_id);
CREATE INDEX IF NOT EXISTS idx_inventory_items_workshop_id ON public.inventory_items (workshop_id);
CREATE INDEX IF NOT EXISTS idx_workshop_expenses_workshop_id ON public.workshop_expenses (workshop_id);
CREATE INDEX IF NOT EXISTS idx_job_cards_floor_manager_id ON public.job_cards (floor_manager_id);
CREATE INDEX IF NOT EXISTS idx_job_cards_city_id ON public.job_cards (city_id);
CREATE INDEX IF NOT EXISTS idx_job_cards_workshop_id ON public.job_cards (workshop_id);
CREATE INDEX IF NOT EXISTS idx_job_cards_status ON public.job_cards (status);
CREATE INDEX IF NOT EXISTS idx_job_card_history_job_card_id ON public.job_card_history (job_card_id);
CREATE INDEX IF NOT EXISTS idx_job_tasks_job_card_id ON public.job_tasks (job_card_id);
CREATE INDEX IF NOT EXISTS idx_job_tasks_paired_denter_id ON public.job_tasks (paired_denter_id);
CREATE INDEX IF NOT EXISTS idx_delivery_records_job_card_id ON public.delivery_records (job_card_id);
CREATE INDEX IF NOT EXISTS idx_delivery_records_delivery_boy_id ON public.delivery_records (delivery_boy_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_job_card_id ON public.purchase_orders (job_card_id);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_vendor_id ON public.purchase_orders (vendor_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_check_ins_job_card_id ON public.vehicle_check_ins (job_card_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_check_ins_workshop_id ON public.vehicle_check_ins (workshop_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_employee_id ON public.attendance_records (employee_id);
CREATE INDEX IF NOT EXISTS idx_salary_records_employee_id ON public.salary_records (employee_id);

-- ==========================================
-- 11. PRIVATE AUTHZ HELPERS (read app_metadata only, never user_metadata)
-- ==========================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.current_app_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '');
$$;

CREATE OR REPLACE FUNCTION private.current_workshop_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT (SELECT auth.jwt() -> 'app_metadata' ->> 'workshop_id');
$$;

CREATE OR REPLACE FUNCTION private.current_employee_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT auth.jwt() -> 'app_metadata' ->> 'employee_id'),
    (SELECT auth.uid())::text
  );
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.current_app_role() IN ('SUPER_ADMIN', 'ADMIN');
$$;

CREATE OR REPLACE FUNCTION private.is_manager_or_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.current_app_role() IN ('SUPER_ADMIN', 'ADMIN', 'FLOOR_MANAGER', 'SERVICE_ADVISOR');
$$;

CREATE OR REPLACE FUNCTION private.has_workshop_access(target_workshop_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.is_admin()
    OR (
      private.current_app_role() <> ''
      AND target_workshop_id IS NOT NULL
      AND target_workshop_id = private.current_workshop_id()
    );
$$;

REVOKE EXECUTE ON FUNCTION private.current_app_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.current_workshop_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.current_employee_id() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.is_manager_or_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.has_workshop_access(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.current_app_role() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_workshop_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.current_employee_id() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_manager_or_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION private.has_workshop_access(text) TO authenticated;

-- ==========================================
-- 12. ENABLE ROW LEVEL SECURITY & LEAST-PRIVILEGE POLICIES
-- ==========================================
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workshops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.standard_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.car_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_card_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workshop_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_panels ENABLE ROW LEVEL SECURITY;

-- Drop legacy wide-open policies if present
DO $$ BEGIN
  DROP POLICY IF EXISTS "Public full access on cities" ON public.cities;
  DROP POLICY IF EXISTS "Public full access on workshops" ON public.workshops;
  DROP POLICY IF EXISTS "Public full access on employees" ON public.employees;
  DROP POLICY IF EXISTS "Public full access on vendors" ON public.vendors;
  DROP POLICY IF EXISTS "Public full access on standard_jobs" ON public.standard_jobs;
  DROP POLICY IF EXISTS "Public full access on car_models" ON public.car_models;
  DROP POLICY IF EXISTS "Public full access on inventory_items" ON public.inventory_items;
  DROP POLICY IF EXISTS "Public full access on job_cards" ON public.job_cards;
  DROP POLICY IF EXISTS "Public full access on job_card_history" ON public.job_card_history;
  DROP POLICY IF EXISTS "Public full access on job_tasks" ON public.job_tasks;
  DROP POLICY IF EXISTS "Public full access on delivery_records" ON public.delivery_records;
  DROP POLICY IF EXISTS "Public full access on purchase_orders" ON public.purchase_orders;
  DROP POLICY IF EXISTS "Public full access on vehicle_check_ins" ON public.vehicle_check_ins;
  DROP POLICY IF EXISTS "Public full access on workshop_expenses" ON public.workshop_expenses;
  DROP POLICY IF EXISTS "Public full access on attendance_records" ON public.attendance_records;
  DROP POLICY IF EXISTS "Public full access on salary_records" ON public.salary_records;
  DROP POLICY IF EXISTS "Public full access on vehicle_panels" ON public.vehicle_panels;
END $$;

-- Reference / catalog tables (read for authenticated, write for admins)
DROP POLICY IF EXISTS "cities_select" ON public.cities;
DROP POLICY IF EXISTS "cities_admin_write" ON public.cities;
DROP POLICY IF EXISTS "cities_insert" ON public.cities;
DROP POLICY IF EXISTS "cities_update" ON public.cities;
DROP POLICY IF EXISTS "cities_delete" ON public.cities;
CREATE POLICY "cities_select" ON public.cities FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "cities_insert" ON public.cities FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "cities_update" ON public.cities FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "cities_delete" ON public.cities FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "workshops_select" ON public.workshops;
DROP POLICY IF EXISTS "workshops_admin_write" ON public.workshops;
DROP POLICY IF EXISTS "workshops_insert" ON public.workshops;
DROP POLICY IF EXISTS "workshops_update" ON public.workshops;
DROP POLICY IF EXISTS "workshops_delete" ON public.workshops;
CREATE POLICY "workshops_select" ON public.workshops FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "workshops_insert" ON public.workshops FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "workshops_update" ON public.workshops FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "workshops_delete" ON public.workshops FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "standard_jobs_select" ON public.standard_jobs;
DROP POLICY IF EXISTS "standard_jobs_admin_write" ON public.standard_jobs;
DROP POLICY IF EXISTS "standard_jobs_insert" ON public.standard_jobs;
DROP POLICY IF EXISTS "standard_jobs_update" ON public.standard_jobs;
DROP POLICY IF EXISTS "standard_jobs_delete" ON public.standard_jobs;
CREATE POLICY "standard_jobs_select" ON public.standard_jobs FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "standard_jobs_insert" ON public.standard_jobs FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "standard_jobs_update" ON public.standard_jobs FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "standard_jobs_delete" ON public.standard_jobs FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "car_models_select" ON public.car_models;
DROP POLICY IF EXISTS "car_models_admin_write" ON public.car_models;
DROP POLICY IF EXISTS "car_models_insert" ON public.car_models;
DROP POLICY IF EXISTS "car_models_update" ON public.car_models;
DROP POLICY IF EXISTS "car_models_delete" ON public.car_models;
CREATE POLICY "car_models_select" ON public.car_models FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "car_models_insert" ON public.car_models FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "car_models_update" ON public.car_models FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "car_models_delete" ON public.car_models FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "vehicle_panels_select" ON public.vehicle_panels;
DROP POLICY IF EXISTS "vehicle_panels_admin_write" ON public.vehicle_panels;
DROP POLICY IF EXISTS "vehicle_panels_insert" ON public.vehicle_panels;
DROP POLICY IF EXISTS "vehicle_panels_update" ON public.vehicle_panels;
DROP POLICY IF EXISTS "vehicle_panels_delete" ON public.vehicle_panels;
CREATE POLICY "vehicle_panels_select" ON public.vehicle_panels FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "vehicle_panels_insert" ON public.vehicle_panels FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "vehicle_panels_update" ON public.vehicle_panels FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "vehicle_panels_delete" ON public.vehicle_panels FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

-- Employees (scoped to self, same workshop, or admin; mutations admin-only)
DROP POLICY IF EXISTS "employees_select" ON public.employees;
DROP POLICY IF EXISTS "employees_insert" ON public.employees;
DROP POLICY IF EXISTS "employees_update" ON public.employees;
DROP POLICY IF EXISTS "employees_delete" ON public.employees;
CREATE POLICY "employees_select" ON public.employees FOR SELECT TO authenticated
  USING (
    id = (SELECT private.current_employee_id())
    OR (SELECT private.has_workshop_access(workshop_id))
  );
CREATE POLICY "employees_insert" ON public.employees FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "employees_update" ON public.employees FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "employees_delete" ON public.employees FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

-- Vendors
DROP POLICY IF EXISTS "vendors_select" ON public.vendors;
DROP POLICY IF EXISTS "vendors_manage" ON public.vendors;
DROP POLICY IF EXISTS "vendors_insert" ON public.vendors;
DROP POLICY IF EXISTS "vendors_update" ON public.vendors;
DROP POLICY IF EXISTS "vendors_delete" ON public.vendors;
CREATE POLICY "vendors_select" ON public.vendors FOR SELECT TO authenticated USING ((SELECT auth.uid()) IS NOT NULL);
CREATE POLICY "vendors_insert" ON public.vendors FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_manager_or_admin()));
CREATE POLICY "vendors_update" ON public.vendors FOR UPDATE TO authenticated USING ((SELECT private.is_manager_or_admin())) WITH CHECK ((SELECT private.is_manager_or_admin()));
CREATE POLICY "vendors_delete" ON public.vendors FOR DELETE TO authenticated USING ((SELECT private.is_manager_or_admin()));

-- Workshop-scoped operational tables
DROP POLICY IF EXISTS "inventory_select" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_insert" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_update" ON public.inventory_items;
DROP POLICY IF EXISTS "inventory_delete" ON public.inventory_items;
CREATE POLICY "inventory_select" ON public.inventory_items FOR SELECT TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "inventory_insert" ON public.inventory_items FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)) AND (SELECT private.is_manager_or_admin()));
CREATE POLICY "inventory_update" ON public.inventory_items FOR UPDATE TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)) AND (SELECT private.is_manager_or_admin()))
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)) AND (SELECT private.is_manager_or_admin()));
CREATE POLICY "inventory_delete" ON public.inventory_items FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "expenses_select" ON public.workshop_expenses;
DROP POLICY IF EXISTS "expenses_insert" ON public.workshop_expenses;
DROP POLICY IF EXISTS "expenses_update" ON public.workshop_expenses;
DROP POLICY IF EXISTS "expenses_delete" ON public.workshop_expenses;
CREATE POLICY "expenses_select" ON public.workshop_expenses FOR SELECT TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "expenses_insert" ON public.workshop_expenses FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)) AND (SELECT private.is_manager_or_admin()));
CREATE POLICY "expenses_update" ON public.workshop_expenses FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "expenses_delete" ON public.workshop_expenses FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "job_cards_select" ON public.job_cards;
DROP POLICY IF EXISTS "job_cards_insert" ON public.job_cards;
DROP POLICY IF EXISTS "job_cards_update" ON public.job_cards;
DROP POLICY IF EXISTS "job_cards_delete" ON public.job_cards;
CREATE POLICY "job_cards_select" ON public.job_cards FOR SELECT TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "job_cards_insert" ON public.job_cards FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "job_cards_update" ON public.job_cards FOR UPDATE TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)))
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "job_cards_delete" ON public.job_cards FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "check_ins_select" ON public.vehicle_check_ins;
DROP POLICY IF EXISTS "check_ins_insert" ON public.vehicle_check_ins;
DROP POLICY IF EXISTS "check_ins_update" ON public.vehicle_check_ins;
DROP POLICY IF EXISTS "check_ins_delete" ON public.vehicle_check_ins;
CREATE POLICY "check_ins_select" ON public.vehicle_check_ins FOR SELECT TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "check_ins_insert" ON public.vehicle_check_ins FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "check_ins_update" ON public.vehicle_check_ins FOR UPDATE TO authenticated
  USING ((SELECT private.has_workshop_access(workshop_id)))
  WITH CHECK ((SELECT private.has_workshop_access(workshop_id)));
CREATE POLICY "check_ins_delete" ON public.vehicle_check_ins FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

-- Child tables scoped through parent job_card.workshop_id
DROP POLICY IF EXISTS "job_card_history_select" ON public.job_card_history;
DROP POLICY IF EXISTS "job_card_history_insert" ON public.job_card_history;
CREATE POLICY "job_card_history_select" ON public.job_card_history FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "job_card_history_insert" ON public.job_card_history FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));

DROP POLICY IF EXISTS "job_tasks_select" ON public.job_tasks;
DROP POLICY IF EXISTS "job_tasks_insert" ON public.job_tasks;
DROP POLICY IF EXISTS "job_tasks_update" ON public.job_tasks;
DROP POLICY IF EXISTS "job_tasks_delete" ON public.job_tasks;
CREATE POLICY "job_tasks_select" ON public.job_tasks FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "job_tasks_insert" ON public.job_tasks FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "job_tasks_update" ON public.job_tasks FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "job_tasks_delete" ON public.job_tasks FOR DELETE TO authenticated
  USING ((SELECT private.is_manager_or_admin()) AND EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));

DROP POLICY IF EXISTS "delivery_records_select" ON public.delivery_records;
DROP POLICY IF EXISTS "delivery_records_insert" ON public.delivery_records;
DROP POLICY IF EXISTS "delivery_records_update" ON public.delivery_records;
DROP POLICY IF EXISTS "delivery_records_delete" ON public.delivery_records;
CREATE POLICY "delivery_records_select" ON public.delivery_records FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "delivery_records_insert" ON public.delivery_records FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "delivery_records_update" ON public.delivery_records FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "delivery_records_delete" ON public.delivery_records FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "purchase_orders_select" ON public.purchase_orders;
DROP POLICY IF EXISTS "purchase_orders_insert" ON public.purchase_orders;
DROP POLICY IF EXISTS "purchase_orders_update" ON public.purchase_orders;
DROP POLICY IF EXISTS "purchase_orders_delete" ON public.purchase_orders;
CREATE POLICY "purchase_orders_select" ON public.purchase_orders FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "purchase_orders_insert" ON public.purchase_orders FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.is_manager_or_admin()) AND EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "purchase_orders_update" ON public.purchase_orders FOR UPDATE TO authenticated
  USING ((SELECT private.is_manager_or_admin()) AND EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ))
  WITH CHECK ((SELECT private.is_manager_or_admin()) AND EXISTS (
    SELECT 1 FROM public.job_cards jc
    WHERE jc.id = job_card_id AND (SELECT private.has_workshop_access(jc.workshop_id))
  ));
CREATE POLICY "purchase_orders_delete" ON public.purchase_orders FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

-- Attendance & payroll (self-read or admin/manager; salary writes admin-only)
DROP POLICY IF EXISTS "attendance_select" ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_insert" ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_update" ON public.attendance_records;
DROP POLICY IF EXISTS "attendance_delete" ON public.attendance_records;
CREATE POLICY "attendance_select" ON public.attendance_records FOR SELECT TO authenticated
  USING (
    employee_id = (SELECT private.current_employee_id())
    OR (SELECT private.is_manager_or_admin())
  );
CREATE POLICY "attendance_insert" ON public.attendance_records FOR INSERT TO authenticated
  WITH CHECK (
    employee_id = (SELECT private.current_employee_id())
    OR (SELECT private.is_admin())
  );
CREATE POLICY "attendance_update" ON public.attendance_records FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "attendance_delete" ON public.attendance_records FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS "salary_select" ON public.salary_records;
DROP POLICY IF EXISTS "salary_admin_write" ON public.salary_records;
DROP POLICY IF EXISTS "salary_insert" ON public.salary_records;
DROP POLICY IF EXISTS "salary_update" ON public.salary_records;
DROP POLICY IF EXISTS "salary_delete" ON public.salary_records;
CREATE POLICY "salary_select" ON public.salary_records FOR SELECT TO authenticated
  USING (
    employee_id = (SELECT private.current_employee_id())
    OR (SELECT private.is_admin())
  );
CREATE POLICY "salary_insert" ON public.salary_records FOR INSERT TO authenticated WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "salary_update" ON public.salary_records FOR UPDATE TO authenticated USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "salary_delete" ON public.salary_records FOR DELETE TO authenticated USING ((SELECT private.is_admin()));

-- ==========================================
-- 13. HARDENED POST-SIGNUP TRIGGER (never trusts raw_user_meta_data for roles)
-- ==========================================
CREATE OR REPLACE FUNCTION public.handle_new_user_signup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  u_meta jsonb;
  a_meta jsonb;
  emp_id text;
  emp_name text;
  emp_role text;
  emp_phone text;
  emp_team text;
  emp_login_id text;
  emp_type text;
  w_id text;
  w_name text;
  c_id text;
  c_name text;
BEGIN
  u_meta := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  a_meta := COALESCE(NEW.raw_app_meta_data, '{}'::jsonb);

  emp_id := COALESCE(NULLIF(a_meta->>'employee_id', ''), 'emp-' || substring(NEW.id::text FROM 1 FOR 8));
  emp_name := COALESCE(NULLIF(u_meta->>'name', ''), NULLIF(u_meta->>'full_name', ''), split_part(NEW.email, '@', 1), 'New Staff');

  -- Role MUST come from trusted raw_app_meta_data (never user-editable raw_user_meta_data)
  emp_role := COALESCE(NULLIF(upper(a_meta->>'role'), ''), 'MECHANIC');
  IF emp_role NOT IN (
    'SUPER_ADMIN', 'ADMIN', 'FLOOR_MANAGER', 'SERVICE_ADVISOR', 'MECHANIC',
    'PAINTER', 'DENTER', 'DELIVERY_BOY', 'AC_SPECIALIST', 'ELECTRICIAN', 'TIRE_SPECIALIST',
    'VENDOR', 'CUSTOMER'
  ) THEN
    emp_role := 'MECHANIC';
  END IF;

  emp_phone := COALESCE(u_meta->>'phone', '');
  emp_team := COALESCE(NULLIF(u_meta->>'specialized_team', ''), 'General');
  emp_login_id := COALESCE(NULLIF(u_meta->>'login_id', ''), split_part(NEW.email, '@', 1));
  emp_type := COALESCE(NULLIF(a_meta->>'employment_type', ''), 'PAYROLL');
  w_id := NULLIF(a_meta->>'workshop_id', '');
  w_name := NULLIF(a_meta->>'workshop_name', '');
  c_id := NULLIF(a_meta->>'city_id', '');
  c_name := NULLIF(a_meta->>'city_name', '');

  INSERT INTO public.employees (
    id, name, role, phone, email, specialized_team, status,
    login_id, employment_type, workshop_id, workshop_name, city_id, city_name, created_at, updated_at
  )
  VALUES (
    emp_id, emp_name, emp_role, emp_phone, NEW.email, emp_team, 'AVAILABLE',
    emp_login_id, emp_type, w_id, w_name, c_id, c_name, pg_catalog.now(), pg_catalog.now()
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    specialized_team = EXCLUDED.specialized_team,
    updated_at = pg_catalog.now();
    -- Intentionally do NOT overwrite role/workshop/city on conflict

  RETURN NEW;
END;
$$;

-- Trigger function must not be directly callable over the Data API
REVOKE EXECUTE ON FUNCTION public.handle_new_user_signup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_signup();

CREATE OR REPLACE FUNCTION public.log_job_card_status_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF (TG_OP = 'INSERT') THEN
    INSERT INTO public.job_card_history (job_card_id, new_status, action_type, notes)
    VALUES (NEW.id, NEW.status, 'CARD_CREATED', 'Job card created in system');
  ELSIF (TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status) THEN
    INSERT INTO public.job_card_history (job_card_id, previous_status, new_status, action_type, notes)
    VALUES (
      NEW.id,
      OLD.status,
      NEW.status,
      'STATUS_CHANGE',
      pg_catalog.concat('Status changed from ', OLD.status, ' to ', NEW.status)
    );
  END IF;
  RETURN NEW;
END;
$function$;
