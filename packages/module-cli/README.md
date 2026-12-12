# @aqsatahir650/practice-module-cli

Common AiBit CLI for installing and maintaining hybrid modules.

## Install authentication into a client project

```bash
npx --package=@aqsatahir650/practice-module-cli@2.0.0 aibit setup auth --apply
```

Run the command from the root of a compatible React/Vite + Express/MySQL project.
The CLI detects frontend and backend directories, retrieves the versioned registry,
installs editable auth source, prepares environment values, and records lock metadata.

## Commands

```bash
aibit list
aibit doctor
aibit installed
aibit init
aibit setup auth
aibit setup auth --apply
aibit diff auth
aibit outdated
aibit update auth --dry-run
aibit update auth --apply
aibit rollback auth
aibit migrate auth
aibit migrate auth --apply
```

## Registry options

```bash
--registry-dir <directory>
--registry-file <archive.tgz>
--registry-version <x.y.z>
--preview
```

## Notes

- Booking remains excluded while marked development.
- Database migrations require explicit approval (`--apply`).
- Updates use three-way merging against the installed baseline.
- Rollback restores source and metadata, not database schema.

## License

MIT
