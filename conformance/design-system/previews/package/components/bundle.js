(window.ran ??= []).push(window.First && window.Second ? "bundle" : "bundle before its libraries");
window.Harbor = {
  Badge(text) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = text;
    return badge;
  },
};
