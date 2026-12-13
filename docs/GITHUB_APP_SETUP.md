# GitHub App setup check

Three GitHub Apps have been registered for Soko: `soko-work-saurabh` (App ID `6198730`), `soko-review-saurabh` (`6198786`), and `soko-merge-saurabh` (`6198805`). Registration alone does not give the local agents separate authority. This page covers the next owner setup step and a read-only verification command.

## 1. Install each App on Soko only

Open each App under [Developer settings → GitHub Apps](https://github.com/settings/apps), choose **Install App**, choose the `Saurabh-singhx` account, then **Only select repositories** → `soko`. If already installed, use **Configure** and check the selected repository. Each App needs its own installation.

Check repository permissions in each App's settings before running the verifier:

| App | Permissions |
| --- | --- |
| Work | Contents write; Pull requests write; Issues write; Actions read; Checks read |
| Review | Contents read; Pull requests write; Actions read; Checks read |
| Merge | Contents write; Pull requests write; Actions read; Checks read |

GitHub includes Metadata read automatically. Remove any additional permissions. Do not enable webhooks yet.

## 2. Generate and store private keys locally

For each App, open [Developer settings → GitHub Apps](https://github.com/settings/apps) → **Edit** next to the App → **Credentials** → **Key pairs** → **New key**. GitHub downloads a `.pem` file. Move each downloaded file to an owner-controlled directory outside this repository, for example `~/.config/soko/github-apps/`. Use different keys and filenames for work, review, and merge. Set the directory to mode `0700` and each key to `0600`. Do not paste private keys or installation tokens into chat, issues, PRs, or logs.

Create a JSON file such as `~/.config/soko/github-apps/config.json` with mode `0600`:

```json
{
  "apps": {
    "work": { "appId": 6198730, "keyPath": "/home/YOU/.config/soko/github-apps/work.pem" },
    "review": { "appId": 6198786, "keyPath": "/home/YOU/.config/soko/github-apps/review.pem" },
    "merge": { "appId": 6198805, "keyPath": "/home/YOU/.config/soko/github-apps/merge.pem" }
  }
}
```

Use your real absolute home path. An installation ID is optional: the verifier discovers it from the repository installation endpoint. If you add `installationId` to an App entry, it checks that the discovered value matches.

## 3. Verify without exposing tokens

From the repository root, run:

```bash
SOKO_GITHUB_APPS_CONFIG="$HOME/.config/soko/github-apps/config.json" npm run verify:github-apps
```

The command checks that config and key files are private and outside this repository, signs a short-lived App JWT, finds each repository installation, checks its exact permission profile, requests a token limited to `soko` and the required permissions, then confirms repository access. It prints only App IDs, installation IDs, repository name, and status. It makes no issue, PR, review, push, merge, or release changes.

Do not give the `.pem` files or this command's process access to an `agy` role yet. The verifier establishes installation and permission setup only. The next implementation step is an isolated, operation-aware broker and separate agent runtimes. A Work App token has `Contents: write`, so handing that raw token to a PR author would also give it a path to merge. The merge role must remain inactive until exact-head gates and owner visual approval can be enforced by the broker.

GitHub references: [Generate App JWT](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app), [Generate installation token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).
