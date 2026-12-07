import tournaments from '../../json/tournaments.json';

const wiki = 'https://lol.fandom.com';
const sources = [...new Map(tournaments.map(source => [JSON.stringify(source), source])).values()];
const pageSize = 200;
const entities = { amp: '&', apos: "'", gt: '>', lt: '<', nbsp: '\u00a0', quot: '"' };
const refreshing = new Set();

function unescapeCargo(value) {
    return String(value ?? '').replace(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, code) => {
        if (code[0] !== '#') return entities[code.toLowerCase()];
        const hex = code[1].toLowerCase() === 'x';
        const point = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
        return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
    });
}

async function leaguepedia(params) {
    const url = new URL('/api.php', wiki);
    url.search = new URLSearchParams({ ...params, format: 'json', formatversion: 2 });
    const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'BanditsWebsite/1.0 (Leaguepedia match schedule)' },
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error(`Leaguepedia returned HTTP ${response.status}`);
    const result = await response.json();
    if (result.error) throw new Error(`Leaguepedia API error: ${result.error.code}`);
    return result;
}

async function fetchFixtures(source) {
    const url = new URL(source.url);
    if (url.origin !== wiki || !url.pathname.startsWith('/wiki/')) throw new Error('Invalid tournament URL');
    const page = decodeURIComponent(url.pathname.slice(6)).replaceAll('_', ' ').replace(/\/+$/, '');
    const quotedPage = page.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const matches = new Map();
    const team = source.team.toLowerCase();

    for (let offset = 0; ; offset += pageSize) {
        const { cargoquery } = await leaguepedia({
            action: 'cargoquery',
            tables: 'MatchSchedule',
            fields: 'MatchId,Team1,Team2,Team1Final,Team2Final,DateTime_UTC=StartUTC,HasTime,BestOf,Round,Tab,IsNullified',
            where: `OverviewPage="${quotedPage}"`,
            order_by: '_ID ASC',
            limit: pageSize,
            offset,
        });
        for (const { title } of cargoquery) {
            const row = Object.fromEntries(Object.entries(title).map(([field, value]) => [field, unescapeCargo(value)]));
            if (row.IsNullified === '1') continue;
            const side = [1, 2].find(number =>
                [row[`Team${number}`], row[`Team${number}Final`]].some(name => name?.toLowerCase() === team)
            );
            if (!side) continue;
            const other = 3 - side;
            const opponent = row[`Team${other}`] || row[`Team${other}Final`] || '';
            const precise = ['0', '1'].includes(row.StartUTC__precision ?? '0');
            const timestamp = precise && row.StartUTC ? Date.parse(`${row.StartUTC.replace(' ', 'T')}Z`) : NaN;
            matches.set(row.MatchId, {
                team: source.team,
                opponent: ['tbd', 'tba', 'unknown'].includes(opponent.toLowerCase()) ? '' : opponent,
                date: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
                'time-confirmed': row.HasTime === '1',
                format: /^\d+$/.test(row.BestOf) && Number(row.BestOf) > 0 ? `Bo${row.BestOf}` : '',
                stage: row.Round || row.Tab || '',
                tournament: source.logo,
                'tournament-name': source.name,
            });
        }
        if (cargoquery.length < pageSize) return [...matches.values()];
    }
}

async function fetchLogos(matches) {
    const opponents = [...new Set(matches.map(match => match.opponent).filter(Boolean))];
    const logos = new Map();
    for (let start = 0; start < opponents.length; start += 30) {
        const titles = opponents.slice(start, start + 30).map(name => [name, `File:${name}logo std.png`]);
        const { query } = await leaguepedia({
            action: 'query', titles: titles.map(([, title]) => title).join('|'), redirects: 1,
            prop: 'imageinfo', iiprop: 'url', iiurlwidth: 96,
        });
        const aliases = new Map([...(query.normalized ?? []), ...(query.redirects ?? [])]
            .map(({ from, to }) => [from.toLowerCase(), to.toLowerCase()]));
        const images = new Map();
        for (const page of query.pages) {
            const info = page.imageinfo?.[0];
            if (!info) continue;
            const url = new URL(info.thumburl || info.url);
            if (url.origin === 'https://static.wikia.nocookie.net') images.set(page.title.toLowerCase(), url.href);
        }
        for (const [name, file] of titles) {
            let title = file.toLowerCase();
            const visited = new Set();
            while (aliases.has(title) && !visited.has(title)) {
                visited.add(title);
                title = aliases.get(title);
            }
            if (images.has(title)) logos.set(name, images.get(title));
        }
    }
    return logos;
}

async function refresh(cache, key, previous) {
    const results = await Promise.all(sources.map(async (source, index) => {
        try {
            return { matches: await fetchFixtures(source), failed: false };
        } catch (error) {
            console.warn(`Could not refresh ${source.name} fixtures: ${error.message}`);
            return { matches: previous?.results[index].matches ?? null, failed: true };
        }
    }));
    const matches = results.filter(result => !result.failed).flatMap(result => result.matches);
    const previousLogos = new Map(previous?.results.flatMap(({ matches }) => (matches ?? [])
        .filter(match => match['opponent-logo']).map(match => [match.opponent, match['opponent-logo']])));
    let logos = new Map();
    try {
        logos = await fetchLogos(matches);
    } catch (error) {
        console.warn(`Could not refresh Leaguepedia logos: ${error.message}`);
    }
    for (const match of matches) {
        const logo = logos.get(match.opponent) ?? previousLogos.get(match.opponent);
        if (logo) match['opponent-logo'] = logo;
    }

    const retryAfter = results.some(result => result.failed) ? 60 : 300;
    await cache.put(key, Response.json({ results, refreshAfter: Date.now() + retryAfter * 1000 }, {
        headers: { 'Cache-Control': 'public, max-age=604800' },
    }));
}

export async function onRequestGet({ request, waitUntil }) {
    const cache = caches.default;
    const config = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(sources)));
    const version = Array.from(new Uint8Array(config), byte => byte.toString(16).padStart(2, '0')).join('');
    const key = new URL(`/api/schedule?cache=v1-${version}`, request.url).href;
    const cached = await cache.match(key);
    const state = cached ? await cached.json() : null;

    if ((!state || Date.now() >= state.refreshAfter) && !refreshing.has(key)) {
        refreshing.add(key);
        waitUntil(refresh(cache, key, state)
            .catch(error => console.error(`Schedule cache update failed: ${error.message}`))
            .finally(() => refreshing.delete(key)));
    }

    const results = state?.results ?? [];
    const missing = sources.length !== results.length || results.some(result => result.matches === null);
    return Response.json({
        matches: results.flatMap(result => result.matches ?? []),
        loading: missing && refreshing.has(key),
        incomplete: missing || results.some(result => result.failed),
    }, { headers: { 'Cache-Control': 'no-store' } });
}
