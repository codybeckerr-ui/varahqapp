// npm install @electric-sql/pglite, then run from repository root
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite(), [pub,client,other,user]=Array.from({length:4},()=>crypto.randomUUID());
await db.exec(`create role anon; create role authenticated; create schema private; create schema auth;
create table organizations(id uuid primary key,name text,specialty text);
create table organization_members(organization_id uuid,user_id uuid);
create table organization_relationships(id uuid primary key,managing_organization_id uuid,client_organization_id uuid,status text);
create table organization_access_grants(relationship_id uuid,user_id uuid,can_view boolean);
create table brand_assets(id uuid primary key,organization_id uuid,original_filename text,name text,file_path text,category text,approved boolean);
create function private.is_org_member(uuid) returns boolean language sql as $$select false$$;
create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
create function private.is_org_admin(uuid) returns boolean language sql as $$select $1::text=current_setting('test.workspace')$$;
create function private.has_delegated_org_capability(uuid,text) returns boolean language sql as $$select exists(select from public.organization_relationships r join public.organization_access_grants g on r.id=g.relationship_id where r.client_organization_id=$1 and g.can_view)$$;
insert into organizations values ('${pub}','Publisher','Magazine Publishing'),('${client}','Client',null),('${other}','Unrelated',null);
insert into organization_relationships values(gen_random_uuid(),'${pub}','${client}','active');
insert into brand_assets values(gen_random_uuid(),'${client}','vendor.pdf','Roofing','vendor.pdf','Document',true),(gen_random_uuid(),'${client}','draft.pdf','Draft','draft.pdf','Document',false);
insert into organization_access_grants select id,auth.uid(),true from organization_relationships;`);
for(const name of ['210000_workspace_reviews','230000_magazine','233000_issue_layouts','235000_shared_pages','235900_artwork_libraries'])await db.exec(readFileSync('supabase/migrations/20261230'+name+'.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231000200_issue_drafts.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231080000_workspace_views.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231210000_issue_carryover.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231220000_issue_fill_pages.sql','utf8'));
await db.exec(readFileSync('supabase/migrations/20261231230000_replace_fill.sql','utf8'));
await db.exec(`insert into private.workspace_tools values('${pub}','{"projects":true,"proofs":true,"label":"Issues"}');set role authenticated`);
async function call(workspace,action,args={}){
 await db.query("select set_config('test.workspace',$1,false)",[workspace]);
 return (await db.query("select ditto_magazine($1,$2,$3) as data",[workspace,action,JSON.stringify(args)])).rows[0].data
}
const demo=crypto.randomUUID();
await db.exec(`reset role;insert into private.work_folders(id,org,name) values('${demo}','${pub}','Demo Guide');
insert into private.issue_layouts(workspace,folder,sequence,demo) select '${pub}','${demo}',array(select 'demo:'||n from generate_series(0,12)n),true;set role authenticated`);
if(process.argv.includes('--browser')){
 const {createInterface}=await import('node:readline');
 console.log(JSON.stringify({pub,client}));
 for await(const line of createInterface({input:process.stdin})){
  const [fn,payload]=JSON.parse(line);const {workspace,action}=payload,args=fn==="publication_desk"?payload:payload.args;
  try{
    await db.query("select set_config('test.workspace',$1,false)",[workspace]);
    const data=fn==='ditto_replace_fill'?(await db.query('select ditto_replace_fill($1,$2) as data',[workspace,JSON.stringify(args)])).rows[0].data:fn==='ditto_issue_start'?(await db.query('select ditto_issue_start($1,$2,$3) as data',[workspace,payload.publication_id,payload.options?JSON.stringify(payload.options):null])).rows[0].data:fn==='publication_desk'?(await db.query('select publication_desk($1,$2,$3,$4) as data',[workspace,args.publication||null,args.issue||null,args.config||null])).rows[0].data:fn==='test_review'?(await db.query("select ditto_review($1,$2,'Tester','Please check') as data",[args.token,action])).rows[0].data:['ditto_workspace','ditto_layout','ditto_media'].includes(fn)?(await db.query('select '+fn+'($1,$2,$3) as data',[workspace,action,JSON.stringify(args)])).rows[0].data:await call(workspace,action,args);
    console.log(JSON.stringify({data}));
  }catch(e){console.log(JSON.stringify({error:{message:e.message}}))}
 }
 process.exit(0);
}
const layout=async(action,args={})=>(await db.query('select ditto_layout($1,$2,$3) as data',[pub,action,JSON.stringify({folder:demo,...args})])).rows[0].data;
await call(pub,'board');
const media=async(action,args={})=>(await db.query("select ditto_media($1,$2,$3) as data",[pub,action,JSON.stringify(args)])).rows[0].data;
const catalog=await layout('catalog');
assert.equal(catalog.assets.length,0);
await assert.rejects(layout('add',{revision:0,key:'asset:'+other}),/unavailable/);
const upload={client,name:'Roofing',filename:'vendor.pdf',thumb:'data:image/jpeg;base64,QQ==',preview:'data:image/jpeg;base64,QQ==',bytes:'QQ==',info:{w:8,h:10,pdf:true}};
await assert.rejects(media('upload',{...upload,client:other}),/unavailable/);
const first=await media('upload',upload);
const decide=async(proof,decision)=>{
 const reviews=(await db.query("select ditto_workspace($1,'list','{}') as data",[pub])).rows[0].data;
 const v=reviews.find(x=>x.id===proof&&x.token);
 assert.ok(v.media);
 await db.query("select ditto_review($1,$2,'Reviewer','Feedback')",[v.token,decision]);
};
assert.equal((await media('list')).items[0].status,'Awaiting review');
assert.equal((await layout('catalog')).shared.length,0);
assert.equal((await call(pub,'ads',{client})).length,0);
await assert.rejects(layout('add',{revision:0,key:'ad:'+first.id}),/unavailable/);
await decide(first.proof,'Changes requested');
assert.equal((await layout('catalog')).shared.length,0);
const second=await media('upload',{...upload,id:first.id});
assert.equal(first.proof,second.proof);
await decide(second.proof,'Approved');
assert.equal((await layout('catalog')).shared[0].id,second.id);
const key='ad:'+second.id;
const linked=await layout('add',{key,revision:0});
assert.equal(linked.shared.length,1);
const third=await media('upload',{...upload,id:second.id});
await decide(third.proof,'Approved');
assert.deepEqual((await layout('catalog')).shared.map(a=>a.id),[third.id]);
assert.equal((await layout('read')).shared[0].id,second.id);
assert.equal((await media('list')).items.find(a=>a.id===second.id).status,'Previous version');
await media('withdraw',{id:third.id});
const cover=await media('upload',{...upload,client:pub,approved:true,category:'Cover'});
assert.equal((await layout('catalog')).shared[0].category,'Cover');
await media('withdraw',{id:cover.id});
await assert.rejects(layout('sort',{revision:0,sequence:[]}),/changed/);
await assert.rejects(layout('sort',{revision:1,sequence:[]}),/changed/);
await layout('sort',{revision:1,sequence:linked.sequence.reverse()});
assert.equal((await layout('read')).sequence[0],key);
await layout('reset',{revision:2});
assert.equal((await layout('read')).sequence[0],'demo:0');
const sequence=(await layout('read')).sequence;
const group=slots=>layout('sort',{sequence,revision:3,panels:[{mode:'rows',slots}]});
await assert.rejects(group(['demo:2','demo:2']),/one slot/);
await assert.rejects(group(['demo:2','demo:0']),/one slot/);
await assert.rejects(group(['demo:2','asset:'+other]),/one slot/);
await assert.rejects(group(['demo:2']),/Invalid/);
await group(['demo:2',key]);
assert.equal((await layout('read',{folder:null})).counts[demo],13);
const removed=await layout('remove',{key,revision:4});
assert.deepEqual(removed.panels[0].slots,['demo:2',null]);

