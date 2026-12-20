#!/usr/bin/env python3
"""
Tests for tools/fork-watch.py, with GitHub's API faked: no network, no token.

Usage: python3 tools/fork-watch-test.py
"""

import datetime as dt
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ.pop('DRY_RUN', None)
# main() appends the whole report to the job summary. In CI that is the real
# one, and this test's 400-fork report (~1.3 MB) went past its 1 MB limit
# twice a run (Test and Coverage): it goes to a file of our own, checked below.
SUMMARY_DIR = tempfile.mkdtemp(prefix='fork-watch-test-')
SUMMARY = os.path.join(SUMMARY_DIR, 'summary.md')
os.environ['GITHUB_STEP_SUMMARY'] = SUMMARY
os.environ['GITHUB_REPOSITORY'] = 'me/youtube-webos'
os.environ['ROOT_REPOS'] = 'up/youtube-webos'
spec = importlib.util.spec_from_file_location('fork_watch', os.path.join(HERE, 'fork-watch.py'))
fw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fw)
fw.time.sleep = lambda s: None

failures = 0


def check(name, ok, detail=''):
    global failures
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok:
        failures += 1
        print('  ' + str(detail))


NOW = dt.datetime(2026, 11, 11, 12, 0, 0, tzinfo=dt.timezone.utc)


def commit(sha, title, day='2026-11-11', login='someone'):
    return {'sha': sha, 'parents': [{}], 'author': {'login': login},
            'html_url': f'https://github.com/me/youtube-webos/commit/{sha}',
            'commit': {'message': title, 'author': {'name': login},
                       'committer': {'date': f'{day}T10:00:00Z'}}}


FORK = {'full_name': 'dev/youtube-webos', 'html_url': 'https://github.com/dev/youtube-webos',
        'owner': {'login': 'dev'}, 'pushed_at': '2026-11-11T10:00:00Z'}


class Pages(list):
    """An answer in pages, each but the last with a link to the next one."""


