from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
from html import unescape
import json
import logging
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock, Thread
from time import monotonic
from typing import NamedTuple
from urllib.parse import unquote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parent
WIKI = 'https://lol.fandom.com'
IMAGE_HOST = 'static.wikia.nocookie.net'
USER_AGENT = 'BanditsWebsite/1.0 (Leaguepedia match schedule)'
LOG = logging.getLogger(__name__)
REFRESH_INTERVAL = 300
RETRY_INTERVAL = 60
MAX_IMAGE_BYTES = 1024 * 1024


class Tournament(NamedTuple):
    url: str
    team: str
    logo: str
    name: str


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(url, accept):
    return build_opener(NoRedirect()).open(
        Request(url, headers={'User-Agent': USER_AGENT, 'Accept': accept}), timeout=4
    )


def api(**params):
    url = f'{WIKI}/api.php?' + urlencode(dict(params, format='json', formatversion=2))
    with request(url, 'application/json') as response:
        payload = json.load(response)
    if 'error' in payload:
        raise ValueError(f'Leaguepedia API error: {payload["error"]["code"]}')
    return payload


def tournament_sources():
    with (ROOT / 'json' / 'tournaments.json').open(encoding='utf-8') as config:
        sources = json.load(config)
    return tuple(dict.fromkeys(Tournament(**source) for source in sources))


def fetch_fixtures(source):
    parsed = urlsplit(source.url)
    if parsed.scheme != 'https' or parsed.netloc != 'lol.fandom.com' or not parsed.path.startswith('/wiki/'):
        raise ValueError('Expected a Leaguepedia tournament URL')
    page = unquote(parsed.path.removeprefix('/wiki/')).replace('_', ' ').strip('/')
    quoted_page = page.replace('\\', '\\\\').replace('"', '\\"')

    fixtures = {}
    limit = 200
    offset = 0
    while True:
        rows = api(
            action='cargoquery',
            tables='MatchSchedule',
            fields='MatchId,Team1,Team2,Team1Final,Team2Final,DateTime_UTC=StartUTC,HasTime,BestOf,Round,Tab,IsNullified',
            where=f'OverviewPage="{quoted_page}"',
            order_by='_ID ASC',
            limit=limit,
            offset=offset,
        )['cargoquery']
        for result in rows:
            row = {field: unescape(value or '') for field, value in result['title'].items()}
            if row['IsNullified'] == '1':
                continue
            for side, other in [(1, 2), (2, 1)]:
                if source.team.casefold() in {row[f'Team{side}'].casefold(), row[f'Team{side}Final'].casefold()}:
                    break
            else:
                continue
            date = None
            if row['StartUTC'] and row.get('StartUTC__precision', '0') in {'0', '1'}:
                try:
                    date = datetime.fromisoformat(row['StartUTC']).replace(tzinfo=timezone.utc)
                except ValueError:
                    pass
            opponent = row[f'Team{other}'] or row[f'Team{other}Final']
            fixtures[row['MatchId']] = {
                'team': source.team,
                'opponent': opponent if opponent.casefold() not in {'tbd', 'tba', 'unknown'} else '',
                'date': date.isoformat().replace('+00:00', 'Z') if date else None,
                'time-confirmed': row['HasTime'] == '1',
                'format': f"Bo{row['BestOf']}" if row['BestOf'].isdigit() and int(row['BestOf']) > 0 else '',
                'stage': row['Round'] or row['Tab'],
                'tournament': source.logo,
                'tournament-name': source.name,
            }
        if len(rows) < limit:
            return list(fixtures.values())
        offset += limit


def fetch_logo_urls(opponents):
    logos = {}
    opponents = sorted(set(opponents) - {''})
    for start in range(0, len(opponents), 30):
        titles = {name: f'File:{name}logo std.png' for name in opponents[start:start + 30]}
        result = api(
            action='query', titles='|'.join(titles.values()), redirects=1,
            prop='imageinfo', iiprop='url', iiurlwidth=96,
        )['query']
        aliases = {
            entry['from'].casefold(): entry['to'].casefold()
            for group in ('normalized', 'redirects') for entry in result.get(group, [])
        }
        urls = {}
        for page in result['pages']:
            if page.get('imageinfo'):
                info = page['imageinfo'][0]
                url = info.get('thumburl') or info['url']
                parsed = urlsplit(url)
                if parsed.scheme == 'https' and parsed.netloc == IMAGE_HOST:
                    urls[page['title'].casefold()] = url
        for opponent, title in titles.items():
            title = title.casefold()
            visited = set()
            while title in aliases and title not in visited:
                visited.add(title)
                title = aliases[title]
            if title in urls:
                logos[opponent] = urls[title]
    return logos


