import { collectPage } from './collect.js';
import { analyze } from './analyze.js';
import { render, renderError } from './render.js';

const app = document.getElementById('app');
(async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !/^https?:/i.test(tab.url || '')) return renderError(app, 'Open a normal web page (http or https) and click the icon again. Browser pages and the Chrome Web Store cannot be checked.');
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPage });
    if (!res || !res.result) return renderError(app, 'This page could not be read. Reload it and try again.');
    render(app, res.result, analyze(res.result));
  } catch (e) {
    renderError(app, 'This page cannot be checked: ' + (e && e.message ? e.message : e));
  }
})();
