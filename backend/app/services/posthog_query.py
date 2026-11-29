"""
Visitor numbers from PostHog's query API, for the admin analytics page
(docs/app/ADMIN-ANALYTICS.md).

- The personal API key is read from settings on the server and sent only to PostHog.
- The PostHog project is shared with another app, so every query keeps to
  properties.app = 'ofs' and our own hosts.
- The app sends page views too, so people who were members before the window began
  are left out: a visitor is someone who was not a member yet.
- Values (times, hosts, staff ids, event names) are HogQL placeholders passed in
  `values`; only the whitelisted bucket function and time zone are in the text.
- Nothing here logs the key, a response body or an exception message.
- The home page, devices, systems and countries are extras: they run after the five
  queries above, inside what is left of the same budget, and each one that fails comes
  back empty instead of failing the report.
"""
import logging
from time import monotonic
from urllib.parse import urlparse

import requests

from .analytics_time import Window, fill, bucket_key, safe_tz

SITE_HOSTS = ["ourfamilysocials.com", "www.ourfamilysocials.com"]
# pages a visitor passes through on the way back to the site, never where they came from:
# Google sign-in, Stripe checkout and the customer portal (plus the Supabase host, added per call)
HOP_DOMAINS = ["accounts.google.com", "checkout.stripe.com", "billing.stripe.com"]
CTA_EVENT = "landing_cta"
SIGNUP_EVENT = "signed_up"
TIMEOUT_S = 10.0
TOP_N = 10
TOP_SYSTEMS = 6
TOP_COUNTRIES = 8
UNKNOWN = "Unknown"

log = logging.getLogger("ofs.admin_analytics")

REFERRER_LABELS = {
    "$direct": "Direct",
    "t.co": "X (Twitter)",
    "x.com": "X (Twitter)",
    "twitter.com": "X (Twitter)",
    "mobile.twitter.com": "X (Twitter)",
    "facebook.com": "Facebook",
    "www.facebook.com": "Facebook",
    "m.facebook.com": "Facebook",
    "l.facebook.com": "Facebook",
    "lm.facebook.com": "Facebook",
    "mail.google.com": "Gmail",
}


