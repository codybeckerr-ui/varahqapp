"""Render private review drafts. Optional transactional delivery uses server-only settings."""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
import base64
import hashlib
import html
import json
import os
import re
from email.message import EmailMessage
from email.policy import SMTP
from http.server import BaseHTTPRequestHandler
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID

SUPABASE = 'https://wzgfzopxltgfkejpofat.supabase.co/rest/v1/rpc/ditto_workspace'
PUBLIC_KEY = 'sb_publishable_R4UOrzo-lb95ExANWotdPw_2VSADYzc'
REVIEW = 'https://dittosuite.com/review.html#'
EMAIL = re.compile(r"[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,63}")


def post(url, data, headers):
    req = Request(url, json.dumps(data).encode(), {'Content-Type':'application/json', **headers})
    with urlopen(req,timeout=10) as res:
        return json.load(res)


def field(data, key, limit, multiline=False):
    value = data.get(key,'')
    if not isinstance(value,str) or len(value)>limit or (not multiline and re.search(r'[\r\n]',value)):
        raise ValueError('Invalid '+key)
    return value.strip()


LOGO_PREFIX='data:image/png;base64,'
STYLE_KEYS=('sender','signature','button','logo')


def style(data):
    name=field(data,'sender',120)
    if re.search(r'[<>\x00-\x1f\x7f]',name):
        raise ValueError('Use a display name without an email address.')
    logo=field(data,'logo',135000)
    if logo:
        if not logo.startswith(LOGO_PREFIX):
            raise ValueError('Choose a PNG logo.')
        raw=base64.b64decode(logo[len(LOGO_PREFIX):],validate=True)
        if (not raw.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') or
            not raw.endswith(b'IEND\xaeB`\x82') or
            not all(0<int.from_bytes(raw[i:i+4],'big')<=640 for i in (16,20))):
            raise ValueError('Upload the logo again.')
    button=field(data,'button',7) or '#334155'
    if not re.fullmatch('#[a-fA-F0-9]{6}',button):
        raise ValueError('Choose a button color.')
    return name,logo,button,field(data,'signature',500,True)


def from_address(name,sender):
    if not name:
        return f'Ditto <{sender}>'
    safe=name.replace('\\','\\\\').replace('"','\\"')
    return f'"{safe}" <{sender}>'


def inline(draft):
    payload=draft.copy()
    logo=payload.pop('logo','')
    payload.pop('sender','')
    if logo:
        payload['html']=payload['html'].replace('src="'+logo+'"','src="cid:agency-logo"')
    return payload


