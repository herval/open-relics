// Canvases for the canvas editor's tests: an app for a bakery's orders, on two pages, as somebody has written it by hand, and
// one as it's exported, whose screens and notes are lists.

const screen = (title, body, head = "") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="../css/app.css">
${head}</head>
<body class="app">
${body}
</body>
</html>
`;
// As in page-files.mjs.
const face = process.env.FONT ?? "system-ui";
const css = `body { margin: 0; padding: 28px 22px; font: 16px/1.45 ${face}, sans-serif; color: #2a1a10; background: #fffaf3 }
h1 { margin: 0 0 14px; font-size: 30px; line-height: 1.1 }
.row { display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #e5dccf }
.go { display: block; margin-top: 22px; padding: 14px; border-radius: 12px; background: #2a1a10; color: #fff; text-align: center; text-decoration: none }
`;
const loaf = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#d9b98a"/><circle cx="160" cy="100" r="56" fill="#fff8"/></svg>`;

const files = () => ({
  "index.html": screen("Orders", '<h1>Orders</h1>\n<p><a href="screens/cart.html">Cart</a></p>').replace("../css", "css"),
  "screens/cart.html": screen(
    "Cart",
    `<h1>Your loaves</h1>
<div class="row"><span>Dark rye</span><b>$9</b></div>
<div class="row"><span>Country white</span><b>$7</b></div>
<a class="go" href="pay.html">Pay $16</a>
<script>document.title = "Run"</script>`,
    '<script src="../js/app.js"></script>\n<style>.row b { color: #a74932 }</style>\n',
  ),
  "screens/pay.html": screen("Pay", '<h1>How would you like to pay?</h1>\n<p>Card, or cash when you come by.</p>\n<a class="go" href="done.html">Pay now</a>'),
  "screens/done.html": screen("Done", "<h1>See you at five</h1>\n<p>Bring a bag.</p>"),
  "screens/board.html": screen("Board", "<h1>Today's orders</h1>\n<p>Twelve so far.</p>"),
  "drafts/old.html": screen("Old", "<h1>An older one</h1>"),
  "css/app.css": css,
  "js/app.js": 'document.body.append("Drawn by a script");\n',
  "img/loaf.svg": loaf,
});

/** Two pages. The third screen has no place of its own, and the first says none of what it's called. */
export const orders = () => ({
  "canvas.json": `{
  "title": "Orders",
  "x-team": {"b": 1,  "a": 2},
  "launch": { "view": "focused", "file": "screens/pay.html" },
  "pages": [
    { "id": "app", "name": "The app" },
    { "id": "shop", "name": "In the shop", "x-mine": [1,  2] }
  ],
  "boards": {
    "screens/cart.html": { "x": 0, "y": 0, "w": 390, "h": 640,   "x-mine": true },
    "screens/pay.html":  { "x": 470, "y": 0, "w": 390, "h": 640, "title": "Pay" },
    "screens/done.html": { "w": 390, "h": 640, "title": "Done", "radius": 24 },
    "screens/board.html": { "page": "shop", "w": 900, "h": 600, "title": "Board", "expand": "fill" }
  },
  "order": ["screens/cart.html", "screens/pay.html", "screens/done.html", "screens/board.html"],
  "notes": {
    "t":    { "kind": "title1", "x": 0, "y": -180, "text": "From loaf to door", "size": 56 },
    "why":  { "x": 0, "y": 700, "w": 260, "text": "The total stays in view.", "fill": "yellow" },
    "flow": { "kind": "section", "x": -60, "y": 1000, "w": 700, "h": 360, "text": "Later" },
    "box":  { "kind": "rect", "x": 0, "y": 1080, "w": 200, "h": 120, "text": "Gift cards", "color": "blue" },
    "ring": { "kind": "oval", "x": 300, "y": 1080, "w": 200, "h": 120, "text": "Tips", "fill": "green", "bold": true },
    "loaf": { "kind": "image", "x": 940, "y": 700, "w": 320, "h": 200, "src": "img/loaf.svg", "alt": "A loaf" },
    "ask":  { "page": "shop", "x": 0, "y": 660, "text": "Who reads this one?" }
  }
}
`,
  ...files(),
});

/** Its screens and notes as lists, which have no names. */
export const exported = () => ({
  "canvas.json": `{
  "title": "Orders",
  "artboards": [
    {"file": "screens/cart.html", "x": 0, "y": 0, "w": 390, "h": 640, "title": "Cart"},
    {"file": "screens/pay.html", "x": 470, "y": 0, "w": 390, "h": 640, "title": "Pay"},
    {"file": "screens/done.html", "w": 390, "h": 640}
  ],
  "annotations": [
    {"kind": "title1", "x": 0, "y": -140, "text": "Three steps"},
    {"x": 0, "y": 700, "text": "One"},
    {"x": 300, "y": 700, "text": "Two"}
  ]
}
`,
  ...files(),
});
