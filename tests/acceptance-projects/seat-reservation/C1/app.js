function cancelSeat(reserved) { return Math.max(0, reserved - 1); }
function reserveSeat(reserved) { return Math.min(180, reserved + 1); }
if (typeof document !== "undefined") {
  const form = document.querySelector("#calculator");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = values.get("action");
    const args = values.getAll("number").map(Number);
    const handlers = {cancelSeat: cancelSeat, reserveSeat: reserveSeat};
    document.querySelector("#result").textContent = String(handlers[action](...args));
  });
}
