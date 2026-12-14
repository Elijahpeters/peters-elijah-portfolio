"use strict";
(() => {
  const key = "ohmspire-preview-theme";
  const root = document.documentElement;
  const mode = value => value === "light" || value === "dark" ? value : "system";
  const apply = value => {
    if (value === "system") delete root.dataset.theme;
    else root.dataset.theme = value;
  };
  let choice = "system";
  try { choice = mode(localStorage.getItem(key)); } catch { /* Preference unavailable. */ }
  // Execute before the stylesheet is loaded to apply the choice before paint.
  apply(choice);
  document.addEventListener("DOMContentLoaded", () => {
    const control = document.getElementById("preview-theme");
    control.value = choice;
    control.addEventListener("change", () => {
      choice = mode(control.value);
      apply(choice);
      try { localStorage.setItem(key, choice); } catch { /* Still works in this tab. */ }
    });
    control.closest("label").hidden = false;
  });
})();
