# BT Smart Hub

Follow your **BT Smart Hub** in Gladys Assistant: who is at home, how many devices are connected,
and an alert when a device never seen before joins your network. Everything stays on your local
network: the integration reads the pages of the web interface of the hub, without password and
without any cloud. It only reads: nothing is ever changed on the hub.

Developed without the hardware: feedback welcome, on
[the issues of the project](https://github.com/guim31/gladys-bt-smart-hub/issues). This integration
is not affiliated with BT.

## Overview

- **Presence**: each device you choose (a phone, a laptop, a wired NAS) becomes a presence sensor,
  present while the Smart Hub lists it as connected, on its Wi-Fi, a Wi-Fi disc or a cable.
- **The hub**: the devices connected and, on a Smart Hub 2, how long the hub has been running, its
  firmware and its Wi-Fi discs.
- **New devices**: a scene trigger when the hub lists a device it had not listed before.
- **Scenes**: a followed device arrived or left, a new device; an action that reads the hub at once.
- **Widgets**: the BT Smart Hub, and the devices at home.

## Requirements

- A **BT Smart Hub 2**, or a **BT Smart Hub** (Home Hub 6), on your local network. No password is
  needed: the integration reads what the hub shows on its "My devices" page.
- Gladys Assistant 5.3 or later, on the same local network as the hub.

## Configuration

- **Smart Hub address**: `192.168.1.254` (default) or the address of your hub, with `:port` if
  needed.
- **Model**: "Detect automatically" (default) tries the Smart Hub 2 pages first, then the Smart Hub
  (Home Hub 6) login. Choose the model if the detection fails.
- **Refresh interval**: 30 seconds to 5 minutes (1 minute by default).
- **Departure delay (minutes)**: a device no longer seen counts as away only after this delay (5
  minutes by default, 0 to 60).
- **Language of the names**: language of the device and feature names (French by default), fixed
  when a device is added to Gladys.

## Devices

Open the **Discovery** tab of the integration: the hub comes first, then the devices it remembers,
followed ones first, then the named ones, then the most recently seen (250 at most).

### The BT Smart Hub

Named after its model ("BT Smart Hub 2"), with the features the hub exposes:

| Feature           | Meaning                                       |
| ----------------- | --------------------------------------------- |
| Connected devices | devices connected to the hub now              |
| Hub running for   | hours since the hub started (Smart Hub 2)     |
| Firmware version  | the software version of the hub (Smart Hub 2) |

Nothing is controllable.

### Network devices (presence)

Each device you add gets one feature, **Presence**: 1 while the hub lists it as connected, 0 once
it has not been seen for the departure delay. A phone in sleep mode drops off the Wi-Fi for a few
minutes: keep a delay of a few minutes. When the hub cannot be read, the presences do not change.

## Widgets

- **BT Smart Hub**: the devices connected (out of the devices the hub remembers), then, on a Smart
  Hub 2, the time since the hub started, the firmware and the state of each Wi-Fi disc. Settings:
  Show uptime and firmware, Show the Wi-Fi discs.
- **Devices at home**: the followed devices with the name you gave them in Gladys, present first,
  and since when an away device left. Setting: all followed devices, or present devices only.

## Scene triggers

- **A followed device arrived**: one of the devices added to Gladys is connected again. Variables:
  device, device name, MAC address, IP address.
- **A followed device left**: one of the devices added to Gladys has not been seen for the
  departure delay. Same variables.
- **A new device joined the network**: the hub lists a device it had not listed since the start of
  the integration (a visitor, an unknown device). Variables: device name, MAC address, IP address.
  The hub remembers the devices it has seen: a known device coming back is not new.

No event fires on the first reading after a start, only on a change, nor after the hub restarted.

## Scene actions

- **Read the Smart Hub now**: reads the hub at once, and gives the next steps of the scene two
  values: Connected devices, Followed devices present. A hub that does not answer shows in red.

## Configuration actions

- **Test the connection**: detects the model again and reads the hub, then shows the model, the
  firmware, the number of devices and of Wi-Fi discs. A failure shows in red with its reason.

## Scene examples

- "When **A followed device left** and nobody is present, turn off the lights."
- "When **A new device joined the network**, send me its name and its MAC address."
- "When **A followed device arrived** (the phone of a child), send me a message."

## Network use

The integration reads the hub as its web interface does, and as the Home Assistant integration
does. On a **Smart Hub 2**: `GET /cgi/cgi_basicMyDevice.js` (the devices), then
`GET /cgi/cgi_owl.js` (the hub and its discs), two small pages per reading. On a **Smart Hub**
(Home Hub 6): the built-in guest login, then the list of the devices, two small requests on
`/cgi/json-req`. No password is sent, nothing goes to the Internet.

## Troubleshooting

- **The Smart Hub does not answer at this address**: check the address (`192.168.1.254` by
  default), and that Gladys is on the same network as the hub.
- **No BT Smart Hub of this model at this address**: another device answers there, or the model
  chosen is not the one of the hub: choose "Detect automatically", or the other model.
- **No uptime nor firmware**: the Smart Hub (Home Hub 6) does not show them without a password, and
  some Smart Hub 2 firmwares may not either.

`LOG_LEVEL=debug` shows every reading in the logs of the integration.

## Limits

- Developed and tested without the hardware, against a simulation of the hub built from the answers
  read and tested by the library of the Home Assistant integration (credited in the README): to be
  confirmed on a real hub, the Smart Hub (Home Hub 6) especially.
- The state of the Internet connection is not read: the hub does not show it without a password.
- The presence follows the device list of the hub: a phone with a random MAC address per network
  shows under that address.
- The integration only reads: no Wi-Fi switch, no reboot.
