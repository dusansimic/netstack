# Netstack

Client-side web app for documenting physical and logical network topology: drag and drop devices
with configurable ports, link them with cables or logical links, and save diagrams as portable
`*.netstack.json` files validated by a published JSON Schema. There is no backend.

Full spec and roadmap: [docs/plan.html](docs/plan.html).

## Stack

pnpm monorepo: `packages/format` (file format library), `packages/catalog` (device catalog, later),
`apps/web` (Vite + React + TypeScript SPA, React Router, Tailwind 4, shadcn/ui, Zustand), hosted on
Cloudflare Workers (assets only, SPA fallback). Lint/format with Biome, tests with Vitest and Playwright.

## Development

Everything is driven by [mise](https://mise.jdx.dev) (Node, pnpm, env, tasks).

```sh
mise install        # Node 26 + pnpm 12
mise run install    # pnpm install
mise run dev        # Vite dev server on $NETSTACK_WEB_PORT
mise run check      # biome ci + typecheck + vitest
mise run fmt        # biome check --write
mise run build      # production build
mise run preview    # wrangler dev serving the build (SPA fallback)
mise run e2e        # Playwright, chromium + firefox + webkit, in the official Playwright container
mise run e2e:local  # Playwright on the host (needs host browser dependencies)
mise run ci         # local parity with CI: check + build + chromium e2e
```

The dev port is derived from the checkout path (range 5200-5999), so git worktrees do not collide.
Override it in `mise.local.toml` (gitignored):

```toml
[env]
NETSTACK_WEB_PORT = "5300"
```

`mise run e2e` needs `podman` (or `docker`; set `CONTAINER_ENGINE` to choose). Test runners keep two
CPU cores free locally and use all cores when `CI` is set.

## CI/CD

- `.github/workflows/ci.yml`: check, build, and e2e on chromium/firefox/webkit.
- `.github/workflows/deploy.yml`: production deploy after CI on `main` and PR previews. Inert until
  the repository variable `DEPLOY_ENABLED=true` and the `CLOUDFLARE_API_TOKEN` /
  `CLOUDFLARE_ACCOUNT_ID` secrets exist in the `production` environment.
