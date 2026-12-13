# logic/

Pure TypeScript functions with colocated tests.

## Structure

```
logic/
  agora/        # Application rules, calculations and validation
  shared/       # Shared pure functions
  landing/      # Public website and resource logic
```

## Rules

- No side effects, no state, no DOM access
- Object parameters for 2+ args: `fn({ a, b })`
- Colocated `.test.ts` files run with Vitest

## Sharing

Keep domain-specific functions with their feature. Reserve `shared/` for reusable, domain-neutral logic.
