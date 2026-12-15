/**
 * tools/release-notes.sh: the notes of a release, from its CHANGELOG.md
 * section, or from [Unreleased] while a draft has no section of its own.
 *
 * Usage: node bench/release-notes-test.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createReporter } = require('./harness.cjs');

const repo = path.join(__dirname, '..');
const { t, done } = createReporter();

/** The notes release-notes.sh prints for `version` with this changelog. */
function notes(changelog, version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  try {
    for (const file of ['tools/release-notes.sh', '.github/release-notes.md']) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.copyFileSync(path.join(repo, file), path.join(dir, file));
    }
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog);
    return execFileSync('bash', ['tools/release-notes.sh', version], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const released = '## [1.0.0] - 2026/01/01\n\n## Fixed\n\n+ Old fix.\n';
const placeholder = 'No CHANGELOG.md section for 1.0.1 yet';

const draft = notes('# Changelog\n\n## [Unreleased]\n\n## Added\n\n+ New thing.\n\n' + released, '1.0.1');
t('a draft with no section of its own shows what is under Unreleased', /### ✨ Added\n\n\+ New thing\./.test(draft) && !draft.includes(placeholder), draft.slice(-400));
t('...and nothing of the last release', !draft.includes('Old fix.'));

const own = notes('## [Unreleased]\n\n+ Later thing.\n\n## [1.0.1] - 2026/02/01\n\n## Added\n\n+ Own thing.\n\n' + released, '1.0.1');
t('a version with its own section shows that, not Unreleased', own.includes('+ Own thing.') && !own.includes('Later thing.'));

const empty = notes('## [Unreleased]\n\n' + released, '1.0.1');
t('nothing under Unreleased either: the notes say so', empty.includes(placeholder) && !empty.includes('Old fix.'));

done();
