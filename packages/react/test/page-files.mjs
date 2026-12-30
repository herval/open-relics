// Pages for the page editor's tests: a bakery's site, of the kind that somebody has made for them, and one that its scripts
// draw.

// In a wide one, as with FONT, words are on more lines (editor-app.mjs).
const face = process.env.FONT ?? "system-ui";
const picture = (color) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${color}"/><circle cx="320" cy="200" r="90" fill="#fff8"/></svg>`;

export const site = () => ({
  "index.html": `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Marrow &amp; Rye</title>
  <link rel="stylesheet" href="css/site.css">
  <style>
    /* Comes in as you scroll. */
    .reveal { opacity: 0; transform: translateY(24px); transition: opacity .6s, transform .6s }
    .reveal.in { opacity: 1; transform: none }
  </style>
</head>
<body>
  <header class="top">
    <a class="logo" href="index.html">Marrow &amp; Rye</a>
    <nav>
      <ul>
        <li><a href="#menu">Menu</a></li>
        <li><a href="about.html">About us</a></li>
        <li><a href="https://example.com/order">Order</a></li>
      </ul>
    </nav>
  </header>

  <section class="hero">
    <div class="shade"></div>
    <div class="in">
      <h1>Bread worth
        getting up for</h1>
      <p class="lead">Baked at five, gone by&nbsp;<b>noon</b> &mdash; six days a week.</p>
      <a class="go" href="https://example.com/order"><span>Order a loaf</span></a>
      <button type="button" onclick="document.title='Clicked'">See the menu</button>
    </div>
  </section>

  <section id="menu" class="cards">
    <article class="card reveal" id="rye">
      <img src="img/rye.svg" alt="A dark loaf" srcset="img/rye.svg 1x, img/rye.svg 2x">
      <h3>Dark rye</h3>
      <p>Two days in the making. <a href="about.html#rye">How it's made</a></p>
      <div class="price"><span class="n">$9</span><span class="per">a loaf</span></div>
    </article>
    <article class="card reveal" id="white">
      <img src="img/white.svg" alt="">
      <h3>Country white</h3>
      <p>Soft, with a crust that sings.</p>
      <div class="price"><span class="n">$7</span><span class="per">a loaf</span></div>
    </article>
  </section>

  <section class="hours">
    <h2>Hours</h2>
    <table>
      <tr><th>Day<th>Open
      <tr><td>Tuesday<td>7 to 2
      <tr><td>Saturday<td>8 to 1
    </table>
    <details><summary>Do you deliver?</summary><p>On Fridays, by bike.</p></details>
    <svg viewBox="0 0 300 60" width="300" height="60" role="img" aria-label="How it goes">
      <rect x="1" y="10" width="90" height="40" rx="8" fill="none" stroke="currentColor"/>
      <text x="46" y="35" text-anchor="middle" font-size="14">Mix</text>
      <text x="150" y="35" text-anchor="middle" font-size="14">Rest</text>
    </svg>
    <p>One line with no end tag
    <p>and another
  </section>
  <footer>&copy; 2026 Marrow &amp; Rye<br>12 Mill Lane</footer>
  <div class="menu" style="position:absolute;top:70px;right:0;opacity:0">A menu that opens</div>
  <script src="js/site.js"></script>
</body>
</html>
`,
  "about.html": `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>About</title><link rel="stylesheet" href="css/site.css"></head>
<body><main><h1>About us</h1><p>We started in a garage.</p><p id="rye">Rye takes two days.</p><a href="index.html">Home</a></main></body></html>
`,
  "css/site.css": `@import "base.css";
.hero { position: relative; padding: 72px 40px; background: #3b2417 url("../img/white.svg") center / cover; color: #fff }
.hero .shade { position: absolute; inset: 0; background: linear-gradient(#0009, #0006) }
.hero .in { position: relative; max-width: 560px; pointer-events: none }
.go, .hero button { display: inline-block; margin-right: 8px; padding: 12px 18px; border: 0; border-radius: 9px; background: #e8b04b; color: #2a1a10; font: 600 16px ${face}; text-decoration: none }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; padding: 40px }
.card { border: 1px solid #e5dccf; border-radius: 14px; padding: 16px }
.card img { width: 100%; height: 130px; border-radius: 9px; object-fit: cover }
.price { display: flex; gap: 8px; align-items: baseline }
.price .n { font-size: 24px; font-weight: 700 }
@media (max-width: 600px) { .hero { padding: 40px 20px } h1 { font-size: 32px } }
`,
  "css/base.css": `:root { color-scheme: light dark }
body { margin: 0; font: 16px/1.5 ${face}, sans-serif; color: light-dark(#2a1a10, #f4ece2); background: light-dark(#fffaf3, #1b1410) }
.top { display: flex; justify-content: space-between; align-items: center; padding: 14px 40px }
.top ul { display: flex; gap: 20px; margin: 0; padding: 0; list-style: none }
a { color: inherit }
h1 { margin: 0 0 12px; font-size: 46px; line-height: 1.08 }
.hours, footer, main { padding: 0 40px 24px }
td, th { padding: 6px 18px 6px 0; text-align: start }
`,
  "js/site.js": `for (const el of document.querySelectorAll(".reveal")) el.classList.add("in");\n`,
  "img/rye.svg": picture("#7a4a2b"),
  "img/white.svg": picture("#d9b98a"),
});

export const drawn = () => ({
  "index.html": `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Tally</title></head>
<body>
<div id="app">Loading…</div>
<script>
  document.getElementById("app").textContent = "Three loaves left";
</script>
</body>
</html>
`,
  "relic.json": '{\n  "spec": "1.0",\n  "title": "Tally"\n}\n',
});
