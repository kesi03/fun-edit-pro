# Go (TinyGo) WASM plugin example

Build example:
```bash
tinygo build -o gain.wasm -target wasm ./gain.go
```

Notes:
- Use TinyGo for browser-friendly WASM output.
- Export `alloc`, `process`/`process_gain` (v1) or v2 `fun_process`.
