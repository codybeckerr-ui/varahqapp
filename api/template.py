"""Authenticated Python compiler/renderer. No service-role credential is used here."""
import os
import base64
import json
import logging
import time
import uuid
from urllib.parse import quote
import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from renderer import pdf_fonts, typefaces, reference
from renderer.engine import STORAGE_LIMIT
from fastapi.middleware.cors import CORSMiddleware
from renderer.engine import (BUILTIN_FONTS,TemplateError,compile_template,detect,document,preview,render,resolve_values,validate_fields,b64,unb64,validate_font)
from renderer.production import settings, preflight
from renderer.google_fonts import download_font, list_fonts, preview_catalog

URL='https://wzgfzopxltgfkejpofat.supabase.co'
KEY='sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc'
app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
app.add_middleware(CORSMiddleware,allow_origins=['https://dittosuite.com','https://app.dittosuite.com','https://varahqapp.vercel.app','http://127.0.0.1:4173','http://localhost:4173','null'],allow_methods=['POST','GET'],allow_headers=['Authorization','Content-Type'])

def renderer_response(payload):
    # The existing gateway reads a single JSON document. Stream its bytes for
    # large responses without changing keys, authentication or storage paths.
    raw = json.dumps(payload, ensure_ascii=False, separators=(',',':'), allow_nan=False).encode()
    if len(raw) <= 3 * 1024 * 1024:
        return payload

    async def chunks():
        for offset in range(0, len(raw), 65536):
            yield raw[offset:offset+65536]

    return StreamingResponse(chunks(), media_type='application/json',
                             headers={'Cache-Control':'private, no-store'})


DEMO_ORG = 'fecadf19-7430-4acb-b889-7e194a85cd24'


def demo_store(request, template, action, payload):
    token = os.getenv('NORTHLINE_DEMO_TOKEN')
    if not token or template['organization_id'] != DEMO_ORG:
        raise PermissionError('Demo workspace required.')
    response = httpx.post(URL+'/functions/v1/northline-demo',
        headers={'Authorization':request.headers['authorization'],'apikey':KEY,'x-demo-secret':token},
        json=dict(payload,action=action,template_id=template['id']),timeout=45)
    if not response.is_success:
        raise TemplateError('Could not store this demo result. Reopen the latest revision and retry.')
    return response.json()


class Backend:
    def __init__(self,authorization):
        if not authorization.startswith('Bearer '): raise PermissionError('Please sign in again.')
        self.client=httpx.Client(base_url=URL,headers={'apikey':KEY,'Authorization':authorization},timeout=25)
    def request(self,method,path,**kwargs):
        r=self.client.request(method,path,**kwargs)
        if r.status_code>=400:
            if r.status_code in (401,403): raise PermissionError('You do not have access to this template. Sign in with the correct organization account.')
            try: msg=r.json().get('message','The saved template could not be loaded.')
            except Exception: msg='The template service could not complete the request.'
            raise TemplateError(msg)
        return r
    def rows(self,table,**filters):
        return self.request('GET','/rest/v1/'+table,params=filters).json()
    def file(self,bucket,path):
        r=self.request('GET','/storage/v1/object/authenticated/'+bucket+'/'+quote(path,safe='/'))
        if len(r.content)>25*1024*1024: raise TemplateError('File is too large.')
        return r.content

def organization_access(db, organization_id, user_id):
    memberships=db.rows('organization_members',organization_id='eq.'+organization_id,user_id='eq.'+user_id)
    if memberships:
        return {'view':True,'manage_templates':memberships[0]['role'] in ('owner','admin')}
    relationships=db.rows('organization_relationships',client_organization_id='eq.'+organization_id,status='eq.active',select='id')
    for relationship in relationships:
        grants=db.rows('organization_access_grants',relationship_id='eq.'+relationship['id'],user_id='eq.'+user_id,select='can_view,can_manage_templates')
        if grants and grants[0].get('can_view'):
            return {'view':True,'manage_templates':bool(grants[0].get('can_manage_templates'))}
    return {'view':False,'manage_templates':False}

