const TITLE = /^(feat|fix|docs|test|ci|chore|refactor|perf|build|security|revert)(\([a-z0-9][a-z0-9._-]*\))?!?: \S[^\r\n]*$/;
const BRANCH = /^(feat|fix|docs|test|ci|chore|refactor|perf|build|security|release)\/[a-z0-9][a-z0-9._-]*$/;

function validatePrMetadata({ title, branch, author }) {
  const errors = [];
  if (typeof title !== 'string' || /[\r\n]/.test(title) || !TITLE.test(title)) {
    errors.push('PR title must use type(scope): summary, for example fix: reject an unsafe upload.');
  }
  const isDependabot = author === 'dependabot[bot]' && typeof branch === 'string' && branch.startsWith('dependabot/');
  if (!isDependabot && (typeof branch !== 'string' || !BRANCH.test(branch))) {
    errors.push('PR branch must use type/short-topic, for example ci/workflow-lint.');
  }
  return errors;
}

if (require.main === module) {
  const errors = validatePrMetadata({
    title: process.env.PR_TITLE,
    branch: process.env.PR_BRANCH,
    author: process.env.PR_AUTHOR,
  });
  for (const error of errors) console.error(`::error::${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log('PR title and branch follow the repository conventions.');
}

module.exports = { validatePrMetadata };
