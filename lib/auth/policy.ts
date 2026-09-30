export type VerifiedStaff = { id: string; email?: string; is_anonymous?: boolean };

export function isAllowedStaff(user: VerifiedStaff | null, allowlist: string | undefined): boolean {
  return !!user && !user.is_anonymous && (allowlist ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(user.id);
}

export async function verifyStaffToken(
  token: string | undefined,
  allowlist: string | undefined,
  verify: (token: string) => Promise<VerifiedStaff | null>,
): Promise<VerifiedStaff | null> {
  if (!token || !allowlist?.trim()) return null;
  try {
    const user = await verify(token);
    return isAllowedStaff(user, allowlist) ? user : null;
  } catch {
    return null;
  }
}
