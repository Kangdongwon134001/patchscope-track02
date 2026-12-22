document.addEventListener('click', function (event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'stop') {
    event.stopImmediatePropagation();
    return;
  }
  if (button.dataset.action === 'hint') {
    throw Error('시험용 힌트 예외');
  }
  if (button.dataset.action === 'export') {
    fetch('./missing-guide.json').catch(() => {});
  }
}, true);
