function removeClass(count) { return Math.max(0, count - 1); }
function countClasses(morning, afternoon) { return morning + afternoon; }
function totalCredits(classes) { return classes * 3; }
if (typeof document !== "undefined") {
  const form = document.querySelector("#calculator");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = values.get("action");
    const args = values.getAll("number").map(Number);
    const handlers = {removeClass: removeClass, countClasses: countClasses, totalCredits: totalCredits};
    document.querySelector("#result").textContent = String(handlers[action](...args));
  });
}
