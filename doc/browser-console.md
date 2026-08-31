# The browser console

## What it is

The browser console is a Barrier client that runs as a web page instead of a
native binary. It speaks the same wire protocol as `barrierc` — Hello,
HelloBack, screen geometry, keyboard and mouse events, clipboard — over a
WebSocket instead of a raw TCP socket, and it runs the state machine in
TypeScript instead of C++. Point a browser tab at it, enter a server address
and a token, and it joins the layout as a screen.

**What it removes**: the download and install of `barrierc` on the machine
the operator sits at. That machine needs nothing but a browser.

**What it does not remove, and cannot**: a browser tab is sandboxed. It has
no way to inject synthetic keyboard or mouse events into the operating system
it is running on, and no browser ships an API that would let it. So the
console can only ever be the *client* side of a Barrier session — a screen
being controlled — never the server. The machine whose keyboard and mouse are
being shared still has to run the real `barriers` server binary, built from
this same repository, same as it always has. "Zero-install" describes the
operator's side of the connection, not the far end of it.

Concretely, that means the console is a straight replacement for the
`barrierc` binary and for the client-facing half of the `barrier` GUI
(entering a host, connecting, watching a status line). It is not a
replacement for `barriers`, and it is not (yet) a replacement for the GUI's
server-side configuration editor — see the [feature table](#feature-comparison)
below for exactly what that leaves out.

## Quick start

1. Build and run the server as usual, adding `--ws-listen`:

   ```sh
   barriers -f --config my.conf --ws-listen
   ```

   With no address, the listener binds every interface on `kDefaultPort + 1`
   (`src/lib/barrier/protocol_types.h:39`) — **24801** — and the server works
   out which addresses it can be reached at, so there is nothing to look up.
   `--ws-listen auto` means the same thing.

   To pin it down, pass any of:

   | Form | Binds |
   | --- | --- |
   | `--ws-listen` or `--ws-listen auto` | every interface, port 24801 |
   | `--ws-listen 24888` | every interface, port 24888 |
   | `--ws-listen :24888` | every interface, port 24888 |
   | `--ws-listen 192.168.1.42:24801` | that address only |
   | `--ws-listen 127.0.0.1:24801` | this machine only |

   A bare port is spelled out because `NetworkAddress` splits on a colon and
   would otherwise read `24888` as a hostname
   (`src/lib/net/NetworkAddress.cpp:59-95`); `openWebSocketListener()` rewrites
   it to `:24888` first.

   Either way this is a *second*, independent listener alongside the normal TCP
   one, so existing native clients are unaffected.

2. On startup the server prints every address the listener can be reached at
   and, unless you disabled authentication, a random token:

   ```
   listening for browser clients on port 24801
     reachable at 192.168.1.42:24801
     reachable at 127.0.0.1:24801
   browser connection token: <random>
   open the console, enter one of the addresses above as the server address, and paste the token
   ```

   The list comes from the host's own interfaces
   (`barrier::local_network_addresses()`, `src/lib/net/LocalInterfaces.cpp`),
   with the addresses other machines can reach first and loopback last — the
   first line is the one to use from a phone or a second computer, the last
   works only on the machine itself. IPv6 link-local (`fe80::/10`) and IPv4
   link-local (`169.254.0.0/16`) addresses are left out: the first needs a
   scope id to work at all, and the second means DHCP failed.

   Each address is printed in the form the console's **Server address** field
   expects, port included, so it can be copied across as-is. (`getHostname()`
   carries no port; an earlier revision printed the host alone and sent the
   browser to port 80. The end-to-end suite asserts the port is present.)

   A listener bound to every interface is reachable from your network, which
   is the point — but it also means the token is what stands between a
   stranger on that network and your keyboard. `--ws-no-token` on such a
   listener is warned about at startup.

   That token is a bearer secret, generated fresh each run
   (`barrier::websocket::generate_token()`,
   `src/lib/net/WebSocketHandshake.h`) — it is not saved anywhere, and is not
   the same thing as the TLS fingerprint database used by native clients.
   Copy it before it scrolls off; it is only ever shown once, in this log
   line.

3. Open the console page in a browser and fill in the connect form: the
   server's address (`host:port` — the `--ws-listen` port, not the regular
   Barrier port), a screen name that matches an entry in the server's
   `section: screens` block, and the token from step 2. Check "Use TLS" only
   if the server is reachable over `wss://` (see [Security](#security)
   below).

   Three things fill the form in for you, in this order of precedence
   (`web/src/ui/connectionHints.ts`):

   * **A link.** `?address=`, `?name=` and `?token=` are read from the query
     string, so the details from step 2 can be sent to a phone as one link
     instead of typed on a touch keyboard. The token is removed from the
     address bar the moment it is read — it is a bearer secret for a
     machine's keyboard, and a URL carrying one would otherwise persist in
     history and in any bookmark. `?server=` and `?screen=` are accepted as
     aliases.
   * **What you used last**, from `localStorage`. The token is deliberately
     never stored.
   * **The page's own host**, when the console is served from a loopback,
     `.local`, or private-range address — that is, from a machine on your own
     network, where its host is almost certainly the server's too. The
     suggestion uses port 24801, not the port the page was served from. From
     a public origin nothing is guessed, because there the page's host says
     nothing about where your server is.

   Submit, and the console runs the same handshake a native client
   would: Hello, HelloBack, a geometry exchange, then `DSOP` ends the
   handshake and input starts flowing (`web/src/protocol/session.ts:1-16`).

## Security

### Why WebSocket needs its own defenses

A page cannot open a raw TCP socket, so before this transport existed there
was no way for a browser tab to reach a Barrier listener at all. WebSocket
changes that, and it changes it in a way `fetch`/XHR traffic does not share:
**WebSocket is not covered by the same-origin policy.** The browser sends the
`Upgrade` handshake to any host a page names, on any origin, with no
preflight and no `Access-Control-Allow-Origin` check — CORS has no WebSocket
equivalent. The only origin signal the browser volunteers is the `Origin`
request header on the handshake, and nothing enforces it unless the server
checks it itself (`src/lib/net/WebSocketHandshake.h:35-42`). Left
unguarded, *any tab the operator happens to have open*, on any site, can
open `new WebSocket("ws://127.0.0.1:24801/")` and speak directly to the
local server — with no permission prompt, the way a microphone or camera
access would get one.

Two flags exist specifically to close that gap, and they defend against
different things:

- **`--ws-allow-origin <origin>`** — an allowlist compared verbatim,
  case-sensitively, against the handshake's `Origin` header (repeatable, one
  flag per allowed origin). This defends against *other websites*: even if a
  malicious page knows your server's address, its handshake gets refused
  unless its origin is on the list. It does nothing against a script running
  on an origin you *did* allow, or against a non-browser client, which can
  send any `Origin` header it likes.

