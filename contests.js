(() => {
  const start = document.getElementById("practiceStart");
  const status = document.getElementById("practiceTime");
  const list = document.getElementById("practiceProblems");
  const key = "obscurmath-practice-v1";

  function display(round) {
    start.hidden = true;
    list.replaceChildren();
    for (const problem of round.problems) {
      const link = document.createElement("a");
      link.href = "problem.html?problem=" + encodeURIComponent(problem.id);
      link.textContent = problem.title;
      link.target = "_blank";
      link.rel = "noopener";
      const item = document.createElement("li");
      item.append(link);
      list.append(item);
    }
    function tick() {
      const seconds = Math.ceil((round.end - Date.now()) / 1000);
      if (seconds > 0) {
        status.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") + " remaining";
        setTimeout(tick, 1000);
      } else {
        status.textContent = "Time is up. Review your work or start a new round.";
        start.hidden = false;
        start.disabled = false;
        sessionStorage.removeItem(key);
      }
    }
    tick();
  }

  start.addEventListener("click", async () => {
    start.disabled = true;
    status.textContent = "Selecting problems...";
    try {
      const { data, error } = await db.from("problems").select("id,title");
      if (error || data.length < 3) throw new Error("Three problems are required.");
      const problems = [];
      while (problems.length < 3) {
        problems.push(data.splice(Math.floor(Math.random() * data.length), 1)[0]);
      }
      const round = { problems, end: Date.now() + 3600000 };
      sessionStorage.setItem(key, JSON.stringify(round));
      display(round);
    } catch {
      status.textContent = "Could not start practice. Check your connection and browser storage.";
      start.disabled = false;
    }
  });
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (saved && Number.isFinite(saved.end) && saved.problems?.length === 3) display(saved);
  } catch {
    start.hidden = false;
  }
})();
