from pathlib import Path
from shutil import copyfile, rmtree


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / '.pages-dist'
PAGES = ('about', 'contact', 'partners', 'shop', 'teams')
ASSET_EXTENSIONS = {'.avif', '.gif', '.ico', '.jfif', '.jpeg', '.jpg', '.png', '.svg', '.webp'}


def copy_asset(source, output=None):
    if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
        raise ValueError(f'Asset points outside the public source tree: {source}')
    destination = OUTPUT / (output or source.relative_to(ROOT))
    destination.parent.mkdir(parents=True, exist_ok=True)
    copyfile(source, destination)


def build():
    if OUTPUT.is_symlink() or OUTPUT.resolve() != ROOT / '.pages-dist':
        raise ValueError(f'Unexpected Pages output path: {OUTPUT}')
    if OUTPUT.exists():
        rmtree(OUTPUT)
    OUTPUT.mkdir()

    for name in ('index.html', 'index.js', 'global.css', 'styles.css', 'json/pictures.json', 'json/teams.json'):
        copy_asset(ROOT / name)

    for page in PAGES:
        copy_asset(ROOT / page / f'{page}.html', f'{page}.html')
        copy_asset(ROOT / page / f'{page}.css')
        script = ROOT / page / f'{page}.js'
        if script.is_file():
            copy_asset(script)

    for folder in ('images', 'teams/flags', 'teams/portraits'):
        for source in (ROOT / folder).rglob('*'):
            if source.is_relative_to(ROOT / 'images/team-logos/leaguepedia'):
                continue
            if source.is_file() and source.suffix.lower() in ASSET_EXTENSIONS:
                copy_asset(source)

    if (ROOT / 'favicon.ico').is_file():
        copy_asset(ROOT / 'favicon.ico')

    redirects = [
        f'/{page}/ /{page} 301\n/{page}/{page} /{page} 301\n/{page}/{page}.html /{page} 301\n'
        for page in PAGES
    ]
    (OUTPUT / '_redirects').write_text(''.join(redirects), encoding='utf-8')


if __name__ == '__main__':
    build()
