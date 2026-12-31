// Public links have no signed-in workspace. Use only the resolved palette
// returned for this link, with neutral colors until it has loaded.
function applyLinkTheme({primary,secondary,background}={}){
  const root=document.documentElement.style;
  const valid=c=>/^#[\da-f]{6}$/i.test(c);
  const brand=valid(primary)?primary:'#334155';
  const l=brand.slice(1).match(/../g).reduce((a,h,i)=>{
    const v=parseInt(h,16)/255;
    return a+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  },0);
  root.setProperty('--g',brand);
  root.setProperty('--s',valid(secondary)?secondary:brand);
  root.setProperty('--bg',valid(background)?background:'#f5f6f8');
  root.setProperty('--on-g',l>.179?'#000000':'#ffffff');
}
