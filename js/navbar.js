(function () {
  // The sidebar and homepage share group colors, order and destinations.
  const groups = [
    {
      id: 'calculators', title: 'Calculators', color: '#4f46e5',
      links: [
        { name: 'Counter Finder', url: '/counter-finder/' },
        { name: 'Bear Calculator', url: '/bear-calc/' },
        { name: 'WOS Calculator', url: '/calculator' }
      ]
    },
    {
      id: 'alliance', title: 'Alliance Tools', color: '#0369a1',
      links: [
        { name: 'SVS History', url: '/svs-history' },
        { name: 'Layout Planner', url: '/layout-planner' },
        { name: 'State Planner', url: '/state-planner' },
        { name: 'Rally Tracker', url: '/rallytracker' },
        { name: 'Alliance RSS Calc', url: '/alliancerss' }
      ]
    },
    {
      id: 'outdated', title: 'Outdated/WIP', collapsed: true, color: '#b45309',
      links: [
        { name: 'Research Calc', url: '/researchtree' },
        { name: 'Troop Stats', url: '/troop-stats' },
        { name: 'Calendar', url: '/calendar' },
        { name: 'Formation Builder', url: '/formationbuilder' },
        { name: 'Videos', url: '/videos' }
      ]
    },
    {
      id: 'external', title: 'External Links', external: true, color: '#3f3f46',
      links: [
        { name: 'Google Drive', url: 'https://drive.google.com/drive/folders/1rTwI6mXDYvFZHo8MhWQciCcNPprTmfFe?usp=sharing' },
        { name: 'YouTube', url: 'https://www.youtube.com/@WosNerds' },
        { name: 'Discord', url: 'https://discord.gg/dMYY8bcPXp' },
        { name: 'Github Source Code', url: 'https://github.com/wosnerdwarriors' }
      ]
    },
    {
      id: 'data', title: 'Data Collection', external: true, color: '#0f766e',
      links: [
        { name: 'SvS Match Results', url: 'https://forms.gle/BBnuL5V8LJ12mB9S7' },
        { name: 'State Age', url: 'https://forms.gle/zeZJY8PBRHWsem2u7' }
      ]
    }
  ];

  const currentPath = location.pathname.replace(/(\/index\.html|\/)$/, '');
  const directory = document.getElementById('tool-directory');

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function renderGroups(container) {
    const sidebar = container !== directory;
    // Keep the homepage's full titles, descriptions and links in its HTML.
    const cards = new Map(Array.from(container.querySelectorAll('a[href]'),
      link => [link.getAttribute('href'), link]));
    for (const group of groups) {
      if (!sidebar && group.external) continue;
      const section = element('details');
      section.dataset.group = group.id;
      section.style.setProperty('--tool-color', group.color);
      const title = element('summary');
      title.append(element(sidebar ? 'span' : 'h3', group.title));
      const list = element('ul');
      let current = false;

      for (const item of group.links) {
        const row = element('li');
        const link = sidebar ? element('a', item.name) : cards.get(item.url);
        if (!link) continue;
        if (sidebar) link.href = item.url;
        if (group.external) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        } else if (sidebar && link.pathname.replace(/\/$/, '') === currentPath) {
          link.setAttribute('aria-current', 'page');
          current = true;
        }
        row.append(link);
        list.append(row);
      }
      section.append(title, list);
      section.open = !group.collapsed;
      if (sidebar) rememberSection(section, current);
      container.append(section);
    }
  }

  function rememberSection(section, current) {
    const key = 'wos.nav.' + section.dataset.group;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) section.open = saved === 'open';
    } catch { /* The menu also works without storage. */ }
    if (current) section.open = true;

    // Opening the current tool's group must not overwrite a manual preference.
    let previous = section.open;
    section.addEventListener('toggle', () => {
      if (previous === section.open) return;
      previous = section.open;
      try {
        localStorage.setItem(key, section.open ? 'open' : 'closed');
      } catch { /* Keep this page's selection. */ }
    });
  }

  function setupMobileMenu(root) {
    const toggle = root.querySelector('#mobile-menu-toggle');
    const panel = root.querySelector('nav');
    const close = root.querySelector('#mobile-menu-close');
    const overlay = root.querySelector('#mobile-menu-overlay');
    // Maps also have a right sidebar and need room for the tool controls.
    const desktop = matchMedia(document.getElementById('mobileNav')
      ? '(min-width: 1024px)' : '(min-width: 768px)');
    const key = 'wos.nav.collapsed';
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(key) === 'on';
    } catch { /* The sidebar starts expanded without storage. */ }

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      overlay.hidden = !open;
      if (open) close.focus();
      else if (!desktop.matches) toggle.focus();
    }

    // Desktop collapses the sidebar and remembers it. Mobile opens a drawer.
    function setCollapsed(value) {
      collapsed = value;
      // Animate clicks only, not the restored state on page load.
      document.body.classList.add('nav-animate');
      updateLayout();
      (collapsed ? toggle : close).focus();
      try {
        localStorage.setItem(key, collapsed ? 'on' : 'off');
      } catch { /* Keep this page's selection. */ }
    }

    toggle.addEventListener('click', () => desktop.matches ? setCollapsed(false) : setOpen(true));
    close.addEventListener('click', () => desktop.matches ? setCollapsed(true) : setOpen(false));
    overlay.addEventListener('click', () => setOpen(false));
    panel.addEventListener('click', event => {
      if (!overlay.hidden && event.target.closest('a')) setOpen(false);
    });
    panel.addEventListener('keydown', event => {
      if (overlay.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      } else if (event.key === 'Tab') {
        const links = panel.querySelectorAll('a, button, summary');
        const visible = Array.from(links).filter(link => link.getClientRects().length);
        const first = visible[0], last = visible[visible.length - 1];
        if ((event.shiftKey && event.target === first) || (!event.shiftKey && event.target === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    });
    function updateLayout() {
      root.classList.toggle('nav-drawer', !desktop.matches);
      document.body.classList.toggle('nav-collapsed', desktop.matches && collapsed);
      if (desktop.matches && !overlay.hidden) setOpen(false);
    }
    updateLayout();
    desktop.addEventListener('change', updateLayout);
  }

  async function loadNavbar() {
    const style = element('link');
    style.rel = 'stylesheet';
    style.href = '/css/navbar.css';
    document.head.append(style);
    const config = await fetch('/config.json').then(response => response.json());
    const response = await fetch(config.dataSources.navbar.url);
    if (!response.ok) throw new Error('Navigation unavailable');
    const root = element('div');
    root.id = 'wosnerds-navbar';
    root.innerHTML = await response.text();
    renderGroups(root.querySelector('#navbar-links'));
    setupMobileMenu(root);
    document.body.prepend(root);
    const themeSwitch = document.getElementById('darkModeToggle');
    if (themeSwitch) root.querySelector('nav').append(themeSwitch);
  }

  // The homepage links work even if the separate navigation request fails.
  if (directory) renderGroups(directory);
  // Hide the theme switch until it is in the sidebar. It floats if loading fails.
  document.body.classList.add('nav-loading');
  loadNavbar().catch(error => console.error('Could not load navigation', error))
    .finally(() => document.body.classList.remove('nav-loading'));
})();
