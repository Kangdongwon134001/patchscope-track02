function removeLabel(count) { return Math.max(0, count - 1); }
function addLabel(count) { return count + 1; }
function pendingReview(total, reviewed) { return Math.max(0, total - reviewed); }
if (typeof document !== "undefined") {
  const form = document.querySelector("#calculator");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = values.get("action");
    const args = values.getAll("number").map(Number);
    const handlers = {removeLabel: removeLabel, addLabel: addLabel, pendingReview: pendingReview};
    document.querySelector("#result").textContent = String(handlers[action](...args));
  });
}
