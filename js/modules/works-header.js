/**
 * Selected Works header (2026-12-17, Jesse's reference): the filter pills and the view switch.
 * Picking a pill marks it pressed (the others not) and fires `works:filter` on document
 * ({ filter }); the switch flips and fires `works:view` ({ view: 'list' or 'grid' }).
 * Nothing listens yet: the works list is still to come. No-ops without the header.
 */

export function init() {
  const head = document.querySelector('[data-works-head]');
  if (!head) return;

  const pills = [...head.querySelectorAll('.works-pill')];
  pills.forEach((pill) => {
    pill.addEventListener('click', () => {
      if (pill.getAttribute('aria-pressed') === 'true') return;
      pills.forEach((p) => p.setAttribute('aria-pressed', String(p === pill)));
      document.dispatchEvent(new CustomEvent('works:filter', { detail: { filter: pill.dataset.filter } }));
    });
  });

  const view = head.querySelector('.works-switch');
  view?.addEventListener('click', () => {
    const on = view.getAttribute('aria-checked') !== 'true';
    view.setAttribute('aria-checked', String(on));
    document.dispatchEvent(new CustomEvent('works:view', { detail: { view: on ? 'list' : 'grid' } }));
  });
}
