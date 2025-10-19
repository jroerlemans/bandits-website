import http.server
import socketserver
import os
from urllib.parse import urlsplit, urlunsplit

PORT = 8000
os.chdir(os.path.dirname(__file__) or '.')

# Map pretty paths to actual files to serve (keeps URL while serving the file)
ROUTE_MAP = {
    '/teams': '/teams/teams.html',
    '/about': '/about/about.html',
    '/partners': '/partners/partners.html',
    '/': '/index.html'
}

class SPAHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        # normalize incoming URL
        parts = urlsplit(self.path)
        path = parts.path

        # if non-root path ends with a trailing slash, redirect to no-slash version
        if path != '/' and path.endswith('/'):
            new_path = path.rstrip('/')
            new_url = urlunsplit((parts.scheme, parts.netloc, new_path, parts.query, parts.fragment))
            # send 301 redirect preserving query/fragment
            self.send_response(301)
            self.send_header('Location', new_url or new_path)
            self.end_headers()
            return

        # serve actual files if they exist
        fs_path = self.translate_path(self.path)
        if os.path.exists(fs_path) and not os.path.isdir(fs_path):
            return super().do_GET()

        # Normalise path for lookup (strip query)
        req_path = path.rstrip('/') or '/'
        mapped = ROUTE_MAP.get(req_path)
        if mapped:
            self.path = mapped
            return super().do_GET()

        # fallback to index.html for other SPA routes
        self.path = '/index.html'
        return super().do_GET()

with socketserver.TCPServer(("", PORT), SPAHandler) as httpd:
    print(f"Serving SPA at http://localhost:{PORT}")
    httpd.serve_forever()