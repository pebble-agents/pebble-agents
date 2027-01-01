// Small things every page needs, before and without the live world.
const downloads = document.querySelectorAll("[data-download]");
const touch = navigator.maxTouchPoints > 1;
const mac = /Mac/.test(navigator.platform) && !touch;
const phone = /Android|iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && touch);

// A Mac app can't be installed on a phone, so there the button sends the page to a Mac instead.
if (phone) {
  for (const a of downloads) {
    const label = a.querySelector("span") || a;
    label.textContent = a.classList.contains("small") ? "Send to Mac" : "Send it to my Mac";
    a.addEventListener("click", async (e) => {
      e.preventDefault();
      const url = "https://pebble-agents.vercel.app/";
      try {
        if (navigator.share) await navigator.share({ title: "Pebble Agents", url });
        else {
          await navigator.clipboard.writeText(url);
          label.textContent = "Link copied";
        }
      } catch (err) {
        if (err.name !== "AbortError") location.href = a.href;
      }
    });
  }
} else if (!mac) {
  for (const note of document.querySelectorAll("[data-note]")) note.textContent = "For Mac only today. Windows and Linux are open tasks on GitHub.";
}

// On a Mac, download buttons go straight to the newest version. If GitHub can't be reached they open the Releases page.
if (!phone)
  fetch("https://api.github.com/repos/pebble-agents/pebble-agents/releases/latest", { headers: { Accept: "application/vnd.github+json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((release) => {
      if (!release) return;
      const dmg = (release.assets || []).find((a) => /\.dmg$/i.test(a.name));
      if (dmg && mac) for (const a of downloads) a.href = dmg.browser_download_url;
      for (const el of document.querySelectorAll("[data-version]")) el.textContent = `Version ${String(release.tag_name).replace(/^v/, "")}.`;
    })
    .catch(() => {});
