"""Mask credentials in explicit messages and labels for the local owner only."""
import re

MARK = '[…]'
_INVALID = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\u202a-\u202e\u2066-\u2069]')
_PEM_KEY = re.compile(
    r'-----BEGIN (?:[A-Z0-9-]+ )*(?:PRIVATE|PUBLIC) KEY(?: BLOCK)?-----.*?'
    r'(?:-----END (?:[A-Z0-9-]+ )*(?:PRIVATE|PUBLIC) KEY(?: BLOCK)?-----|\Z)', re.S)
# Only recognizable formats. Commit hashes, UUIDs and long words are ordinary text.
_TOKEN = re.compile(
    r'(?<![\w-])(?:sk-(?:proj-|ant-)?[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|'
    r'glpat-[\w-]{12,}|xox[baprs]-[\w-]{10,}|AIza[\w-]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|'
    r'eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|gAAAA[\w-]{90,}={0,2})')
_USERINFO = re.compile(r'([a-zA-Z][a-zA-Z0-9+.-]{0,20}://)([^/:?#\s@]+:)?[^/?#\s@]+@')
_COOKIE = re.compile(r'(?im)\b(?:set-cookie|cookie)[ \t]*:[^\r\n]+')
_NAME = (r'(?:[a-z0-9]+[_-]){0,6}(?:password|passwd|passphrase|secret|token|key|pwd|pass|pin|'
         r'authorization|auth|cookie|sessionid|session_id|credential|signature|invite)|'
         r'(?:api|private|access|secret|client|refresh|auth|session|id)[ _-]?(?:token|key|secret)|'
         r'пароль|(?:ключ|токен)(?:[ ]доступа)?|секрет')
# Read quoted values as one unit, including escaped quotes and spaces. A field
# name and its value can be split across lines or adjacent message parts.
_FIELD = re.compile(
    rf'''(?ix)(?<!\w)(?P<label>
        (?:{_NAME})["'`]? [ \t]*(?:[:=]|%3d) |
        bearer\s++ | (?:--(?:{_NAME})|api[ _-]?key|password|passwd|пароль|
           (?:ключ|токен)(?:[ ]доступа)?|token) [ \t]++ (?:(?:is|это|—)\s+)?)
        [ \t]*(?:\\?\n[ \t]*)?(?:(?:bearer|basic|token)\s++)?
        (?P<value>"(?:\\.|[^"\\])*+"?|'(?:\\.|[^'\\])*+'?|`[^`]*`?|
         [^\s<>"'`,;&]+(?:[,;&](?![\w.-]+=|\s|$)[^\s<>"'`,;&]*)*)''')
# These words after a bare noun commonly describe a feature, not a value.
_MENTION = {'reset', 'policy', 'manager', 'field', 'fields', 'validation', 'required',
            'change', 'changed', 'and', 'or', 'for', 'in', 'count', 'usage', 'limit', 'rotation',
            'expired', 'updated', 'missing', 'invalid', 'valid', 'refreshed', 'revoked',
            'истёк', 'истек', 'обновлён', 'обновлен', 'действителен', 'отозван',
            'скрыт', 'изменён', 'отсутствует', 'нужен', 'и', 'или', 'для', 'в', 'доступа'}


def redact(text):
    """Filter the whole message before splitting it into lines or shortening it."""
    if not isinstance(text, str) or not text:
        return '', False
    text = _INVALID.sub('', text).replace('\r\n', '\n').replace('\r', '\n')
    original = text
    text = _PEM_KEY.sub(MARK, text)
    text = _USERINFO.sub(r'\1\2' + MARK + '@', text)
    text = _COOKIE.sub(MARK, text)

    def field(match):
        label, value = match.group('label', 'value')
        if (label.strip().lower() in ('password','пароль','token','ключ','токен','токен доступа','api key')
                and label.endswith((' ', '\t')) and value.lower().partition('=')[0].rstrip('.!?:,;') in _MENTION):
            return match[0]
        if (match.start() == 0 or text[match.start()-1] == '\n') and (
                match.end() == len(text) or text[match.end()] == '\n'):
            return MARK
        return label + MARK

    text = _FIELD.sub(field, text)
    text = _TOKEN.sub(MARK, text)
    hidden = text != original
    if hidden:
        text = '\n'.join(line for line in text.split('\n') if line.strip() != MARK)
    return text.rstrip().lstrip('\n'), hidden
