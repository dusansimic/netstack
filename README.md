# Netstack

Client-side web app for documenting physical and logical network topology: drag and drop devices
with configurable ports, link them with cables or logical links, and save diagrams as portable
`*.netstack.json` files validated by a published JSON Schema. There is no backend.

## Stack

pnpm monorepo: `packages/format` (file format library), `packages/catalog` (device catalog),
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

## Device catalog

Generic presets live in `packages/catalog/generic/`. Branded models (one JSON file per model) live in
`packages/catalog/devices/<vendor>/<model>.json`; the web app loads them lazily in their own chunk
(`apps/web/scripts/check-bundle.mjs` fails the build if catalog data reaches the entry bundle).

To add a branded model:

1. `mise run catalog:import -- <Vendor>/<File>.yaml` writes a draft from the pinned NetBox file.
2. Check the draft against the vendor datasheet and a front photo, then add each verified item
   (`ports`, `speeds`, `poe`, `capabilities`, `layout`) to `extensions["xyz.d4s4.netstack"].checked`.
3. `mise run gen` regenerates the catalog index; `mise run check` validates every entry.

Draft data comes from the [NetBox devicetype-library](https://github.com/netbox-community/devicetype-library)
(CC0-1.0).

## CI/CD

- `.github/workflows/ci.yml`: check, build, and e2e on chromium/firefox/webkit.
- `.github/workflows/deploy.yml`: production deploy after CI on `main` and PR previews. Inert until
  the repository variable `DEPLOY_ENABLED=true` and the `CLOUDFLARE_API_TOKEN` /
  `CLOUDFLARE_ACCOUNT_ID` secrets exist in the `production` environment.
