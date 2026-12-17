# Development Setup

This guide covers setting up a development environment for Hyperagent.

For contribution guidelines (issues, PRs, DCO), see [CONTRIBUTING.md](../CONTRIBUTING.md).

## Prerequisites

- **Linux with KVM** (x64/ARM64), **Azure Linux with MSHV** (x64), **Windows with WHP** (x64/ARM64), or **Apple Silicon macOS with Hypervisor.framework**
- **Node.js 22+**
- **Rust toolchain** (for building native components)
- **just** command runner (`cargo install just`)
- **GitHub CLI** (`gh`) authenticated

## Build

```bash
git clone https://github.com/hyperlight-dev/hyperagent
cd hyperagent

# First-time setup — builds native addons, installs npm deps
just setup

# Verify setup
just test
```

Host crates use Rust 1.99.1; both Hyperlight guests use Rust 1.90 and
`cargo-hyperlight` 0.1.16. `just ensure-tools` installs these pinned toolchains.
Guest architecture follows the host target (`x86_64` or `aarch64`), including
cross-built host addons.

### macOS (Apple Silicon)

Install Xcode command-line tools first. Use native ARM64 Node, not an x64
installation under Rosetta. Hypervisor.framework requires the
`com.apple.security.hypervisor` entitlement on the **host process** (Node).

From the repository root:

```bash
just ensure-tools
bash scripts/setup-macos.sh
export PATH="$PWD/deps/macos-bin:$PATH"
just setup
node scripts/test-native-runtime.js
```

The setup script signs a private Node copy, leaving your shared Node installation
untouched. It also exposes Rust's `llvm-ar`: Apple's `ar` cannot archive the ELF
guest objects. Keep that PATH when starting HyperAgent from source. Cargo's macOS
runner signs analysis host test executables before execution. CI performs the same setup.
For npm or standalone installs, install Xcode command-line tools
(`xcode-select --install`). The launcher automatically signs and reuses a private
copy of ARM64 Node in `~/.hyperagent/macos-node/` on first launch; it does not
modify the shared Node installation or require this repository. `--version` and
`--help` do not need signing.

### Windows ARM64

Use native ARM64 Node and the Visual Studio ARM64 LLVM tools. Set
`LIBCLANG_PATH` to `%VSINSTALLDIR%\VC\Tools\Llvm\ARM64\bin` (it must contain
`libclang.dll`) and add it to PATH. CI checks this explicitly.

## Running from Source

```bash
# Development mode (uses tsx for TypeScript)
npm start

# With flags
npm start -- --debug --verbose

# Run tests
npm test

# Type check
npm run typecheck

# Format code
npm run fmt

# Full quality gate (fmt + typecheck + test)
npm run check
```

## Project Structure

```
hyperagent/
├── src/                     # Source code (organised by domain)
│   ├── agent/               # CLI agent — REPL, commands, UI
│   │   ├── index.ts         # Main entry point (Copilot SDK, REPL loop)
│   │   ├── cli-parser.ts    # CLI argument parsing
│   │   ├── analysis-guest.ts # Code validation interface
│   │   ├── version.ts       # MinVer version calculation
│   │   ├── profiles.ts      # Resource profiles
│   │   ├── skill-loader.ts  # Skill discovery and loading
│   │   ├── tool-gating.ts   # SDK tool blocking
│   │   ├── transcript.ts    # Session transcript recording
│   │   ├── command-suggestions.ts # Slash command suggestions
│   │   ├── ansi.ts          # Terminal colors/formatting
│   │   ├── reverse-search.ts # Ctrl+R history search
│   │   └── ...
│   │
│   ├── plugin-system/       # Plugin lifecycle management
│   │   ├── manager.ts       # Plugin discovery and lifecycle
│   │   ├── auditor.ts       # LLM-based plugin security analysis
│   │   ├── types.ts         # Plugin type definitions
│   │   └── schema-types.ts  # Config schema types
│   │
│   ├── sandbox/             # Sandbox execution layer
│   │   ├── tool.js          # Sandbox tool (native binding)
│   │   ├── tool.d.ts        # Type declarations
│   │   └── runtime/         # Rust runtime with native modules
│   │
│   └── code-validator/      # Static code analysis
│       └── guest/           # Rust NAPI addon (code validation sandbox)
│
├── plugins/                 # Plugin implementations
│   ├── fs-read/             # Read-only filesystem access
│   ├── fs-write/            # Write-only filesystem access
│   ├── fetch/               # HTTPS fetch with SSRF protection
│   └── shared/              # Shared utilities (path-jail)
│
├── skills/                  # Domain expertise (markdown)
│   ├── pptx-expert/
│   ├── web-scraper/
│   ├── research-synthesiser/
│   └── ...
│
├── builtin-modules/         # Sandbox ES modules
│   ├── src/                 # TypeScript source (edit these)
│   └── *.json               # Compiled bundles (generated)
│
├── patterns/                # LLM code patterns
│   ├── file-generation/
│   ├── fetch-and-process/
│   └── ...
│
├── scripts/                 # Build utilities
│   ├── build-binary.js      # Binary builder (esbuild)
│   └── hyperagent-docker    # Docker wrapper script
│
├── tests/                   # Test suite
│   ├── *.test.ts            # Test files
│   └── fixtures/            # Test fixtures
│
├── docs/                    # Documentation
├── .github/workflows/       # CI/CD workflows
├── Dockerfile               # Multi-stage Docker build
├── Justfile                 # Task runner commands
├── package.json             # npm package config
└── tsconfig.json            # TypeScript config
```

## Key Files

