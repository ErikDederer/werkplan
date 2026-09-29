import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedStaff, verifyStaffToken } from '../lib/auth/policy';

test('authorization requires a verified, non-anonymous allowlisted ID', () => {
  assert.equal(isAllowedStaff({id:'staff-1'}, 'staff-1,staff-2'), true);
  assert.equal(isAllowedStaff({id:'staff-1'}, 'staff-10'), false);
  assert.equal(isAllowedStaff({id:'outsider'}, 'staff-1'), false);
  assert.equal(isAllowedStaff({id:'staff-1',is_anonymous:true}, 'staff-1'), false);
  assert.equal(isAllowedStaff({id:'staff-1'}, ''), false);
  assert.equal(isAllowedStaff(null, 'staff-1'), false);
});
test('missing token or configuration denies without contacting Auth', async () => {
  const unexpected = async () => { assert.fail('Auth should not be called'); };
  assert.equal(await verifyStaffToken(undefined, 'staff-1', unexpected), null);
  assert.equal(await verifyStaffToken('token', undefined, unexpected), null);
});
test('invalid, expired, and unavailable Auth responses fail closed', async () => {
  assert.equal(await verifyStaffToken('invalid', 'staff-1', async () => null), null);
  assert.equal(await verifyStaffToken('expired', 'staff-1', async () => { throw Error('expired'); }), null);
  assert.equal(await verifyStaffToken('token', 'staff-1', async () => { throw Error('network'); }), null);
});
test('a valid Auth session alone does not grant staff access', async () => {
  assert.equal(await verifyStaffToken('valid', 'staff-1', async () => ({id:'outsider'})), null);
});
test('authorized staff passes only the token to the trusted verifier', async () => {
  const result = await verifyStaffToken('signed-token', 'staff-1', async token => {
    assert.equal(token, 'signed-token'); return {id:'staff-1'};
  });
  assert.deepEqual(result, {id:'staff-1'});
});
