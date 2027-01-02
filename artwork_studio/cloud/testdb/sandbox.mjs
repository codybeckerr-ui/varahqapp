/**
 * Local, disposable Artwork Studio sandbox. No customer data, Supabase project,
 * public inbound listener, persistent database, or credentials. Uses real Postgres WASM.
 */
import {PGlite} from '@electric-sql/pglite';
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const port=Number(process.env.DITTO_SANDBOX_PORT||8790);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port.');
const base='http://127.0.0.1:'+port,org='10000000-0000-4000-8000-000000000001',admin='20000000-0000-4000-8000-000000000001',worker='20000000-0000-4000-8000-000000000003';
const adminToken=randomBytes(32).toString('base64url'),workerToken=randomBytes(32).toString('base64url');
const repo=fileURLToPath(new URL('../../../',import.meta.url));
const db=new PGlite();
await db.exec(await readFile(new URL('bootstrap.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../pilot.sql',import.meta.url),'utf8'));
await db.query("insert into public.organizations(id,name) values($1,'Ditto Test Studio')",[org]);
await db.query("insert into auth.users(id) values($1),($2)",[admin,worker]);
await db.query("insert into public.organization_members values($1,$2,'owner')",[org,admin]);
await db.query("insert into private.artwork_pilot_workspaces(org,enabled) values($1,true)",[org]);
await db.query("insert into private.artwork_pilot_workers(org,person) values($1,$2)",[org,worker]);
const fixture=execFileSync(process.env.DITTO_PYTHON||'python3',['-c','import fitz,sys; d=fitz.open(); p=d.new_page(width=252,height=144); p.draw_rect(p.rect,fill=(.08,.34,.30),color=None); p.insert_text((32,67),"DITTO TEST CARD",fontsize=15,color=(1,1,1)); p.insert_text((32,88),"Synthetic artwork / 3.5 x 2 in",fontsize=9,color=(1,1,1)); sys.stdout.buffer.write(d.tobytes())'],{cwd:repo});
const routes={
 status:['admin',['p_org']],settings:['admin',['p_org','p_kind']],pause:['admin',['p_org','p_paused']],list:['admin',['p_org']],
 enqueue:['admin',['p_org','p_filename','p_service','p_options','p_source']],
 approve:['admin',['p_org','p_job','p_hash','p_revision']],artifact:['admin',['p_org','p_job','p_kind']],
 cancel:['admin',['p_org','p_job']],retry:['admin',['p_org','p_job']],
 claim:['worker',['p_org']],ping:['worker',['p_org','p_state']],finish:['worker',['p_org','p_job','p_lease','p_status','p_report','p_error','p_result','p_preview']]
};
const equal=(a,b)=>typeof a==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
let serial=Promise.resolve();
async function rpc(role,action,args){
 const spec=routes[action];if(!spec||spec[0]!==role||!args||args.p_org!==org||spec[1].some(k=>!(k in args)))throw Error('RPC not authorized or malformed.');
 // One connection, strictly serialize session-role switching and execution.
 const next=serial.then(async()=>{
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[role==='admin'?admin:worker]);
  await db.exec('set role authenticated');
  try{return (await db.query('select public.artwork_pilot_'+action+'('+spec[1].map((_,i)=>'$'+(i+1)).join(',')+') as output',spec[1].map(k=>args[k]))).rows[0].output;}
  finally{await db.exec('reset role');}
 });
 serial=next.catch(()=>{});return next;
}
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shell(){return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Ditto · Artwork Studio Test</title><link rel="stylesheet" href="/${adminToken}/pilot.css"><style>body{margin:0;font:15px system-ui;color:#173b39;background:#f3f8f7}header{display:flex;align-items:center;justify-content:space-between;padding:19px 30px;background:white;border-bottom:1px solid #d7e4e1}header b{font-size:24px}main{max-width:1150px;margin:auto;padding:22px}h1,h2,h3{margin:0 0 12px}p{line-height:1.5}button{cursor:pointer}.nav{display:flex;gap:8px}.nav button,.btn{border:0;background:#116a64;color:white;border-radius:8px;padding:10px 14px;font:inherit}.btn.secondary{background:#e4eeec;color:#244e48}.btn:disabled{opacity:.45}.card{background:white;border:1px solid #d8e6e2;border-radius:12px;padding:21px}.pill{padding:5px 8px;background:#edf4f1;border-radius:16px;font-size:12px}input,select{padding:8px;border:1px solid #c1d6d1;border-radius:6px;background:white;color:#183c39;box-sizing:border-box}small,.muted{color:#5f7672}.local{border:1px solid #bdddd7;background:#eaf6f1;border-radius:8px;padding:12px;margin-bottom:16px}.local a{color:#07574d}</style>
<header><b>ditto.</b><nav class="nav"><button data-view="home">Home</button><button data-view="brandkit">Brand Library</button></nav></header>
<main><div class="local"><b>Local test only</b> — no production connection. <a href="/${adminToken}/fixture.pdf" download>Download the synthetic 3.5 × 2 card</a>. Use only this sample. All jobs disappear when the test service stops.</div><h1 id="title">Home</h1><div id="content"></div></main>
<script src="/${adminToken}/shell.js"></script><script src="/${adminToken}/pilot.js"></script><script src="/${adminToken}/start.js"></script></html>`}
const css=await readFile(new URL('../../../assets/artwork-studio-pilot.css',import.meta.url));
const js=await readFile(new URL('../../../assets/artwork-studio-pilot.js',import.meta.url));
const shellJs=`const state={isAdmin:true,organization:{id:${JSON.stringify(org)}},currentView:'home'},content=document.getElementById('content'),title=document.getElementById('title'),views={home:()=>'<section class="card"><h2>Artwork Studio test workspace</h2><p>Open Artwork Studio in the navigation to submit your synthetic artwork. No live brand assets are loaded.</p></section>',brandkit:()=>'<section class="card"><h2>Test Brand Library</h2><p>No real assets loaded.</p></section>'};
const escapeHtml=${esc.toString()};
const sb={rpc:async(name,args)=>{try{const r=await fetch('/${adminToken}/rpc',{method:'POST',headers:{'Content-Type':'application/json','X-Ditto-Local':'1'},body:JSON.stringify({action:name.replace('artwork_pilot_',''),args})});const data=await r.json();return r.ok?{data}:{error:{message:data.error||'Request failed'}};}catch(e){return{error:{message:'Local test database unavailable'}};}}};
let show=(view)=>{state.currentView=view;content.innerHTML=(views[view]||views.home)();title.textContent=view==='brandkit'?'Brand Library':view==='home'?'Home':'';};let applyRoleView=()=>{};
document.querySelectorAll('.nav [data-view]').forEach(b=>b.onclick=()=>show(b.dataset.view));`;
const startJs="show('home');applyRoleView();";
function respond(res,status,type,data){
 const body=Buffer.isBuffer(data)?data:Buffer.from(data);
 res.writeHead(status,{'Content-Type':type,'Content-Length':body.length,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
 res.end(body);
}
const json=(res,status,obj)=>respond(res,status,'application/json',JSON.stringify(obj));
const server=createServer(async(req,res)=>{
 if(req.headers.host!=='127.0.0.1:'+port)return json(res,403,{error:'Loopback host required'});
 const url=new URL(req.url,base), [,token,part]=url.pathname.split('/');
 const isAdmin=equal(token,adminToken),isWorker=equal(req.headers.authorization,'Bearer '+workerToken);
 if(req.method==='GET'&&isAdmin){
  if(!part)return respond(res,200,'text/html; charset=utf-8',shell());
  if(part==='pilot.css')return respond(res,200,'text/css; charset=utf-8',css);
  if(part==='pilot.js')return respond(res,200,'application/javascript; charset=utf-8',js);
  if(part==='shell.js')return respond(res,200,'application/javascript; charset=utf-8',shellJs);
  if(part==='start.js')return respond(res,200,'application/javascript; charset=utf-8',startJs);
  if(part==='fixture.pdf'){res.setHeader('Content-Disposition','attachment; filename=ditto-test-card.pdf');return respond(res,200,'application/pdf',fixture);}
 }
 const role=req.method==='POST'&&isAdmin&&part==='rpc'&&req.headers.origin===base&&req.headers['x-ditto-local']==='1'?'admin':req.method==='POST'&&url.pathname==='/worker/rpc'&&isWorker?'worker':null;
 if(!role)return json(res,404,{error:'Unavailable'});
 try{
  let total=0;const chunks=[];
  for await(const chunk of req){total+=chunk.length;if(total>32*1024*1024)throw Error('Local request too large');chunks.push(chunk);}
  const {action,args}=JSON.parse(Buffer.concat(chunks).toString());if(!Object.hasOwn(routes,action))throw Error('Unknown RPC.');
  // Synthetic-only: admin may enqueue the exact generated sample only. Vector
  // held jobs use the same PDF sample; arbitrary files are rejected.
  if(action==='enqueue'&&!Buffer.from(args.p_source||'','base64').equals(fixture))throw Error('Use the generated synthetic test card only.');
  return json(res,200,await rpc(role,action,args));
 }catch(e){return json(res,400,{error:String(e.message||'Local test failed').slice(0,300)});}
});
server.listen(port,'127.0.0.1',()=>{console.log('LOCAL SANDBOX — no live connection');console.log('Dashboard: '+base+'/'+adminToken+'?artworkPilot=1');console.log('Worker URL: '+base);console.log('Worker workspace: '+org);console.log('Worker pairing code: '+workerToken);console.log('Stop with Ctrl+C. All test data is ephemeral.');});
