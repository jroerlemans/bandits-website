// teams/teams.js
// Minimal teams renderer: only renders on flag click
(function () {
  const defaultData = {
    netherlands: {
      lineup: [
        { img: 'images/teams/players/player1.png', role: 'Top', name: 'Larsbik' },
        { img: 'images/teams/players/player2.png', role: 'Jungle', name: 'Luncafoer' },
        { img: 'images/teams/players/player3.png', role: 'Mid', name: 'bbmuffin' },
        { img: 'images/teams/players/player3.png', role: 'ADC', name: 'Caviavampier' },
        { img: 'images/teams/players/player3.png', role: 'Support', name: 'AwerpiS' }
      ],
      subs: [
        { img: 'images/teams/players/sub1.png', role: 'Mid', name: 'ShadowDragon' }
      ],
      staff: [
        { img: 'images/teams/players/coach.png', role: 'Head-Coach', name: 'Chrislai' },
        { img: 'images/teams/players/coach.png', role: 'Manager', name: 'Jeroen' }
      ]
    },
    uk: {
      lineup: [
        { img: 'images/teams/players/uk1.png', role: 'Top', name: 'UK One' },
        { img: 'images/teams/players/uk2.png', role: 'Jungle', name: 'UK Two' }
      ],
      subs: [],
      staff: [
        { img: 'images/teams/players/uk-coach.png', role: 'Head-Coach', name: 'UK Coach' }
      ]
    }
  };

  // load saved data or use defaults
  const saved = localStorage.getItem('teamsData');
  const teamsData = saved ? JSON.parse(saved) : defaultData;
  let isRendering = false; // prevent double-render

  const listContainer = document.querySelector('.teams-list .container');
  console.log('Found list container:', listContainer);
  if (!listContainer) {
    console.error('Could not find teams list container!');
    return;
  }

  // utility to map title -> key
  function countryKeyFromTitle(title) {
    if (!title) return null;
    const t = title.toLowerCase();
    if (t.includes('nether')) return 'netherlands';
    if (t.includes('uk') || t.includes('united')) return 'uk';
    return title.toLowerCase().replace(/\s+/g, '-');
  }

  // find flag buttons and attach simple click handlers
  const flagButtons = Array.from(document.querySelectorAll('.flag-item'));
  flagButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const title = btn.getAttribute('title') || btn.dataset.country || btn.textContent;
      const key = countryKeyFromTitle(title);
      if (!key) return;
      if (isRendering) return; // prevent double-render
      renderFor(key);
      // visual active
      flagButtons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // simulate initial click on Netherlands flag and set it as active
  const netherlandsFlag = flagButtons.find(btn => btn.title === 'Netherlands');
  if (netherlandsFlag) {
    netherlandsFlag.classList.add('active');
    netherlandsFlag.click();
  }

  function renderFor(countryKey) {
    if (isRendering) return;
    isRendering = true;
    
    const data = teamsData[countryKey] || { lineup: [], subs: [], staff: [] };
    listContainer.innerHTML = '';
    
    const sections = [
      { id: 'lineup', title: 'Main lineup', items: data.lineup },
      { id: 'subs', title: 'Substitutes', items: data.subs },
      { id: 'staff', title: 'Staff', items: data.staff }
    ];

    sections.forEach(sec => {
      const secEl = document.createElement('section');
      secEl.className = 'team-section section';
      secEl.innerHTML = `
          <div class="team-section-header">
            <h2>${sec.title}</h2>
          </div>
          <div class="team-cards" data-section="${sec.id}"></div>
      `;

      listContainer.appendChild(secEl);

      const cardsEl = secEl.querySelector('.team-cards');
      renderCards(cardsEl, sec.items);
    });
    setTimeout(() => { isRendering = false; }, 100); // prevent render spam
  }

  function renderCards(containerEl, items) {
    containerEl.innerHTML = '';
    if (!items || items.length === 0) {
      containerEl.innerHTML = '<div class="no-items">(no entries)</div>';
      return;
    }
    items.slice(0,5).forEach(item => {
      const card = document.createElement('div');
      card.className = 'team-card';
      card.innerHTML = `
        <div class="card-role">${escapeHtml(item.role || '')}</div>
        <div class="card-media"><img src="${escapeAttr(item.img || '')}" alt="${escapeAttr(item.name || '')}"/></div>
        <div class="card-name">${escapeHtml(item.name || '')}</div>
      `;
      containerEl.appendChild(card);
    });
  }

  // simple helpers
  function escapeHtml(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function escapeAttr(s) { return String(s||'').replace(/"/g,'&quot;'); }

})();