class PostHogError(Exception):
    """A failure with a reason that is safe to show the owner."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def referrer_label(domain: str) -> str:
    return REFERRER_LABELS.get((domain or "").lower(), domain)


def hogql(query: str, values: dict, *, host: str, project_id: str, key: str, timeout: float) -> list:
    """Run one HogQL query and return its result rows."""
    url = f"{host.rstrip('/')}/api/projects/{project_id}/query/"
    body = {"query": {"kind": "HogQLQuery", "query": query, "values": values}}
    try:
        resp = requests.post(url, json=body, headers={"Authorization": f"Bearer {key}"}, timeout=timeout)
    except requests.Timeout:
        raise PostHogError("PostHog did not answer (timeout)")
    except requests.RequestException:
        raise PostHogError("Could not reach PostHog")
    if resp.status_code in (401, 403):
        raise PostHogError(f"PostHog refused the key ({resp.status_code}). Check its scope and project.")
    if resp.status_code == 429:
        raise PostHogError("PostHog is limiting requests (429). Try again in a few minutes.")
    if resp.status_code != 200:
        raise PostHogError(f"PostHog returned an error ({resp.status_code})")
    try:
        results = resp.json()["results"]
    except (ValueError, KeyError, TypeError):
        raise PostHogError("PostHog sent an answer the server could not read")
    if not isinstance(results, list):
        raise PostHogError("PostHog sent an answer the server could not read")
    return results


# ---------------------------------------------------------------- HogQL text

def _bucket(interval: str, tz: str) -> str:
    if interval == "hour":
        return "toString(toStartOfHour(toTimeZone(timestamp, 'UTC')))"
    zone = safe_tz(tz)
    fn = {"day": "toStartOfDay", "month": "toStartOfMonth"}[interval]
    return f"toString({fn}(toTimeZone(timestamp, '{zone}')))"


def _where(events_clause: str, exclude_staff: bool, exclude_members: bool = False) -> str:
    where = (f"{events_clause} AND properties.app = 'ofs' AND properties.$host IN {{hosts}}"
             " AND timestamp >= toDateTime({start}, 'UTC') AND timestamp <= toDateTime({end}, 'UTC')")
    if exclude_staff:
        where += " AND person_id NOT IN (SELECT person_id FROM person_distinct_ids WHERE distinct_id IN {staff})"
    if exclude_members:
        where += " AND person_id NOT IN (SELECT person_id FROM person_distinct_ids WHERE distinct_id IN {members})"
    return where


PAGEVIEW = "event = '$pageview'"


def build_queries(window: Window, exclude_staff: bool, exclude_members: bool = False) -> dict:
    """Every count leaves out people who were members before the window began (the app
    sends page views too), so visitors are people who were not members yet."""
    pv = _where(PAGEVIEW, exclude_staff, exclude_members)
    return {
        "series": (f"SELECT {_bucket(window.interval, window.tz)} AS b, count(DISTINCT person_id) AS visitors,"
                   f" count() AS pageviews FROM events WHERE {pv} GROUP BY b ORDER BY b"),
        "totals": f"SELECT count(DISTINCT person_id) AS visitors, count() AS pageviews FROM events WHERE {pv}",
        "actions": ("SELECT countIf(event = {cta}) AS landing_cta, countIf(event = {signup}) AS signed_up"
                    f" FROM events WHERE {_where('event IN {actions}', exclude_staff, exclude_members)}"),
        "referrers": ("SELECT properties.$referring_domain AS domain, count(DISTINCT person_id) AS visitors"
                      f" FROM events WHERE {pv} AND properties.$referring_domain NOT IN {{hosts}}"
                      f" AND properties.$referring_domain NOT IN {{hops}}"
                      f" GROUP BY domain ORDER BY visitors DESC LIMIT {TOP_N}"),
        "utm_sources": ("SELECT properties.utm_source AS source, count(DISTINCT person_id) AS visitors"
                        f" FROM events WHERE {pv} AND properties.utm_source != ''"
                        f" GROUP BY source ORDER BY visitors DESC LIMIT {TOP_N}"),
    }


def _by(prop: str, limit: int, pv: str) -> str:
    """Visitors by one event property, in the shape of the referrers query."""
    return (f"SELECT properties.{prop} AS name, count(DISTINCT person_id) AS visitors"
            f" FROM events WHERE {pv} GROUP BY name ORDER BY visitors DESC LIMIT {limit}")


def build_extra_queries(window: Window, exclude_staff: bool, exclude_members: bool = False) -> dict:
    """The fail-soft extras, run after build_queries(); the same people as every other count."""
    pv = _where(PAGEVIEW, exclude_staff, exclude_members)
    return {
        "landing": f"SELECT count(DISTINCT person_id) AS visitors FROM events WHERE {pv} AND properties.$pathname = '/'",
        "devices": _by("$device_type", TOP_N, pv),
        "countries": _by("$geoip_country_name", TOP_COUNTRIES, pv),
        "systems": _by("$os", TOP_SYSTEMS, pv),
    }


def groups(rows: list) -> list:
    """[{name, visitors}] in PostHog's order; blank values (null or '') become one "Unknown" row, last."""
    out, unknown = [], 0
    for r in rows:
        if not r:
            continue
        name, n = r[0], int(r[1] or 0)
        name = "" if name is None else str(name).strip()
        if not name or name == UNKNOWN:
            unknown += n
        else:
            out.append({"name": name, "visitors": n})
    if unknown:
        out.append({"name": UNKNOWN, "visitors": unknown})
    return out


EXTRA_READERS = {
    "landing": lambda rows: int((rows or [[0]])[0][0] or 0),
    "devices": groups,
    "countries": groups,
    "systems": groups,
}
EXTRA_EMPTY = {"landing": None, "devices": [], "countries": [], "systems": []}


