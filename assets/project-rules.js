// Conservative defaults for project paperwork. Existing links remain accessible.
const projectRules = (()=>{
  const internal = name=>/(?:^|[^a-z])(?:invoices?|inv(?=[\s_#-]*\d)|work[ _-]*orders?|purchase[ _-]*orders?|(?:job[ _-]*)?tickets?|packing[ _-]*(?:slips?|lists?)|estimates?|quotes?|receipts?|(?:job[ _-]*)?instructions|internal(?:[ _-]*only)?|shipping[ _-]*labels?|production[ _-]*(?:sheets?|worksheets?)|po(?=[ _-]*#?\d))(?![a-z])/i.test(name||'');
  const key=v=>String(v||'').trim().toLowerCase().replace(/[\s#-]/g,'');
  function compact(value,number='',client=''){
    const seen=new Set(),parts=String(value||'').split(/\s*·\s*/).map(s=>s.trim()).filter(Boolean);
    const job=key(number||parts[0]?.match(/(?:^|\s)([A-Z]{0,4}\d{4,})$/i)?.[1]);
    return parts.filter((s,i)=>{
      const k=key(s);
      if(seen.has(k)||(i&&job&&k===job&&key(parts[0]).endsWith(job))||(client&&k===key(client)&&parts.some(p=>key(p)!==k)))return false;
      seen.add(k);return true;
    }).join(' · ')||parts[0]||'';
  }
  function title(label,number,name,client){
    if(!number)return compact(name,'',client);
    const prefix=[label,number].filter(Boolean).join(' ');
    const rest=String(name||'').split('·').filter(p=>![key(number),key(prefix)].includes(key(p))).join(' · ');
    return compact(prefix+' · '+rest,number,client);
  }
  function mismatch(number,file){
    const prefix=key(number).match(/^([a-z]{1,4})\d{4,}$/)?.[1];
    if(!prefix)return '';
    const jobs=String(file||'').match(new RegExp('(?:^|[^a-z0-9])('+prefix+'[- #]?\\d{4,})','ig'))||[];
    return jobs.map(s=>s.replace(/^[^a-z0-9]/i,'')).find(s=>key(s)!==key(number))||'';
  }
  return {internal,title,compact,mismatch};
})();
