import fitz
from pathlib import Path
from renderer.gallery import member_art
from renderer.engine import b64, unb64


def design():
    with fitz.open() as doc:
        page=doc.new_page(width=480,height=300)
        page.draw_rect(page.rect,color=None,fill=(.06,.2,.15))
        page.insert_text((32,55),'NORTHLINE  /  REALTY',fontsize=16,color=(1,1,1))
        page.insert_text((32,145),'Open house',fontsize=45,color=(1,1,1))
        master=b64(doc.tobytes())
    font=Path(__file__).resolve().parents[1]/'assets/public/dm-700.ttf'
    field=dict(variable_name='FULL_NAME',label='Name',required=True,user_editable=True,
               data_source='user.full_name',page_number=1,x=32,y=214,width=270,height=50,
               font_size=26,min_font_size=14,overflow_rule='shrink',max_lines=1,alignment='left',
               text_color='#FFFFFF',style_metadata=dict(font_id='test',baseline_ratio=1))
    return dict(master=master,fields=[field],fonts={'test':b64(font.read_bytes())},schema=1)


def test_personal_art():
    bundle=design()
    one=member_art(bundle,{'full_name':'Avery Park'})
    two=member_art(bundle,{'full_name':'Morgan Lee'})
    assert one['preview']!=two['preview'] and not one['sample']
    assert 'values' not in one
    assert member_art(bundle,{})['sample']
    assert member_art(bundle,{'full_name':'Avery Park'},thumbnail=False)['values']=={'FULL_NAME':'Avery Park'}
    bundle['fields'].append(dict(variable_name='HEADSHOT',label='Headshot',data_source='custom',
       required=True,user_editable=True,page_number=1,x=345,y=180,width=90,height=90,
       style_metadata=dict(manual=True,box_kind='image')))
    assert member_art(bundle,{'full_name':'Morgan Lee'})['sample']
    image='data:image/png;base64,'+one['preview']
    result=member_art(bundle,{'full_name':'Morgan Lee'},image)
    assert result['accepts_headshot'] and not result['sample']
    bundle['fields'][1]['user_editable']=False
    assert not member_art(bundle,{'full_name':'Morgan Lee'},image)['accepts_headshot']


if __name__=='__main__': test_personal_art()
