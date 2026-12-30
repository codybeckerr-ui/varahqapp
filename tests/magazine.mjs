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
create table brand_assets(id uuid primary key,organization_id uuid,original_filename text);
create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
create function private.is_org_admin(uuid) returns boolean language sql as $$select $1::text=current_setting('test.workspace')$$;
create function private.has_delegated_org_capability(uuid,text) returns boolean language sql as $$select false$$;
insert into organizations values ('${pub}','Publisher','Magazine Publishing'),('${client}','Client',null),('${other}','Unrelated',null);
insert into organization_relationships values(gen_random_uuid(),'${pub}','${client}','active');
insert into organization_access_grants select id,auth.uid(),true from organization_relationships;`);
for(const name of ['210000_workspace_reviews','230000_magazine'])await db.exec(readFileSync('supabase/migrations/20261230'+name+'.sql','utf8'));
await db.exec(`insert into private.workspace_tools values('${pub}','{"projects":true,"label":"Issues"}');set role authenticated`);
async function call(workspace,action,args={}){
 await db.query("select set_config('test.workspace',$1,false)",[workspace]);
 return (await db.query("select ditto_magazine($1,$2,$3) as data",[workspace,action,JSON.stringify(args)])).rows[0].data
}
if(process.argv.includes('--browser')){
 const {createInterface}=await import('node:readline');
 console.log(JSON.stringify({pub,client}));
 for await(const line of createInterface({input:process.stdin})){
  const [fn,{workspace,action,args}]=JSON.parse(line);
  try{
    await db.query("select set_config('test.workspace',$1,false)",[workspace]);
    const data=fn==='ditto_workspace'?(await db.query('select ditto_workspace($1,$2,$3) as data',[workspace,action,JSON.stringify(args)])).rows[0].data:await call(workspace,action,args);
    console.log(JSON.stringify({data}));
  }catch(e){console.log(JSON.stringify({error:{message:e.message}}))}
 }
 process.exit(0);
}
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
await db.exec('reset role;update organization_access_grants set can_view=true;set role authenticated');
await call(client,'withdraw',{publisher,ad});
assert.equal(await call(pub,'download',{ad}),null);
await assert.rejects(call(pub,'release',{booking}),/changed/);
await call(pub,'release',{booking,previous:ad});
await call(pub,'remove',{publication,spec,folder});
console.log('Magazine permissions, approval, capacity and issue isolation passed');
await db.close();
