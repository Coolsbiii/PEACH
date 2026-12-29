// Bootstrap: header, footer, age gate, palette, router.

import { renderHeader, renderFooter, showAgeGate, mountPalette } from './ui.js';
import { start } from './router.js';

function boot() {
  renderHeader();
  renderFooter();
  showAgeGate();
  mountPalette();
  start(document.getElementById('main'));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
