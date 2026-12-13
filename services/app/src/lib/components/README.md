# components/

Application features with business logic. Compose `$ui/` primitives.

## Structure

```
components/
  agora/        # Application features and local interaction
  shared/       # Reusable compositions across features
  landing/      # Public website and resources
```

## Import Rules

- Import UI from `$ui/`, never directly from `bits-ui`
- Keep landing-specific code in `landing/`
- Can always import from `shared/`

## Sharing

Move stable, domain-neutral compositions to `shared/` when multiple features need them.
