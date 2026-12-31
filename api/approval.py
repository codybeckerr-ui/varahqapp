"""Render private review drafts. Optional transactional delivery uses server-only settings."""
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
REVIEW = 'https://varahqapp.vercel.app/review.html#'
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


def render(data, proof):
    brand = field(data,'brand',120) or 'Ditto'
    subject = field(data,'subject',200)
    message = field(data,'message',1800,True)
    if not subject or not message:
        raise ValueError('Add a subject and message.')
    accent = field(data,'accent',7)
    if not re.fullmatch('#[a-fA-F0-9]{6}',accent):
        accent='#145848'
    link=REVIEW+str(UUID(proof['token']))
    title=proof['title']
    version=str(proof['version'])
    due=field(data,'deadline',10)
    expiry=proof['expires'][:10]
    if due and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',due):
        raise ValueError('Check the deadline.')
    label='Review reminder' if data.get('reminder') else 'Artwork approval'
    timing=('Artwork due '+due+'  ·  ' if due else '')+'Link expires '+expiry+' UTC'
    action='Review artwork'
    helptext='Open the proof to approve this version for production or request changes. Opening it does not approve it.'
    private='This link is private. Please do not forward it.'
    plain='\n\n'.join([brand,label,title+' · Version '+version,message,timing,action+': '+link,helptext,private])
    e=html.escape
    body=f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f4f5;font-family:Arial,sans-serif;color:#18302d">
<tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:white;border-top:6px solid {accent};border-radius:10px">
<tr><td style="padding:26px 26px 18px;font-size:22px;font-weight:bold;border-bottom:1px solid #e6eaec">{e(brand)}</td></tr>
<tr><td style="padding:26px;font-size:16px;line-height:1.5">
<div style="color:#526862;font-size:12px;font-weight:bold;letter-spacing:1px">{label.upper()} &nbsp; / &nbsp; V{e(version)}</div>
<h1 style="font-size:24px;line-height:1.2;margin:10px 0 18px">{e(title)}</h1>
<p>{e(message).replace(chr(10),'<br>')}</p>
<p style="font-size:14px;font-weight:bold">{e(timing)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#163f36" style="border-radius:7px;padding:14px 24px"><a href="{link}" style="color:white;font-weight:bold;text-decoration:none">{action} &rarr;</a></td></tr></table>
<p style="font-size:14px;color:#425954">{helptext}</p>
<div style="border-top:1px solid #e6eaec;padding-top:16px;font-size:12px;color:#62726e">{private}<br>Button unavailable? <a href="{link}" style="color:#145848">Open your private proof</a></div>
</td></tr></table></td></tr></table>"""
    return {'subject':subject,'html':body,'text':plain}


def process(data,auth):
    if not isinstance(data,dict) or not re.fullmatch(r'Bearer [A-Za-z0-9_.-]+',auth):
        raise ValueError('Sign in to prepare this proof.')
    org=str(UUID(data['workspace']))
    proof_id=str(UUID(data['proof']))
    versions=post(SUPABASE,{'workspace':org,'action':'list','args':{}},{'Authorization':auth,'apikey':PUBLIC_KEY})
    proof=next((v for v in versions if v['id']==proof_id and v['version']==data['version']
                and v.get('token') and v['status']=='Awaiting review'),None)
    if not proof:
        raise ValueError('This version is closed or expired. Refresh Proofs.')
    draft=render(data,proof)
    to=field(data,'to',254)
    if to and not EMAIL.fullmatch(to):
        raise ValueError('Enter one valid recipient address.')
    sender=os.getenv('DITTO_FROM_EMAIL','')
    key=os.getenv('RESEND_API_KEY')
    enabled=bool(key and EMAIL.fullmatch(sender) and org in os.getenv('DITTO_MAIL_WORKSPACES','').split(','))
    action=data.get('action')
    if action=='preview':
        return {**draft,'enabled':enabled,'sender':sender if enabled else ''}
    if action=='draft':
        msg=EmailMessage(policy=SMTP)
        msg['X-Unsent']='1'
        if to:
            msg['To']=to
        msg['Subject']=draft['subject']
        msg.set_content(draft['text'])
        msg.add_alternative(draft['html'],subtype='html')
        return {'eml':msg.as_bytes().decode('utf-8')}
    if action!='send' or not to or not enabled:
        raise ValueError('Direct delivery is unavailable. Use a draft.')
    kind='reminder' if data.get('reminder') else 'request'
    identity=f"{org}:{proof_id}:{proof['version']}:{kind}:{to.lower()}"
    try:
        response=post('https://api.resend.com/emails',{**draft,'from':f'Ditto <{sender}>','to':[to]},
            {'Authorization':'Bearer '+key,'Idempotency-Key':hashlib.sha256(identity.encode()).hexdigest(),'User-Agent':'Ditto/1.0'})
    except HTTPError as exc:
        if exc.code==409:
            raise ValueError('A request for this proof and recipient was already submitted. Check delivery before retrying.')
        raise
    if not response.get('id'):
        raise ValueError('Delivery unconfirmed. Check your email provider.')
    return {'accepted':True}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(b'{"template":"approval-v1","ready":true}')

    def do_POST(self):
        status=200
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=16000 or self.headers.get_content_type()!='application/json':
                raise ValueError('Invalid request.')
            result=process(json.loads(self.rfile.read(n)),self.headers.get('Authorization',''))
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
