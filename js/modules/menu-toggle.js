/**
 * Menu toggle
 * Owns the open/closed state of the nav's four-dot button: keeps aria-expanded and
 * the label in step, and announces each change with a `menu:toggle` event
 * (detail: { open }) so other modules can react without importing this one.
 * No menu overlay is wired to it yet.
 * No-ops when the button isn't on the page.
 */

export function init() {
  const button = document.querySelector('.menu-toggle');
  if (!button) return;

  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';

    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.dispatchEvent(new CustomEvent('menu:toggle', { detail: { open } }));
  });
}
