(()=>{
const q=s=>document.querySelector('#fix '+s),form=q('form'),select=q('select'),notes=q('textarea'),email=q('[type=email]'),file=q('[type=file]'),row=q('#fileRow'),thumb=q('img'),drop=q('#drop')
let step=0,url
function show(n){
 step=n
 form.querySelectorAll('section').forEach((s,i)=>{
 s.hidden=i!==n
 s.querySelectorAll('input,textarea,select,button').forEach(x=>x.disabled=s.hidden)
 })
 document.querySelectorAll('#fix li').forEach((li,i)=>{if(i===n)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current')})
 row.hidden=!n||n===3
 q('[role=alert]').textContent=''
 if(n===2){
 q('.receipt strong').textContent=select.selectedOptions[0].text
 q('.receipt p').textContent=notes.value
 q('fieldset + button').textContent='Pay $'+select.value+'.00 · Demo'
 }
 if(n===3)q('section:last-child p').textContent='In a real order, the download link would go to '+email.value+'.'
}
function go(n){
 show(n)
 const box=document.getElementById('fix')
 if(box.getBoundingClientRect().top<75)box.scrollIntoView({behavior:"instant"})
 const target=q('section:not([hidden]) :is(input,select,button)')
 target.focus({preventScroll:true})
}
function pick(f){
 if(!f)return
 if(url)URL.revokeObjectURL(url)
 thumb.hidden=true
 if(f==='sample'){
 row.querySelector('span').textContent='Ridgeline.png'
 try{thumb.src=document.querySelector('figure canvas').toDataURL();thumb.hidden=false}catch{}
 }else{
 if(!f.size||!/[.](png|jpe?g|webp|pdf|ai|eps|svg|psd)$/i.test(f.name)){
 q('[role=alert]').textContent='Choose a nonempty file in one of the formats listed above.'
 file.value='';return
 }
 row.querySelector('span').textContent=f.name
 if(/[.](png|jpe?g|webp)$/i.test(f.name)){url=URL.createObjectURL(f);thumb.src=url;thumb.hidden=false}
 }
 go(1)
}
thumb.onerror=()=>thumb.hidden=true
file.onchange=()=>pick(file.files[0])
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
drop.ondragleave=()=>drop.classList.remove('over')
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');pick(e.dataTransfer.files[0])}
q('#sample').onclick=()=>pick('sample')
q('#change').onclick=()=>{file.value='';go(0)}
q('#edit').onclick=()=>go(1)
const suggestions=['','Remove the tan background. Keep the orange sun and export a transparent PNG.','Change the green part of the logo to navy. Keep the orange sun.','Resize to 1200 pixels wide and save as a PNG.','Replace the phone number with…','Sharpen the edges for use on our website.','Create a scalable SVG for a large sign.','Prepare a 4 × 6 inch PDF with ⅛ inch bleed.']
select.onchange=()=>notes.placeholder=suggestions[select.selectedIndex]||'Describe the change.'
notes.oninput=()=>notes.setCustomValidity(notes.value.trim()?'':'Enter instructions.')
form.onsubmit=e=>{e.preventDefault();if(step===1||step===2)go(step+1)}
form.onreset=()=>{if(url)URL.revokeObjectURL(url);notes.setCustomValidity('');go(0);setTimeout(select.onchange)}
show(0)
})()
