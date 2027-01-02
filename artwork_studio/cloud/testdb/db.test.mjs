import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const db=new PGlite();
const orgA='10000000-0000-4000-8000-000000000001',orgB='10000000-0000-4000-8000-000000000002',agency='10000000-0000-4000-8000-000000000003';
const adminA='20000000-0000-4000-8000-000000000001',adminB='20000000-0000-4000-8000-000000000002',worker='20000000-0000-4000-8000-000000000003',member='20000000-0000-4000-8000-000000000004';
const repo=fileURLToPath(new URL('../../../',import.meta.url));
const sql=async f=>readFile(new URL(f,import.meta.url),'utf8');
const root=async()=>{await db.exec('reset role;');await db.query("select set_config('request.jwt.claim.sub','',false)");};
async function user(id,role='authenticated'){await root();await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role '+role)}
async function call(name,args){
 const sql='select public.artwork_pilot_'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as output';
 return (await db.query(sql,args)).rows[0].output;
}
const hash=data=>createHash('sha256').update(data).digest('hex');
const fake=Buffer.from('%PDF- synthetic test fixture; not a renderable PDF').toString('base64');
const options={width:3.5,height:2};
let job;
before(async()=>{
 await db.exec(await sql('./bootstrap.sql'));
 await db.exec(await sql('../pilot.sql'));
 await db.query("insert into public.organizations(id,name) values($1,'Company A'),($2,'Company B'),($3,'Agency')",[orgA,orgB,agency]);
 await db.query("insert into auth.users(id) values($1),($2),($3),($4)",[adminA,adminB,worker,member]);
 await db.query("insert into public.organization_members values($1,$2,'owner'),($3,$4,'admin'),($1,$5,'member')",[orgA,adminA,orgB,adminB,member]);
 await db.query("insert into public.organization_relationships(managing_organization_id,client_organization_id,status) values($1,$2,'active')",[agency,orgA]);
 await db.query("insert into public.production_presets(organization_id,name,spec,is_default) values($1,'Agency print',$2,true),($3,'Company print',$4,true)",[agency,{kind:'print',bleed:.0625,safe:.15,safeY:.16,dpi:250},orgA,{kind:'print',safe:.2,safeY:.21}]);
 await db.query("insert into private.artwork_pilot_workspaces(org,enabled) values($1,true),($2,true)",[orgA,orgB]);
 await db.query("insert into private.artwork_pilot_workers(org,person) values($1,$2)",[orgA,worker]);
});
after(async()=>db.close());
test('function exposure and anonymous access',async()=>{
 await root();
 assert.equal((await db.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'artwork_pilot_%' and p.prosecdef")).rows[0].n,0);
 await user('','anon');
 await assert.rejects(call('status',[orgA]));
});
test('direct role and tenant authorization; private tables denied',async()=>{
 await user(member);assert.equal((await call('status',[orgA])).enabled,false);
 await assert.rejects(call('list',[orgA]));
 await user(adminA);assert.equal((await call('status',[orgB])).enabled,false);
 await assert.rejects(call('enqueue',[orgB,'fake.pdf','bleed',options,fake]));
 await assert.rejects(db.query('select * from private.artwork_pilot_jobs'));
 await assert.rejects(call('claim',[orgA]));
 await user(worker);await assert.rejects(call('list',[orgA]));await assert.rejects(call('claim',[orgB]));
});
test('server preset inheritance, immutable snapshots, duplicate submissions, no charges',async()=>{
 await user(adminA);
 const defaults=await call('settings',[orgA,'print']);
 assert.equal(defaults.values.bleed,.0625);assert.equal(defaults.values.safe,.2);assert.equal(defaults.values.ppi,250);
 assert.equal(defaults.field_sources.ppi,'Agency default');assert.equal(defaults.field_sources.safe,'Company default');
 job=await call('enqueue',[orgA,'fixture.pdf','bleed',{...options,ppi:300},fake]);
 assert.equal(job.settings_snapshot.charged_credits,0);assert.equal(job.settings_snapshot.estimated_credits,1);
 assert.equal(job.options.ppi,300);assert.equal(job.options.bleed,.0625);assert.equal(job.settings_snapshot.field_sources.ppi,'One-time override');
 assert.equal((await call('enqueue',[orgA,'fixture.pdf','bleed',{...options,ppi:300},fake])).id,job.id);
 await assert.rejects(call('enqueue',[orgA,'fixture.pdf','bleed',{...options,bleed:'bogus'},fake]));
 await assert.rejects(call('enqueue',[orgA,'fixture.pdf','bleed',{...options,kind:'large'},fake]));
 await root();await db.query("update public.production_presets set spec=jsonb_set(spec,'{bleed}','0.125') where organization_id=$1",[agency]);
 await user(adminA);
 assert.equal((await call('list',[orgA]))[0].options.bleed,.0625);
 await assert.rejects(call('enqueue',[orgA,'fixture.pdf','bleed',{...options,settings_hash:defaults.snapshot_hash},fake]),/defaults changed/);
 const updated=await call('enqueue',[orgA,'fixture.pdf','bleed',{...options,ppi:300},fake]);
 assert.notEqual(updated.id,job.id);assert.equal(updated.options.bleed,.125);
 await call('cancel',[orgA,updated.id]);
 const listed=await call('list',[orgA]);assert.ok(listed.every(j=>!('source' in j)&&!('result' in j)&&!('lease' in j)));
});
test('pause, lease, cancellation, failure, retry, stale completion',async()=>{
 await user(worker);assert.equal((await call('ping',[orgA,'paused'])).authorized,true);
 await user(adminA);assert.equal((await call('status',[orgA])).locally_paused,true);
 await user(worker);assert.equal((await call('claim',[orgA])).paused,true);
 await user(adminA);await call('pause',[orgA,false]);
 await user(worker);const claimed=await call('claim',[orgA]);
 assert.equal(claimed.id,job.id);assert.equal(hash(Buffer.from(claimed.source_b64,'base64')),job.input_hash);
 assert.equal((await call('claim',[orgA])).busy,true);
 assert.equal(await call('finish',[orgA,job.id,claimed.lease,'failed',null,'synthetic failure',null,null]),true);
 await user(adminA);await call('retry',[orgA,job.id]);
 const before=(await call('list',[orgA])).find(j=>j.id===job.id);assert.equal(before.revision,2);
 await user(worker);const again=await call('claim',[orgA]);assert.equal(again.id,job.id);assert.notEqual(again.lease,claimed.lease);
 await assert.rejects(call('finish',[orgA,job.id,claimed.lease,'failed',null,'stale',null,null]));
 await call('finish',[orgA,job.id,again.lease,'failed',null,'synthetic failure',null,null]);
 await user(adminA);await call('cancel',[orgA,job.id]);
});
test('real synthetic PDF through database and unchanged print renderer to exact approval/download',async()=>{
 const raw=execFileSync('python',['-c','import fitz,sys; d=fitz.open(); p=d.new_page(width=252,height=144); p.draw_rect(p.rect,fill=(.1,.4,.3),color=None); p.insert_text((35,70),"DITTO TEST CARD",fontsize=12,color=(1,1,1)); sys.stdout.buffer.write(d.tobytes())'],{cwd:repo});
 await user(adminA);
 const real=await call('enqueue',[orgA,'card.pdf','bleed',{...options,bleed:.125,ppi:300},raw.toString('base64')]);
 await user(worker);const claim=await call('claim',[orgA]);assert.equal(claim.id,real.id);
 const result=JSON.parse(execFileSync('python',['-c',`import base64,json,sys
from artwork_studio.services import process
j=json.load(sys.stdin);j['source']=base64.b64decode(j.pop('source_b64'));o=process(j)
for k in ('result','preview'):
 if k in o:o[k]=base64.b64encode(o[k]).decode()
print(json.dumps(o))`],{cwd:repo,input:JSON.stringify(claim),encoding:'utf8'}));
 assert.equal(result.status,'review');assert.equal(result.report.pages[0].width,3.75);
 assert.equal(await call('finish',[orgA,real.id,claim.lease,result.status,result.report,null,result.result,result.preview]),true);
 await user(adminB);await assert.rejects(call('artifact',[orgA,real.id,'preview']));
 await user(adminA);await assert.rejects(call('artifact',[orgA,real.id,'result']));
 const report=(await call('list',[orgA])).find(j=>j.id===real.id);
 assert.equal(report.status,'review');assert.equal(report.result_hash,hash(Buffer.from(result.result,'base64')));
 assert.ok((await call('artifact',[orgA,real.id,'preview'])).length>100);
 await assert.rejects(call('approve',[orgA,real.id,report.result_hash,report.revision+1]));
 await call('approve',[orgA,real.id,report.result_hash,report.revision]);
 const downloaded=Buffer.from(await call('artifact',[orgA,real.id,'result']),'base64');
 assert.equal(hash(downloaded),report.result_hash);
 assert.equal(hash(raw),real.input_hash);
});
test('vector is held, preflight free, large settings explicit',async()=>{
 await user(adminA);const v=await call('enqueue',[orgA,'logo.png','vectorize',{},Buffer.from('fixture').toString('base64')]);
 assert.equal(v.status,'blocked');assert.equal(v.settings_snapshot.charged_credits,0);
 const l=await call('settings',[orgA,'large']);assert.equal(l.values.ppi,150);assert.equal(l.values.safe,.5);
 const p=await call('enqueue',[orgA,'check.pdf','preflight',{kind:'large'},fake]);
 assert.equal(p.settings_snapshot.estimated_credits,0);
});
