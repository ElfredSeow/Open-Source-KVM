# Quick Start (no coding required)

This gets one keyboard and mouse working across two computers, using the
prebuilt files from the [releases page](../../releases/latest) — no
building from source, no compiler needed.

There are two machines in this setup:

- **The server** — the computer whose keyboard and mouse you'll actually use.
- **The client** — the other computer, the one you'll control remotely.

## 1. Download

Go to the [latest release](../../releases/latest) and download the file for
the **server** machine's operating system:

| Server OS | File to download |
| --- | --- |
| Windows | `open-source-kvm-*-windows-x86_64.zip` |
| macOS (Apple Silicon) | `open-source-kvm-*-macos-arm64.tar.gz` |
| Linux | `open-source-kvm-*-linux-x86_64.tar.gz` |

Unzip/extract it anywhere (e.g. your Desktop). Inside you'll find a
`barriers` (server) and `barrierc` (client) program, plus a license and
example config file.

## 2. Start the server

The server is the machine whose keyboard/mouse you want to share. Open a
terminal there (Command Prompt on Windows, Terminal on macOS/Linux), `cd`
into the folder you extracted, and run:

```sh
./barriers -f --ws-listen
```

*(On Windows, run `barriers.exe -f --ws-listen` instead.)*

It will print something like:

```
listening for browser clients on port 24801
  reachable at 192.168.1.42:24801
  reachable at 127.0.0.1:24801
browser connection token: 9f3a2c-example-token
open the console, enter one of the addresses above as the server address, and paste the token
```

**Copy the first `reachable at ...` address and the token** — you'll need
both in the next step. Leave this window open; closing it stops the server.

## 3. Connect from the other computer — no install needed

On the *other* machine, just open a web browser and go to:

**[the browser console page](../../releases/latest)** *(the
`open-source-kvm-web-*.tar.gz` file from the release, or wherever your team
hosts it — see below)*

In the console page:
1. Paste in the server address you copied (e.g. `192.168.1.42:24801`).
2. Enter a screen name (any name — it just needs to be memorable).
3. Paste in the token.
4. Click Connect.

That's it — move your mouse to the edge of your screen and it will glide
onto the other machine's display, with your keyboard following it.

> The browser console can only ever be a *client* (a screen being
> controlled) — a browser tab can't be the server, since it can't inject
> keystrokes into its host OS. The server machine always needs the
> `barriers` program from step 2.

### Hosting the browser console page

The web bundle from the release (`open-source-kvm-web-*.tar.gz`) is a
ready-to-serve static site. The simplest option for a non-coder: ask
whoever manages your team's file/web server to unzip it and point a folder
there, then bookmark the URL. Full details, including the security model
(why there's a token, what the allowlist does), are in
[doc/browser-console.md](doc/browser-console.md).

## Alternative: native client instead of the browser

If you'd rather install a small program on the client machine instead of
using a browser tab, download the release archive matching *that* machine's
OS (same table as step 1) and run:

```sh
./barrierc <server-address>
```

using the same address you copied from the server's startup message (drop
the `--ws-listen` port; use the regular one the server prints alongside it,
or just the plain address/hostname).

## Troubleshooting

- **Nothing connects** — check both machines are on the same network, and
  that no firewall is blocking the port.
- **"invalid token"** — the token is shown once, at server startup, and
  changes every time you restart `barriers`. Copy it fresh each time.
- Full FAQ and advanced options: see [README.md](README.md) and
  [doc/browser-console.md](doc/browser-console.md).
