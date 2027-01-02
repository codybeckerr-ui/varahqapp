(() => {
  const params = new URLSearchParams(location.search);
  const money = amount => '$' + amount.toLocaleString('en-US');
  const toggle = document.querySelector('.period');
  if (toggle) {
    const audience = document.querySelector('.audience');
    let workspace = params.get('workspace') === 'agency' ? 'agency' : 'company';
    const setPeriod = period => {
      for (const section of document.querySelectorAll('[data-for]')) {
        section.hidden = section.dataset.for !== workspace;
      }
      for (const button of audience.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.workspace === workspace));
      }
      const annual = period === 'annual';
      for (const button of toggle.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.period === period));
      }
      for (const amount of document.querySelectorAll('.tier .amount')) {
        const monthly = Number(amount.dataset.monthly);
        amount.querySelector('strong').textContent = money(monthly * (annual ? 10 : 1));
        amount.querySelector('span').textContent = annual ? '/ year' : '/ month';
        amount.nextElementSibling.textContent = annual
          ? 'Billed annually · save ' + money(monthly * 2) : 'Billed monthly';
      }
      for (const link of document.querySelectorAll('[data-choice], header .btn')) {
        const url = new URL(link.href);
        url.searchParams.set('billing', period);
        if (!link.hasAttribute('data-choice')) url.searchParams.set('workspace', workspace);
        link.href = url.href;
      }
      const url = new URL(location.href);
      url.searchParams.set('workspace', workspace);
      url.searchParams.set('billing', period);
      if (url.href !== location.href && (workspace === 'agency' || annual || params.size || location.search)) {
        history.replaceState(null, '', url);
      }
    };
    audience.hidden = false;
    audience.querySelectorAll('button').forEach(button =>
      button.addEventListener('click', () => {
        workspace = button.dataset.workspace;
        setPeriod(toggle.querySelector('[aria-pressed=true]').dataset.period);
      }));
    toggle.hidden = false;
    toggle.querySelectorAll('button').forEach(button =>
      button.addEventListener('click', () => setPeriod(button.dataset.period)));
    setPeriod(params.get('billing') === 'annual' ? 'annual' : 'monthly');
    return;
  }

  const form = document.getElementById('signupForm');
  if (!form) return;
  const byId = id => document.getElementById(id);
  const panels = {
    company: [byId('companyPricing'), byId('plan'), byId('cycle'), byId('package')],
    agency: [byId('agencyPricing'), byId('agencyPlan'), byId('agencyCycle'), byId('agencyPackage')]
  };
  const extra = byId('extraSetup');
  const count = () => extra.validity.valid ? (extra.valueAsNumber || 0) : 0;
  const [,initialPlan,initialCycle,initialSetup] = panels[form.workspaceType.value];
  for (const [select,key] of [[initialPlan,'plan'],[initialCycle,'billing'],[initialSetup,'setup']]) {
    if ([...select.options].some(option => option.value === params.get(key))) {
      select.value = params.get(key);
    }
  }
  function refresh() {
    const workspace = form.workspaceType.value;
    const agency = workspace === 'agency';
    const [panel,plan,cycle,setup] = panels[workspace];
    for (const [key,[section]] of Object.entries(panels)) {
      section.hidden = section.disabled = key !== workspace;
    }
    extra.disabled = !agency;
    const annual = cycle.value === 'annual';
    for (const option of plan.options) {
      if (!option.value) continue;
      const title = option.textContent.split(' · ')[0];
      option.textContent = title + ' · ' + money(option.dataset.monthly * (annual ? 10 : 1))
        + (annual ? '/yr' : '/mo');
    }
    if (agency) {
      byId('setupHelp').textContent = {
        self: 'You set up your agency and manage client onboarding.',
        'agency-onboarding': 'Includes agency setup and team training.',
        'agency-complete': 'Includes training and five client setups. Only enter clients beyond those five below.'
      }[setup.value];
    }
    const fee = Number(setup.selectedOptions[0].dataset.fee) + (agency ? 199 * count() : 0);
    const price = plan.value ? (agency ? 'Agency ' : '') + plan.selectedOptions[0].textContent : 'Choose a plan later';
    panel.querySelector('[role=status]').textContent = price + (fee ? ' + ' + money(fee) + ' once' : ' · Free setup')
      + '. Signup does not start billing.';
    const compare = '/pricing.html?workspace=' + workspace + '&billing=' + cycle.value;
    panel.querySelector('a').href = compare;
    document.querySelector('header a[href^="/pricing.html"]').href = compare;
  }
  form.querySelectorAll('[name=workspaceType], #companyPricing select, #agencyPricing select').forEach(
    input => input.addEventListener('change', refresh));
  extra.addEventListener('input', refresh);
  form.addEventListener('reset', () => queueMicrotask(refresh));
  refresh();

  // Preferences only. Never authorize access or calculate charges from user metadata.
  window.dittoPreferences = () => {
    const [,plan,cycle,setup] = panels[form.workspaceType.value];
    const additional = form.workspaceType.value === 'agency' ? count() : 0;
    if (!plan.value && setup.value === 'self' && !additional) return {};
    return {
      ...(plan.value && {requested_plan: plan.value, requested_billing: cycle.value}),
      requested_setup: setup.value,
      ...(additional && {requested_extra_client_setups: additional})
    };
  };
})();

