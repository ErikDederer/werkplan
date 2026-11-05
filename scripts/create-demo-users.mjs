// Creates (or updates) the public demo logins and links them to the demo
// workshop. Idempotent — safe to re-run. Needs the service-role key, which
// is only used here and never shipped to any client:
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/create-demo-users.mjs
//
// The password is deliberately public (README): these accounts can only
// see the demo workshop, whose data is reset every night.
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY müssen gesetzt sein.");
  process.exit(1);
}

const WORKSHOP_ID = "11111111-1111-4111-8111-111111111111";
const PASSWORD = "demo1234";

// Mechanic ids are fixed by demo_admin.reset_werkplan_demo().
const USERS = [
  { email: "meister.demo@example.com", name: "Meister (Demo)", role: "meister", mechanicId: null },
  { email: "markus.fischer.demo@example.com", name: "Markus Fischer", role: "mechanic", mechanicId: "aaaaaaaa-0000-4000-8000-000000000001" },
  { email: "sabine.krueger.demo@example.com", name: "Sabine Krüger", role: "mechanic", mechanicId: "aaaaaaaa-0000-4000-8000-000000000002" },
  { email: "jonas.wittmann.demo@example.com", name: "Jonas Wittmann", role: "mechanic", mechanicId: "aaaaaaaa-0000-4000-8000-000000000003" },
  { email: "deniz.aydin.demo@example.com", name: "Deniz Aydın", role: "mechanic", mechanicId: "aaaaaaaa-0000-4000-8000-000000000004" },
  { email: "tim.brandes.demo@example.com", name: "Tim Brandes", role: "mechanic", mechanicId: "aaaaaaaa-0000-4000-8000-000000000005" },
];

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

for (const u of USERS) {
  let user = await findUserByEmail(u.email);
  if (user) {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password: PASSWORD,
      user_metadata: { name: u.name },
    });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: u.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { name: u.name },
    });
    if (error) throw error;
    user = data.user;
  }

  const { error } = await admin.from("workshop_members").upsert(
    { workshop_id: WORKSHOP_ID, user_id: user.id, role: u.role, mechanic_id: u.mechanicId },
    { onConflict: "workshop_id,user_id" }
  );
  if (error) throw error;
  console.log(`${u.role.padEnd(8)} ${u.email}`);
}

console.log(`\nPasswort für alle Demo-Konten: ${PASSWORD}`);

// Second demo workshop on the "Nur Website" plan (phase 9): only the
// calendar connector page, no WerkPlan dashboard.
{
  const email = "ostend.demo@example.com";
  let user = await findUserByEmail(email);
  if (user) {
    const { error } = await admin.auth.admin.updateUserById(user.id, { password: PASSWORD, user_metadata: { name: "Kfz-Service Ostend (Demo)" } });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email, password: PASSWORD, email_confirm: true, user_metadata: { name: "Kfz-Service Ostend (Demo)" },
    });
    if (error) throw error;
    user = data.user;
  }
  const { error } = await admin
    .from("workshop_members")
    .upsert({ workshop_id: "22222222-2222-4222-8222-222222222222", user_id: user.id, role: "owner", mechanic_id: null }, { onConflict: "workshop_id,user_id" });
  if (error) throw error;
  console.log(`✓ ${email} (owner, Nur Website)`);
}