def render(data, proof, sample=False):
    sender,logo,button,signature=style(data)
    channels=[int(button[i:i+2],16)/255 for i in (1,3,5)]
    luminance=sum(w*(v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for w,v in zip((.2126,.7152,.0722),channels))
    ink='#000000' if luminance>.179 else '#ffffff'
    mark=f'<img alt="{html.escape(field(data,'brand',120))}" src="{logo}" style="display:block;max-width:180px;max-height:76px">' if logo else ''
    sign='<p style="font-size:14px">'+html.escape(signature).replace(chr(10),'<br>')+'</p>' if signature else ''

    brand = field(data,'brand',120) or 'Ditto'
    subject = field(data,'subject',200)
    message = field(data,'message',1800,True)
    if not subject or not message:
        raise ValueError('Add a subject and message.')
    accent = field(data,'accent',7)
    if not re.fullmatch('#[a-fA-F0-9]{6}',accent):
        accent=button
    link='' if sample else REVIEW+str(UUID(proof['token']))
    title=proof['title']
    version=str(proof['version'])
    due=field(data,'deadline',10)
    expiry=datetime.fromisoformat(proof['expires'].replace('Z','+00:00')).astimezone(ZoneInfo('America/Chicago')).strftime('%Y-%m-%d %I:%M %p')
    if due and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',due):
        raise ValueError('Check the deadline.')
    label='Review reminder' if data.get('reminder') else 'Artwork approval'
    timing=('Artwork due '+due+'  ·  ' if due else '')+'Link expires '+expiry+' Central'
    action='Review artwork'
    helptext='Open the proof to approve this version for production or request changes. Opening it does not approve it.'
    private='This link is private. Please do not forward it.'
    if sample:
        helptext='This sample does not open or approve a proof.'
        private='Test email only. No artwork was shared.'
    href='' if sample else f'href="{link}"'
    fallback='' if sample else f'<br>Button unavailable? <a href="{link}" style="color:inherit">Open your private proof</a>'
    plain='\n\n'.join(filter(None,[brand,label,title+' · Version '+version,message,timing,action+': '+link if link else '',helptext,signature,private]))
    e=html.escape
    body=f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f5;font-family:Arial,sans-serif;color:#1e293b">
<tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:white;border-top:6px solid {accent};border-radius:10px">
<tr><td style="padding:26px 26px 18px;font-size:22px;font-weight:bold;border-bottom:1px solid #e6eaec">{mark or e(brand)}</td></tr>
<tr><td style="padding:26px;font-size:16px;line-height:1.5">
<div style="color:#475569;font-size:12px;font-weight:bold;letter-spacing:1px">{label.upper()} &nbsp; / &nbsp; V{e(version)}</div>
<h1 style="font-size:24px;line-height:1.2;margin:10px 0 18px">{e(title)}</h1>
<p>{e(message).replace(chr(10),'<br>')}</p>
<p style="font-size:14px;font-weight:bold">{e(timing)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="{button}" style="border-radius:7px;padding:14px 24px"><a {href} style="color:{ink};font-weight:bold;text-decoration:none">{action} &rarr;</a></td></tr></table>
<p style="font-size:14px;color:#475569">{helptext}</p>{sign}
<div style="border-top:1px solid #e6eaec;padding-top:16px;font-size:12px;color:#475569">{private}{fallback}</div>
</td></tr></table></td></tr></table>"""
    return {'subject':subject,'html':body,'text':plain,'sender':sender,'logo':logo}


def worker(op, payload):
    secret=os.environ['DITTO_REMINDER_SECRET']
    return post(SUPABASE.rsplit('/',1)[0]+'/ditto_mail_worker',
                {'secret':secret,'op':op,'payload':payload},{'apikey':PUBLIC_KEY})


def reminder_config(data, proof):
    if not data.get('schedule') or data.get('reminder'):
        return None
    if not os.getenv('DITTO_REMINDER_SECRET'):
        raise ValueError('Scheduling is unavailable.')
    due=date.fromisoformat(field(data,'deadline',10))
    lead=data.get('lead',3)
    if lead not in (0,1,2,3,5,7,14):
        raise ValueError('Choose a valid reminder interval.')
    zone=ZoneInfo('America/Chicago')
    today=datetime.now(zone).date()
    expiry=datetime.fromisoformat(proof['expires'].replace('Z','+00:00'))
    dates=sorted({d.isoformat() for d in (due-timedelta(days=lead),due)
                  if today<d and datetime(d.year,d.month,d.day,9,tzinfo=zone)<expiry})
    if not dates:
        raise ValueError('Choose a future deadline before the link expires or turn off reminders.')
    details={'brand':data['brand'],'accent':data.get('accent') or data.get('button') or '#64748B','deadline':due.isoformat(),
             'subject':('Reminder · '+data['subject'])[:200],'message':field(data,'followup',1200,True),
             'reminder':True}
    details.update({k:data[k] for k in STYLE_KEYS if data.get(k)})
    render(details,proof)
    issue=data.get('issue') or ''
    if issue:
        issue=str(UUID(issue))
    return {'workspace':data['workspace'],'proof':data['proof'],'version':data['version'],
            'to':data.get('to','').strip(),'issue':issue,'deadline':due.isoformat(),'dates':dates,'details':details}


def dispatch(ticket):
    ticket=str(UUID(ticket))
    job=worker('claim',{'ticket':ticket})
    if not job:
        return {'accepted':False}
    if job['org'] not in os.getenv('DITTO_MAIL_WORKSPACES','').split(',') or not EMAIL.fullmatch(job['to']):
        raise ValueError('Delivery unavailable.')
    draft=render(job['details'],job['proof'])
    result=deliver(draft,os.environ['DITTO_FROM_EMAIL'],job['to'],os.environ['RESEND_API_KEY'],'followup:'+job['id'])
    worker('accepted',{'ticket':ticket,'provider':result['id']})
    return {'accepted':True}


def process(data,auth):
    if not isinstance(data,dict) or not re.fullmatch(r'Bearer [A-Za-z0-9_.-]+',auth):
        raise ValueError('Sign in to prepare this proof.')
    org=str(UUID(data['workspace']))
    if data.get('action') in ('brand-preview','brand-test'):
        testing=data['action']=='brand-test'
        today=datetime.now(ZoneInfo('America/Chicago')).date()
        due=today+timedelta(days=5)
        example={'title':'Sample postcard','version':1,'expires':datetime.combine(due+timedelta(days=7),datetime.max.time(),ZoneInfo('America/Chicago')).isoformat()}
        draft=render({**data,'deadline':due.isoformat()},example,sample=True)
        sender=os.getenv('DITTO_FROM_EMAIL','')
        key=os.getenv('RESEND_API_KEY')
        enabled=bool(key and EMAIL.fullmatch(sender))
        if testing and not enabled:
            raise ValueError('Test delivery is unavailable.')
        try:
            account=post(SUPABASE.rsplit('/',1)[0]+'/ditto_email_branding',
                         {'workspace':org,'op':'test' if testing else 'preview'},
                         {'Authorization':auth,'apikey':PUBLIC_KEY})
        except HTTPError:
            raise ValueError('Check agency admin access and wait 30 seconds between tests.')
        address=account.get('email') or ''
        if not testing:
            return {'html':draft['html'],'subject':draft['subject'],'recipient':address,
                    'sender':from_address(draft['sender'],sender),'enabled':bool(enabled and EMAIL.fullmatch(address))}
        if not EMAIL.fullmatch(address) or address!=field(data,'to',254):
            raise ValueError('Reopen settings to confirm your verified sign-in address.')
        draft['subject']='[TEST] '+draft['subject']
        deliver(draft,sender,address,key,f'test:{org}:{address}:{int(datetime.now().timestamp())//30}')
        return {'accepted':True}
    proof_id=str(UUID(data['proof']))
    versions=post(SUPABASE,{'workspace':org,'action':'list','args':{}},{'Authorization':auth,'apikey':PUBLIC_KEY})
    proof=next((v for v in versions if v['id']==proof_id and v['version']==data['version']
                and v.get('token') and v['status']=='Awaiting review'),None)
    if not proof:
        raise ValueError('This version is closed or expired. Refresh Proofs.')
    # Preview is read-only. Persist a custom deadline only for an actual request or draft.
    due=field(data,'deadline',10)
    change=None
    if due and not data.get('reminder'):
        zone=ZoneInfo('America/Chicago')
        try:
            end=datetime.combine(date.fromisoformat(due)+timedelta(days=7),datetime.max.time().replace(microsecond=0),zone)
        except (ValueError,OverflowError):
            raise ValueError('Check the artwork deadline.')
        if end<=datetime.now(zone):
            raise ValueError('The seven-day review period has ended. Choose a later artwork deadline.')
        if end!=datetime.fromisoformat(proof['expires'].replace('Z','+00:00')):
            change={'workspace':org,'review':proof_id,'edition':proof['version'],'due':due}
            proof={**proof,'expires':end.isoformat()}
    def save_deadline():
        if change:
            saved=post(SUPABASE.rsplit('/',1)[0]+'/ditto_proof_deadline',change,{'Authorization':auth,'apikey':PUBLIC_KEY})
            if not isinstance(saved,str) or datetime.fromisoformat(saved.replace('Z','+00:00'))!=end:
                raise ValueError('Refresh the proof to check its deadline.')
    draft=render(data,proof)
    to=field(data,'to',254)
    if to and not EMAIL.fullmatch(to):
        raise ValueError('Enter one valid recipient address.')
    sender=os.getenv('DITTO_FROM_EMAIL','')
    key=os.getenv('RESEND_API_KEY')
    enabled=bool(key and EMAIL.fullmatch(sender) and org in os.getenv('DITTO_MAIL_WORKSPACES','').split(','))
    action=data.get('action')
    config=reminder_config(data,proof) if action in ('preview','send') else None
    if action=='preview':
        return {**{k:draft[k] for k in ('subject','html','text')},'dates':config['dates'] if config else [],'enabled':enabled,'sender':from_address(draft['sender'],sender) if enabled else ''}
    if action=='draft':
        msg=EmailMessage(policy=SMTP)
        msg['X-Unsent']='1'
        if to:
            msg['To']=to
        msg['Subject']=draft['subject']
        msg.set_content(draft['text'])
        msg.add_alternative(inline(draft)['html'],subtype='html')
        if draft['logo']:
            msg.get_payload()[-1].add_related(base64.b64decode(draft['logo'][len(LOGO_PREFIX):]),maintype='image',subtype='png',cid='<agency-logo>')
        save_deadline()
        return {'eml':msg.as_bytes().decode('utf-8')}
    if action!='send' or not to or not enabled:
        raise ValueError('Direct delivery is unavailable. Use a draft.')
    kind='reminder' if data.get('reminder') else 'request'
    identity=f"{org}:{proof_id}:{proof['version']}:{kind}:{to.lower()}"
    save_deadline()
    deliver(draft,sender,to,key,identity)
    if config:
        try:
            count=worker('schedule',config)
            return {'accepted':True,'scheduled':count,'warning':count!=len(config['dates'])}
        except Exception:
            return {'accepted':True,'warning':True}
    return {'accepted':True}


def deliver(draft,sender,to,key,identity):
    try:
        payload=inline(draft)
        if draft.get('logo'):
            payload['attachments']=[{'filename':'logo.png','content':draft['logo'][len(LOGO_PREFIX):],'content_id':'agency-logo'}]
        response=post('https://api.resend.com/emails',{**payload,'from':from_address(draft.get('sender'),sender),'to':[to]},
            {'Authorization':'Bearer '+key,'Idempotency-Key':hashlib.sha256(identity.encode()).hexdigest(),'User-Agent':'Ditto/1.0'})
    except HTTPError as exc:
        if exc.code==409:
            raise ValueError('A request for this proof and recipient was already submitted. Check delivery before retrying.')
        raise
    if not response.get('id'):
        raise ValueError('Delivery unconfirmed. Check your email provider.')
    return response


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(b'{"template":"approval-v1","ready":true,"branding":true}')

    def do_POST(self):
        status=200
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=174000 or self.headers.get_content_type()!='application/json':
                raise ValueError('Invalid request.')
            data=json.loads(self.rfile.read(n))
            result=dispatch(data['dispatch']) if isinstance(data,dict) and 'dispatch' in data else process(data,self.headers.get('Authorization',''))
        except (KeyError,TypeError,AttributeError,ValueError) as exc:
            status=400
            result={'error':str(exc) if type(exc) is ValueError else 'Check the proof and sign in again.'}
        except Exception:
            status=502
            result={'error':'Could not confirm the request. Check your connection and delivery history.'}
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','private, no-store')
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())
