(() => {
  'use strict';
  const P = window.Peel;
  const params = new URLSearchParams(document.getElementById('peelroom').dataset.options || location.search);
  const ready = (api) => {
    window.peelroom = Object.assign({ run: P.run }, api);
    window.dispatchEvent(new Event('peelroom:ready'));
  };
  const embedded = params.has('embed') && window.parent !== window;
  const options = embedded
    ? {
        standalone: true,
        embedded: true,
        storage: params.has('store'),
        namespace: 'host-' + (params.get('store') || ''),
        example: params.has('example'),
        collapseLayers: params.has('collapse'),
      }
    : location.protocol === 'peelroom:' && params.has('workspace')
      ? {
          standalone: true,
          storage: !!params.get('workspace'),
          namespace: params.get('workspace'),
          example: params.get('example') !== '0',
        }
      : { standalone: true };
  if (params.has('headless')) ready({});
  else if (P.mount)
    P.mount(document.getElementById('peelroom'), options)
      .then(ready)
      .catch((err) => {
        console.error(err);
        document.getElementById('peelroom').textContent = 'Could not start Peelroom. ' + err.message;
      });
})();
