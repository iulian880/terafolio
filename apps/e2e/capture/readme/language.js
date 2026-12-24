/* global document, location */
// `#.ro` in the address draws the Romanian version.
if (location.hash === '#.ro')
  for (const text of document.querySelectorAll('[data-ro]')) text.textContent = text.dataset.ro;
