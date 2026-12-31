const organizationAdmin = { members: [], loadingMembers: false, busy: false };

function readableText(hex) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return '#FFFFFF';
  const [r, g, b] = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
  return ((r * 299 + g * 587 + b * 114) / 1000) > 150 ? '#1F1F1F' : '#FFFFFF';
}

// Derive display colors only. Keep artwork and saved brand settings unchanged.

let themeRevision = 0;
function dashboardInk(hex, background) {
  const rgb = value => [1,3,5].map(i => parseInt(value.slice(i,i+2),16));
  const light = channels => channels.reduce((sum,c,i) => {
    const v = c / 255;
    return sum + [0.2126,0.7152,0.0722][i]*(v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4);
  },0);
  const surface = light(rgb(background));
  const color = rgb(hex);
  if (surface < 0.4) return hex;
  for (let step=0; step<=100; step++) {
    const shade = color.map(c => Math.round(c*(100-step)/100));
    if ((surface+0.05)/(light(shade)+0.05)>=4.5)
      return '#'+shade.map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase();
  }
  return hex;
}

function applyOrganizationTheme(colors = state.organization || {}) {
  const revision = ++themeRevision;
  const entry=colors===state.organization&&[0,1].some(i=>workspaceColors.automatic(colors,i))?workspaceColors.scan(colors):null;
  let [primary,secondary]=workspaceColors.resolved(colors,entry?.palette);
  let background=workspaceColors.background(colors);
  if(entry){
    if(!entry.palette)entry.ready.then(result=>{
      if(result.length&&revision===themeRevision&&state.organization===colors)applyOrganizationTheme();
    });
    workspaceColors.sync(colors,entry);
  }
  // Keep raw brand values in the pickers. Contrast adjustments are display-only.
  const form=document.getElementById('organizationSettingsForm');
  if(colors===state.organization && form?.dataset.workspace===colors.id){
    for(const [name,value] of Object.entries({primaryColor:primary,secondaryColor:secondary,backgroundColor:background})){
      const field=form.elements[name];
      if(!field.dataset.edited)field.value=value;
    }
    const hint=form.querySelector('[data-color-source]');
    if(hint)hint.textContent=['Primary','Secondary'].map((label,i)=>{
      const edit=form.elements[i?'secondaryColor':'primaryColor'].dataset.edited;
      return label+' · '+(edit==='true'?'Locked':edit==='logo'?'Logo':!workspaceColors.automatic(colors,i)?'Saved':entry?.palette?.length?'Detected from logo':colors.parentPalette?'Inherited':'Default');
    }).join('   /   ');
    primary=form.elements.primaryColor.value;
    secondary=form.elements.secondaryColor.value;
    background=form.elements.backgroundColor.value;
  }
  document.querySelector('.email-branding')?.dispatchEvent(new CustomEvent('ditto-theme',{detail:{workspace:colors.id,primary,secondary}}));
  primary = dashboardInk(primary,background);
  const root = document.documentElement.style;
  root.setProperty('--action',dashboardInk(primary,'#FFFFFF'));
  root.setProperty('--g', primary);
  root.setProperty('--s', secondary);
  const sample=form?.querySelector('.brand-preview button');
  if(sample){
    sample.style.color=readableText(secondary);
    sample.style.boxShadow='0 0 0 1px var(--on-g)';
  }
  root.setProperty('--bg', background);
  root.setProperty('--workspace-surface',background.toUpperCase()==='#E8E7E1'?'#f6f8f7':background);
  root.setProperty('--workspace-ink',dashboardInk(primary,'#ffffff'));
  root.setProperty('--st', background);
  root.setProperty('--on-g', readableText(primary));
  const sidebarLogo = document.querySelector('.ditto-agency #organizationLogo');
  const poweredLogo = document.querySelector('.powered-by img');
  const lockup = readableText(primary) === '#FFFFFF' ? '/assets/ditto-reverse.svg' : '/assets/ditto.svg';
  if (sidebarLogo) sidebarLogo.src = lockup;
  if (poweredLogo) poweredLogo.src = lockup;
}

function settingsLogoOption(asset) {
  return `<article class="logo-option ${asset.is_primary_logo ? 'selected' : ''}">${assetPreview(asset)}<div><strong>${html(asset.name)}</strong><small>${asset.is_primary_logo ? 'Current workspace logo' : html(asset.original_filename)}</small></div>${asset.is_primary_logo ? '<span class="pill">Current</span>' : `<button type="button" class="btn outline" data-settings-logo="${asset.id}">Use this logo</button>`}</article>`;
}