def image_type(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if data.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if data.startswith((b'GIF87a', b'GIF89a')):
        return 'image/gif'
    if data.startswith(b'RIFF') and data[8:12] == b'WEBP':
        return 'image/webp'
    return None


def download_logo(url, path):
    with request(url, 'image/png,image/jpeg,image/webp,image/gif') as response:
        data = response.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES or not image_type(data):
        raise ValueError('Leaguepedia returned an unsupported image')
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = None
    try:
        with NamedTemporaryFile(dir=path.parent, delete=False) as temp:
            temp_path = Path(temp.name)
            temp.write(data)
        temp_path.replace(path)
    finally:
        if temp_path:
            temp_path.unlink(missing_ok=True)
    return data


class Schedule:
    def __init__(self):
        self.lock = Lock()
        self.sources = ()
        self.fixtures = {}
        self.failed = set()
        self.logo_urls = {}
        self.logo_failures = {}
        self.refreshing = False
        self.refresh_at = 0

    def snapshot(self):
        sources = tournament_sources()
        with self.lock:
            if not self.refreshing and (sources != self.sources or monotonic() >= self.refresh_at):
                self.sources = sources
                self.refreshing = True
                Thread(target=self.refresh, args=(sources,), daemon=True).start()
            missing = any(source not in self.fixtures for source in sources)
            return {
                'matches': [match for source in sources for match in self.fixtures.get(source, [])],
                'loading': self.refreshing and missing,
                'incomplete': missing or any(source in self.failed for source in sources),
            }

    def refresh(self, sources):
        updated = {}
        failed = set()
        logo_urls = {}
        try:
            with ThreadPoolExecutor(max_workers=4) as executor:
                jobs = {source: executor.submit(fetch_fixtures, source) for source in sources}
                for source, job in jobs.items():
                    try:
                        updated[source] = job.result()
                    except (OSError, ValueError, TypeError, KeyError) as error:
                        LOG.warning('Could not refresh %s fixtures: %s', source.name, error)
                        failed.add(source)
            matches = [match for fixtures in updated.values() for match in fixtures]
            try:
                logos = fetch_logo_urls(match['opponent'] for match in matches)
            except (OSError, ValueError, TypeError, KeyError) as error:
                LOG.warning('Could not refresh Leaguepedia logo addresses: %s', error)
                logos = {}
            old_logos = {
                match['opponent']: match['opponent-logo']
                for fixtures in self.fixtures.values() for match in fixtures if 'opponent-logo' in match
            }
            for match in matches:
                opponent = match['opponent']
                if opponent in logos:
                    url = logos[opponent]
                    key = sha256(url.encode()).hexdigest()
                    logo_urls[key] = url
                    match['opponent-logo'] = f'/api/schedule/logo/{key}'
                elif opponent in old_logos:
                    match['opponent-logo'] = old_logos[opponent]
        finally:
            with self.lock:
                for source in failed & self.fixtures.keys():
                    updated[source] = self.fixtures[source]
                referenced = {
                    match['opponent-logo'].rsplit('/', 1)[1]
                    for fixtures in updated.values() for match in fixtures if 'opponent-logo' in match
                }
                self.fixtures = updated
                self.failed = failed
                self.logo_urls = {key: url for key, url in (self.logo_urls | logo_urls).items() if key in referenced}
                self.logo_failures = {key: until for key, until in self.logo_failures.items() if key in referenced}
                self.refresh_at = monotonic() + (RETRY_INTERVAL if failed else REFRESH_INTERVAL)
                self.refreshing = False

    def logo(self, key):
        with self.lock:
            url = self.logo_urls.get(key)
            retry_at = self.logo_failures.get(key, 0)
        if not url:
            return None, None
        path = ROOT / 'images' / 'team-logos' / 'leaguepedia' / key
        try:
            data = path.read_bytes()
            if image_type(data):
                return url, data
        except OSError:
            pass
        if monotonic() >= retry_at:
            try:
                return url, download_logo(url, path)
            except (OSError, ValueError):
                with self.lock:
                    self.logo_failures[key] = monotonic() + REFRESH_INTERVAL
        return url, None


schedule = Schedule()
