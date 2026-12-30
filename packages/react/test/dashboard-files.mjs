// A dashboard with a panel of each kind, for its editor's tests.
const PICTURE =
  "data:image/svg+xml," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="140"><rect width="300" height="140" fill="#e8c48a"/><circle cx="150" cy="70" r="42" fill="#b5793a"/></svg>');
export const bakery = () => ({
  title: "Corner bakery",
  layout: "grid",
  params: { product: null },
  datasets: {
    orders: {
      title: "Orders by hour",
      source: { kind: "query", source: "warehouse", lang: "sql", text: "select hour, count(*)\nfrom orders\ngroup by hour" },
    },
  },
  panels: [
    { id: "product", type: "filter", title: "Product", data: { values: ["Bread", "Cakes"], all: "Everything" } },
    {
      id: "sales",
      type: "metric",
      title: "Sales today",
      width: "quarter",
      data: {
        value: 1840, unit: "$", change: "+12%", vs: "vs last Friday", good: "up", series: [12, 15, 11, 18, 21, 19, 24],
        per: { product: { Bread: { value: 1120, change: "+4%" } } },
      },
      thresholds: { bad: 500 },
    },
    { id: "waste", type: "metric", title: "Thrown away", width: "quarter", data: { value: 6.5, unit: "%", change: "+1.5", good: "down", status: "warn" } },
    { id: "hours", type: "chart", title: "Orders by hour", width: "half", dataset: "orders", shape: { kind: "bar", x: "hour" } },
    {
      id: "week",
      type: "chart",
      title: "Loaves sold",
      width: "two-thirds",
      data: {
        kind: "bar",
        x: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        series: [
          { name: "Rye", values: [42, 38, 51, 47, 66, 90] },
          { name: "Wheat", values: [60, 58, 49, 71, 84, 120] },
        ],
        target: { value: 100, label: "Goal" },
        markers: [{ x: "Thu", label: "Oven fixed" }],
      },
    },
    {
      id: "todo",
      type: "tasks",
      title: "Before Saturday",
      width: "third",
      stack: "side",
      data: { items: [{ text: "Order more rye flour", done: true, note: "25 kg", for: "Ana" }, { text: "Print the price list", done: false }] },
    },
    {
      id: "news",
      type: "list",
      title: "This week",
      stack: "side",
      data: { items: ["The oven is fixed", { text: "Butter went up 9%", status: "warn", sub: "from Monday", label: "costs" }] },
    },
    {
      id: "stock",
      type: "table",
      title: "Stock",
      width: "half",
      data: {
        columns: ["Item", "Product", "Left (kg)", "State"],
        rows: [
          ["Rye flour", "Bread", 12, { status: "bad", text: "order" }],
          ["Wheat flour", "Bread", 80, { status: "ok", text: "fine" }],
          ["Butter", "Cakes", 9.5, { meter: 35 }],
        ],
        sort: "-Left (kg)",
        match: { product: "Product" },
      },
    },
    {
      id: "crowd",
      type: "chart",
      title: "Price and sales",
      width: "half",
      data: {
        kind: "scatter",
        x_unit: "$",
        series: [
          { name: "Bread", points: [{ x: 4, y: 90, label: "Rye" }, { x: 3.5, y: 120, label: "Wheat" }] },
          { name: "Cakes", points: [{ x: 28, y: 12, label: "Carrot" }] },
        ],
      },
    },
    { id: "note", type: "note", title: "Remember", width: "third", data: { text: "Close at **3 pm** on the 24th." } },
    {
      id: "plan",
      type: "doc",
      title: "Plan for spring",
      width: "two-thirds",
      data: { text: "## A second oven\n\nIt pays for itself in *seven months* at the sales we have now.\n\n- Smaller, by the window\n- Runs from 4 to 8 am\n\n| Oven | Price |\n| --- | ---: |\n| Deck | 9,400 |\n| Rack | 14,200 |\n" },
    },
    { id: "supplier", type: "link", title: "Flour", width: "third", data: { url: "https://mill.example/prices", title: "The mill's prices", text: "They change them on the 1st." } },
    {
      id: "ovens",
      type: "options",
      title: "Which oven",
      width: "two-thirds",
      data: {
        items: [
          { name: "Deck oven", text: "Three decks, stone floor.", pros: ["Better crust", "Cheaper"], cons: ["Slower"], image: PICTURE, pick: true },
          { name: "Rack oven", text: "One rack at a time.", pros: ["Twice as fast"] },
        ],
      },
    },
    {
      id: "flow",
      type: "diagram",
      title: "How an order goes",
      width: "half",
      data: { nodes: [{ id: "a", title: "Order" }, { id: "b", title: "Bake", text: "4 to 8 am", state: "on" }, { id: "c", title: "Pick up" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c", label: "bagged" }] },
    },
    { id: "clock", type: "html", title: "A live block", width: "half", data: { html: "<p id='t'>Open until 6</p>", css: "p { font: 600 22px system-ui; color: teal }", height: 90 } },
    { id: "odd", type: "weather", title: "From elsewhere", width: "third", data: { city: "Porto" } },
  ],
});
export const written = (model = bakery()) => JSON.stringify(model, null, 2) + "\n";