- **`--ws-token <token>` / the auto-generated token** — a shared secret the
  client must present as a `token` query parameter or a
  `Sec-WebSocket-Protocol` value of `barrier-token.<token>`
  (`src/lib/net/WebSocketHandshake.h:44-50`). This defends against anything
  that can reach the port at all, origin-check or not — it is the only one
  of the two checks a non-browser TCP client can't simply forge past.

Both checks are enforced entirely server-side, before the upgrade completes;
nothing about default browser behavior helps here on its own.

### Why the token is required by default

If you start `--ws-listen` without `--ws-token`, the server does not fall
open — it generates a random 24-byte token itself and logs it
(`src/lib/barrier/ServerApp.cpp:719-728`). This default exists on purpose:
an unauthenticated listener means every page the operator's browser has open
in any tab can drive that machine's keyboard and mouse, and the browser will
not warn them. If the platform's CSPRNG is unavailable, the server refuses
to start an unauthenticated listener at all rather than silently falling
back to one (`src/lib/barrier/ServerApp.cpp:726-731`).

**`--ws-no-token`** turns that off explicitly, accepting browser connections
with no token check at all. The server's own help text states the risk
plainly: "accept browser connections without a token. Any page the user
visits can then drive this machine; use only on a trusted network."
(`src/lib/barrier/ArgParser.cpp:82-83` / `src/lib/barrier/ServerApp.cpp`
help text). Reach for it only for local development, or on a network you'd
already trust with an unauthenticated Barrier server today.

### Recommendations

- **Bind to loopback** (`--ws-listen 127.0.0.1:<port>`) unless you have a
  specific reason to expose the listener beyond the machine it runs on. This
  is the same posture that limits exposure of the legacy TCP listener, and
  it is what keeps the "any open tab" risk above confined to tabs on that
  one machine rather than the whole LAN.
- If you do need to reach the server from another machine, put it behind a
  network you already trust (a VPN, an SSH tunnel, a LAN you control) rather
  than exposing it directly, and terminate TLS in front of it — the console
  connects to `wss://` when "Use TLS" is checked. The server side has no
  built-in TLS for this listener; it speaks plain `ws://` and expects a
  reverse proxy to add TLS if the connection crosses an untrusted network.
- Keep `--ws-token` (or the generated default) on. Combine it with
  `--ws-allow-origin` when you control which page(s) should be allowed to
  connect — the two checks are complementary, not redundant.
- Treat the printed token as a secret for the life of that server process:
  don't paste it into a URL you'll share, log, or leave in shell history
  you don't control.

## Feature comparison

