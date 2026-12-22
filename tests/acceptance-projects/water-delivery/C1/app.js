function cancelDelivery(queued) { return Math.max(0, queued - 1); }
function remainingDeliveries(queued, done) { return Math.max(0, queued - done); }
if (typeof document !== "undefined") {
  const form = document.querySelector("#calculator");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = values.get("action");
    const args = values.getAll("number").map(Number);
    const handlers = {cancelDelivery: cancelDelivery, remainingDeliveries: remainingDeliveries};
    document.querySelector("#result").textContent = String(handlers[action](...args));
  });
}
