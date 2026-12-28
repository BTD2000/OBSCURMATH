const ids = {
  bg: "customBg",
  panel: "customPanel",
  text: "customText",
  onAccentText: "customOnAccentText",
  border: "customBorder",
  accent: "customAccent",
  hover: "customHover"
};

function readValues() {
  return Object.fromEntries(
    Object.entries(ids).map(([key, id]) => [key, document.getElementById(id).value])
  );
}

function applyCustom(values) {
  const root = document.documentElement;
  const variables = {
    bg: values.bg,
    panel: values.panel,
    text: values.text,
    "on-accent-text": values.onAccentText,
    border: values.border,
    accent: values.accent,
    hover: values.hover
  };

  for (const [name, value] of Object.entries(variables)) {
    root.style.setProperty("--" + name, value);
  }

  root.dataset.theme = "custom";
  localStorage.setItem("theme", "custom");
  localStorage.setItem("obscurmath_custom_theme", JSON.stringify(values));
}

try {
  const saved = JSON.parse(localStorage.getItem("obscurmath_custom_theme") || localStorage.getItem("mathworld_custom_theme") || "null");
  if (saved) {
    // Migrate the old saved "ink" field to the new "text" field.
    if (!saved.text && saved.ink) {
      document.getElementById(ids.text).value = saved.ink;
    }
    for (const [key, id] of Object.entries(ids)) {
      if (saved[key]) document.getElementById(id).value = saved[key];
    }
    if (localStorage.getItem("theme") === "custom") {
      // Missing fields are filled by the form defaults for older saved themes.
      applyCustom(readValues());
    }
  }
} catch (error) {
  console.warn("Could not load the saved custom theme:", error);
}

document.getElementById("customThemeForm").addEventListener("submit", event => {
  event.preventDefault();
  applyCustom(readValues());
  document.getElementById("themeMessage").textContent = "Custom theme applied.";
});

document.getElementById("resetCustomTheme").addEventListener("click", () => {
  localStorage.removeItem("obscurmath_custom_theme");
  localStorage.removeItem("mathworld_custom_theme");
  localStorage.setItem("theme", "light");
  document.documentElement.dataset.theme = "light";
  document.documentElement.removeAttribute("style");
  document.getElementById("customThemeForm").reset();
  document.getElementById("themeMessage").textContent = "Custom theme reset.";
});
