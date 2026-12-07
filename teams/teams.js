(function () {
  const maxCards = 5;
  const anonymousPortraits = [
    '/teams/portraits/anonymous.png'
  ];
  const rosterPanel = document.getElementById('team-roster');
  const status = document.getElementById('team-status');
  const cardTemplate = document.getElementById('team-card-template');
  const sections = rosterPanel.querySelectorAll('.team-cards');
  const buttons = Array.from(document.querySelectorAll('.flag-item'));
  const flags = new Map(buttons.map(button => [button.dataset.country, button.querySelector('.flag-img')]));
  let selected = buttons.find(button => button.getAttribute('aria-pressed') === 'true');
  let rosters = null;

  buttons.forEach(button => {
    button.addEventListener('click', () => {
      selected = button;
      buttons.forEach(item => item.setAttribute('aria-pressed', String(item === selected)));
      if (rosters) renderRoster();
    });
  });

  function savedRosters() {
    try {
      const saved = JSON.parse(localStorage.getItem('teamsData'));
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch {
      return {};
    }
  }

  async function loadRosters() {
    try {
      const response = await fetch('/json/teams.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to load teams.json');
      rosters = { ...await response.json(), ...savedRosters() };
      renderRoster();
      rosterPanel.setAttribute('aria-busy', 'false');
    } catch (error) {
      status.hidden = false;
      status.textContent = 'The team rosters could not be loaded.';
      rosterPanel.removeAttribute('aria-busy');
      console.error(error);
    }
  }

  function renderRoster() {
    const country = selected.dataset.country;
    const roster = rosters[country];
    rosterPanel.setAttribute('aria-label', flags.get(country).alt + ' roster');

    sections.forEach(section => {
      const entries = roster?.[section.dataset.section];
      const cards = Array.isArray(entries)
        ? entries.slice(0, maxCards).map((entry, index) => createCard(entry, country, index))
        : [];
      section.replaceChildren(...cards);
    });
  }

  function createCard(entry, country, index) {
    const card = cardTemplate.content.firstElementChild.cloneNode(true);
    const name = String(entry.name ?? '');
    card.querySelector('.card-role').textContent = entry.role || '';
    card.querySelector('.card-name').textContent = name;
    const initials = card.querySelector('.card-initials');
    initials.textContent = Array.from(name.trim()).slice(0, 2).join('').toUpperCase();

    const photo = card.querySelector('.card-photo');
    const photoPath = entry.photo ?? entry.img;
    const placeholder = anonymousPortraits[index % anonymousPortraits.length];
    photo.addEventListener('load', () => {
      photo.hidden = false;
      initials.hidden = true;
    }, { once: true });

    if (photoPath && photoPath !== placeholder) {
      photo.addEventListener('error', () => { photo.src = placeholder; }, { once: true });
    }
    photo.src = photoPath || placeholder;

    const flag = card.querySelector('.card-flag');
    const flagValue = entry.flag ?? country;
    const builtInFlag = flags.get(flagValue);
    if (flagValue) {
      flag.addEventListener('load', () => { flag.hidden = false; }, { once: true });
      flag.alt = entry.flagLabel || builtInFlag?.alt || 'Player flag';
      flag.src = builtInFlag?.src || flagValue;
    }

    return card;
  }

  loadRosters();
})();
