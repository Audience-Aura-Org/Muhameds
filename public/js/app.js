'use strict';

// Product tabs on the home page. Without JavaScript, every group simply stays visible.
document.querySelectorAll('[data-tabs]').forEach((root) => {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = [...root.querySelectorAll('[role="tabpanel"]')];
  root.querySelector('[role="tablist"]').hidden = false;

  const select = (tab, focus) => {
    tabs.forEach((t) => {
      const active = t === tab;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    });
    panels.forEach((panel) => { panel.hidden = panel.id !== tab.getAttribute('aria-controls'); });
    if (focus) tab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      select(tabs[(index + step + tabs.length) % tabs.length], true);
    });
  });
  select(tabs[0]);
});

// Applies shop sorting as soon as a new option is picked.
document.querySelectorAll('[data-autosubmit]').forEach((el) => {
  el.addEventListener('change', () => el.form.submit());
});

// Asks the admin to confirm before cancelling an order.
document.querySelectorAll('[data-confirm]').forEach((form) => {
  form.addEventListener('submit', (event) => {
    const select = form.querySelector('[name="status"]');
    if (select && select.value === 'cancelled' && select.dataset.current !== 'cancelled'
      && !window.confirm(form.dataset.confirm)) {
      event.preventDefault();
    }
  });
});
