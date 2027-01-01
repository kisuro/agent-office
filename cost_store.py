"""Private desktop usage history. Never part of the bridge delivery queue."""
from contextlib import contextmanager, closing
from decimal import Decimal
import hashlib
import json
import math
import os
import re
import sqlite3
import threading
import time

DAY = 86400
HISTORY = 30 * DAY
DESCRIPTIONS = 7 * DAY
COMPONENTS = ('input', 'read', 'write', 'output')
MODEL = r'[A-Za-z0-9][A-Za-z0-9._:/@+~-]{0,159}'
CATALOG = 'https://openrouter.ai/api/v1/models'
PRICE_FIELDS = dict(zip(COMPONENTS, ('prompt', 'input_cache_read', 'input_cache_write', 'completion')))
FIELDS = ('id', 'stamp', 'source', 'chat', 'task', 'agent', 'role', 'model', 'provider',
          'billing', *COMPONENTS, 'total', 'partial', 'done', 'actions', 'limits', 'limitsOnly', 'unsupported')


def binding(ref, root, device):
    return hashlib.sha256(json.dumps([ref, str(root), device]).encode()).hexdigest()


@contextmanager
def database(home):
    with closing(sqlite3.connect(home / 'costs.db')) as db:
        db.execute('PRAGMA secure_delete=ON')
        db.executescript("""
            CREATE TABLE IF NOT EXISTS usage(
                binding TEXT, source TEXT, id TEXT, stamp REAL, payload TEXT, description TEXT, described REAL,
                PRIMARY KEY(binding,source,id));
            CREATE INDEX IF NOT EXISTS usage_time ON usage(stamp);
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value REAL);
            CREATE TABLE IF NOT EXISTS catalogs(stamp REAL PRIMARY KEY, prices TEXT);
            CREATE TABLE IF NOT EXISTS overrides(
                owner TEXT, provider TEXT, model TEXT, stamp REAL, price TEXT,
                PRIMARY KEY(owner,provider,model,stamp));
        """)
        with db:
            yield db


def setting(db, key):
    row = db.execute('SELECT value FROM settings WHERE key=?', (key,)).fetchone()
    return row[0] if row else 0


def cleanup(db, now, details):
    db.execute('DELETE FROM usage WHERE stamp<=?', (now - HISTORY,))
    db.execute("UPDATE usage SET description='',described=0 WHERE described>0 AND described<=?",
               (now - DESCRIPTIONS,))
    if not details:
        db.execute("UPDATE usage SET description='',described=0 WHERE description!=''")
        # A later rescan must not restore descriptions cleared by a privacy change.
        db.execute("REPLACE INTO settings VALUES('cleared',?)", (now,))
    db.execute('DELETE FROM catalogs WHERE stamp<? AND stamp<(SELECT max(stamp) FROM catalogs)',
               (now - HISTORY - 2 * DAY,))


def save(db, bindings, results, now, details):
    cleared = setting(db, 'cleared')
    rows = []
    for ref, key in bindings.items():
        for event in results.get(ref, ()):
            stamp = event['stamp']
            if not now - HISTORY < stamp <= now:
                continue
            payload = {k: event[k] for k in FIELDS if k in event}
            described = event.get('descriptionStamp', stamp)
            allowed = details and max(cleared, now - DESCRIPTIONS) < described <= now
            description = event.get('description', '') if allowed else ''
            rows.append((key, event['source'], event['id'], stamp,
                         json.dumps(payload, allow_nan=False, separators=(',', ':')), description, described if description else 0))
    db.executemany("""
        INSERT INTO usage VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(binding,source,id) DO UPDATE SET
            stamp=excluded.stamp,payload=excluded.payload,description=excluded.description,described=excluded.described
        WHERE excluded.stamp>=usage.stamp AND
            (usage.payload!=excluded.payload OR usage.description!=excluded.description OR usage.described!=excluded.described)
    """, rows)


