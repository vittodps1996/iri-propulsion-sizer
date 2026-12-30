/* Site settings. */
globalThis.IRI = globalThis.IRI || {};
IRI.config = {
  // Address that receives customer requests. While empty, the "Email to IRI" button stays hidden
  // and customers can download, print or link their request instead.
  requestEmail: "",
  // true hides download, link and print, for places that block them (set by tools/bundle.js --preview).
  preview: false
};
