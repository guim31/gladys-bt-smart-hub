# BT Smart Hub for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows a **BT Smart Hub** (Smart Hub 2, or Smart Hub / Home Hub 6) on the
local network: presence of the devices you choose, devices connected, uptime,
firmware and Wi-Fi discs of a Smart Hub 2, an alert when a new device joins
the network, scene triggers and actions, and two dashboard widgets. No
password: it reads what the hub shows on its "My devices" page. It only reads:
nothing is ever changed on the hub.

**Developed without the hardware: feedback welcome**, on
[the issues](https://github.com/guim31/gladys-bt-smart-hub/issues).

> This project is not affiliated with, endorsed by or sponsored by BT. "BT",
> "Smart Hub" and the BT logo are trademarks of their owner, used here only to
> name the hardware the integration talks to.

## Features

- Presence: each device you choose becomes a presence sensor, with a departure
  delay (a phone asleep leaves the Wi-Fi for a few minutes).
- The hub as a device: connected devices, and on a Smart Hub 2 the time since
  it started and its firmware version.
- Scene triggers: a followed device arrived or left, a new device joined the
  network. Scene action: read the Smart Hub now (connected devices, followed
  devices present).
- Widgets: the hub (devices, uptime, firmware, Wi-Fi discs), and the devices
  at home.
- "Test the connection" action; documentation in English, French, German and
  Spanish.

## Requirements

- A BT Smart Hub 2, or a BT Smart Hub (Home Hub 6), on the local network.
- Gladys Assistant 5.3.0 or later, on the same network.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address
`https://github.com/guim31/gladys-bt-smart-hub`. Then check the address of the
hub (`192.168.1.254` by default) and run **Test the connection**. The full
documentation is in [docs/en.md](docs/en.md) (also in [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md)).

## How it works

The integration reads the hub the way
[btsmarthub_devicelist](https://github.com/jxwolstenholme/btsmarthub_devicelist),
the library of the Home Assistant `bt_smarthub` integration, does:

- **Smart Hub 2**: `GET /cgi/cgi_basicMyDevice.js`, with the Referer of the
  "My devices" page, declares `known_device_list`, an array of object literals
  whose values are percent-encoded strings (`activity: '1'` while connected).
  It is read by a small tokenizer, never evaluated. `GET /cgi/cgi_owl.js` gives
  the hub (model, firmware, uptime) and its Wi-Fi discs; a firmware that does
  not serve it is asked again an hour later only.
- **Smart Hub (Home Hub 6)**: the Sagemcom web interface, `POST /cgi/json-req`
  as the built-in `guest` user (empty password): a login that returns a nonce
  and a session id, then `getValue` on `Device/Hosts/Hosts` signed with them.
- **Detection**: a hub answering the Smart Hub 2 device page is a Smart Hub 2,
  one answering the guest login a Smart Hub 1; the model can also be forced.

The devices are published with `should_poll: false`: the container reads the
hub on its own timer and only publishes the values that change (plus a
heartbeat).

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and a faithful in-memory hub
(`test/helpers/fakeHub.js`: both models, the Referer check, the signed guest
session, a firmware without its hub page, a hub that goes away or restarts).
The fixtures (`test/fixtures/`) follow the pages read and tested by
btsmarthub_devicelist, anonymized; the Smart Hub 1 answers are built from the
library's code and the TR-181 host table, as the library publishes none.
`node scripts/serve-fake-hub.js` serves the same fake hub over HTTP.

## Limits

- Developed and tested without the hardware: to be confirmed on a real hub,
  the Smart Hub (Home Hub 6) especially.
- The state of the Internet connection is not read: the hub does not show it
  without a password.
- Read only: no Wi-Fi switch, no reboot.

## Credits

- [btsmarthub_devicelist](https://github.com/jxwolstenholme/btsmarthub_devicelist)
  (MIT, jxwolstenholme and contributors): the pages, the field names, the guest
  login of the Smart Hub 1, the model detection, and the shapes of the test
  fixtures.
- [Home Assistant `bt_smarthub` integration](https://github.com/home-assistant/core/tree/dev/homeassistant/components/bt_smarthub)
  (Apache-2.0): the default address and the naming of the devices.
- Cover: BT logo from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:BT_logo_2019.svg)
  (public domain), in white.

## License

Apache-2.0, see [LICENSE](LICENSE).
