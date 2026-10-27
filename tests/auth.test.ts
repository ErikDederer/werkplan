import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUseDashboard, resolveStaff, type Membership } from '../lib/auth/policy';

const owner: Membership = { workshopId: 'ws-1', role: 'owner', mechanicId: null };
const meister: Membership = { workshopId: 'ws-1', role: 'meister', mechanicId: null };
const mechanic: Membership = { workshopId: 'ws-1', role: 'mechanic', mechanicId: 'm-1' };

test('dashboard access requires a verified, non-anonymous user with a manager membership', () => {
  assert.equal(canUseDashboard({id:'u1'}, owner), true);
  assert.equal(canUseDashboard({id:'u1'}, meister), true);
  assert.equal(canUseDashboard({id:'u1'}, mechanic), false);
  assert.equal(canUseDashboard({id:'u1'}, null), false);
  assert.equal(canUseDashboard({id:'u1',is_anonymous:true}, owner), false);
  assert.equal(canUseDashboard(null, owner), false);
});
test('missing token denies without contacting Auth or the database', async () => {
  const unexpected = async () => { assert.fail('should not be called'); };
  assert.equal(await resolveStaff(undefined, unexpected, unexpected), null);
});
test('invalid, expired, and unavailable Auth responses fail closed', async () => {
  const membership = async () => owner;
  assert.equal(await resolveStaff('invalid', async () => null, membership), null);
  assert.equal(await resolveStaff('expired', async () => { throw Error('expired'); }, membership), null);
  assert.equal(await resolveStaff('token', async () => { throw Error('network'); }, membership), null);
});
test('a valid Auth session alone does not grant access', async () => {
  assert.equal(await resolveStaff('valid', async () => ({id:'outsider'}), async () => null), null);
  assert.equal(await resolveStaff('valid', async () => ({id:'u1'}), async () => { throw Error('db down'); }), null);
  assert.equal(await resolveStaff('valid', async () => ({id:'u1',is_anonymous:true}), async () => owner), null);
});
test('mechanic logins are kept out of the dashboard', async () => {
  assert.equal(await resolveStaff('valid', async () => ({id:'u2'}), async () => mechanic), null);
});
test('authorized staff resolves to their workshop, passing only the token and user id on', async () => {
  const result = await resolveStaff('signed-token', async token => {
    assert.equal(token, 'signed-token'); return {id:'u1', email:'chef@example.de'};
  }, async userId => { assert.equal(userId, 'u1'); return meister; });
  assert.deepEqual(result, { workshopId:'ws-1', role:'meister', mechanicId:null, userId:'u1', email:'chef@example.de' });
});