The Qt GUI (`barrier`) is a launcher and a server-config editor built around
spawning native `barriers`/`barrierc` processes; it is not itself the KVM
engine. The table below compares it against the browser console specifically
for what an *operator connecting as a client* needs, drawn from the full GUI
inventory audit. "Cannot" means the constraint is structural — no browser
API exists for it, in any browser — not a gap that more engineering closes.

| Feature | Qt GUI | Browser console | Notes |
|---|---|---|---|
| Connect to a server by address | Yes | Yes | Console's connect form is the direct equivalent of the GUI's hostname field. |
| Screen name / geometry handshake | Yes | Yes | Same wire messages, reimplemented in `web/src/protocol/session.ts`. |
| Keyboard & mouse input relay (as client) | Yes | Yes | Core protocol path; this is the console's primary job. |
| Clipboard sharing | Yes | Available | Depends on the browser's clipboard permission model rather than native OS clipboard APIs; behavior can differ by browser. |
| **Act as the server** (share *this* machine's input) | Yes | **Cannot** | No browser API injects synthetic input into the host OS. The console can only be a client; a native `barriers` still has to run wherever input is being shared *from*. |
| Server config editor (screens grid, links, hotkeys) | Yes | Not yet | The GUI's `ServerConfigDialog` has no browser-console equivalent yet; server config is still edited as a `.conf` file. |
| mDNS/Bonjour auto-discovery of servers | Yes | **Cannot** | Requires raw UDP multicast; no browser exposes it. Manual address entry is the only substitute, in the GUI as well as the console. |
| System tray icon / background presence | Yes | **Cannot** | No tray API for a web page; the tab is either open (session runs) or closed (session ends). |
| Global hotkeys (fire while unfocused) | Yes | **Cannot** | A page can only capture key events while it has focus; some OS-reserved combos (Alt+Tab, Ctrl+Alt+Del) are unavailable to any web page regardless of focus. |
| TLS fingerprint trust-on-first-use (TOFU) UI | Yes | **Cannot**, as implemented | The GUI reads the peer's actual certificate to display and pin. A browser's `WebSocket`/`fetch` layer does TLS validation opaquely — no API exposes the peer certificate to page script for comparison. Trust here reduces to the connection token (see [Security](#security)) plus whatever TLS validation the browser already does against `wss://`. |
| Windows service / elevated-process launch (IPC) | Yes | N/A | Existed to work around Windows UAC/session-0 restrictions for a native process; moot for an in-page client with nothing to elevate. |
| Drag-and-drop file transfer | Yes (non-Linux) | Not yet | Not implemented in the console; would be constrained by browser file-system access even if added. |

## Troubleshooting

**Connection refused.** The console cannot reach the server at all — check
that `--ws-listen` was actually passed (it is not implied by running
`barriers` normally; the legacy TCP listener and the WebSocket listener are
independent and both need to be started), that the address/port in the
connect form match what the server printed, and that nothing between the
browser and the server (a firewall, a container network boundary) is
blocking that port.

**Token rejected.** The handshake fails immediately, before any Barrier
protocol messages are exchanged. Either the token in the connect form
doesn't match what the server is currently enforcing, or the server was
restarted since you copied it — the token is regenerated fresh every time
the server starts (unless you pinned one with `--ws-token`), so a token from
an earlier run will not work. Re-copy it from the server's current log
output.

**Origin refused.** Only relevant if the server was started with one or
more `--ws-allow-origin` flags. The comparison is exact-string and
case-sensitive against the page's actual origin (scheme + host + port) — if
the console is served from a different origin than what's on the allowlist
(including a different port, or `http://` vs `https://`), the handshake is
rejected. Add the console's exact origin to the allowlist, or drop
`--ws-allow-origin` if you're relying on the token alone.

**"the server does not have a screen called ... in its configuration."**
This is what the console reports when the server answers `EUNK`
(`kMsgEUnknown`, `src/lib/barrier/protocol_types.cpp:52`) — the screen name
you entered in the connect form isn't in the server's `section: screens`
block (`web/src/protocol/session.ts:221-226`). Screen names are
case-sensitive and must match exactly; add the name to the server's config
(or fix the typo in the form) and reconnect.

**Version mismatch.** The console refuses to talk to a server whose
protocol version is *older* than the one it speaks, rather than trying to
negotiate down — an older server sends message shapes the console doesn't
special-case (`web/src/protocol/session.ts:127-139`). You'll see a fatal
error naming both versions, e.g. "server speaks protocol 1.4, which is
older than 1.6; upgrade the server." Rebuild `barriers` from this repository
so both sides speak the same protocol revision. A server that is *newer*
and sends `EICV` (`kMsgEIncompatible`) is reported the same way, from the
other direction.

**"already in use on this server."** A different client is already
connected under that screen name (`kMsgEBusy` / `EBSY`). Disconnect the
other client first, or connect under a different configured screen name.
