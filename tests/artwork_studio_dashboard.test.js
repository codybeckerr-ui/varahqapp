const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const src=fs.readFileSync('assets/artwork-studio-pilot.js','utf8');
function harness(search,state,remote){
  let roles=0,shows=[],calls=[],insertions=0;
  const initialRole=()=>roles++;
  const initialShow=view=>{shows.push(view);state.currentView=view;};
  const ctx={location:{search},URLSearchParams,state,applyRoleView:initialRole,show:initialShow,
    escapeHtml:String,sb:{rpc:(...a)=>{calls.push(a);return remote(...a);}},
    document:{querySelectorAll:()=>[],querySelector:()=>({after:()=>insertions++}),createElement:()=>({dataset:{},addEventListener(){},remove(){}})},
    content:{querySelector:()=>true},console};
  vm.createContext(ctx);vm.runInContext(src,ctx);
  return {ctx,initialRole,initialShow,get roles(){return roles},shows,calls,get insertions(){return insertions}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('ordinary dashboard is completely unchanged',()=>{
  const h=harness('',{isAdmin:true,organization:{id:'a'}},()=>assert.fail('no cloud call'));
  assert.equal(h.ctx.applyRoleView,h.initialRole);assert.equal(h.ctx.show,h.initialShow);
});
test('preview user and delegated clients do not call new backend',()=>{
  for(const state of [{isAdmin:false},{isAdmin:true,previewAsUser:true},{isAdmin:true,delegatedAccess:{grant:{}}}]){
    const h=harness('?artworkPilot=1',{...state,organization:{id:'a'}},()=>assert.fail());
    h.ctx.applyRoleView();h.ctx.show('templates');assert.equal(h.roles,1);assert.deepEqual(h.shows,['templates']);assert.equal(h.insertions,0);
  }
});
test('unconfigured, missing or denied schema fails closed',async()=>{
  for(const remote of [async()=>({data:{enabled:false}}),async()=>({error:{message:'missing'}})]){
    const h=harness('?artworkPilot=1',{isAdmin:true,organization:{id:'a'}},remote);
    h.ctx.applyRoleView();await tick();h.ctx.show('artworkpilot');assert.deepEqual(h.shows,['home']);assert.equal(h.insertions,0);
  }
});
test('workspace switch discards stale authorization response',async()=>{
  let confirm;const remote=()=>new Promise(resolve=>{confirm=resolve});
  const state={isAdmin:true,organization:{id:'a'}};
  const h=harness('?artworkPilot=1',state,remote);
  h.ctx.applyRoleView();state.organization.id='b';confirm({data:{enabled:true}});await tick();
  assert.equal(h.insertions,0);
});
test('authorized opt-in inserts one navigation link; unrelated views retain original show',async()=>{
  const h=harness('?artworkPilot=1',{isAdmin:true,organization:{id:'a'}},async()=>({data:{enabled:true}}));
  h.ctx.applyRoleView();await tick();h.ctx.show('templates');h.ctx.show('downloads');
  assert.equal(h.insertions,1);assert.deepEqual(h.shows,['templates','downloads']);
  assert.equal(h.calls.length,1);
});
