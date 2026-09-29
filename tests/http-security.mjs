import fs from 'node:fs';
import assert from 'node:assert/strict';
const base = 'http://localhost:3107';
for (const path of ['/kalender','/anfragen','/auftraege','/auslastung']) {
  for (const cookie of ['', 'werkplan-access-token=forged-token']) {
    const response = await fetch(base + path, {redirect:'manual', headers:{cookie}});
    assert.equal(response.status,307,path);
    assert.equal(response.headers.get('location'),'/login');
  }
  console.log(path, 'denies missing and forged sessions');
}
for(const method of ['GET','POST']) {
  const response=await fetch(base+'/api/demo/reset',{method});
  assert.equal(response.status,410);console.log(method,'reset disabled');
}
const refs=JSON.parse(fs.readFileSync('.next/server/server-reference-manifest.json')).node;
for(const [id,ref] of Object.entries(refs)) {
  if(!ref.exportedName.endsWith('Action'))continue;
  const worker=Object.keys(ref.workers)[0];
  const path=worker.replace('app/(dashboard)','').replace('/page','');
  const response=await fetch(base+path,{method:'POST',headers:{'Next-Action':id,'Content-Type':'text/plain','Origin':base},body:JSON.stringify(['00000000-0000-0000-0000-000000000000']),redirect:'manual'});
  assert.ok(response.headers.get('x-action-redirect')?.startsWith('/login'),ref.exportedName+' must redirect before validation or DB access');
  console.log(ref.exportedName,'denied');
}
