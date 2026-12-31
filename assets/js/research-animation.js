// Native GIF playback. The picture source also respects reduced motion without JS.
(() => {
  const image = document.getElementById("research-animation");
  if (!image) return;
  const still = image.closest("picture").querySelector("source");
  const control = image.closest("figure").querySelector("button");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function showAnimation(play) {
    still.media = play ? "not all" : "all";
    control.textContent = play ? "Stop" : "Play";
    control.setAttribute("aria-label", play ? "Stop research animation" : "Play research animation");
  }
  showAnimation(!reduced.matches);
  control.hidden = false;
  control.addEventListener("click", () => showAnimation(still.media === "all"));
  reduced.addEventListener("change", () => showAnimation(!reduced.matches));
})();
