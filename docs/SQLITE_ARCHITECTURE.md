# SQLite Persistence Architecture — NDS Vision

## Driver Selection

NDS Vision uses **`better-sqlite3` (`12.11.1`)** as its native SQLite 3 engine (bundling SQLite `3.53.2`).

### Why Native `better-sqlite3` Replaced `sql.js`

The initial Phase 1 scaffold used `sql.js` (WebAssembly SQLite), which exported and rewrote the entire database buffer to disk on every write (`db.export()` -> temp file -> rename). While functional for minimal datasets, full-database rewrites scale poorly as event history, device telemetry, and recording metadata grow.

Switching to `better-sqlite3@12.11.1` provides:
- **WAL Mode (`PRAGMA journal_mode = WAL`)**: Incremental page writes with crash-safe durability and concurrent read capability instead of full-file rewrites.
- **Strict Foreign Key Enforcement (`PRAGMA foreign_keys = ON`)**: Verified at connection open and enforced on every transaction.
- **Atomic Transactions & Nested Savepoints**: Outer transactions execute with `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`; nested transactions use SQLite `SAVEPOINT` / `RELEASE` / `ROLLBACK TO`.
- **Binary Compatibility**: Standard SQLite 3 database files; existing Phase 1 `.sqlite` databases and `001_initial_schema` tables are preserved without destructive migrations.
- **Windows Prebuilt Native Addons**: `better-sqlite3@12.11.1` publishes official prebuilt `win32-x64` binaries for both Electron 34 (`electron-v132-win32-x64`) and Node 26 (`node-v147-win32-x64`), allowing `electron-builder` packaging without requiring Visual Studio C++ Build Tools on the build host.

## Native ABI Workflow (Node.js Tests vs. Electron Runtime)

Because `better-sqlite3` is a native C++ Node-API/V8 addon, host Node.js (Vitest, ABI 147 on Node 26) and Electron 34 (ABI 132) use different module ABIs:
- `npm.cmd ci` installs the host Node.js prebuild (ready for `npm.cmd test`).
- `npm.cmd run package:win` runs `@electron/rebuild` (`buildFromSource=false`), swapping `node_modules/better-sqlite3/build/Release/better_sqlite3.node` to the Electron ABI 132 prebuild for packaging.
- To switch back to host Node.js tests after packaging without re-running `npm ci`, run `npm.cmd run rebuild:node`. To prepare `node_modules` for `npm.cmd run dev`, run `npm.cmd run rebuild:electron`.
