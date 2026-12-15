(function () {
  'use strict';
  try {
    var theme = localStorage.getItem('aas-theme');
    if (theme === 'dark' || theme === 'light') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  } catch (error) {
  }
})();
