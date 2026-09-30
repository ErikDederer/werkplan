"use server";
export type DemoResetState = { ok: boolean; message: string };
export async function resetDemoAction(): Promise<DemoResetState> {
  return { ok: false, message: "Der öffentliche Demo-Reset ist deaktiviert." };
}
