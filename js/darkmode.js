(function() {
  // This script runs at the start of the body, before the page is painted.
  const key = 'darkMode';
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'darkModeToggle';

  function setDarkMode(on) {
    const changed = document.body.classList.contains('dark') !== on;
    document.body.classList.toggle('dark', on);
    toggleBtn.textContent = on ? '\u2600 Light mode' : '\u263E Dark mode';
    toggleBtn.setAttribute('aria-label', on ? 'Switch to light mode' : 'Switch to dark mode');
    toggleBtn.setAttribute('aria-pressed', String(on));
    if (changed) document.dispatchEvent(new Event('wos:themechange'));
  }

  function restore() {
    try {
      setDarkMode(localStorage.getItem(key) === 'on');
    } catch {
      // Storage can be blocked. Keep the current page's switch usable.
      setDarkMode(document.body.classList.contains('dark'));
    }
  }

  toggleBtn.addEventListener('click', () => {
    const on = !document.body.classList.contains('dark');
    setDarkMode(on);
    try {
      localStorage.setItem(key, on ? 'on' : 'off');
    } catch {
      // The preference applies to this page only.
    }
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) restore();
  });

  restore();
  document.body.appendChild(toggleBtn);
})();