def hop_domains(supabase_url: str = "") -> list:
    host = urlparse(supabase_url or "").hostname
    return HOP_DOMAINS + ([host] if host and host not in HOP_DOMAINS else [])


def build_values(window: Window, staff_distinct_ids: list, member_distinct_ids: list = (),
                 supabase_url: str = "") -> dict:
    values = {
        "hosts": list(SITE_HOSTS),
        "hops": hop_domains(supabase_url),
        "start": window.start.strftime("%Y-%m-%d %H:%M:%S"),
        "end": window.end.strftime("%Y-%m-%d %H:%M:%S"),
        "cta": CTA_EVENT,
        "signup": SIGNUP_EVENT,
        "actions": [CTA_EVENT, SIGNUP_EVENT],
    }
    if staff_distinct_ids:
        values["staff"] = list(staff_distinct_ids)
    if member_distinct_ids:
        values["members"] = list(member_distinct_ids)
    return values


def visitor_report(window: Window, staff_user_ids: list, *, host: str, project_id: str, key: str,
                   member_user_ids: list = (), supabase_url: str = "") -> dict:
    """Series, totals, referrers and UTM sources, then the extras. Raises PostHogError only
    for the first five queries. `member_user_ids` are profiles made before the window: their
    page views are not counted. Every query shares one 10 s budget; the extras run last and
    get what is left, so they can never slow or fail the five."""
    staff = [f"user_{int(i)}" for i in staff_user_ids]
    members = [f"user_{int(i)}" for i in member_user_ids]
    queries = build_queries(window, exclude_staff=bool(staff), exclude_members=bool(members))
    queries.update(build_extra_queries(window, exclude_staff=bool(staff), exclude_members=bool(members)))
    values = build_values(window, staff, members, supabase_url)
    deadline = monotonic() + TIMEOUT_S

    def ask(name):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise PostHogError("PostHog did not answer (timeout)")
        return hogql(queries[name], values, host=host, project_id=project_id, key=key, timeout=remaining)

    try:
        rows = {}
        for r in ask("series"):
            k = bucket_key(r[0])
            if k is not None:
                rows[k] = {"visitors": r[1], "pageviews": r[2]}
        totals_row = (ask("totals") or [[0, 0]])[0]
        actions_row = (ask("actions") or [[0, 0]])[0]
        referrers = [
            {"domain": str(r[0]), "label": referrer_label(str(r[0])), "visitors": int(r[1] or 0)}
            for r in ask("referrers") if r and r[0]
        ]
        utm = [{"source": str(r[0]), "visitors": int(r[1] or 0)} for r in ask("utm_sources") if r and r[0]]
        report = {
            "series": fill(window, rows, ("visitors", "pageviews")),
            "totals": {
                "visitors": int(totals_row[0] or 0),
                "pageviews": int(totals_row[1] or 0),
                "landing_cta": int(actions_row[0] or 0),
                "signed_up": int(actions_row[1] or 0),
            },
            "referrers": referrers,
            "utm_sources": utm,
        }
    except PostHogError:
        raise
    except (ValueError, TypeError, IndexError, KeyError):
        raise PostHogError("PostHog sent an answer the server could not read")

    extras = {name: _extra(name, ask) for name in EXTRA_READERS}
    report["totals"]["landing_visitors"] = extras.pop("landing")
    report.update(extras)
    return report


def _extra(name: str, ask):
    """One extra, or its empty value on any failure: a PostHog error, an unreadable answer
    or the budget running out. Logs only the name and the safe reason."""
    try:
        return EXTRA_READERS[name](ask(name))
    except PostHogError as e:
        log.info("admin analytics visitors: %s left empty (%s)", name, e.reason)
    except Exception as e:
        log.info("admin analytics visitors: %s left empty (%s)", name, type(e).__name__)
    return EXTRA_EMPTY[name]
