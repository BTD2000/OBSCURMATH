/* =====================================================
   FILE: script.js
   PURPOSE: Provide shared theme, navigation, and page utilities.
   ===================================================== */

// ===== 1. Theme selection =====

(function restoreCustomTheme() {
  if (localStorage.getItem("theme") !== "custom") return;
  try {
    const colors = JSON.parse(localStorage.getItem("obscurmath_custom_theme") || localStorage.getItem("mathworld_custom_theme") || "null");
    if (!colors) return;
    const root = document.documentElement;
    const palette = {
      bg: colors.bg,
      panel: colors.panel,
      text: colors.text || colors.ink,
      "on-accent-text": colors.onAccentText || "#ffffff",
      border: colors.border,
      accent: colors.accent,
      hover: colors.hover || "#f0f1f3"
    };
    for (const [key, value] of Object.entries(palette)) {
      if (value) root.style.setProperty("--" + key, value);
    }
  } catch (error) { console.error("Could not restore custom theme:", error); }
})();

function applyTheme(theme) {
  if (theme !== "custom") document.documentElement.removeAttribute("style");
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
}


// ===== 2. Highlight the link for the current page =====
(function () {
  let page = (location.pathname.split("/").pop() || "index").replace(".html", "");
  if (page === "problem") {
    page = "problems";
  }

  document.querySelectorAll(".sidebar ul a").forEach(function (link) {
    link.classList.remove("active");

    const target = new URL(link.href, window.location.origin)
      .pathname.split("/")
      .pop()
      .replace(".html", "");

    if (target === page) {
      link.classList.add("active");
    }
  });
})();


// ===== 3. Typeset the math with KaTeX (only on pages that load it) =====
if (typeof renderMathInElement === "function") {
  renderMathInElement(document.body, {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "$", right: "$", display: false },
      { left: "\\(", right: "\\)", display: false}
    ]
  });
}


// ===== 4. Show a difficulty number nicely (scale 1 to 14) =====
function difficultyLabel(value) {
  if (value === null || value === undefined || value === "") {
    return "Unrated";
  }
  if (typeof value === "number") {
    return value + " / 14";
  }
  return String(value);
}


// ===== 5. Theme selection =====

const themeButtons = document.querySelectorAll("[data-theme-choice]");

themeButtons.forEach(function (button) {
  button.addEventListener("click", function () {
    const selectedTheme = button.dataset.themeChoice;

    applyTheme(selectedTheme);
  });
});
