# Contributing to Qwacky

Thanks for wanting to help. Bug reports, ideas and pull requests are all welcome.

## Bugs and ideas

Open an [issue](https://github.com/Lanshuns/Qwacky/issues). For a bug, add your browser and its version, the Qwacky version and the steps that lead to it. A screenshot or a short recording helps a lot.

## Pull requests

For anything bigger than a small fix, please open an issue first so we can agree on the idea before you spend time on it.

Setup and build commands are in the [Development](README.md#development) section of the README. Before you open the pull request:

- Run `npx tsc --noEmit --noUnusedLocals --noUnusedParameters -p .` and both builds (`npm run build` and `npm run build:firefox`)
- Load the build and try your change in Chrome and in Firefox, the two behave differently in places
- Keep the pull request to one change

## Code style

- No code comments, the code should explain itself
- Colours come from `src/theme.ts`, and shared UI goes in `src/components`
- Don't edit the version in the manifests, it is synced from `package.json`
- Add a line to `CHANGELOG.md` only for changes users will notice

## Privacy

Qwacky talks to DuckDuckGo only. Pull requests that add analytics, tracking or requests to other servers won't be merged.
