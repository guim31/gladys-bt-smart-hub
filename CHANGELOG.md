# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-14

### Added

- First version: the BT Smart Hub 2 and Smart Hub (Home Hub 6) on the local
  network, read only and without password, through the pages of their web
  interface, Gladys 5.3.0 or later. The model is detected, or set in the
  configuration.
- Presence of the devices you choose, with a departure delay.
- The hub as a device: connected devices, and on a Smart Hub 2 the time since
  it started and its firmware version.
- Scene triggers: a followed device arrived or left, a new device joined the
  network; scene action: read the Smart Hub now.
- Two widgets: the BT Smart Hub (devices, uptime, firmware, Wi-Fi discs), and
  the devices at home.
- "Test the connection" action, and documentation in English, French, German
  and Spanish.

[Unreleased]: https://github.com/guim31/gladys-bt-smart-hub/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-bt-smart-hub/releases/tag/v1.0.0
