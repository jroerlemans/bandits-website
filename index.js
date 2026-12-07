// Index page JavaScript

async function loadSchedule() {
    let schedule;
    for (let attempt = 0; attempt < 10; attempt++) {
        const response = await fetch('/api/schedule', { signal: AbortSignal.timeout(3000) });
        if (!response.ok) throw new Error('Failed to load the schedule');
        schedule = await response.json();
        if (!Array.isArray(schedule.matches)) throw new Error('Expected schedule entries');
        if (!schedule.loading) break;
        await new Promise(resolve => setTimeout(resolve, 750));
    }
    return schedule;
}

// Show fixtures from today onward in the visitor's time zone.
document.addEventListener('DOMContentLoaded', async function() {
    const list = document.getElementById('schedule-list');
    const template = document.getElementById('schedule-match');
    const status = document.getElementById('schedule-status');

    try {
        const { matches, incomplete } = await loadSchedule();
        const startOfToday = new Date().setHours(0, 0, 0, 0);
        const fixtures = matches
            .map(match => {
                const date = match.date && !match['time-confirmed']
                    ? `${match.date.slice(0, 10)}T00:00:00`
                    : match.date;
                return { match, timestamp: Date.parse(date) };
            })
            .filter(({ timestamp }) => timestamp >= startOfToday)
            .sort((a, b) => a.timestamp - b.timestamp);

        if (!fixtures.length) {
            status.textContent = incomplete ? 'The schedule is unavailable right now.' : 'No upcoming matches are scheduled.';
            return;
        }

        const dateFormat = new Intl.DateTimeFormat('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
        const timeFormat = new Intl.DateTimeFormat('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
            timeZoneName: 'short',
        });

        const rows = document.createDocumentFragment();
        for (const { match, timestamp } of fixtures) {
            const row = template.content.cloneNode(true);
            const kickoff = row.querySelector('.schedule-kickoff');
            const dateLabel = row.querySelector('.schedule-date');
            const timeConfirmed = match['time-confirmed'];
            kickoff.dateTime = timeConfirmed ? match.date : match.date.slice(0, 10);
            dateLabel.textContent = dateFormat.format(timestamp);
            row.querySelector('.schedule-time').textContent = timeConfirmed ? timeFormat.format(timestamp) : 'Time to be confirmed';

            row.querySelector('.schedule-team-name').textContent = match.team || 'The Bandits';
            row.querySelector('.schedule-opponent-name').textContent = match.opponent || 'Opponent to be confirmed';
            row.querySelector('.schedule-format').textContent = match.format ?? '';
            row.querySelector('.schedule-stage').textContent = match.stage ?? '';

            const [teamLogo, opponentLogo] = row.querySelectorAll('.schedule-team-logo');
            teamLogo.addEventListener('error', () => { teamLogo.hidden = true; }, { once: true });
            teamLogo.src = 'images/the_bandits_red.png';
            if (match['opponent-logo']) {
                opponentLogo.loading = 'lazy';
                opponentLogo.addEventListener('error', () => { opponentLogo.hidden = true; }, { once: true });
                opponentLogo.src = match['opponent-logo'];
            } else {
                opponentLogo.hidden = true;
            }

            const tournamentLogo = row.querySelector('.schedule-tournament');
            if (match.tournament) {
                const name = match['tournament-name'];
                const label = row.querySelector('.schedule-tournament-name');
                label.textContent = name;
                tournamentLogo.alt = name;
                tournamentLogo.addEventListener('error', () => {
                    tournamentLogo.hidden = true;
                    label.hidden = false;
                }, { once: true });
                tournamentLogo.src = `images/tournament-logos/${encodeURIComponent(match.tournament)}`;
            } else {
                tournamentLogo.hidden = true;
            }

            rows.appendChild(row);
        }

        list.appendChild(rows);
        status.hidden = !incomplete;
        if (incomplete) status.textContent = 'Some tournament schedules could not be refreshed.';
        list.hidden = false;
    } catch (error) {
        status.textContent = 'The schedule is unavailable right now.';
        console.error(error);
    }
});

document.addEventListener('DOMContentLoaded', async function() {
    const picImageBox = document.getElementById('picImageBox');
    const leftBtn = document.getElementById('picScrollLeft');
    const rightBtn = document.getElementById('picScrollRight');
    let currentIndex = 0;
    let pictures = [];

    try {
        const response = await fetch('json/pictures.json', { cache: 'no-store' });
        if (!response.ok) throw new Error('Failed to load pictures.json');
        pictures = await response.json();
    } catch (e) {
        console.error(e);
        pictures = [];
    }

    function renderImage() {
        if (picImageBox && pictures.length > 0) {
            const { picture, text } = pictures[currentIndex];
            // Dots indicator
            const dots = pictures.map((_, i) =>
                `<span class="pic-dot${i === currentIndex ? ' active' : ''}"></span>`
            ).join('');
            picImageBox.innerHTML = `
                <img src="images/homepage/display/${picture}" alt="Slideshow image">
                <div class="pic-caption">${text ?? ''}</div>
                <div class="pic-dots">${dots}</div>
            `;
        }
        // Don't disable buttons for looping
    }

    if (leftBtn) leftBtn.addEventListener('click', () => {
        if (pictures.length > 0) {
            currentIndex = (currentIndex - 1 + pictures.length) % pictures.length;
            renderImage();
        }
    });

    if (rightBtn) rightBtn.addEventListener('click', () => {
        if (pictures.length > 0) {
            currentIndex = (currentIndex + 1) % pictures.length;
            renderImage();
        }
    });

    renderImage();
});
