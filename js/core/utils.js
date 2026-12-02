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

/* Resolves when every image inside `root` has loaded and is decoded (a failed one counts as
   done), calling `onProgress(share)` (0 to 1) as each finishes. Used by page transitions to
   hold a case study's entrance until its pictures are ready. */
export function whenImagesReady(root, onProgress = () => {}) {
  // Pictures marked loading="lazy" load only when scrolled near, so waiting for them would wait
  // forever (the next project ending's picture held every case study's entrance to the 8 s cap).
  const images = [...root.querySelectorAll('img')].filter((img) => img.loading !== 'lazy');
  if (!images.length) {
    onProgress(1);
    return Promise.resolve();
  }
  let done = 0;
  const ready = (img) => {
    const loaded = img.complete
      ? Promise.resolve()
      : new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    return loaded
      .then(() => (img.naturalWidth ? img.decode() : null))
      .catch(() => {})
      .then(() => onProgress(++done / images.length));
  };
  return Promise.all(images.map(ready));
}
