
# AiBit Common Module CLI

A reusable interactive installer for AiBit software modules.

## List available modules

npx @aqsatahir650/practice-module-cli@latest list

## Select and install multiple modules

npx @aqsatahir650/practice-module-cli@latest setup

## Install a specific module

npx @aqsatahir650/practice-module-cli@latest setup auth

npx @aqsatahir650/practice-module-cli@latest setup booking

## Install multiple specific modules

npx @aqsatahir650/practice-module-cli@latest setup auth booking

## Capabilities

- Dynamic module selection
- Interactive feature selection
- Required feature protection
- Automatic feature dependency resolution
- Installed package detection
- Grouped package installation
- npm dependency resolution checks
- Existing configuration preservation
- Module integration instructions

## Important

Only selected modules are installed.

Optional feature flags control runtime functionality,
not the physical removal of individual feature source code.

Host applications must provide their database connections,
authentication, authorization and route integration.
