#!/usr/bin/env python3
"""
Tests for the steps of .github/workflows/build_repo.yml that write repo.json:
run as they stand in the workflow, in a throwaway repository, with GitHub's API
faked. No network, no token.

Usage: python3 tools/build-repo-test.py [workflow file]
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap

HERE = os.path.dirname(os.path.abspath(__file__))
WORKFLOW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '.github', 'workflows', 'build_repo.yml')
APP = 'io.github.foxi69.foxtended'
DIGEST = 'a' * 64
# Before each Python step: the API's answer, and a download that still gives the package replaced by this run.
FAKE_API = f'''
import io, json, os, urllib.request
def fake(req, *args, **kwargs):
    url = req if isinstance(req, str) else req.full_url
    if url.startswith('https://api.github.com/'):
        return io.BytesIO(json.dumps({{'tag_name': 'v2.0.0', 'assets': [{{'name': '{APP}_2.0.0_all.ipk',
            'browser_download_url': 'https://github.com/x.ipk', 'digest': json.loads(os.environ['DIGEST'])}}]}}).encode())
    return io.BytesIO(b'the package before')
urllib.request.urlopen = fake
urllib.request.urlretrieve = lambda url, path: open(path, 'wb').write(b'the package before')
'''

failures = 0


def check(name, ok, detail=''):
    global failures
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok:
        failures += 1
        print('  ' + str(detail))


def steps():
    """The script and the shell of each `run: |` step after "Set up Python"."""
    with open(WORKFLOW, encoding='utf-8') as f:
        text = f.read().split('- name: Set up Python', 1)[1]
    for step in text.split('\n      - ')[1:]:
        if 'run: |\n' not in step:
            continue
        body = step.split('run: |\n', 1)[1]
        lines = []
        for line in body.split('\n'):
            if line.strip() and not line.startswith(' ' * 10):
                break
            lines.append(line)
        yield textwrap.dedent('\n'.join(lines)), 'shell: python' in step


root = tempfile.mkdtemp(prefix='build-repo-test-')
work = os.path.join(root, 'work')
env = dict(os.environ, GIT_CONFIG_GLOBAL=os.path.join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM='1', PYTHONUTF8='1',
           GITHUB_TOKEN='x', REPO_NAME='me/youtube-webos', EVENT='workflow_dispatch', TAG='', DIGEST=json.dumps('sha256:' + DIGEST))


def run_steps(**changes):
    """Runs the steps; what the one that failed printed, or ''."""
    # Not a bare "bash": on Windows that can be another one than the shell this runs under.
    bash = shutil.which('bash')
    for script, is_python in steps():
        if is_python:
            command = [sys.executable, '-c', FAKE_API + script]
        else:
            command = [bash, '-e', '-c', script]
        done = subprocess.run(command, cwd=work, env=dict(env, **changes), capture_output=True, text=True)
        if done.returncode:
            return done.stdout + done.stderr or f'exit {done.returncode}'
    return ''


def git(*args):
    return subprocess.run(['git', *args], cwd=work, env=env, check=True, capture_output=True, text=True).stdout


def commit(message, files):
    for name, content in files.items():
        path = os.path.join(work, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(content)
    git('add', '-A')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', message)


try:
    os.makedirs(work)
    subprocess.run(['git', 'init', '-q', '--bare', os.path.join(root, 'origin.git')], env=env, check=True)
    git('init', '-q', '-b', 'main')
    git('remote', 'add', 'origin', os.path.join(root, 'origin.git'))
    # The release's commit names the version before it; main has moved on since: the changelog's section,
    # and what an earlier run for the same release wrote.
    commit('release', {'assets/appinfo.json': json.dumps({'id': APP}), 'CHANGELOG.md': '## [1.0.0] - 2026/01/01\n',
                       'repo.json': 'one', 'repo-webos22.json': 'one', 'homebrew/manifest.json': 'one'})
    git('tag', 'v2.0.0')
    commit('later', {'CHANGELOG.md': '## [2.0.0] - 2026/02/02\n## [1.0.0] - 2026/01/01\n',
                     'repo.json': 'two', 'repo-webos22.json': 'two', 'homebrew/manifest.json': 'two'})
    git('push', '-q', 'origin', 'main')
    git('checkout', '-q', 'v2.0.0')

    for digest in ('null', '""', '"md5:0"'):
        failed = run_steps(DIGEST=digest)
        check(f'no SHA-256 from GitHub ({digest}): stops with a reason, main keeps its listing',
              '::error::GitHub has no SHA-256' in failed and git('show', 'origin/main:repo.json') == 'two', failed)
        git('checkout', '-q', '-f', 'v2.0.0')

    failed = run_steps()
    check('a second run for a release main already names: every step goes through', not failed, failed)
    written = git('show', 'origin/main:repo.json')
    sha = json.loads(written)['packages'][0]['manifest']['ipkHash']['sha256'] if written.startswith('{') else written
    check('...repo.json on main has the hash GitHub gives for the upload, not of the package it replaced', sha == DIGEST, sha)
finally:
    # Git's object files are read-only, which stops the removal on Windows.
    shutil.rmtree(root, onerror=lambda remove, path, _: (os.chmod(path, 0o700), remove(path)))

print(f'\n{failures} failed' if failures else '\nAll passed')
sys.exit(1 if failures else 0)
