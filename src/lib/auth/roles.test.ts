import { describe, it, expect } from 'vitest';
import { getAppRole, getAppRoles, hasAppRole, homePath } from '@/lib/auth/roles';

type Meta = { app_metadata: Record<string, unknown>; user_metadata?: Record<string, unknown> };
const user = (app: Record<string, unknown>, userMeta: Record<string, unknown> = {}): Meta =>
  ({ app_metadata: app, user_metadata: userMeta });

describe('roles', () => {
  it('ignores roles in user-editable metadata', () => {
    const u = user({}, { role: 'admin', roles: ['admin'] });
    expect(getAppRole(u)).toBeUndefined();
    expect(hasAppRole(u, 'admin')).toBe(false);
    expect(homePath(u)).toBeUndefined();
  });

  it('reads a single main role', () => {
    const u = user({ role: 'driver' });
    expect(getAppRoles(u)).toEqual(['driver']);
    expect(hasAppRole(u, 'driver')).toBe(true);
    expect(homePath(u)).toBe('/driver');
  });

  it('never grants admin through the roles list', () => {
    const u = user({ role: 'driver', roles: ['driver', 'admin'] });
    expect(hasAppRole(u, 'admin')).toBe(false);
    expect(homePath(u)).toBe('/driver');
  });

  it('drops unknown or removed role names', () => {
    expect(getAppRoles(user({ role: 'partner', roles: ['partner', 'driver'] }))).toEqual(['driver']);
    expect(homePath(user({ role: 'partner' }))).toBeUndefined();
  });

  it('sends admins to the admin portal', () => {
    expect(homePath(user({ role: 'admin' }))).toBe('/admin');
  });
});
