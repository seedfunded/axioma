# Contributing to Axioma

Contributions, bug reports, and new mathematical visualization ideas are welcome.

## Local Setup

1. Fork the repository and clone your fork.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the local dev server:
   ```bash
   npm run dev
   ```
4. Verify TypeScript types and the production build before opening a PR:
   ```bash
   npm run build
   ```

## Guidelines

- Keep all computation 100% client-side with zero external telemetry or server dependencies.
- Keep pull requests focused on a single bug fix, performance improvement, or feature.
- Include a short description of what changed and how you tested it (including browser/OS for webcam or WebGL changes).
- All contributions are licensed under the project's [MIT License](./LICENSE).
