// Putting chart markup on the page.

// Obsidian's plugin rules forbid assigning innerHTML. The charts are built as
// SVG strings, so parse them as SVG and attach the result instead.
function setSvgContent(host, svgMarkup) {
  if (!svgMarkup) return;
  const markup = /^\s*<svg\b[^>]*\bxmlns=/.test(svgMarkup)
    ? svgMarkup
    : String(svgMarkup).replace(/^\s*<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  if (doc.getElementsByTagName("parsererror").length) return;
  host.appendChild(document.importNode(doc.documentElement, true));
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export { escapeHtml, setSvgContent };
