import type { Permission, Role } from '../types';

/** Role-to-permission map. Checked on the server for every protected route. */
export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: [
    'cms.read', 'cms.write', 'cms.publish',
    'programmes.read', 'programmes.write',
    'members.decide',
    'media.manage',
    'donations.read',
    'accounting.read', 'accounting.write', 'expenses.approve',
    'users.manage',
    'centres.read', 'centres.write', 'centres.approve',
    'comms.write', 'comms.approve', 'comms.send',
    'documents.submit', 'documents.approve',
  ],
  editor: [
    'cms.read', 'cms.write',
    'programmes.read', 'programmes.write',
    'media.manage',
    'centres.read', 'centres.write',
    'comms.write', 'comms.send',
  ],
  finance: [
    'donations.read',
    'accounting.read', 'accounting.write', 'expenses.approve',
    'documents.submit', 'documents.approve',
  ],
  viewer: ['cms.read', 'programmes.read', 'centres.read'],
};

export function hasPermission(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}