def collect(home, codex, roots, bindings):
    """Run separately from the live scanner. Only loopback bindings are eligible."""
    now = time.time()
    enabled = os.getenv('OFFICE_SESSIONS') != '0'
    details = enabled and os.getenv('OFFICE_PLAN_TITLES') != '0'
    with database(home) as db:
        cleanup(db, now, details)
    if enabled and bindings:
        import cost_reader
        results = cost_reader.read(codex, roots, set(bindings), now, details)
        with database(home) as db:
            save(db, bindings, results, now, details)


def token_prices(rates):
    values = {}
    for component, field in PRICE_FIELDS.items():
        if field not in rates:
            values[component] = None
            continue
        value = rates[field]
        if isinstance(value, bool):
            raise ValueError('Invalid rate')
        number = float(value)
        if number == -1:  # automatic router without a fixed rate
            return None
        if not math.isfinite(number) or not 0 <= number <= 1000:
            raise ValueError('Invalid rate')
        values[component] = float(Decimal(str(value)) * 1_000_000)
    return values


def catalog(data):
    """OpenRouter publishes per-token USD. Never assume a missing cache price is zero."""
    prices = {}
    if not isinstance(data, dict) or not isinstance(data.get('data'), list) or data.get('currency', 'USD') != 'USD':
        raise ValueError('Missing catalog')
    models = data['data']
    if data.get('total_count', len(models)) != len(models) or (data.get('links') or {}).get('next'):
        raise ValueError('Incomplete catalog')
    for item in models:
        model = item['id']
        # Rolling aliases (~vendor/model-latest) have no stable model identity.
        if isinstance(model, str) and model.startswith('~'):
            continue
        rates = item['pricing']
        if not re.fullmatch(MODEL, model) or model in prices:
            raise ValueError('Invalid model identifier')
        if not isinstance(rates, dict) or 'prompt' not in rates or 'completion' not in rates:
            raise ValueError('Missing token prices')
        if rates.get('currency', 'USD') != 'USD' or rates.get('tiers') or rates.get('pricing_tiers'):
            continue
        if float(rates.get('request', 0)) != 0:
            continue
        values = token_prices(rates)
        if not values:
            continue
        tiers = {}
        for override in rates.get('overrides', []):
            threshold = override.get('min_prompt_tokens')
            # Time windows and per-unit bands need different accounting.
            if (type(threshold) is not int or threshold < 0 or threshold in tiers or
                    set(override) - {'min_prompt_tokens', *PRICE_FIELDS.values()}):
                break
            tiers[threshold] = token_prices({**rates, **override})
            if not tiers[threshold]:
                break
        else:
            if tiers:
                values['tiers'] = [dict(above=n, **tiers[n]) for n in sorted(tiers)]
            prices[model] = values
    if not prices:
        raise ValueError('Empty catalog')
    return prices


def download():
    import httpx
    body = bytearray()
    with httpx.stream('GET', CATALOG, timeout=8, follow_redirects=False, trust_env=False) as response:
        response.raise_for_status()
        for chunk in response.iter_bytes():
            if len(body) + len(chunk) > 8 * 1024 * 1024:
                raise ValueError('Catalog too large')
            body.extend(chunk)
    return catalog(json.loads(body))


def refresh(home):
    try:
        prices = download()
        with database(home) as db:
            db.execute('INSERT INTO catalogs VALUES(?,?)', (time.time(), json.dumps(prices)))
            db.execute("DELETE FROM settings WHERE key='failed'")
    except Exception:
        # Keep the last validated version after a network or parsing error.
        with database(home) as db:
            db.execute("REPLACE INTO settings VALUES('failed',1)")


def schedule(db, home, now):
    if os.getenv('OFFICE_COST_REFRESH') == '0':
        return
    interval = 300 if setting(db, 'failed') else DAY
    if now - setting(db, 'attempt') < interval:
        return
    db.execute("REPLACE INTO settings VALUES('attempt',?)", (now,))
    db.commit()
    threading.Thread(target=refresh, args=(home,), daemon=True).start()


def override(db, owner, rate, now):
    value = None if rate['remove'] else json.dumps(
        {k: rate[k] for k in (*COMPONENTS, 'confirmApi')})
    db.execute('INSERT INTO overrides VALUES(?,?,?,?,?)',
               (owner, rate['provider'], rate['model'], now, value))


