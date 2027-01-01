/* =====================================================
   FILE: solution-cards.js
   PURPOSE: Build reusable solution cards for public and account pages.
   ===================================================== */

// Shared by solutions.js (public solutions)
// and account.js (my solutions).

function typesetMath(element) {
  if (typeof renderMathInElement === "function") {
    renderMathInElement(element, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "\\[", right: "\\]", display: true },
        { left: "$", right: "$", display: false },
        { left: "\\(", right: "\\)", display: false }
      ],
      throwOnError: false
    });
  }
}

function formatSolutionTime(row) {
  const created = new Date(row.created_at);
  let text = created.toLocaleString("en-US");

  if (row.updated_at) {
    const updated = new Date(row.updated_at);

    if (updated - created > 2000) {
      text += " (updated " + updated.toLocaleString("en-US") + ")";
    }
  }

  return text;
}

// options.authorName: name for the "By ..." line
// options.username: username for profile link
// options.showVisibility: show a Public / Private badge

function makeSolutionCard(row, options = {}) {
  const card = document.createElement("div");
  card.className = "card";

  const header = document.createElement("div");
  header.className = "card-header";

  const title = document.createElement("h3");
  const problemLink = document.createElement("a");

  problemLink.href = "problem.html" + "?problem=" + encodeURIComponent(row.problem_id);
  problemLink.textContent = row.problems?.title ||
    "Problem " + row.problem_id;

  title.append(problemLink);
  header.append(title);

  if (options.showVisibility) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = row.is_public ? "Public" : "Private";
    header.append(badge);
  }

  const meta = document.createElement("p");
  meta.className = "solution-meta";

  meta.append("By ");

  if (options.username) {
    const authorLink = document.createElement("a");

    authorLink.href = options.profileUrl ||
      "profile.html" + "?username=" + encodeURIComponent(options.username);

    authorLink.textContent = options.authorName || options.username;
    meta.append(authorLink);
  } else {
    meta.append(options.authorName || "Anonymous");
  }

  meta.append(" on " + formatSolutionTime(row));

  const text = document.createElement("div");
  text.className = "solution-text";

  renderBBCode(text, row.content);

  card.append(header, meta, text);

  return card;
}

async function showPublicSolutions(profile = null) {
  const status = document.getElementById("solutionsStatus");
  const list = document.getElementById("solutionList");
  const more = document.createElement("button");
  more.type = "button";
  more.textContent = "Load more";
  list.after(more);
  const size = 25;
  let offset = 0;

  async function load() {
    if (more.disabled) return;
    more.disabled = true;
    status.textContent = "Loading solutions...";
    try {
      const fields = "id,problem_id,user_id,content,is_public,created_at,updated_at,problems(title)";
      let query = db.from("solutions")
        .select(profile ? fields : fields + ",profiles(username)", { count: "exact" })
        .eq("is_public", true);
      if (profile) query = query.eq("user_id", profile.id);
      const { data, count, error } = await query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + size - 1);
      if (error) throw error;
      const cards = data.map(row => {
        const username = profile?.username ?? row.profiles?.username;
        return makeSolutionCard(row, {
          username, authorName: username || "OBSCURMATH Member", showVisibility: false
        });
      });
      list.append(...cards);
      offset += data.length;
      if (profile) document.getElementById("publicSolutionCount").textContent = count ?? offset;
      status.textContent = offset
        ? "Showing " + offset + (count == null ? "" : " of " + count) + " public solutions."
        : "No public solutions have been shared yet.";
      more.hidden = data.length < size || (count != null && offset >= count);
      more.textContent = "Load more";
      typesetMath(list);
    } catch (error) {
      console.error(error);
      status.textContent = "Could not load solutions.";
      more.textContent = "Retry";
    } finally {
      more.disabled = false;
    }
  }
  more.addEventListener("click", load);
  await load();
}
