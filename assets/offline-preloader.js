// Load the embedded fetch fallback only when the book is opened directly from disk.
(function () {
  "use strict";

  if (location.protocol !== "file:") return;

  var current = document.currentScript;
  var source = current && current.src ? current.src : location.href;
  var dataUrl = new URL("./offline-preloader-data.js", source).href;
  document.write('<script src="' + dataUrl.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"></script>');
})();
