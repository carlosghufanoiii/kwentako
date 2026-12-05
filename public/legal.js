// Fills the operator details on the Terms and Privacy pages from the owner's settings.
fetch('/api/legal').then((r) => r.json()).then((d) => {
  const put = (k, v) => document.querySelectorAll('[data-legal="' + k + '"]').forEach((e) => { e.textContent = v; });
  put('name', d.name || 'the operator of KwentaKo');
  put('address', d.address || 'Address to be published before launch');
  put('email', d.email || 'Contact email to be published before launch');
  put('dpo', d.dpo || d.email || 'To be published before launch');
}).catch(() => {});
