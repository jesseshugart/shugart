/**
 * Shared helpers
 */

/* Resolves when the preloader fires `preloader:complete` (it starts sliding away),
   or immediately when there is no preloader or it has already announced.
   Modules use this to hold their own start until the page is being revealed. */
export function whenPreloaded() {
  const preloader = document.querySelector('.preloader');
  if (!preloader || 'done' in preloader.dataset) return Promise.resolve();

  return new Promise((resolve) => {
    document.addEventListener('preloader:complete', resolve, { once: true });
  });
}
