# AiBit Module Registry

Versioned source registry for the AiBit hybrid module system.

## Architecture

Frontend modules are distributed as editable source files.

Backend functionality is distributed through versioned npm packages.

## Registry contents

Each distributable module includes:

- Module manifest
- Editable frontend source
- Styling and configuration
- Database migrations
- Integration templates
- SHA-256 file inventory

## Development

Run from the repository root:

    npm run registry:validate
    npm run registry:build

The generated registry is located in:

    packages/module-registry/registry

Do not modify generated files directly.

Canonical module sources are maintained in the root registry directory.

## Release status

This package is currently under development.

It is not approved for production distribution.