@app.get('/api/template')
def health(): return {'service':'Ditto template renderer','version':3}

@app.post('/api/template')
async def endpoint(request:Request):
    started=time.perf_counter(); db=None
    try:
        raw=await request.body()
        if len(raw)>8*1024*1024: raise TemplateError('The request is too large.')
        body=json.loads(raw)
        if not isinstance(body,dict): raise TemplateError('Invalid request.')
        db=Backend(request.headers.get('authorization',''))
        user=db.request('GET','/auth/v1/user').json()
        action=body.get('action')
        if action=='validate_preset':
            return {'production': settings(body['production'])}
        if action=='font_catalog':
            organization_id=str(uuid.UUID(body['organization_id']))
            access=organization_access(db,organization_id,user['id'])
            if not access['manage_templates']: raise PermissionError('Template management access required.')
            offset=max(0,min(100000,int(body.get('offset',0))))
            return {'fonts':list_fonts(body.get('query',''),body.get('limit',80),offset=offset)}
        if action=='font_add':
            org=str(uuid.UUID(body['organization_id']))
            if not organization_access(db,org,user['id'])['manage_templates']:
                raise PermissionError('Template management access required.')
            data=unb64(body.get('font',''))
            if len(data)>5*1024*1024 or body.get('licensed') is not True:
                raise TemplateError('Confirm permission to use and embed a font of 5 MB or less.')
            name=typefaces.upload_name(data)
            if 'original' in body and (not isinstance(body['original'],str) or not pdf_fonts.key(name)
                                       or pdf_fonts.face_key(name)!=pdf_fonts.face_key(body['original'])):
                raise TemplateError(f'This file is {name}. Choose the original font with the same weight and style.')
            ident=typefaces.library(db,org,'add',name=name,data=b64(data),shared=body.get('shared') is True)
            return dict(id='library:'+ident,name=name,source='organization')
        if action=='font_check':
            data=unb64(body.get('font',''))
            if len(data)>5*1024*1024: raise TemplateError('Font files must be at most 5 MB.')
            access=organization_access(db,str(uuid.UUID(body['organization_id'])),user['id'])
            if not access['manage_templates']: raise PermissionError('Template management access required.')
            return {'name':validate_font(data)}
        template_id=str(uuid.UUID(body['template_id']))
        rows=db.rows('templates',id='eq.'+template_id)
        if not rows: raise PermissionError('Template not found or access denied.')
        template=rows[0]
        demo = action in ('demo_test','demo_generate')
        if demo:
            if template['organization_id']!=DEMO_ORG or not os.getenv('NORTHLINE_DEMO_TOKEN'):
                raise PermissionError('Demo workspace required.')
            action = 'compile' if action=='demo_test' else 'generate'
        access=organization_access(db,template['organization_id'],user['id'])
        if not access['view']: raise PermissionError('Organization access required.')
        admin=access['manage_templates']
        profiles=db.rows('profiles',id='eq.'+user['id']); profile=profiles[0] if profiles else {}
        if action in ('inspect','detect','save','compile','preflight','master_page','preview_v2','visual_scan','font_sample','font_choice') and not admin: raise PermissionError('Template management access required.')
        fields=db.rows('template_fields',template_id='eq.'+template_id,order='page_number,y,x')
        if action in ('inspect','detect','save','compile','preflight','master_page','preview_v2','visual_scan','font_sample','font_choice'):
            expected=template['organization_id']+'/'+template_id+'/master.pdf'
            if template['master_file_path']!=expected: raise TemplateError('The master path does not match this template.')
            master=db.file('template-masters',expected)
            fonts=db.rows('organization_fonts',organization_id='eq.'+template['organization_id'])
        org=template['organization_id']
        saved={}
        if action in ('inspect','detect','visual_scan','font_sample','font_choice'):
            try:
                saved=typefaces.library(db,org)
                fonts=fonts+saved.get('fonts',[])
            except (TemplateError,PermissionError,httpx.HTTPError):
                saved={}
        if action in ('font_choice','font_sample'):
            fid=body.get('font_id','')
            source=body.get('source_key','')
            if action=='font_choice' and body.get('forget') is True:
                typefaces.library(db,org,'forget',source=source)
                return {'forgotten':True}
            if not isinstance(fid,str) or not fid: raise TemplateError('Choose a font.')
            data=typefaces.resolve_file(db,org,master,fonts,fid)
            if action=='font_choice':
                if not source or fid.startswith('pdf:'):raise TemplateError('Only reusable fonts can be remembered.')
                typefaces.library(db,org,'remember',source=source,font=fid)
                return {'remembered':True}
            text=' '.join(str(body.get('text','')).split())[:60] or 'Sample name'
            pix=typefaces.specimen(data,text)
            if not pix:raise TemplateError('This font cannot display the sample characters.')
            sample={'image':b64(pix.tobytes('png'))}
            if isinstance(body.get('field'),dict):
                try:
                    sample.update(typefaces.on_art(master,body['field'],data,text))
                except (TemplateError,ValueError,TypeError,KeyError):
                    sample['warning']='Sample only. Check the fit in Save & preview.'
            return JSONResponse(sample,headers={'Cache-Control':'private, no-store'})
        if action=='visual_scan':
            from renderer.visual import inspect, region
            if 'box' in body:
                index=body.get('page',0)
                result=region(master,index,body['box'])
                if result.get('kind')=='text' and not result.get('scanned'):
                    import fitz as pdf_lib
                    from renderer.text_fit import measure
                    with document(master) as doc:
                        found=measure(doc[index],pdf_lib.Rect(body['box']))
                        if found:
                            result['fit_box']=list(found[0])
                return JSONResponse(typefaces.match_region(master,index,body['box'],result,fonts,saved),headers={'Cache-Control':'private, no-store'})
            return JSONResponse(inspect(master,body.get('page',0)),headers={'Cache-Control':'private, no-store'})
        if action=='preview_v2':
            # Read-only admin check. Never pass this result to record_template_test.
            from renderer import compiler_v2
            if body.get('revision')!=template['revision']:
                raise TemplateError('The template changed. Reopen the latest revision.')
            candidate=body.get('fields',fields)
            if not isinstance(candidate,list) or not 1<=len(candidate)<=40 or not all(isinstance(f,dict) for f in candidate):
                raise TemplateError('Configure 1–40 fields before checking.')
            available={name:path.read_bytes() for name,path in BUILTIN_FONTS.items()}
            available.update(pdf_fonts.selected(master,candidate))
            for field in candidate:
                if not isinstance(field.get("style_metadata"),dict): raise TemplateError("Invalid field configuration.")
                fid=field['style_metadata'].get('font_id')
                if not isinstance(fid,str) or fid in available:
                    continue
                if fid.startswith('library:'):
                    available[fid]=typefaces.read_library(db,org,fid)
                elif fid.startswith(('google:', 'open:')):
                    available[fid]=download_font(fid)
                else:
                    found=next((f for f in fonts if f['id']==fid),None)
                    if found:
                        available[fid]=db.file('brand-fonts',found['file_path'])
            result=compiler_v2.check(master,candidate,available,
                body.get('production',template.get('production_spec')),
                body.get('values',{}),profile,body.get('page',0))
            return JSONResponse(result,headers={'Cache-Control':'private, no-store'})
        if action=='master_page':
            if 'region' in body:
                from renderer.engine import zoom_preview
                return JSONResponse(zoom_preview(master,body.get('page',0),body['region']),
                                    headers={'Cache-Control':'private, no-store'})
            index=int(body.get('page',0))
            if not 0<=index<len(document(master)): raise TemplateError('Choose a valid page.')
            return {'preview':preview(master,index)}
        if action=='preflight':
            spec=settings(body.get('production'))
            incoming=body.get('fields',[])
            if incoming: validate_fields(incoming,detect(master)['pages'])
            return {'warnings':preflight(master,spec,incoming),'production':spec}
        if action in ('inspect','detect'):
            detected=detect(master)
            if action=='inspect':
                with document(master) as original:
                    for info,page in zip(detected['pages'],original):
                        if page.trimbox!=page.cropbox:
                            info['trim']=list(page.trimbox)
            # Reopen empty drafts with the same read-only suggestions as an upload.
            # Leave configured templates, explicit variables and fixed PDFs alone.
            empty_draft = not fields and not template.get('download_only')
            if template['status']=='draft' and (action=='detect' or (empty_draft and
                    (body.get('scan_upload') is True or not detected['fields']))):
                from renderer.auto_fields import suggest
                suggest(master, detected, quick=body.get("quick_setup") is True)
                if empty_draft and not detected['fields']:
                    from renderer.auto_fields import contact_placeholders
                    contact_placeholders(master, detected)
            # Default only fresh suggestions. Existing fields and published bundles keep their rules.
            if template['status']=='draft' and (empty_draft or action=='detect'):
                for candidate in detected['fields']:
                    meta = candidate['style_metadata']
                    if candidate['max_lines']==1 and meta.get('box_kind','text')=='text':
                        candidate['overflow_rule']='shrink'
                        meta['fill_box']=True
            result_fields=fields if fields and action=='inspect' else detected['fields']
            if action=='inspect' and fields and template['status']=='draft' and any(f['style_metadata'].get('replace_text') for f in fields):
                from renderer.text_fit import adjust
                with document(master) as doc:
                    for i in adjust(doc,result_fields):
                        detected['warnings'].append(f"{result_fields[i]['label']}: fitted to the original lettering. Save to keep this adjustment.")
            google_fonts=[]; fonts_status='connected'
            # Check previously substituted originals in the same PDF extraction pass.
            probes = {}
            if action=='inspect' and fields and template['status']!='published':
                for f in fields:
                    m=f['style_metadata']
                    source=m.get('source_font')
                    if source and m.get('font_id') and m.get('font_match') not in ('exact','approved') and m.get('box_kind') not in ('image','graphic'):
                        probes.setdefault(source,dict(page_number=f['page_number'],style_metadata=dict(source_font=source)))
            pdf_choices=pdf_fonts.assign(master,result_fields+list(probes.values()),fonts,fresh=action=='detect' or not fields)
            for field in result_fields:
                meta=field['style_metadata']
                if meta.get('box_kind') in ('image','graphic'):continue
                if meta.get('source_font'):
                    meta['source_key']=meta.get('source_key') or pdf_fonts.key(meta['source_font'])
                    meta.setdefault('metrics',typefaces.style(meta['source_font']))
                if action=='detect' or not fields or (template['status']=='draft' and not meta.get('font_id')):
                    typefaces.apply_choice(meta,saved,fonts)
                    if meta.get('font_id') and not meta.get('font_match') and any(f['id']==meta['font_id'] for f in fonts):
                        meta['font_match']='exact'
            try:
                selected_google=[f.get('style_metadata',{}).get('font_id','') for f in result_fields if f.get('style_metadata',{}).get('font_id','').startswith(('google:', 'open:'))]
                google_fonts=list_fonts(limit=50,selected_ids=selected_google)
            except TemplateError as exc: fonts_status=str(exc)
            if action=='detect' or not fields:
                typefaces.enrich(master,result_fields)
            for face in sorted({f['style_metadata']['source_font'] for f in result_fields
                                if f['style_metadata'].get('source_subset') and
                                f['style_metadata'].get('source_font') and not f['style_metadata'].get('font_id')}):
                detected['warnings'].append(f'{face} is embedded as a subset. Use the complete licensed font for new lettering or review a replacement.')
            guides=[]
            if template['status']!='published':
                try:
                    originals={k:v['style_metadata'].get('font_id') for k,v in probes.items()}
                    guides=typefaces.font_guides(master,result_fields,originals,fonts_status=='connected')
                except Exception:
                    logging.warning('Font comparison unavailable. Retaining existing font controls.')
            # Include ranked styles outside the first search page in both pickers.
            suggested = {r['id'] for g in guides for r in g.get('options',[])}
            for f in result_fields:
                ranks = f['style_metadata'].get('suggestions')
                if isinstance(ranks,list):
                    suggested.update(r['id'] for r in ranks[:3] if isinstance(r,dict) and isinstance(r.get('id'),str))
            known = {r['id'] for r in google_fonts}
            for fid in sorted(suggested - known):
                if fid.startswith('open:'):
                    google_fonts.append(dict(id=fid,name=fid[5:].replace(':',' · '),source='open'))
            saved_test={}
            if action=='inspect' and template['status'] in ('testing','published'):
                records=db.rows('template_compilations',template_id='eq.'+template_id,revision='eq.'+str(template['revision']))
                if records:
                    compiled=json.loads(db.file('template-compiled',records[0]['bundle_path']))
                    tested,_=render(compiled,records[0]['report']['tested_values'],'pdf' if (compiled.get('production') or {}).get('autoBleed') else 'proof')
                    saved_test={'report':records[0]['report'],'testPreview':preview(tested)}
            return {**saved_test,'fontGuides':guides,'template':template,'fields':result_fields,'warnings':detected['warnings'],'pages':detected['pages'],'preview':preview(master),'fonts':pdf_choices+[{'id':name,'name':name,'source':'built-in'} for name in BUILTIN_FONTS]+google_fonts+[{'id':f['id'],'name':f['name'],'source':f.get('source','organization')} for f in fonts], 'fontCatalog':'preview' if preview_catalog() else 'google','fontsStatus':fonts_status,'profile':{k:profile.get(k,'') for k in ('full_name','email','title','phone','website')}}
        if action=='save':
            incoming=body.get('fields'); validate_fields(incoming,detect(master)['pages'])
            changes=[]
            if any(f['style_metadata'].get('replace_text') for f in incoming):
                from renderer.text_fit import adjust
                with document(master) as doc:
                    changes=adjust(doc,incoming)
            payload={'p_template_id':template_id,'p_revision':body.get('revision'),'p_fields':incoming}
            rpc='save_template_fields'
            if template.get('production_spec') is not None or body.get('production') is not None:
                rpc='save_ditto_template'
                payload['p_spec']=settings(body.get('production',template.get('production_spec')))
            revision=db.request('POST','/rest/v1/rpc/'+rpc,json=payload).json()
            return {'revision':revision,'status':'draft','adjusted':[{ 'index':i,'field':incoming[i]} for i in changes]}
        if action=='compile':
            if template['status'] not in ('draft','testing'): raise TemplateError('Return this template to draft before testing changes.')
            if body.get('revision')!=template['revision']: raise TemplateError('The template changed. Reopen it and test the latest saved version.')
            spec=settings(template.get('production_spec'))
            notices=preflight(master,spec,fields)
            font_data={name:path.read_bytes() for name,path in BUILTIN_FONTS.items()}
            font_data.update(pdf_fonts.selected(master,fields))
            for f in fields:
                fid=f['style_metadata'].get('font_id')
                if fid in font_data: continue
                if isinstance(fid,str) and fid.startswith('library:'):
                    font_data[fid]=typefaces.read_library(db,org,fid);continue
                if isinstance(fid,str) and fid.startswith(('google:', 'open:')):
                    font_data[fid]=download_font(fid); continue
                found=next((font for font in fonts if font['id']==fid),None)
                if found: font_data[fid]=db.file('brand-fonts',found['file_path'])
            if any(f['style_metadata'].get('auto_id') or f['style_metadata'].get('smart_overlap') for f in fields):
                from renderer import compiler_v2
                bundle, checks = compiler_v2.compile_template(master, fields, font_data)
                notices.extend(checks)
                # Emit the existing delivery format after V2 has verified source removal.
                bundle['schema'] = 1
                bundle.pop('production', None)
                for field in bundle['fields']:
                    field['style_metadata'].pop('source_text', None)
            else:
                bundle=compile_template(master,fields,font_data)
            values=resolve_values(bundle['fields'],body.get('values',{}),profile,admin_test=True)
            quality={}
            if spec:
                bundle['production']=spec
                # Test the actual output codec, page boxes and conversion before publication.
                exported,_=render(bundle,values,spec['format'],quality=quality)
                if len(exported)>STORAGE_LIMIT:
                    raise TemplateError('The export exceeds the delivery limit. Reduce raster content or JPEG quality.')
            pdf,fitted=render(bundle,values,'proof')
            if not demo and body.get('preview_only') is True:
                return renderer_response(dict(revision=template['revision'],preview=preview(exported if spec and spec['format']=='pdf' else pdf),
                    report=dict(fit=fitted,stress=[],tested_values=values,preflight=notices+quality.get('notes',[]),quality=quality or None)))
            stress=[]
            for name in ('Cody Becker','Christopher Montgomery','Alexandria-Rose Richardson','Jordan Lee','Morgan Williams'):
                trial=dict(values)
                for f in bundle['fields']:
                    if f['data_source']=='user.full_name': trial[f['variable_name']]=name
                try:
                    _,fit=render(bundle,trial,'proof'); stress.append({'name':name,'result':'fits','fit':fit})
                except TemplateError as e: stress.append({'name':name,'result':'rejected','message':str(e)})
            report={'fit':fitted,'stress':stress,'tested_values':values,'elapsed_ms':round((time.perf_counter()-started)*1000)}
            if spec:
                report.update(production=spec,preflight=notices)
                if quality:
                    report['quality']=quality
                    notices.extend(quality['notes'])
            remaining=STORAGE_LIMIT-len(json.dumps(bundle))
            if remaining<0: raise TemplateError('The compiled template exceeds the 25 MB storage limit. Use a smaller PDF or fewer full fonts.')
            reference.attach(bundle,master,remaining)
            if demo:
                stored = demo_store(request,template,action,dict(bundle=bundle,report=report,revision=template['revision']))
                return {**stored,'revision':template['revision'],'report':report,'preview':preview(exported if spec and spec['format']=='pdf' else pdf)}
            return renderer_response({'bundle':bundle,'revision':template['revision'],'report':report,'preview':preview(exported if spec and spec['format']=='pdf' else pdf),'pdf':'' if spec else b64(pdf)})
        if action in ('thumbnail','personalize','generate','proof','request_review','review_preview'):
            if template['status']!='published': raise TemplateError('This template is not published yet.')
            records=db.rows('template_compilations',template_id='eq.'+template_id,revision='eq.'+str(template['revision']))
            if not records: raise TemplateError('The published template needs to be tested again.')
            bundle=json.loads(db.file('template-compiled',records[0]['bundle_path']))
            spec=bundle.get('production')
            if spec!=template.get('production_spec'):
                raise TemplateError('The production settings changed. Test this template again.')
            if action=='thumbnail':
                # Render only after the normal published-template access and revision checks.
                import fitz
                try:
                    values=resolve_values(bundle['fields'],{},profile)
                    if any(not values.get(f['variable_name']) for f in reference.text_fields(bundle)):
                        image = reference.image(db,template,bundle,fields,admin)
                        return {'image':reference.thumbnail(image),'personalized':False}
                    pdf,_=render(bundle,values,'proof')
                    personalized=True
                except TemplateError:
                    image = reference.image(db,template,bundle,fields,admin)
                    return {'image':reference.thumbnail(image),'personalized':False}
                with fitz.open(stream=pdf,filetype='pdf') as doc:
                    page=doc[0]
                    scale=min(3,440/max(page.rect.width,page.rect.height))
                    image=page.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False)
                    return {'image':b64(image.tobytes('png')),'personalized':personalized}
            if action=='personalize':
                values={}
                for f in bundle['fields']:
                    source=f['data_source']; value=(profile.get(source[5:]) if source.startswith('user.') else None) or f['style_metadata'].get('default_value','')
                    values[f['variable_name']]=value
                return {'template':{'id':template_id,'name':template['name'],'production_spec':spec,'revision':template['revision']},'fields':[{'variable_name':f['variable_name'],'label':f['label'],'required':f['required'],'user_editable':f['user_editable'], 'box_kind':f['style_metadata'].get('box_kind')} for f in bundle['fields']], 'values':values,'preview':reference.image(db,template,bundle,fields,admin)}
            review=bool(spec and spec.get('review'))
            if action=='review_preview':
                matches=db.rows('ditto_requests',id='eq.'+str(uuid.UUID(body['request_id'])),template_id='eq.'+template_id,revision='eq.'+str(template['revision']),asset_id='is.null')
                if not matches or not review: raise PermissionError('This proof is no longer available.')
                values=resolve_values(bundle['fields'],matches[0]['field_values'],{},admin_test=True)
            else:
                values=resolve_values(bundle['fields'],body.get('values',{}),profile)
            if action in ('proof','review_preview','request_review'):
                pdf,_=render(bundle,values,'proof')
                if action=='request_review':
                    if not review: raise TemplateError('This design does not require approval.')
                    db.request('POST','/rest/v1/ditto_requests',json={'organization_id':template['organization_id'],'template_id':template_id,'revision':template['revision'],'field_values':values})
                    return {'submitted':True}
                page=int(body.get('page',0))
                if not 0<=page<len(bundle['pages']): raise TemplateError('Choose a valid page.')
                return {'file':preview(pdf,page),'pages':len(bundle['pages']),'elapsed_ms':round((time.perf_counter()-started)*1000)}
            if review:
                approvals=db.rows('ditto_requests',user_id='eq.'+user['id'],template_id='eq.'+template_id,revision='eq.'+str(template['revision']),asset_id='is.null',status='eq.approved',select='field_values')
                if not any(a['field_values']==values for a in approvals):
                    raise PermissionError('Submit these exact details for review before downloading.')
            output=body.get('format','pdf')
            if output not in ('pdf','png','jpg'): raise TemplateError('Invalid download format.')
            quality={}
            result,fit=render(bundle,values,output,quality=quality)
            if quality:
                # Retain relevant artwork and edge cautions from the approved sample.
                saved=records[0].get('report') or {}
                for note in saved.get('preflight',[]):
                    if ('mirrored bleed' in note or 'over an image' in note or 'Check bleed' in note or 'near a fold' in note) and note not in quality['notes']:
                        quality['notes'].append(note)
            if len(result)>STORAGE_LIMIT: raise TemplateError('This file exceeds the delivery limit. Contact your administrator.')
            if demo:
                stored=demo_store(request,template,action,dict(file=b64(result),format=output,values=values,
                    elapsed_ms=round((time.perf_counter()-started)*1000),revision=template['revision']))
                return {**stored,'quality':quality}
            return renderer_response({'quality':quality,'file':b64(result),'format':output,'values':values,'fit':fit,'elapsed_ms':round((time.perf_counter()-started)*1000),'revision':template['revision']})
        raise TemplateError('Unknown template action.')
    except PermissionError as exc: return JSONResponse({'error':str(exc)},status_code=403)
    except (TemplateError,ValueError,KeyError,TypeError) as exc: return JSONResponse({'error':str(exc) if isinstance(exc,TemplateError) else 'Invalid template request.'},status_code=422)
    except Exception:
        logging.exception('Template action failed')
        return JSONResponse({'error':'The renderer could not complete this request. Please try again.'},status_code=500)
    finally:
        if db: db.client.close()
