/** Rôles et permissions (RBAC). Une personne peut cumuler plusieurs rôles. */
export const ROLES = ['admin', 'projection', 'video', 'audio', 'observer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'church.manage', 'users.manage', 'settings.manage', 'backup.manage', 'audit.read',
  'services.read', 'services.write',
  'bibles.read', 'bibles.import',
  'songs.read', 'songs.write',
  'media.read', 'media.write',
  'displays.read', 'displays.manage', 'projection.control',
  'cameras.read', 'cameras.pair', 'cameras.revoke',
  'scenes.read', 'scenes.control', 'audio.control',
  'recordings.read', 'recordings.control',
  'broadcasts.read', 'broadcasts.configure', 'broadcasts.control', 'broadcasts.publish',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ_ALL: Permission[] = [
  'services.read', 'bibles.read', 'songs.read', 'media.read', 'displays.read',
  'cameras.read', 'scenes.read', 'recordings.read', 'broadcasts.read',
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: PERMISSIONS,
  projection: [...READ_ALL, 'services.write', 'bibles.import', 'songs.write', 'media.write', 'displays.manage', 'projection.control'],
  video: [...READ_ALL, 'cameras.pair', 'cameras.revoke', 'scenes.control', 'recordings.control', 'broadcasts.configure', 'broadcasts.control', 'broadcasts.publish', 'media.write'],
  audio: [...READ_ALL, 'audio.control'],
  observer: READ_ALL,
};

export function permissionsForRoles(roles: readonly Role[]): Set<Permission> {
  const out = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r] ?? []) out.add(p);
  return out;
}
