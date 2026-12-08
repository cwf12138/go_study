(() => {
  'use strict';
  const namespace = 'http://www.w3.org/2000/svg';
  const sprite = '/static/daynest-icons.svg?v=2';

  function create(name) {
    const icon = document.createElementNS(namespace, 'svg');
    icon.setAttribute('class', 'dn-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('width', '24');
    icon.setAttribute('height', '24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const use = document.createElementNS(namespace, 'use');
    use.setAttribute('href', `${sprite}#${name}`);
    icon.append(use);
    return icon;
  }

  window.DaynestIcons = Object.freeze({create, markup: name => create(name).outerHTML});
  document.addEventListener('DOMContentLoaded', () => {
    for (const node of document.querySelectorAll('[data-dn-icon]')) node.replaceWith(create(node.dataset.dnIcon));
  }, {once:true});
})();
