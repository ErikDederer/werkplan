export type VerifiedUser = { id: string; email?: string; is_anonymous?: boolean };
export type MemberRole = "owner" | "meister" | "mechanic";
export type Membership = { workshopId: string; role: MemberRole; mechanicId: string | null };
export type StaffContext = Membership & { userId: string; email?: string };

/** Roles allowed into the WerkPlan web dashboard; mechanics use the mobile app. */
export const DASHBOARD_ROLES: readonly MemberRole[] = ["owner", "meister"];

export function canUseDashboard(user: VerifiedUser | null, membership: Membership | null): boolean {
  return !!user && !user.is_anonymous && !!membership && DASHBOARD_ROLES.includes(membership.role);
}

/**
 * Verifies the token with Supabase Auth, then resolves the user's workshop
 * membership. Fails closed: missing token, invalid/expired token, Auth or
 * database outage, anonymous users and users without a dashboard role all
 * yield null.
 */
export async function resolveStaff(
  token: string | undefined,
  verify: (token: string) => Promise<VerifiedUser | null>,
  loadMembership: (userId: string) => Promise<Membership | null>,
): Promise<StaffContext | null> {
  if (!token) return null;
  try {
    const user = await verify(token);
    if (!user || user.is_anonymous) return null;
    const membership = await loadMembership(user.id);
    if (!canUseDashboard(user, membership)) return null;
    return { ...membership!, userId: user.id, email: user.email };
  } catch {
    return null;
  }
}
