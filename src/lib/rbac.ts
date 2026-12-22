import { Employee, UserRole, Workshop } from '../types';

export const GLOBAL_ADMIN_ROLES: UserRole[] = ['SUPER_ADMIN', 'ADMIN'];
export const WORKSHOP_ASSIGNABLE_ROLES: UserRole[] = [
  'SERVICE_ADVISOR',
  'MECHANIC',
  'DENTER',
  'PAINTER',
  'DELIVERY_BOY',
];

export const ALL_STAFF_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'ADMIN',
  'FLOOR_MANAGER',
  'SERVICE_ADVISOR',
  'MECHANIC',
  'DENTER',
  'PAINTER',
  'DELIVERY_BOY',
];

export const ROLE_DESCRIPTIONS: Record<UserRole, { label: string; scope: string; capabilities: string }> = {
  SUPER_ADMIN: {
    label: 'Super Admin',
    scope: 'All Workshops',
    capabilities: 'Full control over workshops, staff, roles, billing, and system settings.',
  },
  ADMIN: {
    label: 'Admin',
    scope: 'All Workshops',
    capabilities: 'Add/edit any employee & role, manage all work orders, GST billing, and approvals.',
  },
  FLOOR_MANAGER: {
    label: 'Manager',
    scope: 'Assigned Workshop',
    capabilities: 'Add/edit staff & assign workshop roles, manage work orders, estimates, QC, proofs, and billing for their hub.',
  },
  SERVICE_ADVISOR: {
    label: 'Service Advisor',
    scope: 'Assigned Workshop',
    capabilities: 'Check in vehicles, prepare GST-inclusive estimates, share approvals, and handle handover.',
  },
  MECHANIC: {
    label: 'Mechanic',
    scope: 'Assigned Tasks',
    capabilities: 'View allotted work, upload proof photo/video, raise concern & extra work requests.',
  },
  DENTER: {
    label: 'Denter',
    scope: 'Assigned Tasks (Contract)',
    capabilities: 'Handle denting work, upload proof photo/video, track piece-rate payouts.',
  },
  PAINTER: {
    label: 'Painter',
    scope: 'Assigned Tasks (Contract)',
    capabilities: 'Handle paint work, upload proof photo/video, track piece-rate payouts.',
  },
  DELIVERY_BOY: {
    label: 'Pickup & Delivery',
    scope: 'Gate & Handover',
    capabilities: 'Manage vehicle pickup, drop-off, and gate exit photos.',
  },
  VENDOR: {
    label: 'Vendor / Sublet',
    scope: 'Outsourced Jobs',
    capabilities: 'View and update assigned outsourced sublet work.',
  },
  CUSTOMER: {
    label: 'Customer',
    scope: 'Own Vehicle',
    capabilities: 'Track repair status, approve estimates, view proof media, and download GST invoice.',
  },
};

export function isAdminRole(role?: UserRole | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'ADMIN';
}

export function isManagerRole(role?: UserRole | null): boolean {
  return role === 'FLOOR_MANAGER';
}

export function canManageEmployees(role?: UserRole | null): boolean {
  return isAdminRole(role) || isManagerRole(role);
}

export function canDeleteEmployee(
  actorRole: UserRole,
  _actorWorkshopId?: string | null,
  _target?: Partial<Employee>
): boolean {
  return isAdminRole(actorRole);
}

export function getAssignableRoles(actorRole: UserRole): UserRole[] {
  if (actorRole === 'SUPER_ADMIN') {
    return ALL_STAFF_ROLES;
  }
  if (actorRole === 'ADMIN') {
    return ALL_STAFF_ROLES.filter((r) => r !== 'SUPER_ADMIN');
  }
  if (actorRole === 'FLOOR_MANAGER') {
    return WORKSHOP_ASSIGNABLE_ROLES;
  }
  return [];
}

export function canEditEmployee(
  actorRole: UserRole,
  actorWorkshopId: string | undefined | null,
  target: Partial<Employee>
): boolean {
  if (actorRole === 'SUPER_ADMIN') return true;
  if (actorRole === 'ADMIN') {
    return target.role !== 'SUPER_ADMIN';
  }
  if (actorRole === 'FLOOR_MANAGER') {
    if (!actorWorkshopId) return false;
    if (target.role && (target.role === 'SUPER_ADMIN' || target.role === 'ADMIN')) {
      return false;
    }
    return target.workshopId === actorWorkshopId;
  }
  return false;
}

export function getVisibleEmployees(
  actorRole: UserRole,
  actorWorkshopId: string | undefined | null,
  employees: Employee[]
): Employee[] {
  if (isAdminRole(actorRole)) return employees;
  if (isManagerRole(actorRole)) {
    if (!actorWorkshopId) return [];
    return employees.filter((e) => e.workshopId === actorWorkshopId);
  }
  return employees.filter((e) => !isAdminRole(e.role));
}

export function getScopedWorkshops(
  actorRole: UserRole,
  actorWorkshopId: string | undefined | null,
  workshops: Workshop[]
): Workshop[] {
  if (isAdminRole(actorRole)) return workshops;
  if (actorWorkshopId) {
    return workshops.filter((w) => w.id === actorWorkshopId);
  }
  return [];
}
