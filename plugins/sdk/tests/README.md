# FUPI ABI Tests (Draft)

## ABI
- `fun_get_abi_version()` returns expected version.
- Required exports exist.
- Invalid ABI version is rejected.

## Memory
- `fun_alloc`/`fun_free` return valid pointers / no overlap (basic smoke).
- Host rejects out-of-range pointers/lengths.

## Audio
- Known input block -> expected output block (gain example).
- In-place and out-of-place processing cases.
- Clamp/NaN behavior (define policy).

## Parameters
- Unknown parameter ID returns `FUN_INVALID_PARAMETER`.
- Parameter changes affect next blocks.

## Lifecycle
- create/prepare/process/reset/destroy sequence works.
- Multiple instances have independent state.
