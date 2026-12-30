/* Builds dist/iri-sizer.html, one file with everything inside, to send or preview.  node tools/bundle.js */
const fs = require("fs"), path = require("path"), root = path.join(__dirname, ".."), rd = f => fs.readFileSync(path.join(root, f), "utf8");
const css = rd("css/style.css").replace(/url\(\.\.\/(fonts\/[^)]+)\)/g, (_, f) => "url(data:font/woff2;base64," + fs.readFileSync(path.join(root, f)).toString("base64") + ")");
const html = rd("index.html").replace(/<link rel="stylesheet"[^>]*>/, () => "<style>" + css + "</style>").replace(/<script src="([^"]+)"><\/script>/g, (_, f) => "<script>" + rd(f) + "</script>");
const out = process.argv.includes("--preview") ? html.replace("preview: false", "preview: true") : html;
fs.mkdirSync(path.join(root, "dist"), { recursive: true }); fs.writeFileSync(path.join(root, "dist/iri-sizer.html"), out); console.log(html.length);
