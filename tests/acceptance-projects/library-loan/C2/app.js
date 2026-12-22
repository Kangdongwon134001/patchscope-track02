function returnBook(borrowed) { return Math.max(0, borrowed - 1); }
function borrowBook(borrowed) { return borrowed + 1; }
function lateFee(days) { return days * 100; }
if (typeof document !== "undefined") {
  const form = document.querySelector("#calculator");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const values = new FormData(form);
    const action = values.get("action");
    const args = values.getAll("number").map(Number);
    const handlers = {returnBook: returnBook, borrowBook: borrowBook, lateFee: lateFee};
    document.querySelector("#result").textContent = String(handlers[action](...args));
  });
}
