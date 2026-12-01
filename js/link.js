// Shows the right message for a shared link opened without the app (404.html).
// It reads only the address in the browser; nothing is fetched and no account data is shown.
(function () {
  var parts = location.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) return;
  var kind = parts[0], value = decodeURIComponent(parts[1]);
  function show(id) {
    document.getElementById("generic").hidden = true;
    document.getElementById(id).hidden = false;
  }
  if (kind === "e") {
    var code = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4 || code.length > 16) return;
    if (code.length === 8) code = code.slice(0, 4) + "-" + code.slice(4);
    document.getElementById("event-code").textContent = code;
    document.title = "Event invite · HybridSplits";
    show("event");
  } else if (kind === "u") {
    var handle = value.toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(handle)) return;
    document.getElementById("profile-title").textContent = "@" + handle + " on HybridSplits";
    document.title = "@" + handle + " · HybridSplits";
    show("profile");
  } else if (kind === "r") {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(value)) return;
    document.title = "Shared race · HybridSplits";
    show("race");
  }
})();
