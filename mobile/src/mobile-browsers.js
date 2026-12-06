export function installMobileBrowsers(Browsers) {
  document.addEventListener('DOMContentLoaded', () => {
    const link = document.getElementById('english-original-link');
    const settings = document.getElementById('english-browser-choice');
    let pending = false;
    const open = async (event, url, choose = false) => {
      event.preventDefault();
      if (pending || !url) return;
      pending = true;
      try {
        await Browsers.openArticle({url, choose});
      } catch (error) {
        window.DaynestUI?.notify(error.message || '网页暂时无法打开。', 'error');
      } finally {
        pending = false;
      }
    };
    if (link && settings) {
      settings.hidden = false;
      link.addEventListener('click', event => open(event, link.getAttribute('href')));
      settings.addEventListener('click', event => open(event, link.getAttribute('href'), true));
    }
    document.getElementById('destinations-results')?.addEventListener('click', event => {
      const source = event.target.closest('a[href]');
      if (source) open(event, source.href);
    });
  }, {once: true});
}
