// What a picture of a host shows. A doc, a sheet, a whiteboard and a dashboard have no markup of their own to look into, and
// a host may draw one on a canvas, so what's drawn is told from the picture alone. The font in those packages makes it
// plain: each letter is a box as wide as it's high, so a word is a bar, as many times as wide as it has letters.

/** Looks at a page, with an empty one of the same browser to work in: what's wrong by name, "" for nothing. */
export async function looker(context) {
  const empty = await context.newPage();
  return async (page, { drawn, absent = [] }) => {
    const picture = await page.screenshot();
    return empty.evaluate(inPicture, { picture: picture.toString("base64"), drawn, absent });
  };
}

// Runs in the empty page.
async function inPicture({ picture, drawn, absent }) {
  const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes]));
  const { width, height } = image;
  const context = new OffscreenCanvas(width, height).getContext("2d");
  context.drawImage(image, 0, 0);
  const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
  const within = (n, end) => Math.max(0, Math.min(end - 1, n));
  const at = (x, y) => pixels[within(y, height) * width + within(x, width)];

  const parts = (color) => [color & 255, (color >> 8) & 255, (color >> 16) & 255];
  const partsOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const near = (some, others) => some.every((part, i) => Math.abs(part - others[i]) <= 3);
  const hex = (color) => "#" + parts(color).map((part) => part.toString(16).padStart(2, "0")).join("");
  // `due`: a color, or some of which any will do.
  const is = (color, due) => [due].flat().some((one) => near(parts(color), partsOf(one)));
  const or = (due) => [due].flat().join(" or ");
  function contrast(...colors) {
    const linear = (part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
    const light = colors.map((color) => parts(color).reduce((sum, part, i) => sum + linear(part / 255) * [0.2126, 0.7152, 0.0722][i], 0.05));
    return Math.max(...light) / Math.min(...light);
  }

  // Rectangles of one color: rows where the same stretch goes on. And how much there is of each color.
  const [areas, amount] = [[], new Map()];
  let above = new Map();
  for (let y = 0; y < height; y++) {
    const here = new Map();
    for (let x = 0, end; x < width; x = end) {
      const color = pixels[y * width + x];
      for (end = x + 1; end < width && pixels[y * width + end] === color; ) end++;
      amount.set(color, (amount.get(color) ?? 0) + end - x);
      if (end - x < 4) continue;
      const key = `${x} ${end} ${color}`;
      const area = above.get(key) ?? { x, y, wide: end - x, high: 0, color };
      if (!area.high++) areas.push(area);
      here.set(key, area);
    }
    above = here;
  }
  // A host may set letters apart, or draw them in half a color, which is darker where one laps over the next. Then a word
  // is a row of boxes, and one of them may come out a pixel lower than the rest.
  const boxes = Object.values(Object.groupBy(areas.filter(({ high }) => high > 4), ({ color }) => color));
  const words = boxes.flatMap((all) => {
    const joined = [];
    for (const { x, y, wide, high, color } of all.sort((a, b) => a.x - b.x)) {
      const last = joined.find((one) => {
        const apart = x - one.x - one.wide;
        return apart >= 0 && apart <= Math.max(3, high * 0.4) && Math.abs(y - one.y) < 2 && Math.abs(high - one.high) < 2;
      });
      if (last) Object.assign(last, { wide: x + wide - last.x, boxes: last.boxes + 1, least: Math.min(last.least, wide) });
      else joined.push({ x, y, wide, high, color, boxes: 1, least: wide });
    }
    return joined;
  });

  // What's beside a word, past its soft edge: the first color that two pixels in a row have.
  function beside(x, y, right, down) {
    for (let far = 1; far < 7; far++) {
      const one = at(x + right * far, y + down * far);
      if (one === at(x + right * (far + 1), y + down * (far + 1))) return one;
    }
  }
  /** Where a word may be, and what it lies on, told from three sides: a line may be close by on the fourth. */
  function placesOf(word, { letter = 1, high, least = high ? high - 2 : 5, most = high ? high + 2 : 100, wide: due }) {
    const times = word.length * letter;
    // Of a small word every letter may be half a pixel narrower: Chrome puts each on a whole pixel on Linux.
    function long({ wide, high: is, boxes, least }) {
      if (due) return Math.abs(wide - due) <= 3;
      if (boxes > 1 && boxes === word.length) return least > is * letter * 0.6;
      return wide > times * Math.min(is * 0.93, is - 1) - 2 && wide < times * (is + 2) * 1.12 + 3;
    }
    return words.filter((one) => one.high >= least && one.high <= most && long(one)).flatMap(({ x, y, wide, high: is, color }) => {
      const [middle, half] = [x + (wide >> 1), y + (is >> 1)];
      const sides = [beside(x, half, -1, 0), beside(x + wide - 1, half, 1, 0), beside(middle, y, 0, -1), beside(middle, y + is - 1, 0, 1)];
      const on = sides.find((one) => sides.filter((other) => other === one).length >= 3);
      return on === undefined || on === color ? [] : [{ color, on, x, y, wide, high: is }];
    });
  }
  const clearest = (a, b) => contrast(b.color, b.on) - contrast(a.color, a.on);
  function word(says, due) {
    let all = placesOf(says, due);
    if (due.under) {
      const [[other, down]] = Object.entries(due.under), from = placesOf(other, drawn[other]);
      const right = all.filter(({ y }) => from.some((one) => Math.abs(y - one.y - down) <= 2));
      if (all.length && !right.length) return `it isn't ${down}px under "${other}"`;
      all = right;
    }
    // Fewer than that many alike may be something of the host's own.
    if (due.maybe) all = Object.values(Object.groupBy(all, ({ color }) => color)).filter((some) => some.length >= due.maybe).flat();
    if (due.maybe && !all.length) return "";
    if (due.in) {
      if (all.some(({ color, on }) => is(color, due.in) && (!due.on || is(on, due.on)))) return "";
      const [one] = all.sort(clearest);
      return one ? `${hex(one.color)} on ${hex(one.on)}, not ${or(due.in)}${due.on ? ` on ${or(due.on)}` : ""}` : "it isn't there in that font and size";
    }
    // On a color of the package's own, any words that read there will do.
    const [own] = all.filter(({ on }) => !due.on || is(on, due.on)).sort(clearest);
    if (!own) return due.on ? `it isn't there on ${or(due.on)}` : "it isn't there in that font and size";
    return contrast(own.color, own.on) < 4.5 ? `${hex(own.color)} on ${hex(own.on)} doesn't read` : "";
  }

  // A color, and what it comes to on another at 45% and more: a thin line may lie between two rows of pixels, half as strong
  // in each, and a chart's bars may be see-through.
  function shades(color, on = color) {
    const [to, from] = [color, on].map(partsOf);
    return Array.from({ length: 12 }, (_, i) => from.map((part, k) => part + (to[k] - part) * (0.45 + i * 0.05)));
  }
  const among = (color, some) => some.some((shade) => near(parts(color), shade));

  function of(fill, on) {
    const some = shades(fill, on);
    return areas.filter(({ color, wide, high }) => wide > 5 && high > 5 && among(color, some));
  }
  function much(color, on) {
    const some = shades(color, on);
    return [...amount].reduce((sum, [one, count]) => sum + (among(one, some) ? count : 0), 0);
  }
  function area({ fill, on, round, times = 1, over }) {
    const all = of(fill, on);
    if (!all.length) return `there's no ${fill}`;
    // Further off too, since there may be a shadow round it.
    const about = ({ x, y, wide, high }) => [2, 8, 16, 32].flatMap((far) => [at(x - far, y + (high >> 1)), at(x + wide - 1 + far, y + (high >> 1))]);
    if (on && !all.some((one) => about(one).some((color) => is(color, on)))) return `there's no ${fill} on ${on}`;
    if (over && much(fill, on) < much(over, on) * 1.5) return `${over} is where ${fill} goes`;
    if (!round) return "";
    const corners = all.flatMap((one) => corner(one) ?? []);
    const right = corners.filter((is) => Math.abs(is - round) <= 4).length;
    return right >= times ? "" : `of the areas in ${fill}, ${right} have corners ${round}px round, not ${times}`;
  }
  // How round the corner of all that hangs together with an area is: from the corner of the box round it, a circle begins
  // 0.29 of its radius further in, both ways.
  const been = new Uint8Array(width * height);
  function corner({ x, y, color }) {
    let [left, top] = [x, y];
    const next = [y * width + x];
    if (been[next[0]]) return;
    for (let i; (i = next.pop()) !== undefined; ) {
      if (been[i] || pixels[i] !== color) continue;
      been[i] = 1;
      const [px, py] = [i % width, Math.floor(i / width)];
      [left, top] = [Math.min(left, px), Math.min(top, py)];
      if (px > 0) next.push(i - 1);
      if (px < width - 1) next.push(i + 1);
      next.push(i - width, i + width);
    }
    let far = 0;
    while (far < 99 && at(left + far, top + far) !== color) far++;
    return far / (1 - Math.SQRT1_2);
  }

  function wrong(name, due) {
    if (due.some) return much(due.some, due.on) > 12 ? "" : `there's no ${due.some}`;
    return due.fill ? area(due) : word(name, due);
  }

  // Some words in a font of the system's: their bars in a row. A button or a field of the host's own may look like one bar.
  function said(words) {
    const after = (last) => (one) => one.y === last.y && one.color === last.color && one.x > last.x + last.wide && one.x < last.x + last.wide + 3 * last.high;
    return [0.5, 1, 2].some((letter) => {
      const [first, ...others] = words.split(" ").map((word) => placesOf(word, { letter, least: 8 }));
      return first.some((last) => others.every((places) => (last = places.find(after(last)))));
    });
  }

  const found = Object.entries(drawn).map(([name, due]) => [name, wrong(name, due)]);
  for (const one of absent) {
    const there = one.startsWith("#") ? much(one) > 20 : said(one);
    if (there) found.push([one, "it's there, where nothing is to be in it"]);
  }
  if ([...amount.values()].some((count) => count > width * height - 100)) found.push(["the page", "there's nothing on it"]);
  return Object.fromEntries(found);
}