def api_billing(record, rate):
    return record['billing'] == 'api' or (record['billing'] == 'unknown' and rate.get('confirmApi'))


def estimate(record, rate, *, reference=False):
    if not rate or record.get('partial') or record.get('unsupported') or record.get('limitsOnly'):
        return None
    if not reference and not api_billing(record, rate):
        return None
    counts = [record[k] for k in COMPONENTS]
    if any(type(n) is not int or n < 0 for n in counts) or sum(counts) != record['total']:
        return None
    prompt = record['input'] + record['read'] + record['write']
    for tier in rate.get('tiers', ()):
        if prompt > tier['above']:
            rate = tier
    if any(record[k] and rate[k] is None for k in COMPONENTS):
        return None
    return float(sum(record[k] * Decimal(str(rate[k])) for k in COMPONENTS if record[k]) / 1_000_000)


def catalog_id(provider, model):
    if not provider or not model:
        return ''
    if provider == 'openrouter' or model.startswith(provider + '/'):
        return model
    return provider + '/' + model if '/' not in model else ''


def price_record(row, history, catalogs, slug):
    stamp = row['stamp']
    manual = next(((t, v) for t, v in history if t <= stamp), None)
    if manual and manual[1] and api_billing(row, manual[1]):
        rate_stamp, rate = manual
        source = 'manual'
    elif slug and catalogs:
        # An imported event can predate our first download. Keep the actual
        # catalog date and use it only as a reference in that case.
        if stamp < catalogs[-1][0]:
            rate_stamp, prices = catalogs[-1]
        else:
            rate_stamp, prices = next(((t, v) for t, v in catalogs
                                       if t <= stamp < t + 2 * DAY), (None, {}))
        rate = prices.get(slug)
        direct = row['provider'] == 'openrouter' and row['billing'] == 'api'
        source = 'official' if direct and rate_stamp is not None and rate_stamp <= stamp else 'reference'
    else:
        rate_stamp, rate, source = None, None, None
    reference = source == 'reference'
    value = estimate(row, rate, reference=reference)
    return dict(cost=None if reference else value, referenceCost=value if reference else None,
                rateSource=source if value is not None else None,
                rateStamp=rate_stamp if value is not None else None)


def report(db, owner, bindings, now, details):
    cleanup(db, now, details)
    catalogs = [(stamp, json.loads(prices)) for stamp, prices in db.execute(
        'SELECT stamp,prices FROM catalogs ORDER BY stamp DESC')]
    overrides = {}
    for provider, model, stamp, price in db.execute(
            'SELECT provider,model,stamp,price FROM overrides WHERE owner=? ORDER BY stamp DESC', (owner,)):
        overrides.setdefault((provider, model), []).append((stamp, json.loads(price) if price else None))
    rates = []
    updated, prices = catalogs[0] if catalogs else (None, {})
    rates.extend(dict(provider='openrouter', model=model, manual=False, confirmApi=False,
                      stamp=updated, **price) for model, price in prices.items())
    for (provider, model), history in overrides.items():
        stamp, price = history[0]
        if price:
            rates.append(dict(provider=provider, model=model, manual=True, stamp=stamp, **price))

    records = []
    matched = set()
    for pid, key in bindings.items():
        for payload, description in db.execute(
                'SELECT payload,description FROM usage WHERE binding=? ORDER BY stamp,id', (key,)):
            row = json.loads(payload)
            if row.get('limitsOnly') and not row.get('limits'):
                continue
            provider, model = row['provider'], row['model']
            slug = catalog_id(provider, model)
            if provider != 'openrouter' and slug in prices:
                matched.add((provider, model, slug))
            history = overrides.get((provider, model), ())
            records.append(dict(row, pid=pid, description=description if details else '',
                                **price_record(row, history, catalogs, slug)))
    for provider, model, slug in sorted(matched):
        rates.append(dict(provider=provider, model=model, manual=False, confirmApi=False,
                          stamp=updated, reference=True, **prices[slug]))
    return dict(records=records, rates=rates, updated=updated, owner=owner, now=now,
                details=details, refreshFailed=bool(setting(db, 'failed')))