const publication=await call(pub,'publication',{name:'Monthly'});
const size={publication,name:'Cover',width:8,height:10,bleed:.125,capacity:1};
await call(pub,'size',size);
const folder=await call(pub,'issue',{publication,name:'May'});
const board=()=>call(pub,'board',{folder});
const spec=(await board()).sizes.find(s=>s.folder).id;
await call(pub,'size',{...size,spec,folder,width:9});
assert.equal((await board()).sizes.find(s=>!s.folder).width,8);
await call(pub,'reserve',{spec,client});
await assert.rejects(call(pub,'reserve',{spec,client}),/full/);
await assert.rejects(call(pub,'remove',{publication,spec,folder}),/Release/);
const publisher=pub, booking=(await call(client,'board',{publisher})).bookings[0].id;
const art={publisher,booking,name:'Summer',filename:'summer.png',thumb:'data:image/jpeg;base64,QQ==',info:{},bytes:'QQ=='};
await assert.rejects(call(other,'approve',art),/unavailable/);
await call(client,'approve',art);
const ad=(await call(pub,'ads',{client}))[0].id;
assert.equal((await board()).sizes.find(s=>s.folder).filled,1);
assert.equal((await call(pub,'download',{ad})).trim(),'QQ==');
await db.exec('reset role;update organization_access_grants set can_view=false;set role authenticated');
assert.equal(await call(pub,'download',{ad}),null);
assert.equal((await layout('catalog')).shared.length,0);
await db.exec('reset role;update organization_access_grants set can_view=true;set role authenticated');
await call(client,'withdraw',{publisher,ad});
assert.equal(await call(pub,'download',{ad}),null);
await assert.rejects(call(pub,'release',{booking}),/changed/);
await call(pub,'release',{booking,previous:ad});
await call(pub,'remove',{publication,spec,folder});
console.log('Magazine permissions, approval, capacity and issue isolation passed');
await db.close();
