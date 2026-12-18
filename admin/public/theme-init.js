(function () {
  'use strict';
  var root = document.documentElement;
  var paletteIds = (root.getAttribute('data-palette-ids') || '').split(',');
  var defaultPalette = root.getAttribute('data-default-palette');
  if (paletteIds.indexOf(defaultPalette) === -1) defaultPalette = paletteIds[0] || '';
  if (defaultPalette) root.setAttribute('data-palette', defaultPalette);
  try {
    var theme = localStorage.getItem('aas-theme');
    if (theme === 'dark' || theme === 'light') {
      root.setAttribute('data-theme', theme);
    }
    var palette = localStorage.getItem('aas-palette');
    if (palette && paletteIds.indexOf(palette) !== -1) {
      root.setAttribute('data-palette', palette);
    }
  } catch (error) {
  }
})();