| File | Purpose |
|------|---------|
| `src/agent/index.ts` | Main REPL loop, Copilot SDK integration |
| `src/plugin-system/manager.ts` | Plugin discovery, auditing, and lifecycle |
| `src/plugin-system/auditor.ts` | LLM-based plugin security analysis |
| `src/agent/analysis-guest.ts` | Code validation interface |
| `src/agent/tool-gating.ts` | Blocks SDK built-in tools |

## Generated Files - DO NOT EDIT

These files are auto-generated from source:

- `builtin-modules/*.json` — compiled from `builtin-modules/src/*.ts`
- `src/code-validator/guest/index.d.ts` — generated from Rust

To regenerate builtin modules:

```bash
npm run build:modules
```

## Plugins Must Be TypeScript

All plugins in `plugins/` must be `.ts` files. The test suite enforces this.

## Testing

```bash
# TypeScript tests only
just test                    # or: npm test

# Run specific test file
npm test -- tests/plugin-manager.test.ts

# Run with coverage
npm test -- --coverage

# Rust tests only
just test-analysis-guest      # Tests analysis-guest

# All tests (TS + Rust)
just test-all
```

### CI Platforms

PR validation builds **debug and release native addons** and runs JavaScript and
Rust tests on:

| Platform | Architecture | Backend |
|----------|--------------|---------|
| Linux | x64, ARM64 | KVM |
| Azure Linux | x64 | MSHV |
| Windows | x64, ARM64 | WHP |
| macOS | ARM64 | Hypervisor.framework (HVF) |

Each leg must pass a native smoke test: analysis guest ping, binary host callbacks,
native compression, TextEncoder, and snapshot/restore. `REQUIRE_NATIVE_TESTS=1`
makes analysis tests fail rather than skip if the backend cannot initialise.
Release jobs run `npm test` directly after `just setup-release`; `just test`
would rebuild debug addons and invalidate release coverage.

Linux x64 musl gets a separate release cross-build and native smoke test inside
Alpine with `/dev/kvm` passed through. The native runner labels follow the upstream
Hyperlight JS pools; ARM64 Linux/macOS require the corresponding self-hosted
`arm64,kvm` / `arm64,hvf` runners. Merely probing virtualization is not runtime
coverage. Intel macOS, Linux ARM64 musl, and ARM64 MSHV are not in this matrix.

To check a local release without replacing its native addons:

```bash
just setup-release
node scripts/test-native-runtime.js
npm test
```

## Code Style

- **TypeScript**: Strict mode, Prettier formatting
- **Rust**: Standard rustfmt, clippy with `-D warnings`
- **Comments**: Use `// ──` section headers for organization

### Formatting & Linting

```bash
# TypeScript only
just fmt           # Format TS/JS
just lint          # Check format + typecheck

# Rust only
just fmt-analysis-guest  # Format analysis-guest Rust
just lint-analysis-guest # Clippy + format check for analysis-guest
just fmt-runtime         # Format runtime Rust
just lint-runtime        # Clippy + format check for runtime

# Everything (TS + Rust)
just fmt-all       # Format all code
just lint-all      # Lint all code
just test-all      # Run all tests
just check         # Full quality gate (lint-all + test-all)
```

## Building the Binary

```bash
# Development build
node scripts/build-binary.js

# Release build (optimized)
node scripts/build-binary.js --release

# Output: dist/bin/hyperagent
```

The standalone distribution preserves Zod as a local dependency under
`dist/lib/node_modules`: flattening its mixed ESM/CJS initialisation with the SDK
can otherwise produce a launcher that bundles successfully but crashes at startup.
CI checks both launcher startup and native execution from the bundled paths.
The Microsoft Copilot SDK runtime is embedded by default, so `dist/` can be
copied standalone. The npm packaging workflow passes `--no-bundle-copilot-runtime`
only because npm installs the matching optional platform dependency for consumers.
Docker keeps the default embedding because it copies only `dist/`. Run
`node scripts/test-copilot-runtime.js` after building to verify SDK startup from a
copy outside the checkout.

## Docker

```bash
# Build image (VERSION is required)
docker build --build-arg VERSION=0.0.0-dev -t hyperagent .

# Run with wrapper script (auto-detects hypervisor, recommended)
./scripts/hyperagent-docker

# Or manually with KVM
docker run -it --rm \
  --device=/dev/kvm \
  --group-add $(stat -c '%g' /dev/kvm) \
  --user "$(id -u):$(id -g)" \
  -e HOME=/home/hyperagent \
  -e GITHUB_TOKEN="$(gh auth token)" \
  -v "$HOME/.hyperagent:/home/hyperagent/.hyperagent" \
  -v "$HOME/.hyperagent/tmp:/tmp" \
  -v "$(pwd)":/workspace -w /workspace \
  hyperagent

# Or manually with MSHV (Azure Linux)
docker run -it --rm \
  --device=/dev/mshv \
  --group-add $(stat -c '%g' /dev/mshv) \
  --user "$(id -u):$(id -g)" \
  -e HOME=/home/hyperagent \
  -e GITHUB_TOKEN="$(gh auth token)" \
  -v "$HOME/.hyperagent:/home/hyperagent/.hyperagent" \
  -v "$HOME/.hyperagent/tmp:/tmp" \
  -v "$(pwd)":/workspace -w /workspace \
  hyperagent
```

> **Note:** The container runs as a non-root user for security. The `--user` flag maps the host UID/GID so volume mounts have correct permissions. The `--group-add` flag grants access to the hypervisor device.

## Further Reading

- [RELEASING.md](RELEASING.md) - Release process
- [../CONTRIBUTING.md](../CONTRIBUTING.md) - Contribution guidelines
- [ARCHITECTURE.md](ARCHITECTURE.md) - System architecture
