(() => {
  const params = new URLSearchParams(location.search);
  const money = amount => '$' + amount.toLocaleString('en-US');
  const toggle = document.querySelector('.period');
  if (toggle) {
    const setPeriod = period => {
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
        link.href = url.href;
      }
    };
    toggle.hidden = false;
    toggle.querySelectorAll('button').forEach(button =>
      button.addEventListener('click', () => setPeriod(button.dataset.period)));
    setPeriod(params.get('billing') === 'annual' ? 'annual' : 'monthly');
    return;
  }

  const form = document.getElementById('signupForm');
  if (!form) return;
  const panel = document.getElementById('companyPricing');
  const plan = document.getElementById('plan');
  const cycle = document.getElementById('cycle');
  const setup = document.getElementById('package');
  const estimate = document.getElementById('estimate');
  for (const [select,key] of [[plan,'plan'],[cycle,'billing'],[setup,'setup']]) {
    if ([...select.options].some(option => option.value === params.get(key))) {
      select.value = params.get(key);
    }
  }
  function refresh() {
    panel.hidden = form.workspaceType.value !== 'company';
    const annual = cycle.value === 'annual';
    for (const option of plan.options) {
      if (!option.value) continue;
      const title = option.textContent.split(' · ')[0];
      option.textContent = title + ' · ' + money(option.dataset.monthly * (annual ? 10 : 1))
        + (annual ? '/yr' : '/mo');
    }
    const fee = Number(setup.selectedOptions[0].dataset.fee);
    const price = plan.value ? plan.selectedOptions[0].textContent : 'Choose a plan later';
    estimate.textContent = price + (fee ? ' + ' + money(fee) + ' once' : ' · Free setup')
      + '. Signup does not start billing.';
    panel.querySelector('a').href = '/pricing.html?billing=' + cycle.value;
  }
  form.querySelectorAll('[name=workspaceType], #companyPricing select').forEach(
    input => input.addEventListener('change', refresh));
  form.addEventListener('reset', () => queueMicrotask(refresh));
  refresh();

  // Signup preferences only. Never authorize access or calculate charges from user metadata.
  window.dittoPreferences = () => {
    if (form.workspaceType.value !== 'company' || (!plan.value && setup.value === 'self')) return {};
    return {
      ...(plan.value && {requested_plan: plan.value, requested_billing: cycle.value}),
      requested_setup: setup.value
    };
  };
})();
