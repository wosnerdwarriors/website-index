# WOS Nerds Website

This repository contains the WOS Nerds website - a collection of tools and calculators for Whiteout Survival.

## Website Structure

The website is organized into multiple standalone tools in subfolders:

- `/rallytracker` - Track rallies and coordination
- `/counter-finder/` - Find a counter march, compare stat upgrades and optimize double rally ratios
- `/researchtree` - Research calculator and planner
- `/troop-stats` - Troop statistics viewer
- `/calendar` - Calendar of events
- `/svs-history` - SVS History viewer
- `/alliancerss` - Alliance RSS Calculator
- `/formationbuilder` - Formation building tool
- `/layout-planner` - Base layout planner

## Technology Stack

- **Tailwind CSS** - For responsive styling
- **Vanilla JavaScript** - For functionality
- **Static HTML** - No backend required

## Mobile Support

The website is designed to be fully responsive and mobile-friendly with:

- Mobile-first design approach
- Responsive sidebar navigation
- Optimized layouts for small screens
- Touch-friendly interface elements

## Development

### Setup

1. Clone the repository
2. Install dependencies: `npm install`
3. Build the CSS: `npm run build:css`
4. For development with live CSS updates: `npm run watch:css`

### Counter Finder preview

Use Node.js 22 or later. Check out `wos-data` next to `website-index`, then
run these commands from `website-index`.

```sh
npm run test:counter-finder
npm run preview:counter-finder
```

Open [Counter Finder](http://127.0.0.1:8751/counter-finder/). The preview
serves the tracked website pages on port 8751 and only the selected local
model files on port 8752. Both bind to the loopback interface. Other tools
keep their own data sources. Stop with Ctrl+C.

The browser worker loads the versioned catalog and weights from the
`counterFinder` entry in `config.json` and checks their integrity before
scoring. The WebAssembly scorer is part of the site. March edits, searches
and stat comparisons stay in the browser. The optional WOS Sim link shares
the selected setup with that site only when opened.

For a release, make both files available on `data.wosnerds.com` first.
Verify that `https://wosnerds.com` can fetch them without credentials using
cross-origin resource sharing (CORS). Then release the matching website
configuration with both SHA-256 integrity values. Keep older version
directories available for cached pages.

### Shared theme

Every page uses the homepage’s floating **Dark mode** button. Keep
`/css/darkmode.css` after Tailwind and load `/js/darkmode.js` immediately
inside `<body>`, as in `template.html`. The script reads the existing
`darkMode` preference, sets `body.dark` and keeps open tabs in sync.
Canvas controls can listen for `wos:themechange` on `document` to redraw.
Run `npm run test:theme` when adding a page.

### Template System

The site uses a template system for consistent layout across all tools:

1. Each tool folder can use the template by including the template helper:
```html
<script src="/js/template-helper.js"></script>
<script>
  applyTemplate('Tool Name', {
    beforeContent: function() {
      // Add custom CSS
      addStylesheet('/toolname/css/style.css');
    },
    afterContent: function() {
      // Add custom JS
      addScript('/toolname/js/script.js');
    }
  });
</script>
```

2. Alternatively, copy `/template.html` and replace placeholders:
   - `PAGE_TITLE` - The page title
   - `MAIN_CONTENT` - Your tool's HTML content
   - `ADDITIONAL_CSS` - Your tool's CSS links
   - `ADDITIONAL_SCRIPTS` - Your tool's JavaScript files

## Contributing

Contributions are welcome! To add a new tool:

1. Create a new folder in the root directory
2. Use the template system to maintain consistent styling
3. Create your tool using HTML, CSS, and JavaScript
4. Add your tool to the navigation in `/navbar.html`
