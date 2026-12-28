import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
const org='fecadf19-7430-4acb-b889-7e194a85cd24';
const check=(r:any)=>{if(r.error)throw Error(r.error.message);return r.data};
Deno.serve(async req=>{
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(req.headers.get('x-demo-secret')||''));
 if(req.method!=='POST'||Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')!=='a880d0f8a7752b2f2b45eb6f7465e573441076927c6c861142b51904136dca97')return new Response('',{status:403});
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 try {
  const auth=req.headers.get('authorization')||'';
  if(!auth.startsWith('Bearer '))return new Response('',{status:401});
  const user=check(await db.auth.getUser(auth.slice(7))).user;
  const member=check(await db.from('organization_members').select('role').eq('user_id',user.id).eq('organization_id',org).single());
  const body=await req.json();
  const t=check(await db.from('templates').select('id,revision,status').eq('id',body.template_id).eq('organization_id',org).single());
  if(t.revision!==body.revision)throw Error('Template changed. Reopen the latest revision.');
  const id=crypto.randomUUID();
  if(body.action==='compile'&&['admin','owner'].includes(member.role)&&['draft','testing'].includes(t.status)){
   const path=org+'/'+t.id+'/'+id+'.json';
   const bucket=db.storage.from('template-compiled');
   check(await bucket.upload(path,JSON.stringify(body.bundle),{contentType:'application/json'}));
   const saved=await db.rpc('record_template_test',{p_template_id:t.id,p_revision:t.revision,p_bundle_path:path,p_report:body.report});
   if(saved.error){await bucket.remove([path]);throw Error(saved.error.message);}
   return Response.json({status:'testing'});
  }
  if(body.action==='generate'&&t.status==='published'&&['pdf','png','jpg'].includes(body.format)){
   const path=org+'/'+user.id+'/'+id+'.'+body.format;
   const bucket=db.storage.from('generated-assets');
   check(await bucket.upload(path,Uint8Array.from(atob(body.file),c=>c.charCodeAt(0)),{contentType:body.format==='pdf'?'application/pdf':body.format==='jpg'?'image/jpeg':'image/png'}));
   const saved=await db.from('generated_assets').insert({id,organization_id:org,template_id:t.id,user_id:user.id,file_path:path,output_format:body.format,input_values:body.values});
   if(saved.error){await bucket.remove([path]);throw Error(saved.error.message);}
   const link=check(await bucket.createSignedUrl(path,300,{download:'Ditto-card.'+body.format}));
   return Response.json({id,url:link.signedUrl,format:body.format,elapsed_ms:body.elapsed_ms});
  }
  return new Response('',{status:403});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Demo request failed'},{status:400});}
});
