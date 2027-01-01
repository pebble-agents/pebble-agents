# Guide for AI coding agents

Pebble Agents is a local-first macOS app for running teams of AI agents. Tauri 2 (Rust)
shell in `src-tauri/`, React 19 + TypeScript UI in `src/`.

- Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing how modules depend on each other.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and pull request rules.

## Commands

- `pnpm install`, then `pnpm dev`: run the UI at http://localhost:1620 (no Rust needed)
- `pnpm check`: types, lint, formatting and tests. Run it before every pull request.
- In `src-tauri/`: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --locked`

## Rules

- Keep each change to one issue, and add a test for bug fixes and new logic.
- Never weaken approvals for machine actions, the blocked credential folders, or how keys are kept out of exports.
- Never commit API keys, bot tokens or personal data.
- `docs/packs/`, `docs/sitemap.xml` and `docs/robots.txt` are generated. Change the catalog, then run `node scripts/build-discovery.mjs`.
- `docs/live/` is generated. Change `src/site/` or `src/components/world/`, then run `node scripts/build-site.mjs`.
- The logo is `public/pebble-icon.svg`. After changing it, run `scripts/make_icon.py` as its header says, then `node scripts/build-site.mjs`.
- Don't change version numbers or run `pnpm release`.