function organizationSettingsView() {
  const org = state.organization;
  const logos = state.allBrandAssets.filter(canBeWorkspaceLogo);
  return `<div class="settings-grid"><form id="organizationSettingsForm" data-workspace="${html(org.id)}" class="card settings-form"><div class="eyebrow">ORGANIZATION PROFILE</div><h2>Company details and workspace style</h2><p class="muted">These settings appear throughout the workspace for everyone in your organization.</p><label for="organizationName">Organization name</label><input id="organizationName" name="name" type="text" maxlength="120" value="${html(org.name)}" required><label for="organizationWebsite">Website <span class="muted">(optional)</span></label><input id="organizationWebsite" name="website" type="url" maxlength="255" value="${html(org.website || '')}" placeholder="https://example.com">${industries.fields(org)}<div class="color-grid"><label>Primary color<input name="primaryColor" type="color" value="${html(org.primary_color || '#0F2D24')}"></label><label>Secondary color<input name="secondaryColor" type="color" value="${html(org.secondary_color || '#7A9B87')}"></label><label>Workspace background<input name="backgroundColor" type="color" value="${html(org.background_color || '#E8E7E1')}"></label></div><small data-color-source></small><button type="button" class="btn outline" data-sync-logo>Use logo colors</button><div class="brand-preview"><span>Workspace preview</span><strong>${html(org.name)}</strong><button type="button">Approved action</button></div><button class="btn" type="submit">Save organization settings</button><div id="organizationSettingsMessage" class="form-message" role="status" aria-live="polite"></div></form><section class="card"><div class="eyebrow">WORKSPACE LOGO</div><h2>Choose the logo your team sees</h2><p class="muted">Choose approved artwork or a photo from the Brand Library. PDFs and PDF-compatible Illustrator files use the first page.</p><div class="logo-options">${logos.length ? logos.map(settingsLogoOption).join('') : '<p class="muted">No approved logos have been added yet.</p>'}</div><button class="btn outline" type="button" onclick="show('brandkit')">Open Brand Library</button><div id="organizationLogoMessage" class="form-message" role="status" aria-live="polite"></div></section></div>`;
}

function teamMemberRow(member) {
  const profile = Array.isArray(member.profiles) ? member.profiles[0] : member.profiles;
  const name = profile?.full_name || profile?.email || 'Invited team member';
  const email = profile?.email || '';
  const locked = member.role === 'owner' || member.user_id === state.userId;
  const prefix = state.delegatedAccess ? 'Client ' : '';
  return `<div class="team-row"><div class="member-avatar" aria-hidden="true">${html(name.slice(0, 1).toUpperCase())}</div><div class="member-details"><strong>${html(name)}</strong><span>${html(email)}</span></div>${locked ? `<span class="pill">${member.role === 'owner' ? 'Owner' : `${prefix}${member.role}`}</span>` : `<div class="role-control"><select data-member-role="${member.user_id}" aria-label="Access level for ${html(name)}"><option value="member" ${member.role === 'member' || member.role === 'manager' ? 'selected' : ''}>${prefix}User</option><option value="admin" ${member.role === 'admin' ? 'selected' : ''}>${prefix}Admin</option></select><button type="button" class="btn outline" data-save-member-role="${member.user_id}">Save</button></div>`}</div>`;
}

function teamView() {
  const managedClient = Boolean(state.delegatedAccess);
  return `<div class="team-layout"><section class="card"><div class="eyebrow">${managedClient?'ADD A CLIENT EMPLOYEE':'ADD A TEAM MEMBER'}</div><h2>${managedClient?'Add an employee to':'Invite someone to'} ${html(state.organization.name)}</h2><p class="muted">${managedClient?'This person becomes a direct member of the client organization. Their files and activity remain owned by the client.':'They will receive a secure email invitation and join this organization after setting their password.'}</p><form id="teamInviteForm" class="settings-form"><label for="inviteName">Full name</label><input id="inviteName" name="fullName" type="text" maxlength="120" required><label for="inviteEmail">Work email</label><input id="inviteEmail" name="email" type="email" maxlength="255" required><label for="inviteRole">Access level</label><select id="inviteRole" name="role"><option value="member">${managedClient?'Client User':'User'} — use approved templates and files</option><option value="admin">${managedClient?'Client Admin':'Admin'} — manage templates, branding, and team</option></select><button class="btn" type="submit">${managedClient?'Add Client Employee':'Send invitation'}</button><div id="teamInviteMessage" class="form-message" role="status" aria-live="polite"></div></form></section><section class="card team-list-card"><div class="team-list-heading"><div><div class="eyebrow">${managedClient?'CLIENT ACCOUNT':'TEAM'}</div><h2>${managedClient?'Client employees':'Organization members'}</h2></div><span class="pill">${state.counts.members}</span></div><div id="teamMemberList">${organizationAdmin.loadingMembers ? '<p class="muted">Loading team…</p>' : organizationAdmin.members.map(teamMemberRow).join('') || `<p class="muted">${managedClient?'No client employees have been added yet.':'No team members found.'}</p>`}</div><div id="teamMessage" class="form-message" role="status" aria-live="polite"></div></section></div>`;
}

