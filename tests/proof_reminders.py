"""Isolated checks for reminder delivery and scheduling."""
from pathlib import Path
from unittest.mock import patch
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import os,sys
sys.path.insert(0,str(Path.cwd()))
import api.approval.index as mail

org='11111111-1111-1111-1111-111111111111'
ticket='22222222-2222-2222-2222-222222222222'
now=datetime.now(ZoneInfo('America/Chicago'))
def day(n):return (now.date()+timedelta(days=n)).isoformat()
proof=dict(id=ticket,title='Demo',token=ticket,version=1,expires=(now+timedelta(days=20)).isoformat(),status='Awaiting review')
req=dict(action='send',proof=ticket,version=1,to='sample@example.org',subject='Check proof',brand='Guide',message='Review',
         followup='Reminder',schedule=True,deadline=day(7),workspace=org,lead=3)
with patch.dict(os.environ,{'RESEND_API_KEY':'fake','DITTO_FROM_EMAIL':'demo@example.org','DITTO_MAIL_WORKSPACES':org,'DITTO_REMINDER_SECRET':'sample'}),patch.object(mail,'post') as post:
    assert mail.reminder_config(req,proof)['dates']==[day(4),day(7)]
    assert mail.reminder_config(dict(req,lead=0),proof)['dates']==[day(7)]
    assert mail.reminder_config(dict(req,deadline=day(2)),proof)['dates']==[day(2)]
    assert not mail.reminder_config(dict(req,reminder=True),proof)
    end=(now+timedelta(days=14)).replace(hour=23,minute=59,second=59,microsecond=0).isoformat()
    post.side_effect=[[proof]]
    preview=mail.process(dict(req,action='preview',deadline=day(60)),'Bearer test')
    assert preview['dates']==[day(57),day(60)] and day(67) in preview['text']
    assert post.call_count==1
    post.side_effect=[[proof],end,{'id':'request'},2]
    assert mail.process(req,'Bearer test')['scheduled']==2
    assert post.call_args.args[1]['op']=='schedule'
    job=dict(id=ticket,org=org,to=req['to'],details=post.call_args.args[1]['payload']['details'],proof=proof)
    post.side_effect=[job,{'id':'followup'},True]
    assert mail.dispatch(ticket)['accepted']
    assert post.call_args.args[1]['op']=='accepted'
    assert 'Reminder' in post.call_args_list[-2].args[1]['subject']
    post.side_effect=[None]
    assert not mail.dispatch(ticket)['accepted']
    post.side_effect=[[proof],end,{'id':'request'},RuntimeError('offline')]
    assert mail.process(req,'Bearer test')['warning']
    post.side_effect=[[proof],end,RuntimeError('delivery unavailable')]
    try:mail.process(req,'Bearer test')
    except RuntimeError:pass
    else:raise AssertionError('accepted without provider')
    assert post.call_args.args[0]=='https://api.resend.com/emails'
print('Scheduling, opt-out, claim, deduplication and provider failure checks passed')