class Api:
    """Answers request() from a table of path -> answer (or a function of params)."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def __call__(self, method, path, body=None, params=None):
        self.calls.append((method, path, body, params))
        key, _, page = path.partition('?page=')
        answer = self.routes.get((method, key), self.routes.get(key))
        if isinstance(answer, Pages):
            at = int(page or 1)
            return answer[at - 1], f'<{key}?page={at + 1}>; rel="next"' if at < len(answer) else ''
        if callable(answer):
            answer = answer(params or {})
        if isinstance(answer, Exception):
            raise answer
        return answer, ''


def http_error(code, headers=None):
    return urllib.error.HTTPError('https://api.github.com/x', code, 'error', headers or {}, io.BytesIO(b'{}'))


RATE_LIMIT = {'X-RateLimit-Remaining': '0'}


# --- esc(): nothing in a fork's text pings anyone or links to our issues ---
out = fw.esc('Fix #12 for @someone | see [docs] `code` <b>')
check('esc: no @mention left', '@someone' not in out, out)
check('esc: no #12 reference left', '#12' not in out, out)
check('esc: table cell, brackets, backticks and HTML escaped',
      '\\|' in out and '\\[docs\\]' in out and '\\`code\\`' in out and '&lt;b>' in out, out)
check('esc: a lone # is left as it is', fw.esc('a # b') == 'a # b', fw.esc('a # b'))
out = fw.esc('Fix GH-123 and gh-7, see https://github.com/up/youtube-webos/issues/9')
check('esc: no GH-123 reference left', 'GH-123' not in out and 'gh-7' not in out, out)
check('esc: GH-123 gets one invisible separator, nothing else',
      fw.esc('Fix GH-123') == 'Fix GH&#8203;-123', fw.esc('Fix GH-123'))
check('esc: #12 and @bob get one separator each',
      fw.esc('#12 @bob') == '#&#8203;12 @&#8203;bob', fw.esc('#12 @bob'))
check('esc: an entity in a title stays text, no @mention out of it',
      fw.esc('&#64;bob') == '&amp;#&#8203;64;bob', fw.esc('&#64;bob'))
check('esc: an issue address in a title goes through redirect.github.com',
      'https://github.com/' not in out and 'https://redirect.github.com/up/youtube-webos/issues/9' in out, out)
check('code: a branch with a backtick stays one code span', fw.code('a`b') == '``a`b``', fw.code('a`b'))

# --- the report: upstream pull requests and issues linked without a backlink ---
pulls = [{'repo': 'up/youtube-webos', 'number': 5, 'title': 'Thanks @bob, fixes #3', 'user': 'bob',
          'state': 'open', 'url': 'https://github.com/up/youtube-webos/pull/5', 'updated': '2026-11-11'}]
issues = [{'repo': 'up/youtube-webos', 'number': 6, 'title': 'Bug', 'user': 'eve', 'labels': '',
           'url': 'https://github.com/up/youtube-webos/issues/6', 'created': '2026-11-11'}]
report = fw.build_report(NOW, [], pulls, issues)
check('report: pull request linked through redirect.github.com',
      '(https://redirect.github.com/up/youtube-webos/pull/5)' in report, report)
check('report: issue linked through redirect.github.com',
      '(https://redirect.github.com/up/youtube-webos/issues/6)' in report, report)
check('report: no github.com issue or pull request link left',
      'https://github.com/up/youtube-webos/pull' not in report and
      'https://github.com/up/youtube-webos/issues' not in report, report)
check('report: a title\'s @mention and #3 are neutralised', '@bob' not in report and '#3' not in report, report)

# --- compare(): a branch over 100 commits ahead is read to its newest commit ---
def paged(n):
    many = [commit(f'{i:040x}', f'Commit {i}') for i in range(n)]

    def answer(params):
        page = params.get('page', 1)
        per = params.get('per_page', 250)
        return {'ahead_by': n, 'total_commits': n, 'commits': many[(page - 1) * per:page * per]}
    return many, answer


many, answer = paged(260)
fw.request = Api({'/repos/me/youtube-webos/compare/main...dev:long': answer})
cmp = fw.compare('dev:long')
check('compare: every commit of a 260-commit branch', len(cmp['commits']) == 260, len(cmp['commits']))
check('compare: the newest commit is there', cmp['commits'][-1]['sha'] == many[-1]['sha'])

# Over the cap: the newest are read, not the oldest (a compare lists the oldest first).
many, answer = paged(1150)
fw.request = Api({'/repos/me/youtube-webos/compare/main...dev:huge': answer})
cmp = fw.compare('dev:huge')
got = [c['commit']['message'] for c in cmp['commits']]
check('compare: over the cap, exactly the newest MAX_COMPARE_COMMITS, in order',
      got == [c['commit']['message'] for c in many[-fw.MAX_COMPARE_COMMITS:]],
      f'{len(got)} commits: {got[:1]} .. {got[-1:]}')
# Two pages short of whole: still all of the newest.
many, answer = paged(1201)
fw.request = Api({'/repos/me/youtube-webos/compare/main...dev:huge': answer})
got = [c['commit']['message'] for c in fw.compare('dev:huge')['commits']]
check('compare: 1,201 commits, the newest 1,000', got == [c['commit']['message'] for c in many[-1000:]],
      f'{len(got)} commits: {got[:1]} .. {got[-1:]}')

# --- new_commits(): one branch GitHub cannot compare does not stop the others ---
api = Api({
    '/repos/dev/youtube-webos/branches': [{'name': 'broken'}, {'name': 'good'}],
    '/repos/me/youtube-webos/compare/main...dev:broken': http_error(502),
    '/repos/me/youtube-webos/compare/main...dev:good':
        {'ahead_by': 1, 'total_commits': 1, 'commits': [commit('a' * 40, 'New feature')]},
})
fw.request = api
try:
    found = fw.new_commits(FORK, NOW - dt.timedelta(days=30), set(), {}, '2026-11-11', set())
    check('new_commits: a 502 on one branch skips it', [c['title'] for c in found] == ['New feature'], found)
    check('new_commits: the commit links to the fork',
          found and found[0]['url'] == 'https://github.com/dev/youtube-webos/commit/' + 'a' * 40, found)
except urllib.error.HTTPError as err:
    check('new_commits: a 502 on one branch skips it', False, f'raised {err.code}')

# --- new_commits(): a branch with no commit in common with our main is read by its own commits ---
api = Api({
    '/repos/dev/youtube-webos/branches': [{'name': 'main'}, {'name': 'same'}],
    # No route for main's compare: a 404 (None), as GitHub answers for unrelated histories.
    '/repos/dev/youtube-webos/commits': lambda params: [
        commit('b' * 40, 'Rewritten history: a new fix'),
        commit('c' * 40, 'Ours already'),
        commit('d' * 40, 'Seen before'),
    ] if params.get('sha') == 'main' else None,
    '/repos/me/youtube-webos/compare/main...dev:same': {'ahead_by': 0, 'total_commits': 0, 'commits': []},
})
fw.request = api
known = {('d' * 40)[:12]: '2026-11-01'}
found = fw.new_commits(FORK, NOW - dt.timedelta(days=30), set(), known, '2026-11-11', {'Ours already'})
check('new_commits: an unrelated branch is read by its own commits',
      [c['title'] for c in found] == ['Rewritten history: a new fix'], found)
asked = [c for c in api.calls if c[1] == '/repos/dev/youtube-webos/commits']
check('new_commits: ...asked since the cutoff, for that branch only',
      len(asked) == 1 and asked[0][3].get('sha') == 'main' and asked[0][3].get('since') == '2026-10-12T12:00:00Z', asked)
check('new_commits: ...and a branch that compares with nothing ahead asks for none',
      not any(c[3] and c[3].get('sha') == 'same' for c in asked), asked)

# --- new_commits(): a commit that changes no code is left out ---
def files(*names):
    return {'files': [{'filename': n} for n in names]}


SHAS = {name: letter * 40 for name, letter in (
    ('docs', '1'), ('code', '2'), ('mixed', '3'), ('listing', '4'), ('nofiles', '5'), ('error', '6'), ('huge', '7'))}
api = Api({
    '/repos/dev/youtube-webos/branches': [{'name': 'good'}],
    '/repos/me/youtube-webos/compare/main...dev:good': {'ahead_by': 7, 'total_commits': 7, 'commits': [
        commit(SHAS['docs'], 'Readme and a screenshot'), commit(SHAS['code'], 'A fix'),
        commit(SHAS['mixed'], 'A fix with its notes'), commit(SHAS['listing'], 'Update repo.json'),
        commit(SHAS['nofiles'], 'Files not listed'), commit(SHAS['error'], 'Files not readable'),
        commit(SHAS['huge'], 'Three hundred pictures')]},
    '/repos/dev/youtube-webos/commits/' + SHAS['docs']: files('README.md', 'docs/setup.txt', 'screenshots/a.PNG', 'LICENSE'),
    '/repos/dev/youtube-webos/commits/' + SHAS['code']: files('src/ui.js'),
    '/repos/dev/youtube-webos/commits/' + SHAS['mixed']: files('CHANGELOG.md', 'src/ui.js'),
    '/repos/dev/youtube-webos/commits/' + SHAS['listing']: files('repo.json', 'repo-webos22.json'),
    '/repos/dev/youtube-webos/commits/' + SHAS['nofiles']: {'files': []},
    '/repos/dev/youtube-webos/commits/' + SHAS['error']: http_error(502),
    '/repos/dev/youtube-webos/commits/' + SHAS['huge']: files(*[f'screenshots/{i}.png' for i in range(300)]),
})
fw.request = api
known = {}
found = fw.new_commits(FORK, NOW - dt.timedelta(days=30), set(), known, '2026-11-11', set())
titles = sorted(c['title'] for c in found)
check('new_commits: only documentation, pictures or the Homebrew listing changed: left out',
      'Readme and a screenshot' not in titles and 'Update repo.json' not in titles, titles)
check('new_commits: code changed, alone or with its notes: reported',
      'A fix' in titles and 'A fix with its notes' in titles, titles)
check('new_commits: files not listed, not readable (502) or filling the answer: reported',
      titles == ['A fix', 'A fix with its notes', 'Files not listed', 'Files not readable', 'Three hundred pictures'], titles)
check('new_commits: a commit left out is not marked as reported yet (a report has not listed it)',
      SHAS['docs'][:12] not in known and SHAS['listing'][:12] not in known and SHAS['code'][:12] in known, sorted(known))
check("new_commits: ...it is kept for the report's folded list, with its fork",
      sorted(c['title'] for c in fw.SKIPPED) == ['Readme and a screenshot', 'Update repo.json'] and
      all(c['fork'] == 'dev/youtube-webos' for c in fw.SKIPPED), fw.SKIPPED)
for name, want in (('src/README.md.js', False), ('package.json', False), ('assets/appinfo.json', False),
                   ('.github/workflows/main.yml', False), ('docs/x.js', True), ('NOTICE.txt', True),
                   ('src/vendor/LICENSE-MIT', True), ('assets/icon.svg', True), ('repo.json', True),
                   ('tools/repo.json', False),
                   # The dot before an extension is a dot: "cmd" does not end in ".md".
                   ('build-local.cmd', False), ('src/xmd', False), ('repoXjson', False), ('tools/a.ico.py', False),
                   # A licence file has no extension, or a document's: a script named after one is code.
                   ('LICENSE', True), ('LICENSE.txt', True), ('COPYING', True),
                   ('src/license-check.js', False), ('tools/notice.py', False),
                   # A .txt file a build reads is code.
                   ('CMakeLists.txt', False), ('native/cmakelists.txt', False), ('requirements.txt', False),
                   ('tools/requirements-dev.txt', False), ('NOTES.txt', True), ('src/notes.txt', True)):
    check(f'DOCS_RE: {name} is {"not " if not want else ""}documentation', bool(fw.DOCS_RE.search(name)) == want)

# --- is_docs_only(): a renamed file counts by both names; a dead network is not "no code" ---
fw.request = Api({
    '/repos/dev/youtube-webos/commits/moved-out': {'files': [
        {'filename': 'docs/player.js', 'previous_filename': 'src/player.js', 'status': 'renamed'}]},
    '/repos/dev/youtube-webos/commits/moved-within': {'files': [
        {'filename': 'docs/new.md', 'previous_filename': 'docs/old.md', 'status': 'renamed'}]},
    '/repos/dev/youtube-webos/commits/offline': urllib.error.URLError('network down'),
    '/repos/dev/youtube-webos/commits/timeout': TimeoutError('timed out'),
    '/repos/dev/youtube-webos/commits/forbidden': http_error(403, RATE_LIMIT),
    '/repos/dev/youtube-webos/commits/blocked': http_error(451),
    '/repos/dev/youtube-webos/commits/cutoff': fw.http.client.IncompleteRead(b'{"fi', 100),
})
check('is_docs_only: code renamed into docs/ is still code', fw.is_docs_only(FORK, 'moved-out') is False)
check('is_docs_only: a document renamed within docs/ is documentation', fw.is_docs_only(FORK, 'moved-within') is True)
check('is_docs_only: the network down: the commit is reported, the run goes on',
      fw.is_docs_only(FORK, 'offline') is False and fw.is_docs_only(FORK, 'timeout') is False)
check('is_docs_only: an answer cut off while read (IncompleteRead): reported, the run goes on',
      fw.is_docs_only(FORK, 'cutoff') is False)
check('is_docs_only: a fork GitHub blocked meanwhile: the commit is reported', fw.is_docs_only(FORK, 'blocked') is False)
try:
    fw.is_docs_only(FORK, 'forbidden')
    check('is_docs_only: a 403 (the rate limit) still stops the run', False, 'no error raised')
except urllib.error.HTTPError as err:
    check('is_docs_only: a 403 (the rate limit) still stops the run', err.code == 403, err.code)

# --- watched_forks(): forks of forks are followed as deep as they go ---
CHAIN = 12
routes = {'/repos/up/youtube-webos': {'full_name': 'up/youtube-webos', 'forks_count': 1, 'pushed_at': None}}
parent = 'up/youtube-webos'
for i in range(CHAIN):
    name = f'f{i}/youtube-webos'
    routes[f'/repos/{parent}/forks'] = [dict(FORK, full_name=name, owner={'login': f'f{i}'},
                                             forks_count=1 if i < CHAIN - 1 else 0,
                                             pushed_at='2026-11-11T11:30:00Z')]
    parent = name
fw.request = api = Api(routes)
names = [f['full_name'] for f in fw.watched_forks(NOW - dt.timedelta(hours=1))]
check(f'watched_forks: a chain of {CHAIN} forks of forks is followed to its end',
      sorted(names) == sorted(f'f{i}/youtube-webos' for i in range(CHAIN)), names)
check('watched_forks: ...and the last fork, which has none, is not asked for its forks',
      not any(c[1] == f'/repos/f{CHAIN - 1}/youtube-webos/forks' for c in api.calls), [c[1] for c in api.calls][-3:])

# --- a fork that could not be read in full is read again in the next run ---
check('new_commits: the fork with the failed compare is kept for a retry', fw.FAILED == {'dev/youtube-webos'}, fw.FAILED)
api = Api({('PATCH', '/repos/me/youtube-webos/issues/1'): {}})
fw.request = api
fw.save_state(NOW, {'number': 1}, {}, fw.FAILED)
retry = fw.retry_forks({'body': api.calls[-1][2]['body']})
check('save_state: the retry list is stored and read back', retry == {'dev/youtube-webos'}, retry)
check('retry_forks: none before the first save', fw.retry_forks({'body': 'old state'}) == set())
fw.request = Api({
    '/repos/up/youtube-webos': {'full_name': 'up/youtube-webos', 'forks_count': 2, 'pushed_at': None},
    '/repos/up/youtube-webos/forks': [FORK, dict(FORK, full_name='new/youtube-webos', owner={'login': 'new'},
                                                 pushed_at='2026-11-11T11:30:00Z')],
})
names = [f['full_name'] for f in fw.watched_forks(NOW - dt.timedelta(hours=1), retry)]
check('watched_forks: a fork to retry is watched though not pushed since',
      sorted(names) == ['dev/youtube-webos', 'new/youtube-webos'], names)
names = [f['full_name'] for f in fw.watched_forks(NOW - dt.timedelta(hours=1))]
check('watched_forks: without a retry, only the forks pushed since', names == ['new/youtube-webos'], names)

# --- a repository GitHub blocked: skipped and kept for a retry; a root's lists stop the run ---
UP = {'full_name': 'up/youtube-webos', 'forks_count': 2, 'pushed_at': None}
OLD_CHILD = dict(FORK, full_name='child/youtube-webos', owner={'login': 'child'})
NEW_FORK = dict(FORK, full_name='new/youtube-webos', owner={'login': 'new'}, pushed_at='2026-11-11T11:30:00Z')
tree = {
    '/repos/up/youtube-webos': UP,
    '/repos/up/youtube-webos/forks': [dict(FORK, forks_count=1), NEW_FORK],
    '/repos/dev/youtube-webos/forks': http_error(403),
}
fw.FAILED.clear()
fw.request = Api(tree)
names = [f['full_name'] for f in fw.watched_forks(NOW - dt.timedelta(hours=1))]
check('watched_forks: a blocked fork is skipped, the others are still watched', names == ['new/youtube-webos'], names)
check('watched_forks: ...and it is kept for a retry', fw.FAILED == {'dev/youtube-webos'}, fw.FAILED)
fw.request = Api(dict(tree, **{'/repos/dev/youtube-webos/forks': [OLD_CHILD]}))
names = [f['full_name'] for f in fw.watched_forks(NOW - dt.timedelta(hours=1), {'dev/youtube-webos'})]
check('watched_forks: readable again, its own forks are watched too, though not pushed since',
      sorted(names) == ['child/youtube-webos', 'dev/youtube-webos', 'new/youtube-webos'], names)

for what, routes in (
        ('branches', {'/repos/dev/youtube-webos/branches': http_error(451)}),
        ('compare', {'/repos/dev/youtube-webos/branches': [{'name': 'main'}],
                     '/repos/me/youtube-webos/compare/main...dev:main': http_error(403)}),
):
    fw.FAILED.clear()
    fw.request = Api(routes)
    found = fw.new_commits(FORK, NOW - dt.timedelta(days=30), set(), {}, '2026-11-11', set())
    check(f'new_commits: a fork blocked at its {what} is skipped and kept for a retry',
          found == [] and fw.FAILED == {'dev/youtube-webos'}, (found, fw.FAILED))
fw.FAILED.clear()


def raises(code, fn):
    try:
        fn()
    except urllib.error.HTTPError as err:
        return err.code == code
    return False


fw.request = Api(dict(tree, **{'/repos/up/youtube-webos/forks': http_error(403)}))
check('watched_forks: the forks of a root that cannot be read stop the run',
      raises(403, lambda: fw.watched_forks(NOW - dt.timedelta(hours=1))))
fw.request = Api(dict(tree, **{'/repos/dev/youtube-webos/forks': http_error(403, RATE_LIMIT)}))
check('watched_forks: the rate limit at a fork stops the run',
      raises(403, lambda: fw.watched_forks(NOW - dt.timedelta(hours=1))))

# --- request(): reads are asked again on a server error, writes are not ---
real_urlopen = fw.urllib.request.urlopen


class Res:
    def __init__(self, body):
        self.body = body
        self.headers = {}

    def read(self):
        return self.body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def urlopen_failing(times, code=503):
    state = {'n': 0}

    def urlopen(req, timeout=None):
        state['n'] += 1
        if state['n'] <= times:
            raise http_error(code)
        return Res(b'{"ok": true}')
    return urlopen, state


del fw.request  # back to the module's own
spec.loader.exec_module(fw)
fw.time.sleep = lambda s: None
opener, st = urlopen_failing(2)
fw.urllib.request.urlopen = opener
check('request: a GET answered 503 twice, then 200, succeeds', fw.get('/x') == {'ok': True} and st['n'] == 3, st)
opener, st = urlopen_failing(5)
fw.urllib.request.urlopen = opener
try:
    fw.get('/x')
    check('request: a GET that keeps failing raises after 3 tries', False, 'no error')
except urllib.error.HTTPError:
    check('request: a GET that keeps failing raises after 3 tries', st['n'] == 3, st)
opener, st = urlopen_failing(1, 502)
fw.urllib.request.urlopen = opener
try:
    fw.request('POST', '/repos/me/youtube-webos/issues', {'title': 't'})
    check('request: a failed POST is not sent again', False, 'no error')
except urllib.error.HTTPError:
    check('request: a failed POST is not sent again', st['n'] == 1, st)
opener, st = urlopen_failing(1, 502)
fw.urllib.request.urlopen = opener
fw.request('PATCH', '/repos/me/youtube-webos/issues/1', {'body': 'b'})
check('request: a failed PATCH (the state) is sent again', st['n'] == 2, st)


def blocked(code, headers, body=b'{"message": "Repository access blocked"}'):
    def urlopen(req, timeout=None):
        raise urllib.error.HTTPError('https://api.github.com/x', code, 'error', headers, io.BytesIO(body))
    return urlopen


for code in (403, 451):
    fw.urllib.request.urlopen = blocked(code, {'X-RateLimit-Remaining': '4000'})
    check(f'request: a read GitHub blocked ({code}) raises: its caller decides',
          raises(code, lambda: fw.get('/x')))
    try:
        fw.request('PATCH', '/x', {})
        check(f'request: a write refused with {code} still raises', False, 'no error')
    except urllib.error.HTTPError as err:
        check(f'request: a write refused with {code} still raises', err.code == code, err.code)
for code, headers in ((403, {'X-RateLimit-Remaining': '0'}), (403, {'Retry-After': '60'}), (429, {})):
    fw.urllib.request.urlopen = blocked(code, headers)
    try:
        fw.get('/x')
        check(f'request: the rate limit ({code} {headers}) stops the run', False, 'no error')
    except urllib.error.HTTPError as err:
        check(f'request: the rate limit ({code} {headers}) stops the run', err.code == code, err.code)
fw.urllib.request.urlopen = blocked(403, {'X-RateLimit-Remaining': '4000'},
                                    b'{"message": "You have exceeded a secondary rate limit."}')
try:
    fw.get('/x')
    check('request: the secondary limit, told only by its message, stops the run', False, 'no error')
except urllib.error.HTTPError as err:
    check('request: the secondary limit, told only by its message, stops the run',
          err.code == 403 and b'secondary rate limit' in err.read(), err.code)


def urlopen_cut_off(times):
    state = {'n': 0}

    def urlopen(req, timeout=None):
        state['n'] += 1
        if state['n'] <= times:
            raise fw.http.client.IncompleteRead(b'{"o', 20)
        return Res(b'{"ok": true}')
    return urlopen, state


opener, st = urlopen_cut_off(2)
fw.urllib.request.urlopen = opener
check('request: a GET whose answer is cut off twice, then whole, succeeds',
      fw.get('/x') == {'ok': True} and st['n'] == 3, st)
opener, st = urlopen_failing(1, 404)
fw.urllib.request.urlopen = opener
check('request: a GET 404 is skipped at once', fw.get('/x') is None and st['n'] == 1, st)
for name in ('open_report', 'state_issue'):
    opener, st = urlopen_failing(1, 422)
    fw.urllib.request.urlopen = opener
    try:
        found = getattr(fw, name)()
        check(f'{name}: a refused issue list stops the run, not "no issue"', False, found)
    except RuntimeError:
        check(f'{name}: a refused issue list stops the run, not "no issue"', st['n'] == 1, st)
fw.urllib.request.urlopen = real_urlopen

# --- cut(): a report over GitHub's body limit is cut, and says so ---
long_body = '\n'.join('- line %05d %s' % (i, 'x' * 80) for i in range(1500))
short = fw.cut(long_body)
check('cut: under the limit', len(short) <= fw.MAX_BODY, len(short))
check('cut: at a line, with a note', short.rstrip().endswith('summary has all of it.') and
      '\n- line' in short, short[-200:])
check('cut: a short body is left alone', fw.cut('abc') == 'abc')
folded = '<details>\n<summary>many</summary>\n\n' + long_body + '\n\n</details>\n'
short = fw.cut(folded)
check('cut: inside the folded list, the list is closed before the note',
      len(short) <= fw.MAX_BODY and short.count('</details>') == 1 and
      short.index('</details>') < short.index('cut here'), short[-200:])

# --- save_state(): the memory stays under the body limit, newest kept ---
api = Api({('PATCH', '/repos/me/youtube-webos/issues/1'): {}})
fw.request = api
known = {f'{i:012x}': (NOW - dt.timedelta(days=i % 40)).strftime('%Y-%m-%d') for i in range(5000)}
fw.save_state(NOW, {'number': 1}, known)
body = api.calls[-1][2]['body']
kept = fw.known_commits({'body': body})
check('save_state: at most MAX_KNOWN commits kept', kept is not None and len(kept) <= fw.MAX_KNOWN,
      kept and len(kept))
check('save_state: the body fits an issue', len(body) < 65536, len(body))
check('save_state: the newest are the ones kept',
      kept and min(kept.values()) >= max(sorted(known.values(), reverse=True)[fw.MAX_KNOWN - 1:][:1]),
      kept and min(kept.values()))

# --- main(): the report issue gets the cut body ---
spec.loader.exec_module(fw)
fw.time.sleep = lambda s: None
lots = [commit(f'{i:040x}', 'Feature %d %s' % (i, 'y' * 60)) for i in range(15)]
forks = [dict(FORK, full_name=f'dev{i}/youtube-webos', html_url=f'https://github.com/dev{i}/youtube-webos',
              owner={'login': f'dev{i}'}) for i in range(400)]
routes = {
    '/repos/me/youtube-webos/issues': lambda p: [],
    '/repos/me/youtube-webos/labels/fork-watch': {'name': 'fork-watch'},
    '/repos/me/youtube-webos/compare/main...up:main': {'ahead_by': 0, 'total_commits': 0, 'commits': []},
    '/repos/me/youtube-webos/commits': [],
    '/repos/up/youtube-webos': {'full_name': 'up/youtube-webos', 'forks_count': 400, 'pushed_at': None},
    '/repos/up/youtube-webos/forks': forks,
    '/repos/up/youtube-webos/pulls': [],
    '/repos/up/youtube-webos/issues': [],
}
for i in range(400):
    routes[f'/repos/dev{i}/youtube-webos/branches'] = [{'name': 'main'}]
    routes[f'/repos/me/youtube-webos/compare/main...dev{i}:main'] = {
        'ahead_by': 15, 'total_commits': 15,
        'commits': [dict(c, sha=f'{i:04x}{j:04x}'.ljust(40, '0')) for j, c in enumerate(lots)]}
api = Api(routes)


def issues_route(method, path, body=None, params=None):
    if method == 'POST' and path == '/repos/me/youtube-webos/issues':
        api.calls.append((method, path, body, params))
        return {'number': 7}, ''
    return api(method, path, body, params)


fw.request = issues_route
fw.get = lambda path, params=None: issues_route('GET', path, params=params)[0]


class FixedNow(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW


fw.dt = type('dtmod', (), {'datetime': FixedNow, 'timedelta': dt.timedelta, 'timezone': dt.timezone})
fw.main()
# The state issue is a POST to the same address: only the report counts here.
posts = [c for c in api.calls if c[0] == 'POST' and c[1] == '/repos/me/youtube-webos/issues'
         and c[2]['title'].startswith('Fork watch 2026-11-11:')]
check('main: one report from 400 forks is opened', len(posts) == 1, [c[2].get('title') for c in api.calls if c[2]])
if posts:
    report = posts[0][2]['body']
    check('main: its body fits an issue, cut and saying so',
          len(report) < 65536 and '### [dev0/youtube-webos]' in report and report.rstrip().endswith('summary has all of it.'),
          (len(report), report[-120:]))
    with open(SUMMARY, encoding='utf-8') as f:
        summary = f.read()
    check('main: the run summary has the whole report, past where the issue is cut',
          summary.startswith('# Fork watch 2026-11-11:') and len(summary) > 65536 and
          '### [dev399/youtube-webos]' in summary and '### [dev399/youtube-webos]' not in report and
          'cut here' not in summary,
          (len(summary), summary[:80]))

# --- main(): commits left out are listed in a report, and alone open none ---
def run_main(commits, files_of, cut=None, open_issues=(), comments=None, renamed=None, answers=None, calls=None):
    spec.loader.exec_module(fw)
    fw.time.sleep = lambda s: None
    if cut:
        fw.cut = cut
    routes = {
        '/repos/me/youtube-webos/issues': lambda p: list(open_issues) if p.get('state') == 'open' else [],
        '/repos/me/youtube-webos/labels/fork-watch': {'name': 'fork-watch'},
        '/repos/me/youtube-webos/commits': [],
        '/repos/up/youtube-webos': {'full_name': 'up/youtube-webos', 'forks_count': 1, 'pushed_at': None},
        '/repos/up/youtube-webos/forks': [FORK],
        '/repos/up/youtube-webos/pulls': [],
        '/repos/up/youtube-webos/issues': [],
        '/repos/dev/youtube-webos/branches': [{'name': 'main'}],
        '/repos/me/youtube-webos/compare/main...dev:main':
            {'ahead_by': len(commits), 'total_commits': len(commits), 'commits': commits},
    }
    for c in commits:
        routes['/repos/dev/youtube-webos/commits/' + c['sha']] = files(*files_of[c['sha']])
    routes[('POST', '/repos/me/youtube-webos/issues')] = {'number': 7}
    routes.update(answers or {})
    api = Api(routes)
    if calls is not None:
        api.calls = calls
    fw.request = api
    fw.get = lambda path, params=None: api('GET', path, params=params)[0]
    fw.dt = type('dtmod', (), {'datetime': FixedNow, 'timedelta': dt.timedelta, 'timezone': dt.timezone})
    fw.main()
    posts = [c[2] for c in api.calls if c[0] == 'POST' and c[1] == '/repos/me/youtube-webos/issues']
    reports = [b for b in posts if b['title'] != fw.STATE_TITLE]
    if comments is not None:
        comments += [(c[1], c[2]['body']) for c in api.calls if c[0] == 'POST' and c[1].endswith('/comments')]
    if renamed is not None:
        renamed += [(c[1], c[2]['title']) for c in api.calls if c[0] == 'PATCH' and 'title' in c[2]]
    state = {'body': [b for b in posts if b['title'] == fw.STATE_TITLE][-1]['body']}
    return reports, fw.known_commits(state), fw.retry_forks(state)


docs_c = commit('8' * 40, 'Typo in the README')
code_c = commit('9' * 40, 'A real fix')
reports, known, retry = run_main([docs_c], {docs_c['sha']: ['README.md']})
check('main: only commits left out: no issue is opened', reports == [], [r['title'] for r in reports])
check('main: ...the commit is not marked as reported', known is not None and docs_c['sha'][:12] not in known, known)
check('main: ...and its fork is read again next run, pushed or not', retry == {'dev/youtube-webos'}, retry)
reports, known, retry = run_main([docs_c, code_c], {docs_c['sha']: ['README.md'], code_c['sha']: ['src/ui.js']})
body = reports[0]['body'] if reports else ''
check('main: a report lists the commits left out at its end, folded',
      len(reports) == 1 and '<details>' in body and '1 commit(s) left out: no code changed' in body and
      'Typo in the README' in body.split('<details>')[1] and 'A real fix' in body.split('<details>')[0], body)
check('main: ...the title counts only the reported commits', reports and ': 1 commit(s) on 1 fork(s)' in reports[0]['title'],
      reports and reports[0]['title'])
check('main: ...and once listed, the commit is marked as reported, its fork not kept for a retry',
      known and docs_c['sha'][:12] in known and code_c['sha'][:12] in known and retry == set(), (known, retry))
reports, known, retry = run_main([docs_c, code_c], {docs_c['sha']: ['README.md'], code_c['sha']: ['src/ui.js']},
                                 cut=lambda body, limit=None: body.split('<details>')[0])
check('main: a commit left out that the cut issue no longer lists stays pending, its fork kept for a retry',
      len(reports) == 1 and docs_c['sha'][:12] not in known and code_c['sha'][:12] in known and
      retry == {'dev/youtube-webos'}, (known, retry))

# --- main(): while a report is open, the next one is a comment on it ---
comments, renamed = [], []
reports, known, retry = run_main([code_c], {code_c['sha']: ['src/ui.js']}, comments=comments, renamed=renamed, open_issues=[
    {'number': 9, 'title': fw.STATE_TITLE},
    {'number': 8, 'title': 'Fork watch 2026-11-10: a pull request', 'pull_request': {}},
    {'number': 6, 'title': 'Fork watch 2026-11-10: 1 commit(s)'},
    {'number': 5, 'title': 'Fork watch 2026-11-09: 1 commit(s)'}])
check('main: an open report gets the findings as a comment, the newest one, and no issue is opened',
      reports == [] and [p for p, _ in comments] == ['/repos/me/youtube-webos/issues/6/comments'], (reports, comments))
check('main: ...the comment has the title and the commit, which is marked as reported',
      comments and comments[0][1].startswith('# Fork watch 2026-11-11: 1 commit(s)') and
      'A real fix' in comments[0][1] and code_c['sha'][:12] in known, (comments, known))
check('main: ...the issue takes the title of that comment, and is still found as the open report',
      renamed == [('/repos/me/youtube-webos/issues/6', comments[0][1].split('\n')[0][2:] + ' (newest comment)')] and
      renamed[0][1].startswith('Fork watch '), renamed)
calls, stopped = [], False
try:
    run_main([code_c], {code_c['sha']: ['src/ui.js']}, calls=calls, open_issues=[{'number': 6, 'title': 'Fork watch 2026-11-10: 1 commit(s)'}],
             answers={('PATCH', '/repos/me/youtube-webos/issues/6'): http_error(502)})
except urllib.error.HTTPError:
    stopped = True
writes = [c[1].split('/issues')[1] for c in calls if c[0] != 'GET']
check('main: ...a title that cannot be set loses nothing: the comment is posted and marked as posted before it',
      stopped and writes == ['/6/comments', '', '/7', '/6'], (stopped, writes))
bot, other = {'login': 'github-actions[bot]'}, {'login': 'someone'}
old = {'number': 6, 'title': 'Fork watch 2026-11-10: 1 commit(s)', 'user': bot}
said = [{'user': bot, 'body': '# Fork watch 2026-11-11: 2 commit(s)\n\nA'}, {'user': bot, 'body': '# Fork watch 2026-11-12: 3 commit(s)\n\nB'},
        {'user': other, 'body': '# Fork watch 2026-11-13: not ours'}, {'user': bot, 'body': 'Thanks'}]
new = 'Fork watch 2026-11-12: 3 commit(s) (newest comment)'
for name, issue, comments_there, want in [
        ('an older title is set to the newest comment of the watcher', old, said, [('/repos/me/youtube-webos/issues/6', new)]),
        ('a title that is right is left alone', dict(old, title=new), said, []),
        ('...also after more than 1000 comments', dict(old, title=new), said[:1] * 1000 + said, []),
        ('...the newest one on the last page', old, Pages([said[:1] * 100, said[:1] * 100, said]), [('/repos/me/youtube-webos/issues/6', new)]),
        ('a report without comments keeps its title', old, said[2:], [])]:
    renamed = []
    run_main([], {}, renamed=renamed, open_issues=[issue], answers={'/repos/me/youtube-webos/issues/6/comments': comments_there})
    check('main: nothing new: ' + name, renamed == want, renamed)
comments = []
reports, known, retry = run_main([code_c], {code_c['sha']: ['src/ui.js']}, comments=comments,
                                 open_issues=[{'number': 9, 'title': fw.STATE_TITLE}])
check('main: with no report open (the state issue is none), a new issue is opened',
      len(reports) == 1 and comments == [], (reports, comments))

shutil.rmtree(SUMMARY_DIR, ignore_errors=True)

print(f'\n{failures} failed' if failures else '\nAll passed')
sys.exit(1 if failures else 0)
