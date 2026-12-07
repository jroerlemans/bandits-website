from contextlib import closing
from email.errors import HeaderParseError
from email.headerregistry import Address
from email.message import EmailMessage
from email.utils import formatdate
from html import escape
import http.server
import json
import os
import smtplib
import ssl
from urllib.parse import urlsplit, urlunsplit

from leaguepedia import image_type, schedule

PORT = 8000
os.chdir(os.path.dirname(__file__) or '.')

# Map pretty paths to actual files to serve (keeps URL while serving the file)
ROUTE_MAP = {
    '/teams': '/teams/teams.html',
    '/about': '/about/about.html',
    '/partners': '/partners/partners.html',
    '/contact': '/contact/contact.html',
    '/shop': '/shop/shop.html',
    '/': '/index.html'
}

CONTACT_LIMITS = {"subject": 160, "email": 254, "message": 5000}
CONTACT_BODY_LIMIT = 32768


class ContactMailUnavailable(Exception):
    pass


def contact_address(value):
    if len(value) > CONTACT_LIMITS["email"] or any(
        character.isspace() or ord(character) < 33 or ord(character) == 127
        for character in value
    ):
        raise ValueError("Invalid email address")
    try:
        address = Address(addr_spec=value)
    except HeaderParseError as error:
        raise ValueError("Invalid email address") from error
    if not address.username or not address.domain or address.addr_spec != value:
        raise ValueError("Invalid email address")
    return address


def contact_fields(payload):
    if not isinstance(payload, dict):
        raise ValueError("Invalid contact details")

    fields = {}
    for name, limit in CONTACT_LIMITS.items():
        value = payload.get(name)
        if not isinstance(value, str) or not value.strip() or len(value) > limit:
            raise ValueError("Missing or invalid contact field")
        value.encode("utf-8")
        fields[name] = value.strip()

    if any(ord(character) < 32 or ord(character) == 127 for character in payload["subject"]):
        raise ValueError("Invalid subject")
    fields["email"] = contact_address(fields["email"])
    return fields


def send_contact_mail(fields):
    required = ("BANDITS_CONTACT_TO", "BANDITS_CONTACT_FROM", "BANDITS_SMTP_HOST")
    config = {name: os.environ.get(name, "").strip() for name in required}
    missing = [name for name, value in config.items() if not value]
    if missing:
        raise ContactMailUnavailable("missing " + ", ".join(missing))

    host = config["BANDITS_SMTP_HOST"]
    security = os.environ.get("BANDITS_SMTP_SECURITY", "starttls").strip().lower()
    username = os.environ.get("BANDITS_SMTP_USER", "")
    password = os.environ.get("BANDITS_SMTP_PASSWORD", "")
    default_port = "465" if security == "ssl" else "587"

    try:
        recipient = contact_address(config["BANDITS_CONTACT_TO"])
        sender = contact_address(config["BANDITS_CONTACT_FROM"])
    except ValueError as error:
        raise ContactMailUnavailable(
            "BANDITS_CONTACT_TO and BANDITS_CONTACT_FROM must be email addresses"
        ) from error

    try:
        port = int(os.environ.get("BANDITS_SMTP_PORT", default_port))
    except ValueError as error:
        raise ContactMailUnavailable("BANDITS_SMTP_PORT must be a port number") from error
    if not 1 <= port <= 65535:
        raise ContactMailUnavailable("BANDITS_SMTP_PORT must be between 1 and 65535")
    if bool(username) != bool(password):
        raise ContactMailUnavailable("set both BANDITS_SMTP_USER and BANDITS_SMTP_PASSWORD")
    if security not in {"starttls", "ssl"} and not (
        security == "none" and host in {"localhost", "127.0.0.1", "::1"} and not username
    ):
        raise ContactMailUnavailable("use starttls or ssl for BANDITS_SMTP_SECURITY")

    email = EmailMessage()
    email["From"] = sender
    email["To"] = recipient
    email["Reply-To"] = fields["email"]
    email["Subject"] = fields["subject"]
    email["Date"] = formatdate(usegmt=True)
    body = fields["message"].replace("\r\n", "\n").replace("\r", "\n")
    email.set_content(body, cte="quoted-printable")

    html_body = escape(body).replace("\n", "<br>")
    email.add_alternative(
        f"<html><body><p>{html_body}</p></body></html>",
        subtype="html",
        cte="quoted-printable",
    )

    context = ssl.create_default_context()
    if security == "ssl":
        client = smtplib.SMTP_SSL(host, port, timeout=10, context=context)
    else:
        client = smtplib.SMTP(host, port, timeout=10)

    with closing(client) as relay:
        if security == "starttls":
            relay.starttls(context=context)
        if username:
            relay.login(username, password)
        relay.send_message(email)


def smtp_failure_summary(error):
    summary = type(error).__name__
    if not isinstance(error, smtplib.SMTPResponseException):
        return summary

    summary += f", SMTP {error.smtp_code}"
    reply = error.smtp_error.lower()
    if b"testing emails" in reply and b"own email address" in reply:
        return summary + ": the test sender requires the recipient to match the mail account email"
    if b"domain" in reply and b"not verified" in reply:
        return summary + ": the sender domain must be verified with the mail provider"
    return summary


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

        if path == '/api/schedule':
            try:
                payload = schedule.snapshot()
            except (OSError, ValueError, TypeError) as error:
                self.log_error("Schedule configuration: %s", error)
                self.send_json(503, {"error": "The schedule is unavailable right now."})
            else:
                self.send_json(200, payload)
            return
        if path.startswith('/api/schedule/logo/'):
            self.send_schedule_logo(path.removeprefix('/api/schedule/logo/'))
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

    def send_schedule_logo(self, key):
        url, data = schedule.logo(key)
        if not url:
            self.send_error(404)
            return
        if not data:
            self.send_response(302)
            self.send_header('Location', url)
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header('Content-Type', image_type(data))
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'public, max-age=86400')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if urlsplit(self.path).path != '/api/contact':
            self.send_error(404)
            return

        if self.headers.get_content_type() != 'application/json':
            self.send_json(415, {"error": "Unsupported form request."})
            return

        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= CONTACT_BODY_LIMIT:
                raise ValueError("Invalid contact request size")
            self.connection.settimeout(10)
            body = self.rfile.read(length)
            if len(body) != length:
                raise ValueError("Incomplete contact request")
            fields = contact_fields(json.loads(body.decode('utf-8')))
        except (ValueError, TimeoutError, RecursionError):
            self.send_json(400, {
                "error": "Enter a subject, a valid email address, and a message."
            })
            return

        try:
            send_contact_mail(fields)
        except ContactMailUnavailable as error:
            self.log_error("Contact mail configuration: %s", error)
            self.send_json(503, {
                "error": "Email delivery is currently unavailable. Please try again later."
            })
        except (OSError, smtplib.SMTPException) as error:
            self.log_error("Contact mail delivery failed (%s)", smtp_failure_summary(error))
            self.send_json(502, {
                "error": "Your message could not be sent. Please try again."
            })
        else:
            self.send_json(200, {"sent": True})

    def send_json(self, status, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with http.server.ThreadingHTTPServer(("", PORT), SPAHandler) as httpd:
        print(f"Serving SPA at http://localhost:{PORT}")
        try:
            schedule.snapshot()
        except (OSError, ValueError, TypeError) as error:
            print(f"Schedule configuration: {error}")
        httpd.serve_forever()
