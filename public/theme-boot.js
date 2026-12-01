// Runs before the page is drawn. It paints the background in the visitor's chosen theme straight
// away, so moving from one page to the next never flashes the wrong colour. (Kept as its own small
// file because the site's security policy does not allow scripts written into the page.)
(function () {
  try {
    var saved = window.localStorage.getItem('portfolio-theme-v2');
    document.documentElement.setAttribute('data-boot-theme', saved === 'light' ? 'light' : 'dark');
  } catch (error) {
    document.documentElement.setAttribute('data-boot-theme', 'dark');
  }
})();