views.settings = organizationSettingsView;
views.team = teamView;

async function loadTeamMembers() {
  organizationAdmin.loadingMembers = true;
  if (state.currentView === 'team') content.innerHTML = teamView();
  const { data, error } = await sb.from('organization_members').select('user_id,role,created_at,profiles(full_name,email,title)').eq('organization_id', state.organization.id).order('created_at');
  organizationAdmin.loadingMembers = false;
  if (error) throw error;
  organizationAdmin.members = data || [];
  state.counts.members = organizationAdmin.members.length;
  if (state.currentView === 'team') content.innerHTML = teamView();
}

async function callTeamManagement(body) {
  const { data, error } = await sb.functions.invoke('team-management', { body: { organization_id: state.organization.id, ...body } });
  if (error) {
    let message = error.message;
    try { message = (await error.context.json()).error || message; } catch {}
    throw new Error(message || 'The team action failed.');
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

function cacheOrganizationColors(active,data){
    // Membership and delegated client objects are reused when switching workspaces.
    Object.assign(active,data);
    for(const membership of state.memberships||[]){
      const cached=membershipOrganization(membership);
      if(cached?.id===data.id)Object.assign(cached,data);
    }
    for(const relationship of agencyWorkspace.clients||[]){
      const cached=agencyClientOrganization(relationship);
      if(cached?.id===data.id)Object.assign(cached,data);
    }
}

async function saveOrganizationSettings(form) {
  if (organizationAdmin.busy || !state.isAdmin) return;
  organizationAdmin.busy = true;
  const button = form.querySelector('button[type=submit]');
  const message = document.getElementById('organizationSettingsMessage');
  button.disabled = true;
  message.className = 'form-message muted';
  message.textContent = 'Saving organization settings…';
  const active=state.organization;
  const values = { industry:form.elements.industry.value||null,specialty:form.elements.specialty.value.trim()||null,name: form.elements.name.value.trim(), website: form.elements.website.value.trim() || null, primary_color: form.elements.primaryColor.value.toUpperCase(), secondary_color: form.elements.secondaryColor.value.toUpperCase(), background_color: form.elements.backgroundColor.value.toUpperCase() };
  try {
    // Never persist a displayed fallback when saving unrelated settings.
    if(!form.elements.backgroundColor.dataset.edited)delete values.background_color;
    for(const [i,key] of ['primary','secondary'].entries()){
      const input=form.elements[key+'Color'];
      if(!input.dataset.edited&&!workspaceColors.override(active,i)&&
         !workspaceColors.scan(active)?.palette?.length){delete values[key+'_color'];continue;}
      const slot='theme_logo_'+key;
      if(input.dataset.edited==='true')values[slot]='manual';
      else if(input.dataset.edited==='logo'||workspaceColors.automatic(active,i)&&values[key+'_color']!==active[key+'_color']?.toUpperCase())
        values[slot]=values[key+'_color'];
    }
    const { data, error } = await sb.from('organizations').update(values).eq('id', state.organization.id).select('id,name,website,industry,specialty,team_size,primary_color,secondary_color,background_color,theme_logo_primary,theme_logo_secondary,organization_type').single();
    if (error) throw error;
    cacheOrganizationColors(active,data);
    if(state.organization.id!==data.id)return;
    Object.assign(state.organization,data);
    renderWorkspaceSwitcher();
    if(active.organization_type==='partner')document.getElementById('agencyOrganizationName').textContent=data.name;
    if(state.delegatedAccess)document.getElementById('managedClientName').textContent=data.name;
    for(const id of ['organizationLogo','mobileOrganizationLogo']){
      const img=document.getElementById(id);
      if(img&&img.alt!=='Ditto')img.alt=data.name+' logo';
    }
    applyOrganizationTheme();
    document.getElementById('sidebarOrganization').textContent = data.name;
    document.getElementById('organizationEyebrow').textContent = data.name.toUpperCase();
    document.getElementById('organizationLogoFallback').textContent = data.name;
    document.getElementById('mobileOrganizationFallback').textContent = data.name;
    if(state.currentView!=='settings')return;
    show('settings');
    const success = document.getElementById('organizationSettingsMessage');
    success.className = 'form-message success';
    success.textContent = 'Organization settings saved.';
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message || 'The settings could not be saved.';
    button.disabled = false;
  } finally { organizationAdmin.busy = false; }
}

function previewColorChange(event) {
  const form = event.target.closest('#organizationSettingsForm');
  if (!form || !event.target.matches('input[type=color]')) return;
  event.target.dataset.edited='true';
  applyOrganizationTheme();
}
content.addEventListener('input',previewColorChange);
content.addEventListener('change',previewColorChange);

content.addEventListener('submit', async event => {
  if (event.target.id === 'organizationSettingsForm') { event.preventDefault(); await saveOrganizationSettings(event.target); return; }
  if (event.target.id !== 'teamInviteForm') return;
  event.preventDefault();
  if (organizationAdmin.busy) return;
  organizationAdmin.busy = true;
  const form = event.target;
  const button = form.querySelector('button[type=submit]');
  const message = document.getElementById('teamInviteMessage');
  button.disabled = true;
  message.className = 'form-message muted';
  message.textContent = 'Creating the invitation…';
  try {
    const result = await callTeamManagement({ action: 'invite', full_name: form.elements.fullName.value.trim(), email: form.elements.email.value.trim(), role: form.elements.role.value });
    form.reset();
    await loadTeamMembers();
    const success = document.getElementById('teamInviteMessage');
    success.className = 'form-message success';
    success.textContent = result.message;
  } catch (error) {
    message.className = 'form-message error';
    message.textContent = error.message;
    button.disabled = false;
  } finally { organizationAdmin.busy = false; }
});

content.addEventListener('click', async event => {
  const syncButton=event.target.closest('[data-sync-logo]');
  if(syncButton){
    const org=state.organization,form=syncButton.form,status=document.getElementById('organizationSettingsMessage');
    const entry=workspaceColors.scan(org);
    syncButton.disabled=true;
    const palette=await entry?.ready;
    syncButton.disabled=false;
    if(state.organization!==org||!form.isConnected)return;
    if(!palette?.length){status.textContent='Choose an approved logo with visible colors first.';return}
    if(!confirm('Use '+palette[0].hex+' and '+(palette[1]||palette[0]).hex+' from the logo? Save settings to replace existing color choices.'))return;
    for(const [i,name] of ['primaryColor','secondaryColor'].entries()){
      form.elements[name].value=(palette[i]||palette[0]).hex;
      form.elements[name].dataset.edited='logo';
    }
    applyOrganizationTheme();
    status.textContent='Save organization settings to keep following the logo.';
    return;
  }
  const logoButton = event.target.closest('[data-settings-logo]');
  if (logoButton) {
    await setPrimaryLogo(logoButton.dataset.settingsLogo,logoButton,'settings');
    return;
  }
  const roleButton = event.target.closest('[data-save-member-role]');
  if (!roleButton) return;
  roleButton.disabled = true;
  const userId = roleButton.dataset.saveMemberRole;
  const role = document.querySelector(`[data-member-role="${userId}"]`).value;
  const message = document.getElementById('teamMessage');
  try {
    const result = await callTeamManagement({ action: 'update_role', user_id: userId, role });
    await loadTeamMembers();
    const success = document.getElementById('teamMessage');
    success.className = 'form-message success';
    success.textContent = result.message;
  } catch (error) {
    roleButton.disabled = false;
    message.className = 'form-message error';
    message.textContent = error.message;
  }
});

const adminShow = show;
show = function(view) {
  adminShow(view);
  if (view !== 'settings') applyOrganizationTheme();
  if (view === 'team' && state.isAdmin) loadTeamMembers().catch(error => {
    const target = document.getElementById('teamMemberList');
    if (target) target.innerHTML = `<p class="error">${html(error.message)}</p>`;
  });
  if (view === 'settings' && state.isAdmin) {applyOrganizationTheme();hydrateAssetPreviews();}
};
