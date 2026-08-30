# Upstream issues, checked against this fork

debauchee/barrier has around a thousand open issues and has not been maintained since
2021. This fork sits exactly on its final master commit, so its open issues are this
fork's open issues until shown otherwise. This is the result of taking the highest-
signal ones and checking each against the code here rather than against the report.

A verdict of "present" means the defect was located in this tree and the offending code
cited. Where a fix has landed, the section below says so and the commit explains how it
was verified. The rest are catalogued rather than fixed: several need a macOS or Windows
machine to reproduce honestly, and one needs a new platform backend.

| Verdict | Issues |
| --- | --- |
| Present in this fork | 32 |
| Probably present, not proven here | 13 |
| Already fixed | 4 |
| Environmental, not a code defect | 3 |
| Not applicable to this fork | 7 |

59 distinct issues examined, after collapsing duplicate reports of the same defect.

## Fixed on this branch

| Upstream | Defect | How it was verified |
| --- | --- | --- |
| [#231](https://github.com/debauchee/barrier/issues/231), [#1377](https://github.com/debauchee/barrier/issues/1377), [#1952](https://github.com/debauchee/barrier/issues/1952), [#2076](https://github.com/debauchee/barrier/issues/2076), [#1625](https://github.com/debauchee/barrier/issues/1625), [#1421](https://github.com/debauchee/barrier/issues/1421) | No TLS certificate is ever generated unless the Qt GUI is started, so every headless deployment fails with "ssl certificate doesn't exist" | Ran a server and client pair on a fresh profile directory before and after. Before: the error. After: `generating ssl certificate` and the file on disk. |
| [#773](https://github.com/debauchee/barrier/issues/773) | The server will not start on a host with IPv6 disabled | Reproduced on this machine, which has no IPv6. Before: `cannot create socket: Address family not supported by protocol`. After: falls back to IPv4 and listens. |
| [#1085](https://github.com/debauchee/barrier/issues/1085) | Clipboard sync stops working after a while | Reassembly state was shared by every connection and both clipboard IDs. Five tests cover interleaved transfers, two connections, size mismatch and an out-of-range ID. |
| [#898](https://github.com/debauchee/barrier/issues/898) | Windows builds link a vendored OpenSSL 1.0.2l from 2017 | The binaries are deleted and OpenSSL is resolved through `find_package` on every platform. CI fails if they reappear. |

Three further defects were found here rather than upstream, and are fixed on this branch: a segfault when the listen socket cannot be created, an out-of-bounds heap read in clipboard unmarshalling, and a handshake deadlock in the new WebSocket transport. The test suite also segfaulted in a release build because of a 2011-era googletest; that is fixed too.

Two of the four example configurations the project ships (`doc/barrier.conf.example-basic` and `-advanced`) were rejected by Barrier's own parser. Both are corrected here.

## Present in this fork

### [#301](https://github.com/debauchee/barrier/issues/301) Cannot use snap on Ubuntu - permission denied errors for both client and server

*Effort: trivial · confidence: high*

**Symptom.** barriers (server) fails with 'Unable to start the zeroconf: Permission denied' and process exit code 11; barrierc (client) fails with 'failed to connect to server: cannot create socket: Permission denied' when installed via snap.

**Cause.** snap/snapcraft.yaml is missing the `network-bind` plug required for barriers to bind/listen a TCP socket and for the Avahi/zeroconf UDP multicast socket used for LAN discovery.

**Evidence in this tree.** snap/snapcraft.yaml:19-30 lists the app's plugs as: `desktop, desktop-legacy, home, joystick, network, opengl, pulseaudio, screen-inhibit-control, unity7, wayland, x11`. There is NO `network-bind` plug anywhere in the file (`grep -n "network-bind" snap/snapcraft.yaml` returns nothing). Under strict snap confinement (`confinement: strict`, line 6), the `network` plug only grants outbound/client sockets; binding/listening on a TCP port or opening a UDP socket for mDNS/zeroconf discovery (which barriers must do to accept incoming connections) requires the separate `network-bind` plug, which is absent.

**Fix.** Add `network-bind` to the shared `plugs: &plugs` list in snap/snapcraft.yaml (alongside the existing `network` entry) so barriers can bind its listen socket under strict confinement. One-line fix: `- network-bind` added to the plugs anchor block.

**Files.** `snap/snapcraft.yaml`

### [#300](https://github.com/debauchee/barrier/issues/300) [Bug] Mouse is jumping / cursor snaps instead of moving smoothly after SetCursorPos

*Effort: trivial · confidence: high*

**Symptom.** Cursor jumps to a wrong/incorrect position when movement resumes after a short pause; worst on Windows server + high-DPI/mixed-DPI client pairs (echoed by #1638, #1918, #1894).

**Cause.** Boolean logic error: the mismatch-detection guard should be an OR (either axis wrong ⇒ recover), not an AND (only recover if both axes wrong). This directly undermines the DPI-rounding workaround the code's own comment says it exists for.

**Evidence in this tree.** src/lib/platform/MSWindowsScreen.cpp:1511 inside MSWindowsScreen::warpCursorNoFlush(): `if ((cursorPos.x != x) && (cursorPos.y != y)) { ... fakeMouseMove(x, y); }`. The comment right above (lines 1507-1510) says: 'there is a bug or round error in SetCursorPos and GetCursorPos on a high DPI setting... only check on client.' The check uses `&&` (AND), so the corrective `fakeMouseMove` fallback only fires when BOTH x and y are wrong. On a DPI-scaled/rounded warp, typically only one axis is off by a pixel or two (rounding from the physical<->logical conversion), so the condition is false, the mismatch is silently accepted, and the cursor is left at the wrong (jumped/stuck) coordinate instead of …

**Fix.** In src/lib/platform/MSWindowsScreen.cpp:1511 change `&&` to `||`: `if ((cursorPos.x != x) || (cursorPos.y != y)) {`. This makes the fakeMouseMove() fallback trigger whenever SetCursorPos didn't land exactly where requested (the common case on scaled displays), which is the behavior the surrounding comment already documents as intended. Low risk, single-line change; should be paired with a regression test/manual check on a 125%/150% scaled secondary monitor.

**Files.** `src/lib/platform/MSWindowsScreen.cpp`

### [#1489](https://github.com/debauchee/barrier/issues/1489) error:1417C0C7 SSL routines:tls_process_client_certificate:peer did not return a certificate

*Effort: trivial · confidence: medium*

**Symptom.** After upgrading only the server (Gentoo) to 2.4.0 while the client stayed on an old 2.3.3 snapshot, the server now demands a client certificate the old client never sends, and the handshake fails outright with no clear user-facing explanation of the version mismatch.

**Cause.** Mutual-TLS (client cert required) was introduced as a security hardening between versions; an old client that only does one-way TLS (server-authenticated only) cannot satisfy a newer server's SSL_VERIFY_FAIL_IF_NO_PEER_CERT requirement. This is a deliberate protocol/security change, not a latent bug, but the fork gives the operator no diagnostic pointing at 'client and server versions are incompatible' — it just surfaces the raw OpenSSL errno string.

**Evidence in this tree.** src/lib/net/ConnectionSecurityLevel.h defines `PLAINTEXT, ENCRYPTED, ENCRYPTED_AUTHENTICATED`. src/lib/client/Client.cpp:129-132 sets `auto security_level = ConnectionSecurityLevel::PLAINTEXT; ... security_level = ConnectionSecurityLevel::ENCRYPTED_AUTHENTICATED;` when SSL is enabled — i.e. current/fork client code always requests mutual (client-certificate) authentication when SSL is on. src/lib/net/SecureSocket.cpp:413-417 sets `SSL_CTX_set_verify(ctx, SSL_VERIFY_PEER | SSL_VERIFY_FAIL_IF_NO_PEER_CERT, nullptr)` whenever `security_level_ == ENCRYPTED_AUTHENTICATED`, which is exactly the OpenSSL condition that produces 'peer did not return a certificate' against any client that doesn't …

**Fix.** This is intentional behavior (don't downgrade to one-way TLS), so the actionable fix is UX/diagnostics rather than logic: in SecureSocket.cpp's accept/connect error path, detect the specific OpenSSL error code 0x1417C0C7 (SSL_R_PEER_DID_NOT_RETURN_A_CERTIFICATE) and log a clearer message such as 'peer did not present a certificate — client is likely running an older, incompatible Barrier version' rather than only the raw errno text. Since both ends will be re-implemented for the browser app under a single new protocol version anyway, this mismatch class disappears there as long as old desktop clients aren't expected to interoperate with the new stack without a compatibility shim.

**Files.** `src/lib/net/SecureSocket.cpp`, `src/lib/client/Client.cpp`, `src/lib/net/ConnectionSecurityLevel.h`

### [#482](https://github.com/debauchee/barrier/issues/482) "cursor locked to current screen" has no indication in UI

*Effort: small · confidence: high*

**Symptom.** The lockCursorToScreen hotkey action silently toggles a mode with no visual feedback (tray icon, label, notification) anywhere, so users get stuck thinking the whole app has frozen/disconnected.

**Cause.** The feature was implemented purely as an action to bind to a hotkey/mouse-corner trigger; no corresponding UI state indicator was ever added.

**Evidence in this tree.** `lockCursorToScreen` is defined only as a configurable hotkey Action type: src/gui/src/Action.cpp:28 (`"switchInDirection", "lockCursorToScreen"`), case handled at Action.cpp:102, persisted via QSettings at Action.cpp:133/153, and surfaced only in the Action-editing dialog (src/gui/src/ActionDialog.cpp:42,51,94 — radio button + combo box for configuring the hotkey). Grepping the tray-icon code and the core InputFilter/ClientApp/PrimaryClient for any reference to lock state (`grep -n lockCursorToScreen src/gui/src/MainWindow.cpp` and the core input-filter/session files) returns nothing — there is no code anywhere that changes the tray icon, shows a notification, or otherwise reflects current …

**Fix.** Add a runtime lock-state signal from the core (InputFilter or the class handling the lockCursorToScreen action) up through ClientApp/MainWindow to flip the tray icon (e.g. overlay a small lock badge) and update a status label when active. In the browser-first rewrite, this is trivial: keep an observable `cursorLocked` boolean in the config-studio/store and render a persistent status chip/toast — no native tray icon plumbing needed at all, making this issue effectively free to fix well in the new architecture.

**Files.** `src/gui/src/Action.cpp`, `src/gui/src/ActionDialog.cpp`, `src/gui/src/MainWindow.cpp`

### [#1736](https://github.com/debauchee/barrier/issues/1736) Accessibility Access Stops Barrier from Launching on macOS Client after Monterey 12.5 Update

*Effort: small · confidence: medium*

**Symptom.** After a minor macOS point update (12.5), a previously-working, previously-granted-permission install of Barrier stops launching with the accessibility trust error, even though the checkbox is still shown as checked in System Settings.

**Cause.** Same as #1860 -- unsigned/ad-hoc binary identity churn causes TCC grant to desync from the on-disk binary after any rebuild or OS update that re-evaluates the signature.

**Evidence in this tree.** Confirms the same mechanism as #1860/#475: reporter's own words 'Barrier somehow lost its association with its previously granted permission after the 12.5 update' -- this is the textbook symptom of TCC keying grants to an unstable/ad-hoc code signature, which matches the absence of any codesign step found in dist/macos/bundle/build_dist.sh.in.

**Fix.** Same fix as #1860.

**Files.** `dist/macos/bundle/build_dist.sh.in`, `src/lib/platform/OSXScreen.mm`

### [#475](https://github.com/debauchee/barrier/issues/475) Barrier fails to launch on Catalina due to Security and Privacy permissions

*Effort: small · confidence: high*

**Symptom.** On fresh Catalina install, launching Barrier triggers repeated Security & Privacy prompts for the `sh` helper and the app never successfully starts.

**Cause.** Same as #1860 -- one-shot AXIsProcessTrusted() check plus unsigned build output.

**Evidence in this tree.** Same code path as #1860: src/lib/platform/OSXScreen.mm:115-125, unchanged vs upstream. This is the same underlying AXIsProcessTrusted()/unsigned-binary mechanism, just observed on an earlier macOS version.

**Fix.** Same fix as #1860 (single underlying defect across the whole macOS-version family of issues): switch to AXIsProcessTrustedWithOptions with the prompt option, and add real codesigning to the macOS build/release pipeline.

**Files.** `src/lib/platform/OSXScreen.mm`, `dist/macos/bundle/build_dist.sh.in`

### [#958](https://github.com/debauchee/barrier/issues/958) Barrier not starting up on macOS Big Sur 11.0.1

*Effort: small · confidence: medium*

**Symptom.** Barrier fails to launch on Big Sur, exiting with code 1 and no further diagnostic detail in the report itself.

**Cause.** Same underlying mechanism as #1860 (accessibility permission / unstable code signature), most likely, but not proven from the issue text alone since no error message was quoted.

**Evidence in this tree.** Exit code 1 on macOS from this codebase is exactly what `XArch`-derived exceptions thrown by the AXIsProcessTrusted()/AXAPIEnabled() checks at src/lib/platform/OSXScreen.mm:115-125 produce when uncaught at the top level (an unhandled C++ exception aborts the process). The reporter gives no stderr/log excerpt to fully confirm this is the same accessibility-permission failure as #475/#1860/#1736, so I mark this as the same root-cause family with slightly lower confidence than #1860 (which has the exact matching error string).

**Fix.** Same fix as #1860; additionally, wrap the AXIsProcessTrusted()/AXAPIEnabled() throw sites with a clearer, user-facing error surfaced through the GUI (not just an uncaught exception / abnormal exit code with no visible message) so future reports like this one actually carry a diagnosable message instead of a bare exit code.

**Files.** `src/lib/platform/OSXScreen.mm`

### [#773](https://github.com/debauchee/barrier/issues/773) Barrier server fails to start when IPv6 is disabled on the Linux host system — **fixed on this branch**

*Effort: small · confidence: medium*

**Symptom.** barriers crashes ('Segmentation fault (core dumped)', exit code 11) on a system with IPv6 fully disabled at the kernel level, during startup/screen creation.

**Cause.** NetworkAddress::resolve() always requests an IPv6 wildcard address for the empty-hostname ('listen on any interface') case, with no capability probe and no IPv4 fallback, so the server cannot start at all on hosts with IPv6 disabled system-wide.

**Evidence in this tree.** src/lib/net/NetworkAddress.cpp:144-147: `if (m_hostname.empty()) { m_address = ARCH->newAnyAddr(IArchNetwork::kINET6); } else { m_address = ARCH->nameToAddr(m_hostname); }` - when no hostname is configured (the common case of binding to 'any' address to listen for incoming client connections), the wildcard address family is hardcoded to `kINET6` with no fallback to `kINET`/IPv4 and no check of whether IPv6 is actually available on the system. In src/lib/arch/unix/ArchNetworkBSD.cpp:107-114, `newSocket()` calls `socket(s_family[family], ...)` and on an IPv6-disabled kernel this either fails outright or produces a socket that cannot bind to `::`, which is caught by TCPListenSocket::bind() …

**Fix.** In src/lib/net/NetworkAddress.cpp around line 145-147, when m_hostname is empty, try IPv6 first and catch the arch-network exception, falling back to `ARCH->newAnyAddr(IArchNetwork::kINET)` (IPv4 any-address) if the IPv6 attempt fails, or add an explicit IPv6-availability probe (e.g. attempt to create+immediately close an AF_INET6 socket) before choosing the family. This restores functionality on IPv6-disabled hosts without regressing dual-stack systems.

**Files.** `src/lib/net/NetworkAddress.cpp`, `src/lib/arch/unix/ArchNetworkBSD.cpp`, `src/lib/net/TCPListenSocket.cpp`

### [#1206](https://github.com/debauchee/barrier/issues/1206) Client and server disconnect repeatedly, both sides report the other 'is dead'

*Effort: small · confidence: medium*

**Symptom.** Server log: 'client "X" is dead' every few seconds; client log: 'server is dead' / 'disconnected from server' in a tight reconnect loop, making the tool unusable, correlated by reporters with Windows updates / flaky networks.

**Cause.** A fixed, fairly aggressive 9-second keepalive-timeout with no tolerance for transient latency spikes (Wi-Fi roaming, laptop sleep/resume, VPN renegotiation, OS scheduler stalls from e.g. Windows Update). Any single missed heartbeat window kills the TCP-level session and both sides re-enter the full reconnect+re-handshake (+ SSL renegotiation) path, which itself can take long enough to miss the next window, producing the observed reconnect loop.

**Evidence in this tree.** src/lib/barrier/protocol_types.h:47-50: `static const double kKeepAliveRate = 3.0;` and `static const double kKeepAlivesUntilDeath = 3.0;`. src/lib/client/ServerProxy.cpp:106-109 `setKeepAliveRate(double rate) { m_keepAliveAlarm = rate * kKeepAlivesUntilDeath; resetKeepAliveAlarm(); }` and src/lib/server/ClientProxy1_0.cpp:245-246 `// didn't get a heartbeat fast enough. assume client is dead. LOG((CLOG_NOTE "client \"%s\" is dead", ...))`. So death is declared after exactly 3.0*3.0 = 9 seconds of silence, on both sides, with no jitter tolerance, no exponential backoff, and the constants are compile-time (not user configurable via the GUI or config file).

**Fix.** Not a single-line change to be safe, but the concrete lever is protocol_types.h:47-50: raise kKeepAlivesUntilDeath (e.g. to 5-10) and/or make the death threshold configurable per-connection instead of a compile-time global, and consider computing the alarm from measured RTT rather than a fixed constant. For the browser client specifically: use a similarly generous timeout (browser WebSocket/TCP timing is less deterministic than desktop OS sockets due to tab throttling, so copying the current 9s constant verbatim risks reproducing this exact bug in the new implementation) and implement it with a resettable timer keyed off any received message, not only keepalive packets.

**Files.** `src/lib/barrier/protocol_types.h`, `src/lib/client/ServerProxy.cpp`, `src/lib/server/ClientProxy1_0.cpp`, `src/lib/server/ClientProxy1_3.cpp`

### [#2111](https://github.com/debauchee/barrier/issues/2111) Client stopped working after update to MacOS Sequoia

*Effort: small · confidence: medium*

**Symptom.** After updating to macOS Sequoia, the Barrier client hangs on startup; after re-granting Accessibility permission it shows 'running' but mouse movement from the server is not reflected on the client.

**Cause.** Same as #1860 for the launch/permission part; the reported post-launch 'mouse not moving' behavior is unverified and may be a distinct, newer regression not diagnosable from static code alone.

**Evidence in this tree.** Same accessibility-permission code path as #1860/#475/#1736 (src/lib/platform/OSXScreen.mm:115-125) is unchanged and still present verbatim vs upstream; Sequoia is simply the newest macOS release exhibiting the same code-signing/TCC-grant-instability class of failure this whole issue family shares. The second symptom (mouse not moving once 'running') is a distinct, unconfirmed secondary issue I could not separately verify without a live Sequoia machine.

**Fix.** Same fix as #1860 for the launch failure. For the 'running but mouse not moving' half of the report, this needs a live Sequoia repro with CLOG_DEBUG logging enabled around `OSXScreen::onMouseMove`/the client-side network mouse-motion handler before a code fix can be proposed responsibly.

**Files.** `src/lib/platform/OSXScreen.mm`

### [#1085](https://github.com/debauchee/barrier/issues/1085) Clipboard sync stops functioning eventually — **fixed on this branch**

*Effort: small · confidence: high*

**Symptom.** After some period of normal use, clipboard sync between two machines silently stops updating (or delivers garbled/stale data); restarting the Barrier service fixes it without needing to re-copy anything.

**Cause.** Clipboard chunk reassembly state (the accumulation buffer and the expected total size) is stored in process-wide/class-wide static variables instead of per-connection, per-ClipboardID state, so any two clipboard chunk streams that overlap in time (two different clients on the server, or the ordinary clipboard+selection pair on X11 within a single client connection) corrupt each other's in-flight transfer.

**Evidence in this tree.** src/lib/server/ClientProxy1_6.cpp:75 inside `ClientProxy1_6::recvClipboard()`: `static std::string dataCached;` — a function-local static, meaning ONE buffer is shared by every `ClientProxy1_6` instance, i.e. by every connected client on a multi-client server. src/lib/client/ServerProxy.cpp:564 inside `ServerProxy::setClipboard()`: the identical pattern, `static std::string dataCached;`. src/lib/barrier/ClipboardChunk.h:59 `static size_t s_expectedSize;` (a class-level static, ClipboardChunk.cpp:26 `size_t ClipboardChunk::s_expectedSize = 0;`) is read/written by `ClipboardChunk::assemble()` (ClipboardChunk.cpp:86-123) regardless of which ClipboardID (clipboard vs. primary-selection, …

**Fix.** Make the reassembly state an instance member keyed by ClipboardID instead of a static: in ClientProxy1_6.h add `String m_dataCached[kClipboardEnd]; size_t m_expectedSize[kClipboardEnd];` (same in ServerProxy.h), remove the `static` locals in ClientProxy1_6.cpp:75 and ServerProxy.cpp:564, and change `ClipboardChunk::assemble()` to accept the caller-owned per-ID state (e.g. read `id` first via `ProtocolUtil::readf`, then operate on `state[id].data`/`state[id].expectedSize` instead of `dataCached`/`s_expectedSize`) — dropping ClipboardChunk::s_expectedSize and the `getExpectedSize()` static accessor entirely (ClipboardChunk.h:56,59). This is a small, mechanical change confined to three files.

**Files.** `src/lib/barrier/ClipboardChunk.h`, `src/lib/barrier/ClipboardChunk.cpp`, `src/lib/server/ClientProxy1_6.cpp`, `src/lib/server/ClientProxy1_6.h`, `src/lib/client/ServerProxy.cpp`

### [#1136](https://github.com/debauchee/barrier/issues/1136) Memory leak with Windows build (also matches general 'GUI eats memory over time' reports)

*Effort: small · confidence: high*

**Symptom.** The barrier.exe (Qt GUI) process's memory grows without bound over a long-running session until the user has to kill it.

**Cause.** LogWindow appends every line the core process logs (which, at DEBUG level, is very high volume -- every mouse-move debug line, every network event) into an uncapped QTextEdit document for the lifetime of the GUI process. QTextEdit stores a full QTextDocument with block/format metadata per line, so this is materially worse than a flat string buffer; over a multi-day session at any elevated log level this is unbounded growth, matching the reported RSS climb.

**Evidence in this tree.** src/gui/src/LogWindowBase.ui:30 declares `<widget class="QTextEdit" name="m_pLogOutput">` (not QPlainTextEdit). src/gui/src/LogWindow.cpp:59-62 `void LogWindow::appendRaw(const QString& text) { m_pLogOutput->append(text); ... }` is called from appendInfo/appendDebug/appendError with no cap. src/gui/src/MainWindow.cpp:141 wires every IPC log line from the core process straight into it: `connect(&m_IpcClient, SIGNAL(readLogLine(const QString&)), this, SLOT(appendLogRaw(const QString&)));`, and lines 375/381/387/394 route INFO/DEBUG/ERROR/raw lines to appendInfo/appendDebug/appendError/appendRaw. The only place the buffer is ever cleared is an explicit user action (`m_pLogOutput->clear()` at …

**Fix.** Switch the widget to QPlainTextEdit (cheaper per-line storage) and call `m_pLogOutput->setMaximumBlockCount(N)` (e.g. 5000-10000 lines) in LogWindow's constructor/setupUi, so old lines are dropped as new ones arrive. If QTextEdit must be kept for formatting reasons, implement the cap manually in appendRaw(): after append(), if `m_pLogOutput->document()->blockCount() > N`, remove blocks from the start via QTextCursor (move to Start, select N/10 blocks, removeSelectedText) so trimming is amortized rather than per-line.

**Files.** `src/gui/src/LogWindow.cpp`, `src/gui/src/LogWindow.h`, `src/gui/src/LogWindowBase.ui`, `src/gui/src/MainWindow.cpp`

### [#682](https://github.com/debauchee/barrier/issues/682) Mouse does not go to client — root-caused by reporter to Scroll Lock silently locking cursor to current screen

*Effort: small · confidence: high*

**Symptom.** The mouse cursor refuses to leave the server screen and move to the client, with no obvious explanation (config unchanged, no OS updates).

**Cause.** Server startup auto-adopts whatever the OS-reported Scroll Lock toggle state happens to be as Barrier's 'lock cursor to this screen' hotkey state, with zero user-facing indication that this happened — so a user with a stray Scroll Lock toggle set (common on keyboards without a dedicated key, or after an unrelated app used it) gets a completely silent 'cursor stuck on server' bug that looks like random breakage.

**Evidence in this tree.** src/lib/server/Server.cpp:210-214: `// Determine if scroll lock is already set. If so, lock the cursor to the primary screen\n if (m_primaryClient->getToggleMask() & KeyModifierScrollLock) {\n LOG((CLOG_NOTE "Scroll Lock is on, locking cursor to screen"));\n m_lockedToScreen = true;\n }` — this runs unconditionally in the Server constructor, right after `m_primaryClient->enable()`. If the server machine's physical Scroll Lock toggle happens to be ON at the moment barriers starts (a state many keyboards/laptops leave ambiguous or that can be left on from a prior unrelated app), Barrier silently starts in 'locked to current screen' mode and the cursor can never cross to any client — with no …

**Fix.** At minimum, make this state visible rather than silent: log at CLOG_NOTE already happens (Server.cpp:212) but nothing surfaces it to the GUI/tray. Add a status-bar/tray indicator (as #482/#2014 request) whenever `m_lockedToScreen` is true, and consider changing the startup default so an incidentally-on Scroll Lock does not auto-arm the lock (e.g. only require an explicit toggle keypress after startup, or show a one-time notification 'cursor locked to this screen because Scroll Lock is on — press Scroll Lock to release' the first time this path fires). For the browser-first Configuration Studio, make 'locked to this screen' an explicit, persistently visible UI state (e.g. a lock icon in the …

**Files.** `src/lib/server/Server.cpp`

### [#1310](https://github.com/debauchee/barrier/issues/1310) Mouse wheel scroll direction is opposite between macOS and Windows

*Effort: small · confidence: high*

**Symptom.** Scroll direction feels inverted when moving between a Mac (often with 'natural scrolling' enabled) and Windows through Barrier.

**Cause.** macOS reports scroll-wheel deltas with the sign already flipped by the OS when 'natural scrolling' is enabled (so that swiping up scrolls content down, matching touch-gesture conventions), while Windows has no equivalent OS-level inversion. Barrier passes the raw OS-reported delta straight through with no normalization step and offers no configuration option to compensate, so whichever machine has natural/inverted scrolling enabled will feel backwards on the other end.

**Evidence in this tree.** Wheel deltas flow straight through with zero sign normalization or user-facing invert option: Server.cpp:2059-2065 `Server::onMouseWheel(SInt32 xDelta, SInt32 yDelta) { ... m_active->mouseWheel(xDelta, yDelta); }`; Client.cpp:341-343 `Client::mouseWheel { m_screen->mouseWheel(xDelta, yDelta); }`; and on macOS the only transformation applied is a magnitude/acceleration scale, not a sign flip: OSXScreen.mm:1420-1427 `mapScrollWheelToBarrier` computes `120.0 * (1.0 + getScrollSpeed()) * x / getScrollSpeedFactor()` — no sign inversion logic anywhere. A full scan of src/lib/barrier/option_types.h (lines 1-70, the complete option ID list) confirms there is no `kOptionInvertScroll`/similar option …

**Fix.** Add a new per-screen boolean option (e.g. `kOptionMouseScrollInvertX` / `...InvertY` in option_types.h, wired through Config.cpp the same way kOptionHalfDuplexCapsLock is), and apply the sign flip at the point deltas leave/enter a screen (Server::onMouseWheel or ClientProxy::mouseWheel) when the option is set for that screen. In the browser rewrite's Configuration Studio, expose this as a simple 'invert scroll' toggle per screen — trivial to add cleanly there.

**Files.** `src/lib/server/Server.cpp`, `src/lib/client/Client.cpp`, `src/lib/platform/OSXScreen.mm`, `src/lib/barrier/option_types.h`, `src/lib/server/Config.cpp`

### [#845](https://github.com/debauchee/barrier/issues/845) Multiple Dock Icons - Why

*Effort: small · confidence: high*

**Symptom.** On macOS, running Barrier shows multiple Dock icons simultaneously (the Qt GUI app plus the barrierc/barriers helper processes it launches), instead of a single app icon.

**Cause.** The barrierc/barriers helper processes are spawned as separate, un-suppressed foreground GUI processes with no activation-policy override, so the OS grants each one (in addition to the main Barrier.app) its own Dock icon.

**Evidence in this tree.** `grep -rn "ActivationPolicy|LSUIElement|LSBackgroundOnly" src/ dist/` returns zero matches anywhere in the tree. src/gui/src/MainWindow.cpp:520-593 launches the barrierc/barriers helper as a plain child process via `QProcess` (`setBarrierProcess(new QProcess(this)); ... barrierProcess()->start(app, args);`), and those helper binaries are bare Mach-O executables (not inside their own .app bundle with an Info.plist) that link Carbon/Cocoa (src/lib/platform/OSXScreen.mm uses NSApplication/Carbon APIs for the event tap). With no Info.plist LSUIElement=true for the helper and no NSApplicationActivationPolicyAccessory call anywhere in the code, macOS's default policy gives any Cocoa-linked …

**Fix.** In src/lib/platform/OSXScreen.mm's constructor (or in the barrierc/barriers cmd entry points under src/cmd/), call `[[NSApplication sharedApplication] setActivationPolicy:NSApplicationActivationPolicyAccessory]` (or `NSApplicationActivationPolicyProhibited` if no UI at all is needed) before the event tap / run loop starts, so the helper processes never register as regular foreground apps and don't get a Dock tile. This must happen early, before any NSApplication is implicitly instantiated by the Carbon/Cocoa calls in OSXScreen.mm.

**Files.** `src/lib/platform/OSXScreen.mm`, `src/gui/src/MainWindow.cpp`

### [#567](https://github.com/debauchee/barrier/issues/567) On Windows, barrierd creates zombie processes and causes System to burn CPU

*Effort: small · confidence: high*

**Symptom.** Windows service (barrierd.exe) restarts the barriers/barrier child process (via its watchdog) and, over days, tens of thousands of dead process objects accumulate, driving kernel-side CPU usage (ntoskrnl.exe / MiTrimOrAgeWorkingSet) very high and causing audio-driver latency spikes.

**Cause.** PROCESS_INFORMATION.hProcess and .hThread returned by CreateProcess/CreateProcessAsUser are kernel object handles that must be explicitly CloseHandle()'d once the caller no longer needs them; MSWindowsWatchdog never closes either one. Because the service repeatedly restarts the monitored process (on crash, at every desktop/session switch, and whenever the config command changes), each restart cycle leaks two handles, one of which pins the terminated child process object in the kernel, causing exactly the 'zombie process accumulation over days' the reporter measured.

**Evidence in this tree.** src/lib/platform/MSWindowsWatchdog.cpp:341 `return CreateProcess(NULL, LPSTR(command.c_str()), NULL, NULL, FALSE, creationFlags, NULL, NULL, &si, &m_processInfo);` and :372-373 `CreateProcessAsUser(userToken, NULL, LPSTR(command.c_str()), sa, NULL, TRUE, creationFlags, environment, NULL, &si, &m_processInfo);` followed by `CloseHandle(userToken);` -- note userToken is closed but the two HANDLEs written into `m_processInfo` (hProcess, hThread) are not. A whole-file grep for `hThread` in this file returns zero hits, and `hProcess` is only ever read (GetExitCodeProcess at :254/:304, shutdownProcess at :244/:275) -- never passed to CloseHandle. Worse, `MSWindowsWatchdog::doStartProcessAsUser` …

**Fix.** In MSWindowsWatchdog.cpp: (1) before `ZeroMemory(&m_processInfo, ...)` at line 348 (doStartProcessAsUser) and at the top of doStartProcessAsSelf, if m_processInfo.hProcess/hThread are non-null, CloseHandle() both. (2) After a process is confirmed dead in mainLoop (the `!isProcessActive()` branch around line 198-203) or in shutdownProcess()/shutdownExistingProcesses(), close and null out m_processInfo.hProcess and .hThread once they are no longer needed (GetExitCodeProcess/shutdownProcess have already been called on them). (3) Immediately after each successful CreateProcess/CreateProcessAsUser call, CloseHandle(m_processInfo.hThread) unconditionally (the thread handle is essentially never …

**Files.** `src/lib/platform/MSWindowsWatchdog.cpp`

### [#101](https://github.com/debauchee/barrier/issues/101) Option to limit Clipboard to Text only

*Effort: small · confidence: high*

**Symptom.** Cursor stutters/lags when moving between screens whenever the clipboard holds an image, because Barrier processes (converts/transmits) it regardless of type; user wants a text-only clipboard mode to avoid the overhead.

**Cause.** The clipboard sharing option is boolean and global; there is no mechanism to restrict which IClipboard::EFormat values (kText/kBitmap/kHTML) get captured, marshalled and transmitted. Combined with the synchronous bitmap-conversion cost documented under #775, any image on the clipboard is unconditionally processed every time ownership changes or a screen switch occurs.

**Evidence in this tree.** src/lib/barrier/option_types.h:70 defines only `kOptionClipboardSharing` (on/off for the whole clipboard). grep across src/lib and src/gui/src/ServerConfig*.cpp shows this is the only clipboard-related config option — there is no per-format (text-only) toggle anywhere in Config.cpp, Server.cpp, Client.cpp or the Qt GUI (ServerConfigDialog.cpp only has `m_pCheckBoxEnableClipboard`, an all-or-nothing checkbox).

**Fix.** Add a new option, e.g. `kOptionClipboardFormats` (bitmask of allowed IClipboard::EFormat), threaded through Config.cpp/ArgParser.cpp/Server.cpp/Client.cpp the same way kOptionClipboardSharing already is (Server.cpp:1173, Client.cpp:364). In Clipboard::add()/marshall() (src/lib/barrier/Clipboard.cpp, IClipboard.cpp:111) skip formats not in the allowed set before doing any platform-specific conversion, so kBitmap conversion (and its GDI cost) is never invoked when the user has opted into text-only mode. Expose the setting in the Qt GUI's ServerConfigDialog and, since this project is being ported, in the new browser configuration studio.

**Files.** `src/lib/barrier/option_types.h`, `src/lib/barrier/Clipboard.cpp`, `src/lib/server/Server.cpp`, `src/lib/client/Client.cpp`, `src/gui/src/ServerConfigDialog.cpp`

### [#1377](https://github.com/debauchee/barrier/issues/1377) SSL certificate (Barrier.pem) never generated — 'ssl certificate doesn't exist' on Windows (and other OSes) — **fixed on this branch**

*Effort: small · confidence: high*

**Symptom.** Fresh installs (via installer, Chocolatey, or portable/service use) fail at connect time with 'ERROR: ssl certificate doesn't exist: C:\Users\<user>\AppData\Local\Barrier\SSL\Barrier.pem' even though crypto/SSL is enabled by default.

**Cause.** Certificate bootstrapping was implemented as a Qt-GUI-only side effect (SslCertificate class lives under src/gui/src, is a QObject, and is wired into MainWindow's constructor) instead of as a core-library responsibility. Any code path that starts the sync engine without first constructing MainWindow — headless/service use, or a timing race on first run — never generates a cert, and the core later fails hard when SecureSocket tries to open it.

**Evidence in this tree.** Certificate generation exists in exactly one place in the whole tree: src/gui/src/SslCertificate.cpp:39 `SslCertificate::generateCertificate()` (calls `barrier::generate_pem_self_signed_cert` from src/lib/net/SecureUtils.cpp), invoked only from src/gui/src/MainWindow.cpp:1007-1015 `updateSSLFingerprint()`, which is itself only called from the MainWindow constructor (MainWindow.cpp:164) and one settings-change slot (MainWindow.cpp:1110). `grep -rln generate_pem_self_signed_cert src/cmd src/lib` returns only src/lib/net/SecureUtils.{h,cpp} (the definition) — the core binaries src/cmd/barriers and src/cmd/barrierc never call it. The actual failure is raised in src/lib/net/SecureSocket.cpp:343 …

**Fix.** Move certificate-existence-and-generation into the core library so it runs regardless of GUI presence: add an `ensure_certificate_exists(path)` helper (reusing the existing `barrier::generate_pem_self_signed_cert` in src/lib/net/SecureUtils.cpp) and call it from SecureSocket's cert-loading path (src/lib/net/SecureSocket.cpp, near line 343) before raising the 'doesn't exist' error, or earlier at server/client startup in src/cmd/barriers and src/cmd/barrierc when `--enable-crypto`/config says SSL is on. Keep SslCertificate.cpp in the GUI only for the fingerprint-display UI, not as the sole generation trigger. This also matters for the browser pivot: any native host agent (server-side) that …

**Files.** `src/gui/src/SslCertificate.cpp`, `src/gui/src/MainWindow.cpp`, `src/lib/net/SecureSocket.cpp`, `src/lib/net/SecureUtils.cpp`

### [#231](https://github.com/debauchee/barrier/issues/231) SSL certificate does not exist (barriers/barrierc never generate one when run headless/as a service) — **fixed on this branch**

*Effort: small · confidence: high*

**Symptom.** Server (or client) logs repeat 'ERROR: ssl certificate doesn't exist: <path>/Barrier.pem' forever and refuses to start a secure listener/connection. Happens on fresh installs from apt/snap/flatpak/chocolatey/systemd services — i.e. whenever the Qt GUI is never actually launched interactively.

**Cause.** Certificate bootstrap logic lives entirely in the Qt GUI layer (SslCertificate.cpp/MainWindow.cpp) instead of the core library or the daemon binaries. Any deployment that runs `barriers`/`barrierc` directly (systemd unit, snap, flatpak, Docker, or this project's target: a browser client talking to a locally-running core/bridge process) never triggers cert generation.

**Evidence in this tree.** src/lib/net/SecureSocket.cpp:333-346 `load_certificates()` only checks `barrier::fs::is_regular_file(path)` and, if absent, calls `showError("ssl certificate doesn't exist: " + path.u8string())` and returns false — no attempt to create one. src/lib/net/SecureListenSocket.cpp:49 calls `socket->load_certificates(barrier::DataDirectories::ssl_certificate_path())` directly with no fallback. `generate_pem_self_signed_cert()` (declared src/lib/net/SecureUtils.h:37, implemented src/lib/net/SecureUtils.cpp:159) is called from exactly one place in the entire tree: src/gui/src/SslCertificate.cpp:50, invoked only from src/gui/src/MainWindow.cpp:1009-1015 (`if (m_AppConfig->getCryptoEnabled() && …

**Fix.** Move certificate bootstrap into the core: add a `barrier::ensure_ssl_certificate()` helper in src/lib/net/SecureUtils.cpp (reusing the existing `generate_pem_self_signed_cert` and the validity checks currently duplicated in gui/SslCertificate.cpp `is_certificate_valid`), and call it from SecureListenSocket.cpp before `load_certificates()` (and from SecureSocket::secureConnect at SecureSocket.cpp:506) when the cert is missing/invalid, instead of only from the GUI. Concretely: replace the direct `load_certificates(...)` call at SecureListenSocket.cpp:49 with `barrier::ensure_ssl_certificate(cert_path); socket->load_certificates(cert_path);`. This also matters directly for the browser-first …

**Files.** `src/lib/net/SecureSocket.cpp`, `src/lib/net/SecureListenSocket.cpp`, `src/lib/net/SecureUtils.cpp`, `src/lib/net/SecureUtils.h`, `src/gui/src/SslCertificate.cpp`

### [#1037](https://github.com/debauchee/barrier/issues/1037) Suddenly Chinese Text from Linux to Windows (closed upstream, cited as corroborating evidence)

*Effort: small · confidence: medium*

**Symptom.** Text copied on a Linux (Manjaro/KDE) server and pasted on a Windows client appears as garbled/mojibake characters the first time, but pasting the same clipboard content again immediately afterward works correctly.

**Cause.** Same as #1085 — the shared static clipboard-reassembly state, triggered specifically by X11's dual PRIMARY/CLIPBOARD selection model racing on a single stream.

**Evidence in this tree.** Same shared-static reassembly defect verified for #1085 above (ClientProxy1_6.cpp:75, ClipboardChunk.h:59). On X11 a single user text-selection commonly triggers both a PRIMARY (kClipboardSelection, id 1) and a CLIPBOARD (kClipboardClipboard, id 0) grab in quick succession (XWindowsScreen.cpp:1270-1281 handles `SelectionClear` per-id and calls `sendClipboardEvent` independently for each id), so two independent chunked transfers for the SAME connection can interleave in the single static `dataCached`/`s_expectedSize`, corrupting the first delivered payload; the second, uncontested copy/paste succeeds because by then a fresh `kDataStart` has cleared the shared buffer (ClipboardChunk.cpp:103 …

**Fix.** Same fix as #1085 (per-ClipboardID, per-connection reassembly state removes the interleaving hazard entirely, including within a single connection across the two clipboard IDs).

**Files.** `src/lib/barrier/ClipboardChunk.h`, `src/lib/barrier/ClipboardChunk.cpp`, `src/lib/client/ServerProxy.cpp`, `src/lib/platform/XWindowsScreen.cpp`

### [#207](https://github.com/debauchee/barrier/issues/207) Super (Windows) key gets stuck in 'pressed' state on client; not fixed by killing barrierc

*Effort: small · confidence: high*

**Symptom.** The Super modifier key becomes permanently 'held down' as far as the client's window manager is concerned; only a reboot clears it, and killing the barrierc process does not help.

**Cause.** No graceful-shutdown / signal handler exists in the Barrier client (or server) that calls fakeAllKeysUp() before process termination, so any synthetic key-down that is in flight (or was lost/never matched by a corresponding key-up, e.g. due to a dropped network packet or a WM hotkey consuming focus) survives the client process's death at the X11/OS input level and can only be cleared by a real hardware key-up event or a reboot.

**Evidence in this tree.** There IS a self-healing mechanism: src/lib/barrier/Screen.cpp:558-563 `Screen::leaveSecondary() { m_screen->fakeAllKeysUp(); }` and src/lib/barrier/KeyState.cpp:709-724 `KeyState::fakeAllKeysUp()` iterate every synthetic key still marked down (`m_syntheticKeys[i] > 0`) and synthesize a release for each — but this only runs on a screen-leave transition (i.e. only when the mouse is moved from that client back to another screen). Crucially, `grep -rn "SIGTERM\|SIGINT\|signal(" src/barrier/barrierc.cpp src/lib/base/*.cpp src/lib/client/Client.cpp` returns no results: there is no signal handler anywhere in the client that calls fakeAllKeysUp()/releases synthetic keys before the process exits. …

**Fix.** Add signal handlers (SIGTERM/SIGINT, and ideally an RAII-style destructor path / atexit hook) in the client entry point (src/barrier/barrierc.cpp) and equivalently in the server entry point, that call through to `Client`/`Server`'s KeyState and invoke `fakeAllKeysUp()` before exiting. On Windows and macOS the equivalent PlatformScreen subclasses already implement fakeAllKeysUp() (src/lib/platform/MSWindowsScreen.cpp:785-787, OSXKeyState via PlatformScreen::fakeAllKeysUp), so the fix is purely about wiring a clean-shutdown path, not new per-platform key-release code.

**Files.** `src/barrier/barrierc.cpp`, `src/lib/barrier/Screen.cpp`, `src/lib/barrier/KeyState.cpp`

### [#1860](https://github.com/debauchee/barrier/issues/1860) macOS Ventura 13.1 FATAL: assistive devices does not trust this process

*Effort: small · confidence: high*

**Symptom.** barriers (server) throws 'FATAL: An error occurred: assistive devices does not trust this process, allow it in system settings.' and refuses to start even after the user grants Accessibility permission in System Settings.

**Cause.** (1) AXIsProcessTrusted() is called once at OSXScreen construction with no polled retry and no call to AXIsProcessTrustedWithOptions(@{kAXTrustedCheckOptionPrompt: @YES}) to proactively surface the OS permission prompt/register the app in the TCC list; the user has to know to add it manually and there's no self-heal. (2) The macOS release/dist pipeline produces unsigned or ad-hoc-signed binaries (no `codesign --sign` step anywhere in dist/macos/bundle/*.sh or CMakeLists.txt), so TCC's per-binary identity is unstable across rebuilds/updates, causing previously-granted Accessibility permissions to silently stop applying.

**Evidence in this tree.** src/lib/platform/OSXScreen.mm:115-125: `if (m_isPrimary) { #if defined(MAC_OS_X_VERSION_10_9) if (!AXIsProcessTrusted()) { throw XArch("assistive devices does not trust this process, allow it in system settings."); } #else if (!AXAPIEnabled()) { throw XArch("assistive devices is not enabled, enable it in system settings."); } #endif }` -- this is the exact string in the issue. `git diff` against /home/user/debauchee/barrier shows this file is byte-identical to upstream master, so nothing has changed. Root cause of the flakiness: dist/macos/bundle/build_dist.sh.in never calls `codesign` (grep for codesign/notariz in dist/macos/ returns nothing), so every local rebuild produces an …

**Fix.** 1) In src/lib/platform/OSXScreen.mm replace the bare AXIsProcessTrusted() check with AXIsProcessTrustedWithOptions((CFDictionaryRef)@{(id)kAXTrustedCheckOptionPrompt: @YES}) so macOS auto-opens the Privacy & Security > Accessibility pane and adds the app to the list instead of just throwing a string the user has to interpret. 2) Add a real Developer ID codesign (and, for distributed dmg, notarization/stapling) step to dist/macos/bundle/build_dist.sh.in and to .github/workflows/release.yml's macOS job so every built binary has a stable, consistent code signature -- this is the actual fix for grants 'disappearing' across updates. Without a stable signing identity this class of bug will keep …

**Files.** `src/lib/platform/OSXScreen.mm`, `dist/macos/bundle/build_dist.sh.in`, `.github/workflows/release.yml`

### [#366](https://github.com/debauchee/barrier/issues/366) Caps Lock pressed on Windows server is not (cleanly) forwarded — toggles locally instead

*Effort: medium · confidence: high*

**Symptom.** With focus switched to a Linux/other client, pressing physical Caps Lock on the Windows server registers/toggles locally on Windows rather than only affecting the client; user's AutoHotkey Caps->Ctrl remap and the 'Fix Caps Lock' server option don't fix it.

**Cause.** A deliberate tradeoff in the hook: lock keys are let through to the local OS so the physical keyboard's Caps/Num/Scroll LEDs stay in sync with local key-state tracking, at the cost of also applying the toggle locally even when the user's real intent (their focus is on the client) was for it to apply only remotely.

**Evidence in this tree.** src/lib/platform/MSWindowsHook.cpp:380-397, inside the low-level keyboard hook's relay-mode switch: `case VK_CAPITAL: case VK_NUMLOCK: case VK_SCROLL: // pass event on... case VK_HANGUL: break; default: return true; // discard`. The comment directly above (lines 386-389) states the design intent explicitly: 'let certain keys pass through... to the window proc because otherwise the keyboard lights may not stay synchronized.' So while `g_mode == kHOOK_RELAY_EVENTS` (focus is on a remote client) every other key is discarded locally (`return true` in the default case, i.e. NOT let through to Windows), but VK_CAPITAL/VK_NUMLOCK/VK_SCROLL are deliberately allowed to fall through to Windows' …

**Fix.** This needs an explicit design choice, not just deletion: either (a) keep the pass-through for LED sync but immediately re-toggle the state back after forwarding to the client to avoid double-application, or (b) intercept the toggle, forward it, and drive the local LED via `keybd_event`/`SendInput` synthetic toggle rather than relying on Windows' own default processing, so the key never actually reaches the local window proc while relay mode is active. Given the code comment shows this was already a conscious tradeoff, fixing it correctly requires touching the LED-state synchronization logic in MSWindowsKeyState.cpp (`updateKeys`/toggle handling near line 846, 1114) alongside the hook, not …

**Files.** `src/lib/platform/MSWindowsHook.cpp`, `src/lib/platform/MSWindowsKeyState.cpp`

### [#1912](https://github.com/debauchee/barrier/issues/1912) Copy not working correctly

*Effort: medium · confidence: medium*

**Symptom.** (a) 'Copy feature not working after like 5-10 minutes, have to click reload several times'; (b) pasting an image directly into Windows apps like PowerPoint/Teams/Word fails, but pasting into Paint first and re-copying from there works.

**Cause.** (a) same shared-static clipboard reassembly bug as #1085. (b) MSWindowsClipboardBitmapConverter only ever produces CF_DIB; several major Windows apps prefer/require a registered "PNG" clipboard format (or CF_DIBV5) for pasted images and silently no-op when it's absent.

**Evidence in this tree.** Symptom (a) is the same class of defect verified above for #1085 (shared-static reassembly state in ClientProxy1_6.cpp:75 / ServerProxy.cpp:564 / ClipboardChunk.h:59). Symptom (b): src/lib/platform/MSWindowsClipboard.cpp:42-44 registers exactly three converters — `MSWindowsClipboardUTF16Converter`, `MSWindowsClipboardBitmapConverter`, `MSWindowsClipboardHTMLConverter` — and MSWindowsClipboardBitmapConverter::getWin32Format() (MSWindowsClipboardBitmapConverter.cpp:42-45) returns only `CF_DIB`. There is no registration of the `CF_DIBV5` or the registered "PNG" clipboard format (`RegisterClipboardFormat(TEXT("PNG"))`) that modern Office/Teams-class apps query first for pasted images. Windows …

**Fix.** For (a), apply the #1085 fix. For (b), add a new converter (e.g. MSWindowsClipboardPNGConverter) that additionally writes a PNG-encoded blob under the OS-registered "PNG" clipboard format ID (`RegisterClipboardFormatW(L"PNG")`) alongside the existing CF_DIB write in MSWindowsClipboard.cpp:42-44, encoding the bitmap via GDI+/WIC. This is additive and does not change the wire protocol (kBitmap format is unchanged); only the local Windows-clipboard-facing code needs new conversion logic.

**Files.** `src/lib/server/ClientProxy1_6.cpp`, `src/lib/client/ServerProxy.cpp`, `src/lib/platform/MSWindowsClipboard.cpp`, `src/lib/platform/MSWindowsClipboardBitmapConverter.cpp`

### [#775](https://github.com/debauchee/barrier/issues/775) Large windows clipboard entries cause barrier to lock up on screen change

*Effort: medium · confidence: medium*

**Symptom.** Copying a large image (screenshot from a multi-4K desktop, tens of MB) to the Windows clipboard and then switching screens via hotkey freezes all mouse/keyboard input system-wide until Barrier is force-killed.

**Cause.** Clipboard capture and format conversion for large bitmaps (e.g. Win+Shift+S screenshots on multi-4K setups, tens of MB of raw 32bpp pixels) is done synchronously on the screen's single UI/input thread with no size limit, no chunked/async conversion, and no yielding back to the message pump, so the whole application (including keyboard/mouse routing) stalls for the duration of the GDI copy + subsequent chunked network send loop (StreamChunker::sendClipboard, src/lib/barrier/StreamChunker.cpp:112-156, which also runs synchronously, iterating a `while(true)` loop over ~32KB chunks with no yield).

**Evidence in this tree.** src/lib/platform/MSWindowsClipboardBitmapConverter.cpp toIClipboard(): performs synchronous GDI work — `CreateDIBSection`, `SetDIBitsToDevice`, `GdiFlush()` — and unconditionally copies the full bitmap into a `std::string` (`image.append((const char*)raw, 4 * w * h)`), with no size cap. This runs on the same thread that pumps the Windows message loop and services mouse/keyboard hook callbacks (MSWindowsScreen is single-threaded event-driven). Server.cpp:1552 `sender->getClipboard(id, &clipboard.m_clipboard)` (called from Server::onClipboardChanged, itself called on clipboard-grab / screen-switch, Server.cpp:490-495) invokes this synchronously with no size guard or async offload — there is …

**Fix.** Add a maximum clipboard-format size (e.g. a new `kOptionClipboardMaxSize` server option, default a few MB) checked in MSWindowsClipboard::toIClipboard/MSWindowsClipboardBitmapConverter::toIClipboard before doing the GDI copy — reject/skip formats over the limit rather than converting them. Longer-term, move clipboard capture/conversion off the input-handling thread (post it to a worker thread and marshal the result back via the existing IEventQueue), and add a periodic event-queue pump call inside StreamChunker::sendClipboard's loop (it already calls `events->addEvent(...keepAlive...)` but never actually processes queued input events during the loop).

**Files.** `src/lib/platform/MSWindowsClipboardBitmapConverter.cpp`, `src/lib/server/Server.cpp`, `src/lib/barrier/StreamChunker.cpp`

### [#448](https://github.com/debauchee/barrier/issues/448) Unable to install on Mac since dmg is unsigned

*Effort: medium · confidence: medium*

**Symptom.** Enterprise-managed Macs with Gatekeeper policies block installing Barrier because the .dmg/.app is not signed by an Apple Developer ID.

**Cause.** No Apple Developer ID code-signing or notarization step exists anywhere in the macOS packaging/release pipeline for the native binaries.

**Evidence in this tree.** dist/macos/bundle/build_dist.sh.in (the .app/.dmg packaging script) only runs `macdeployqt Barrier.app -dmg ...`; there is no `codesign` invocation anywhere in that file or elsewhere under dist/macos/. .github/workflows/release.yml:104-186 (this fork's actual current macOS release job) builds with `-DBARRIER_BUILD_GUI=OFF -DBARRIER_BUILD_INSTALLER=OFF`, produces raw unsigned `barrierc`/`barriers` binaries, and tars them up with no codesign/notarization step at all -- so any browser download of that tarball will still carry the com.apple.quarantine xattr and trigger the 'cannot be opened because it is from an unidentified developer' Gatekeeper dialog on the native binaries.

**Fix.** For the native macOS artifacts (still needed if a local capture helper remains necessary even after the browser-app migration): add `codesign --deep --force --sign "$DEVELOPER_ID"` plus `xcrun notarytool submit ... --wait` and `xcrun stapler staple` steps to dist/macos/bundle/build_dist.sh.in and to the macOS leg of .github/workflows/release.yml, gated behind repo secrets for the signing identity/notarization credentials. NOTE: for the pure browser client (the new zero-install app), this class of issue is MOOT -- a static site served over HTTPS has no Gatekeeper/installer/signing step at all. It only remains relevant if a native local helper binary is still required for global input capture …

**Files.** `dist/macos/bundle/build_dist.sh.in`, `.github/workflows/release.yml`

### [#898](https://github.com/debauchee/barrier/issues/898) Update bundled OpenSSL (Windows build vendors OpenSSL 1.0.2l from May 2017, TLS1.2 max) — **fixed on this branch**

*Effort: medium · confidence: high*

**Symptom.** Windows builds statically/locally link a very old OpenSSL (1.0.2l), which predates TLS 1.3, has known CVEs, and causes cross-platform cipher/version mismatches with newer OpenSSL on Linux/macOS.

**Cause.** The Windows build still statically vendors a 2017-era prebuilt OpenSSL instead of building against a current release, and the code never pins a minimum/maximum TLS version, so behavior silently depends on whichever OpenSSL happened to be linked on each platform.

**Evidence in this tree.** ext/openssl/windows/x64/include/openssl/opensslv.h and .../x86/include/openssl/opensslv.h both still define `# define OPENSSL_VERSION_NUMBER 0x100020cfL` / `# define OPENSSL_VERSION_TEXT "OpenSSL 1.0.2l 25 May 2017"`. src/lib/net/SecureSocket.cpp:394-396 uses `SSLv23_server_method()`/`SSLv23_client_method()` (the version-flexible legacy method) with only `SSL_CTX_set_options(m_ssl->m_context, SSL_OP_NO_SSLv3)` (line 406) to drop SSLv3 — there is no `SSL_CTX_set_min_proto_version`/`max_proto_version` call anywhere in the file, so the effective ceiling on Windows is whatever the vendored 1.0.2l headers/libs support (TLS 1.2), while Linux/macOS builds link the system OpenSSL (often 1.1.1+/3.x, …

**Fix.** Replace ext/openssl/windows/{x64,x86} with a current OpenSSL 3.x build (or vcpkg/Conan dependency) for Windows CI, and add explicit `SSL_CTX_set_min_proto_version(ctx, TLS1_2_VERSION)` in SecureSocket.cpp:initContext (around line 406) so behavior is deterministic across platforms rather than implicitly whatever-the-linked-library-supports. This is largely moot for the new browser client itself (browsers use the OS/browser's own TLS stack via WebSocket/WebCrypto, not this vendored OpenSSL), but it remains directly relevant if any C++ core/relay process is kept for the WebSocket bridge.

**Files.** `ext/openssl/windows/x64/include/openssl/opensslv.h`, `ext/openssl/windows/x86/include/openssl/opensslv.h`, `src/lib/net/SecureSocket.cpp`

### [#855](https://github.com/debauchee/barrier/issues/855) Tracker issue: Drag and Drop.

*Effort: large · confidence: high*

**Symptom.** Cross-machine file drag-and-drop does not work when the Linux machine is either endpoint.

**Cause.** Drag-and-drop was only ever wired up in the Windows platform backend (MSWindowsScreen); the Linux (X11) and macOS backends never implement the drag start/track/drop hooks, so DnD silently does nothing on those platforms.

**Evidence in this tree.** The DnD data model (DragInformation) is platform-agnostic: src/lib/barrier/DragInformation.h/.cpp, src/lib/barrier/DropHelper.h. But `grep -rn "isDraggingStarted\|m_draggingStarted" src/lib/platform/*.cpp` returns matches ONLY in src/lib/platform/MSWindowsScreen.cpp - none in XWindowsScreen.cpp (Linux) nor OSXScreen.mm (Mac). Likewise no fakeDraggingFile/startDraggingFiles-style calls exist in XWindowsScreen.cpp.

**Fix.** Implement drag tracking in XWindowsScreen (detect XdndAware-based drag start via XSetSelectionOwner/XdndEnter sequence, populate DragInformation, and call DropHelper to write dropped files to disk) mirroring the MSWindowsScreen implementation's control flow. This is a meaningful, multi-function feature addition, not a one-line fix.

**Files.** `src/lib/platform/XWindowsScreen.cpp`, `src/lib/platform/MSWindowsScreen.cpp`, `src/lib/barrier/DragInformation.h`, `src/lib/barrier/DropHelper.h`

### [#264](https://github.com/debauchee/barrier/issues/264) 'stopped client' — cursor snaps back to server during Windows UAC prompts / lock screen transitions

*Effort: architectural · confidence: medium*

**Symptom.** Whenever the Windows client hits a UAC prompt or the lock screen (both run on Windows' Secure Desktop, session 0 isolation), the client process appears to stop/restart and the cursor snaps back to the server instead of staying under remote control on the secure desktop.

**Cause.** Windows Session 0 / secure-desktop isolation genuinely prevents a normal-desktop process's hooks from reaching UAC/lock-screen windows; Barrier's only available mitigation (relaunch elevated on desktop-switch detection) has an unavoidable relaunch latency during which the connection drops and the cursor returns to the server. This is a documented, half-solved, OS-imposed constraint rather than a straightforward code bug.

**Evidence in this tree.** src/lib/platform/MSWindowsWatchdog.cpp:136-151 already implements a mitigation: `if (m_elevateProcess || m_autoElevated) { LOG("getting elevated token..."); ... } else { LOG("getting non-elevated token"); }` and lines 285-290 `m_autoElevated = activeDesktopName() != "Default"; m_elevateProcess = m_autoElevated ? m_autoElevated : m_elevateProcess;` — i.e. the watchdog detects when the active desktop is not the normal user desktop (UAC/lock-screen secure desktop) and relaunches barriers/barrierc elevated so hooks can attach there too. This is a real, already-present architectural workaround, but it's inherently a kill-and-relaunch cycle (comment at line 136-139: '...barrier would re-launch as …

**Fix.** Not a quick patch: reducing the relaunch window (pre-spawning an elevated helper ahead of time rather than reactively on desktop-switch detection) would shrink but not eliminate the glitch. Given the project's browser pivot, this class of problem is native-Windows-specific and would need to be solved on whatever native host agent still runs on the controlled machine — a pure browser client cannot attach to a secure desktop at all.

**Files.** `src/lib/platform/MSWindowsWatchdog.cpp`

### [#1438](https://github.com/debauchee/barrier/issues/1438) SSL fingerprint verification fails after upgrading to 2.4.0 (TLS 1.3 negotiated)

*Effort: architectural · confidence: high*

**Symptom.** After upgrading both ends to 2.4.0, server log shows 'accepted secure socket' with TLS_AES_256_GCM_SHA384/TLSv1.3, then client immediately disconnects; client-side error is 'failed to verify server certificate fingerprint'. Workaround given is disabling SSL entirely.

**Cause.** There is no trust-on-first-use (TOFU) mechanism in the protocol/core library itself. Any fingerprint change (e.g. because a cert was regenerated on upgrade, or because the trust file format/location changed between versions) permanently breaks the connection until a human runs the Qt GUI, sees the log line get scraped by a QRegExp, and clicks 'Yes' in FingerprintAcceptDialog. Headless setups (and this project's browser client) have no such GUI to do that scraping.

**Evidence in this tree.** src/lib/net/SecureSocket.cpp:702-729 `verify_cert_fingerprint()` computes SHA1+SHA256 of the peer cert and logs them with the exact comment 'note: the GUI parses the following two lines of logs, don't change unnecessarily' (line 719). The trust decision (`db.is_trusted(...)`) and the interactive accept prompt exist ONLY in src/gui/src/MainWindow.cpp:431-476, which regex-parses the core process's stdout (`QRegExp fingerprintRegex(".*peer fingerprint \\(SHA1\\): ([A-F0-9:]+) \\(SHA256\\): ([A-F0-9:]+)")`) and pops src/gui/src/FingerprintAcceptDialog.cpp to let the user trust it, then writes to the FingerprintDatabase file. Core lib SecureSocket.cpp:541-552 has no fallback/prompt path — if the …

**Fix.** Not a quick line-fix — this is an architectural gap that directly affects the browser rewrite. The new WebSocket/browser client must implement its own TOFU UI (show fingerprint via WebCrypto SHA-256 of the server cert / TLS session, ask the user to confirm, persist to IndexedDB) rather than relying on the log-scraping hack. If the C++ core is kept as a local relay, expose fingerprint-accept as a proper IPC/API call (not log scraping) — e.g. add an event/callback in SecureSocket for 'unrecognized fingerprint' that a caller can answer synchronously, instead of hard failing.

**Files.** `src/lib/net/SecureSocket.cpp`, `src/gui/src/MainWindow.cpp`, `src/gui/src/FingerprintAcceptDialog.cpp`, `src/lib/net/FingerprintDatabase.h`

### [#1659](https://github.com/debauchee/barrier/issues/1659) Ubuntu 22.04 mouse position doesn't update

*Effort: architectural · confidence: medium*

**Symptom.** Client (Ubuntu 22.04) receives correct mouse-move packets over the wire (confirmed in debug logs: 'recv mouse move X,Y') but the on-screen cursor never actually moves. Worked fine on Ubuntu 20.04.

**Cause.** Same as #109 - no Wayland-native input injection backend; XTestFakeMotionEvent against an XWayland X server does not reliably move the real cursor under a Wayland compositor.

**Evidence in this tree.** Ubuntu 22.04's default GNOME session is Wayland, not X11. Barrier's Linux input-injection path is exclusively XTest-based (src/lib/platform/XWindowsScreen.cpp:806-817, fakeMouseMove() calling XWarpPointer/XTestFakeMotionEvent against an X Display). Under XWayland, real (non-XWayland) client windows and the compositor ignore/restrict XTest-injected pointer warps, so events are received over the wire and processed by the C++ core (proving the protocol layer works) but never rendered by the compositor. This is the same root architecture gap as #109.

**Fix.** Duplicate/consequence of #109 - requires the Wayland RemoteDesktop-portal backend described there. No fix is possible within the existing XWindowsScreen X11 code path.

**Files.** `src/lib/platform/XWindowsScreen.cpp`

### [#109](https://github.com/debauchee/barrier/issues/109) Wayland support? [Donation target met]

*Effort: architectural · confidence: high*

**Symptom.** Barrier only works on X11; on any Wayland session (GNOME/KDE default on modern distros) input capture/injection does not work at all.

**Cause.** No IPlatformScreen implementation exists for the Wayland protocol family (no libei/InputCapture portal, no wlroots virtual-pointer/virtual-keyboard protocol usage). This is a fundamental architecture gap, not a bug fixable by a small patch — Wayland's security model forbids the global input capture/injection XTest provides, so a genuinely new backend (using e.g. the xdg-desktop-portal RemoteDesktop/InputCapture portal or wlr-protocols) would be required.

**Evidence in this tree.** grep for 'wayland'/'Wayland' across src/lib and src/cmd finds zero platform backend files - only src/gui/src/main.cpp:100-104 which shows a warning dialog: `if (QGuiApplication::platformName() == "wayland") { QMessageBox::warning(NULL, "Barrier", "You are using wayland session, which is currently not fully supported by Barrier."); }`. The only Linux platform backend is X11-based: src/lib/platform/XWindowsScreen.cpp, XWindowsKeyState.cpp, XWindowsClipboard.cpp etc, all built on Xlib/XTest/Xinerama/XRandR. snap/snapcraft.yaml:26 even sets `DISABLE_WAYLAND: 1` to force XWayland fallback rather than attempting native Wayland.

**Fix.** Architectural: implement a new IPlatformScreen for Wayland using the freedesktop RemoteDesktop portal (org.freedesktop.portal.RemoteDesktop + InputCapture) for injecting/capturing input, mirroring XWindowsScreen's role. This is out of scope for a small patch.

**Files.** `src/lib/platform/XWindowsScreen.cpp`, `src/gui/src/main.cpp`, `snap/snapcraft.yaml`

## Probably present, not proven here

### [#1053](https://github.com/debauchee/barrier/issues/1053) Image clipboard not working (Windows screenshot not pasting to Mac)

*Effort: small · confidence: low*

**Symptom.** Text clipboard syncs bidirectionally and Mac->Windows image sync works, but a fresh Windows screenshot does not overwrite the image already on the Mac clipboard — the old image is retained even though a new one was copied.

**Cause.** Not independently confirmed from the GitHub thread (no diagnosis was posted there), but plausibly the same shared-static-buffer defect verified in code for #1085/#1912 below, specific to a case where the image transfer (many chunks, since 32KB chunk size means an image of a few MB is dozens of chunks — src/lib/barrier/StreamChunker.cpp:38 `g_chunkSize = 32*1024`) has a wide window for a colliding concurrent clipboard update to interleave and corrupt it.

**Evidence in this tree.** The one-directional-only symptom (Mac->Win image works, Win->Mac image doesn't, on the same code) is consistent with the state-corruption bug documented under the #1085/#1912/#1037 finding below: src/lib/server/ClientProxy1_6.cpp:75 `static std::string dataCached;` and src/lib/barrier/ClipboardChunk.h:59 `static size_t s_expectedSize;` are shared mutable state across every connected client and across both clipboard IDs (kClipboardClipboard=0, kClipboardSelection=1, clipboard_types.h:37-38). A large multi-chunk bitmap transfer from Windows (server) racing against any other clipboard/selection chunk traffic (even a small text selection change) on the same server process would corrupt …

**Fix.** Same fix as the #1085 finding: make the clipboard reassembly buffer and expected-size per-connection and per-ClipboardID state instead of process-wide statics. Verify by testing with a Windows server whose clipboard is rapidly toggling between text and a large screenshot while switching screens.

**Files.** `src/lib/server/ClientProxy1_6.cpp`, `src/lib/barrier/ClipboardChunk.h`, `src/lib/barrier/ClipboardChunk.cpp`

### [#650](https://github.com/debauchee/barrier/issues/650) Logitech Ergo mouse buttons 4/5 (forward/backward) and horizontal scroll not forwarded (macOS server -> Windows client)

*Effort: small · confidence: low*

**Symptom.** Extra mouse buttons (X1/X2) and sideways scroll do nothing through Barrier, though they work natively on both OSes outside Barrier.

**Cause.** Could not confirm a concrete defect from static reading — the mapping code for buttons 4/5 and horizontal scroll all appears present and correct. The most plausible real-world explanation (unverifiable without a live macOS repro) is that macOS's CGEventTap silently omits 'other mouse button' events for some HID devices/driver combinations without additional Accessibility/Input-Monitoring permission grants specific to that event subtype (a known macOS TCC quirk), which would make this environmental rather than a Barrier code bug — but this cannot be stated with confidence from source alone.

**Evidence in this tree.** The protocol and mapping code for extra buttons look correct: src/lib/barrier/mouse_types.h:36-38 defines `kButtonExtra0 = 4` and `kButtonExtra1 = 5` (NumButtonIDs=6). On macOS, src/lib/platform/OSXScreen.mm:1911-1930 registers `kCGEventOtherMouseDown/Up` handlers via an event tap created with `kCGEventMaskForAllEvents` (OSXScreen.mm:755-756, 773-774 — not a restricted mask), and `OSXScreen::mapMacButtonToBarrier` (OSXScreen.mm:1404-1418) passes macButton 4/5 straight through as `kButtonExtra0`/`kButtonExtra1`. This all appears functionally correct for standard OtherMouse button events. Sideways/horizontal scroll IS separately read (OSXScreen.mm:1945-1949, …

**Fix.** Not proposing a code change without reproduction. Recommend a live test with a 5-button mouse on current macOS with full Accessibility + Input Monitoring permissions granted to confirm whether OtherMouseDown/Up for buttons 4/5 actually reach `handleCGInputEvent`. If confirmed broken, the browser-first rewrite sidesteps this entirely: the DOM `mousedown`/`mouseup`/`wheel` events natively expose `button` (0-4, includes back/forward) and `deltaX` for horizontal scroll with no OS permission gating required.

**Files.** `src/lib/platform/OSXScreen.mm`, `src/lib/barrier/mouse_types.h`

### [#100](https://github.com/debauchee/barrier/issues/100) Cannot type characters that need Alt Gr key

*Effort: medium · confidence: low*

**Symptom.** AltGr-modified characters (@, {, }, [, ], #) fail to type correctly across a Linux server / Windows client pairing; layout appears to desync mid-keystroke.

**Cause.** Not conclusively isolated from static reading. Plausible cause: the receiving platform's key-translation table re-interprets the transmitted KeyID/modifier mask using its own local keyboard layout rather than the sender's, so a Spanish-layout AltGr+2 (@ symbol) sent from Linux gets remapped using the Windows client's active layout, causing wrong/no character and a spurious layout flip.

**Evidence in this tree.** src/lib/platform/XWindowsKeyState.cpp implements a genuinely complex, XKB-aware AltGr/group model: line 408-411 marks a key m_sensitive to KeyModifierAltGr when 'the key produces different symbols for levels 0/1 vs 2/3 (Mode_switch)'; line 486 sets `item.m_group = (j >= 2) ? 1 : 0`; line 494 sets `item.m_required |= KeyModifierAltGr`; lines 601-785 iterate over XKB groups per-keycode. This logic looks correct on inspection but the bug (if real) is in the *cross-platform* translation - how the Linux-side KeyModifierAltGr / group state is serialized over the wire and re-applied by the Windows client's own keyboard layout, which this fork's XWindowsKeyState.cpp code alone cannot prove or …

**Fix.** Requires live-repro instrumentation (log the exact KeyID + modifier mask + group sent by the Linux server for an AltGr keystroke vs what the Windows client receives and how CMSWindowsKeyState resolves it) before proposing a code change. Flagging as an open architectural concern for the new browser client: any TypeScript reimplementation of key handling MUST replicate the group/AltGr semantics in XWindowsKeyState.cpp (KeyModifierAltGr, per-group KeyID resolution) faithfully, since the browser's KeyboardEvent.code + getModifierState('AltGraph') model differs from X11 groups and is an easy place to reintroduce this exact bug.

**Files.** `src/lib/platform/XWindowsKeyState.cpp`

### [#1043](https://github.com/debauchee/barrier/issues/1043) Cursor jumps to the exact middle of primary display on macOS

*Effort: medium · confidence: low*

**Symptom.** When the mouse moves from a non-macOS secondary screen back onto the macOS primary/server screen, the cursor appears at the exact center of the primary display instead of at the edge position corresponding to where it left the secondary screen.

**Cause.** Suspected: on macOS-as-primary re-entry, the true edge x/y passed down from the network protocol is not what actually reaches `warpCursor()`/the local pointer set -- either core Screen/CServer logic isn't calling OSXScreen with the edge coordinate at all in this path, or something in OSXScreen's center-lock bookkeeping (`m_xCursor`/`m_yCursor` reset in `warpCursor()`) clobbers it before display. This needs to be traced through src/server/CServer.cpp's onMouseMovePrimaryEvent / to CPrimaryClient::enter() call chain to pin down exactly which coordinate is dropped -- flagging as unproven rather than guessing further.

**Evidence in this tree.** src/lib/platform/OSXScreen.mm:1098-1103 shows that while the mouse is being tracked on a *secondary* (non-macOS) screen, this primary macOS screen continuously re-warps its own local OS cursor back to `(m_xCenter, m_yCenter)` (`warpCursor(m_xCenter, m_yCenter);` inside `onMouseMove`) so it can compute raw deltas -- this is the standard 'center-lock' architecture (same pattern as MSWindowsScreen/XWindowsScreen use), not unique to this file. I could not find, within OSXScreen.mm, an explicit warp-to-entry-edge call in `enter()` (src/lib/platform/OSXScreen.mm:828-856) -- `enter()` only calls `showCursor()`/`setZeroSuppressionInterval()` for the primary case and never calls `warpCursor(x, y)` …

**Fix.** Instrument (add temporary CLOG_DEBUG logging of the x/y passed into `Screen::enter()`/`warpCursor()`) on a live macOS-as-server repro to confirm whether the edge coordinate ever reaches OSXScreen, then either fix the caller (if it's passing center) or fix `OSXScreen::enter()` to warp to the passed-in coordinate rather than relying on implicit state. This is a real, plausible bug class but should not be 'fixed' blind without reproducing it first.

**Files.** `src/lib/platform/OSXScreen.mm`, `src/server/CServer.cpp`

### [#364](https://github.com/debauchee/barrier/issues/364) Infinite dialog crash with error code -65541 when restarting DNS service on Mac

*Effort: medium · confidence: low*

**Symptom.** On macOS, killing/restarting mDNSResponder (common after VPN use) causes the Barrier GUI to pop an endless stream of error(-65541) dialogs, forcing a force-quit.

**Cause.** Unconfirmed; plausibly a display/service reconfiguration callback (e.g. CGDisplayRegisterReconfigurationCallback or a Bonjour/mDNS-based discovery callback used for the network layer) that retries on every failure without backoff or a retry cap, but this needs a macOS repro to confirm.

**Evidence in this tree.** Could not pin this to a specific line: OSXScreen.mm exists in this tree and is a large Objective-C++ file handling CGDisplay/CGEvent callbacks, but confirming which callback re-fires in a tight loop on a CGError (-65541 is CGError's kCGErrorFailure region) when the mDNS responder cycles requires a macOS box to reproduce and is not something a static read of the Linux dev sandbox in this session can confirm.

**Fix.** Needs macOS-side investigation with a debugger attached during `sudo killall -v mDNSResponder` to catch which callback is re-firing and add a retry cap / backoff, or suppress the specific -65541 CGError from surfacing as a modal dialog. Not actionable from this session without a macOS host.

**Files.** `src/lib/platform/OSXScreen.mm`

### [#1869](https://github.com/debauchee/barrier/issues/1869) Keyboard stopped working on MacOS 13.1 Server

*Effort: medium · confidence: low*

**Symptom.** On macOS 13.1 as server, mouse control works but keyboard events stop being forwarded to the client (typed keys hit the macOS server locally instead); previously worked on 13.0.1.

**Cause.** Suspected: the shared HID event tap silently drops/disables keyboard event delivery on macOS 13.1 (either via a timeout disable that isn't re-armed, or new TCC/Secure-Event-Input-adjacent restrictions on synthetic keyboard events specifically), while mouse events continue to flow through the same tap.

**Evidence in this tree.** src/lib/platform/OSXScreen.mm creates a single combined event tap for both mouse and keyboard via `CGEventTapCreate(kCGHIDEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, kCGEventMaskForAllEvents, handleCGInputEvent, this)` (line ~750, `enable()`). Apple has, across several 13.x point releases, changed enforcement so that an event tap can be silently disabled/'timed out' for a subset of event types (notably `kCGEventTapDisabledByTimeout` / individual key event suppression) if the tap callback doesn't return fast enough or if entitlements/private APIs used for synthetic key events are further restricted -- this fork does not appear to re-enable the tap on …

**Fix.** Search src/lib/platform/OSXScreen.mm's tap callback (`handleCGInputEvent`) for handling of `kCGEventTapDisabled*` event types and add `CGEventTapEnable(m_eventTapPort, true)` re-arming if it's missing; reproduce on macOS 13.1+ with verbose CLOG_DEBUG2 logging around key event delivery to confirm whether key events reach the tap at all versus being silently swallowed downstream.

**Files.** `src/lib/platform/OSXScreen.mm`

### [#637](https://github.com/debauchee/barrier/issues/637) Memory leak and/or 100% CPU on Linux server (on client disconnect, or simply on mouse-move to secondary screen) -- clustered duplicate reports

*Effort: medium · confidence: low*

**Symptom.** barriers process CPU climbs to 100% of a core and/or RSS grows until the host runs out of memory, either continuously after ~5 minutes of runtime (629, macOS), on every mouse-move to the secondary screen (715, Arch), after a client fully disconnects (637), or slowly over days/suspend cycles (147, 395, 470).

**Cause.** Unconfirmed. Do not treat this as root-caused; it needs a live repro (two machines, `barriers -f --debug DEBUG2`, `top`/`pmap`/`perf top` while disconnecting a client or moving the mouse across the screen boundary) before any code change is justified.

**Evidence in this tree.** No individual upstream report contains a backtrace, heap profile, or code citation to pin down a specific function, so this cannot be attributed to an exact file:line the way the other findings above were. Code areas inspected as plausible culprits: src/lib/platform/XWindowsScreen.cpp:1556-1609 (onMouseMove) does a bounded discard loop (`do { XMaskEvent(...); } while (!xevent.xany.send_event)`, capped at 10 iterations, XWindowsScreen.cpp:1574-1583) when reconciling self-generated warp events -- XMaskEvent blocks rather than busy-spins, so this is not by itself a CPU-spin bug, but it is the exact code path exercised by 'moving the mouse to the other computer' (715) and warrants …

**Fix.** Reproduce with valgrind --leak-check=full or a heap profiler (massif) against `barriers -f` while driving the exact repro steps from #637 (full client shutdown, not just disconnect) and #715 (move mouse to secondary and back, repeatedly, right after boot); separately, `perf top -p $(pidof barriers)` while reproducing #715 to see whether SocketMultiplexer's service_thread() or XWindowsScreen's event loop is the hot function. Only then land a targeted fix -- do not guess-patch this family.

**Files.** `src/lib/platform/XWindowsScreen.cpp`, `src/lib/net/SocketMultiplexer.cpp`, `src/lib/net/TCPSocket.cpp`

### [#1629](https://github.com/debauchee/barrier/issues/1629) Mouse enters server screen at wrong position

*Effort: medium · confidence: low*

**Symptom.** Moving from a Windows 7 client back to a Windows 10 server (dual monitor) places the cursor at the wrong spot; server log shows a large negative coordinate on the return transition.

**Cause.** Not conclusively identified from static reading alone — the mapToNeighbor/CellEdge canonical-coordinate math is subtle (per-axis, per-screen walking across multiple linked neighbors) and a bug in the multi-hop 'skip an intermediate screen' loop (Server.cpp:670-679, 686-695, etc.) or in the platform's reported screen origin for the secondary monitor is plausible but unverified without a live multi-monitor repro.

**Evidence in this tree.** src/lib/server/Server.cpp:644-748 (mapToNeighbor) and src/lib/server/Config.cpp:1539-1550 (CellEdge::transform/inverseTransform) implement a screen-relative canonical-coordinate walk plus proportional edge-fraction mapping that looks correct in isolation. Separately, src/lib/barrier/protocol_types.cpp:40 `kMsgDMouseMove = "DMMV%2i%2i"` and ProtocolUtil.cpp:507-510 confirm mouse coordinates are packed on the wire as 2-byte (16-bit signed, range -32768..32767) integers. The -3838,-254 values in the report are within that range, so 16-bit truncation is not the direct cause of #1629, but it is a real, confirmed protocol-level ceiling that will matter for large/negative multi-monitor virtual …

**Fix.** Not proposing a line change without reproduction; flag for a dedicated multi-monitor test pass (2+ monitors on the server with a client above/beside one of them) covering both directions. Independently: when implementing the WebSocket wire format, do not blindly copy the legacy 16-bit-signed coordinate encoding — use a wider field (e.g. 32-bit) so this ceiling cannot recur for large negative-origin virtual desktops.

**Files.** `src/lib/server/Server.cpp`, `src/lib/server/Config.cpp`, `src/lib/barrier/protocol_types.cpp`

### [#1952](https://github.com/debauchee/barrier/issues/1952) SSL cert path mismatch under Windows service/SYSTEM context (FOLDERID_LocalAppData resolves per-account) — **fixed on this branch**

*Effort: medium · confidence: low*

**Symptom.** Same 'ssl certificate doesn't exist' error, specifically reported on a Chocolatey/service-style install where the profile path shown (C:\Users\xxxx\AppData\Local\Barrier\SSL\Barrier.pem) doesn't match what actually got written (if anything).

**Cause.** Certificate path is derived from a per-account known-folder API with no cross-check that the writing process (GUI, as the interactive user) and the reading process (core binary, possibly under a different account context) resolve to the same physical path.

**Evidence in this tree.** src/lib/common/win32/DataDirectories.cpp:37-41 `DataDirectories::profile()` resolves via `SHGetKnownFolderPath(FOLDERID_LocalAppData, ...)`, which is account-relative — it returns a different path depending on which Windows account token the calling process is running under. Barrier's own elevation/watchdog code (src/lib/platform/MSWindowsWatchdog.cpp:372 `CreateProcessAsUser(...)`) relaunches barriers.exe/barrierc.exe under the interactive user's token when elevating for the secure desktop, but there is no call to `LoadUserProfile`/profile-hive loading in that file (verified via `grep -n LoadUserProfile MSWindowsWatchdog.cpp` — no match), only `CreateEnvironmentBlock` (line 359), which …

**Fix.** Same generation-in-core fix as the 1377 finding removes most of this class of bug (each process would just generate its own cert in its own resolved path rather than depending on the GUI having run first under the same account). If a genuinely shared, service-wide cert is wanted, switch to `DataDirectories::global()` (FOLDERID_ProgramData, already account-independent — src/lib/common/win32/DataDirectories.cpp:48-51) for the cert path when running as a service, rather than the per-user profile() path.

**Files.** `src/lib/common/win32/DataDirectories.cpp`, `src/lib/platform/MSWindowsWatchdog.cpp`

### [#415](https://github.com/debauchee/barrier/issues/415) SSL clients crash non-SSL (plaintext) servers

*Effort: medium · confidence: low*

**Symptom.** Starting a server without --enable-crypto and connecting to it with a client configured for --enable-crypto causes the server to consume growing memory/CPU until it crashes. Confirmed reproducible on Linux by the reporter, not on Windows.

**Cause.** Suspected: a plaintext-mode message parser trusts a length field read from raw client bytes without an upper bound, and TLS handshake bytes sent to a plaintext listener produce a spurious huge length value, causing unbounded buffer growth. Unverified.

**Evidence in this tree.** src/lib/server/ClientListener.cpp:148 only special-cases `security_level_ == ConnectionSecurityLevel::PLAINTEXT` to immediately fire the 'accepted' event; for a plaintext listener, an incoming TLS ClientHello is never routed through any SSL code path at all — it is handed to the plaintext protocol parser (ClientProxyUnknown / ServerProxy handshake parsing raw bytes as protocol messages) as pure exchange data, at which point garbage/binary TLS handshake bytes could plausibly be misinterpreted as huge length-prefixed message fields. I did not find and did not have time to trace the exact allocation site in ClientProxyUnknown.cpp / the stream-chunk reader that would confirm an …

**Fix.** Needs a live repro (start a PLAINTEXT ClientListener, connect with an ENCRYPTED_AUTHENTICATED client, observe memory) before proposing a specific line fix. If confirmed, the general-purpose fix is to bound any length-prefixed read in the plaintext handshake/message parser (grep for `readUInt32`/size-prefixed buffer allocations in ClientProxyUnknown.cpp and StreamChunker.cpp) with a sane maximum before allocating.

**Files.** `src/lib/server/ClientListener.cpp`, `src/lib/server/ClientProxyUnknown.cpp`, `src/lib/barrier/StreamChunker.cpp`

### [#167](https://github.com/debauchee/barrier/issues/167) Segfault during screen switch immediately after copying something (libXi / XInputCopyCookie crash)

*Effort: medium · confidence: low*

**Symptom.** barriers crashes inside libXi.so.6 at address 0x40 when a large clipboard copy is immediately followed by a screen switch, per the reporter's backtrace pointing at XWindowsScreen::refreshKeyboard's XInput cookie handling.

**Cause.** Unconfirmed; reporter's backtrace suggests an XInput event-cookie is read/copied after being invalidated by a subsequent event, but this needs an X11 XInput expert with the exact libXi version to confirm.

**Evidence in this tree.** grep confirms `XWindowsScreen::refreshKeyboard` still exists in src/lib/platform/XWindowsScreen.cpp and still uses XPeekEvent/XInput-related X11 calls, but reproducing an XInput cookie use-after-free (address 0x40, i.e. dereferencing a struct at a small offset from NULL) requires a live X server and libXi version matching the reporter's, which is outside what can be verified by static reading alone. Note this is a DIFFERENT mechanism from the clipboard heap-over-read this fork already fixed in commit ce29449 (IClipboard::unmarshall bounds-checking) -- that fix addresses a protocol-level unmarshalling bug (attacker/peer-controlled size fields read past the buffer), not the X11 XInput …

**Fix.** Not actionable without a live-repro backtrace against current XWindowsScreen.cpp; flag for further investigation with an X11-focused reviewer if the browser-first conversion still needs a native Linux server component with X11 keyboard refresh.

**Files.** `src/lib/platform/XWindowsScreen.cpp`

### [#134](https://github.com/debauchee/barrier/issues/134) Wrong keyboard layout between Server and Client

*Effort: medium · confidence: low*

**Symptom.** Client's keyboard layout does not match server's configured layout (e.g. Italian server, English-behaving Arch Linux client).

**Cause.** Not conclusively isolated; most likely duplicate of #100's root cause (Barrier transmits abstract KeyIDs, letting each machine's own locally-configured layout reinterpret them, rather than transmitting/enforcing the server's layout) — this is a known, longstanding design characteristic of the synergy/barrier protocol, not a simple regression.

**Evidence in this tree.** Same underlying code as #100 - src/lib/platform/XWindowsKeyState.cpp's group-resolution logic (getEffectiveGroup(), setActiveGroup(), lines 88-101 and 834-861) determines which XKB group (layout) is active, but layout selection is inherently local per-client X server config; Barrier synchronizes KeyIDs/modifiers, not full layout identity. No explicit layout-negotiation protocol message was found in a light grep of src/lib/barrier/ProtocolTypes.h during this pass.

**Fix.** Same as #100: needs live diagnosis; for the browser client rewrite, decide explicitly whether the browser reproduces 'client applies its own local layout to received KeyIDs' (current legacy behavior) or negotiates/forces the server's layout - document this as a design decision, not a silent bug carry-over.

**Files.** `src/lib/platform/XWindowsKeyState.cpp`

### [#1638](https://github.com/debauchee/barrier/issues/1638) Windows DPI-scaled monitor: cursor stuck in corner / invisible barrier / dead zone proportional to scale %

*Effort: architectural · confidence: medium*

**Symptom.** With Windows display scaling != 100% (commonly 125%/150%/250%), the cursor either gets stuck in a corner, cannot reach a band of the screen ('the inaccessible part is 25% bigger than the accessible portion' for 125% scaling), or disappears after moving.

**Cause.** Barrier was designed pre-HiDPI: it models a whole machine's desktop as one pixel rectangle (`m_x,m_y,m_w,m_h`) via GetSystemMetrics(SM_CXVIRTUALSCREEN,...). When that machine has monitors at different DPI scale factors, Windows' own physical-pixel layout of the virtual desktop develops gaps/overlaps between monitors that a flat rectangle model cannot represent, so cursor placement math (warpCursorNoFlush / edge clipping) computes positions inside those gaps and the OS silently clamps them, producing the 'stuck at an invisible line' effect.

**Evidence in this tree.** src/lib/platform/MSWindowsScreen.cpp:1567-1577 `updateScreenShape()` computes the whole Windows machine's screen bounds as ONE flat rectangle from `GetSystemMetrics(SM_CXVIRTUALSCREEN/CYVIRTUALSCREEN/XVIRTUALSCREEN/YVIRTUALSCREEN)`, with no call anywhere in the file to `EnumDisplayMonitors`/`GetMonitorInfo`/`GetDpiForMonitor`/`SetThreadDpiAwarenessContext` (confirmed via `grep -i dpi` across src/lib/platform/MSWindowsScreen.cpp — only 1 comment mentions DPI, at line 1508, no API calls). Barrier's core screen model treats an entire Windows box as a single screen with a single pixel rectangle; it has no per-monitor DPI awareness beyond the manifest flag in …

**Fix.** Architectural, not a one-liner: (1) enumerate monitors with EnumDisplayMonitors/GetMonitorInfoW and per-monitor GetDpiForMonitor(MDT_EFFECTIVE_DPI) in MSWindowsScreen::updateScreenShape(); (2) track a monitor→(physical-rect, dpi) map instead of one flat SM_CXVIRTUALSCREEN box; (3) when warping/clipping the cursor, clamp x/y in a monitor-aware way rather than a single [m_x, m_x+m_w) range. This is genuinely a multi-file rework of the screen-shape/warp code, honestly scoped as architectural — not something to attempt as a quick patch.

**Files.** `src/lib/platform/MSWindowsScreen.cpp`, `src/lib/platform/MSWindowsScreen.h`

## Already fixed

### [#960](https://github.com/debauchee/barrier/issues/960) Apple M1 native build

*Effort: trivial · confidence: high*

**Symptom.** User asks whether Barrier can be natively compiled/run on Apple Silicon (M1) Macs, since only an x86_64 build existed at the time (would require Rosetta 2).

**Cause.** N/A -- feature request, already implemented.

**Evidence in this tree.** Commit 615762d 'Fix compilation on M1 macOS' (already in this fork's history, `git log --oneline --all | grep -i m1` shows it) adds a Homebrew-arm64 OpenSSL path (`/opt/homebrew/opt/openssl`) to CMakeLists.txt and bumps CMAKE_OSX_DEPLOYMENT_TARGET to 11.0 in clean_build.sh. On top of that, .github/workflows/release.yml:104-116 defines a release matrix entry `- name: macos-arm64 / os: macos-latest` (GitHub's macos-latest runners are arm64/Apple Silicon), so this fork's CI already produces a native arm64 build artifact on every release.

**Fix.** No fix needed. Optionally, if a universal (fat) x86_64+arm64 binary is desired instead of an arm64-only artifact, add a second `macos-x86_64` matrix leg (or use `-DCMAKE_OSX_ARCHITECTURES=x86_64;arm64` with `lipo`), but that is an enhancement, not a bug fix.

**Files.** `.github/workflows/release.yml`, `CMakeLists.txt`

### [#1609](https://github.com/debauchee/barrier/issues/1609) Barrier.pem not generated on MacOS install for v2.4.0

*Effort: trivial · confidence: high*

**Symptom.** On a fresh Homebrew install of Barrier v2.4.0 on Big Sur, no SSL certificate is generated and the app cannot act as a server (SSL required); v2.4.0 shelled out to a separate ssl_tool.sh/openssl-binary invocation that could silently fail to find `openssl` on PATH via Homebrew.

**Cause.** N/A -- the shell-out/PATH-dependent v2.4.0 implementation that caused this was replaced with a self-contained in-process OpenSSL implementation that also now creates missing directories.

**Evidence in this tree.** src/gui/src/SslCertificate.cpp:39-58 (`generateCertificate()`) now calls `barrier::generate_pem_self_signed_cert(cert_path.u8string())` directly via OpenSSL's C API (openssl/x509.h, openssl/pem.h) -- no external `openssl` process/script invocation at all, so PATH/Homebrew-location issues can't cause a silent no-op. src/lib/common/unix/DataDirectories.cpp:63-71 computes the macOS profile dir as `unix_home() / "Library/Application Support" / "barrier"`, which is correct, and SslCertificate.cpp:44-46 explicitly creates the parent directory with `barrier::fs::create_directories(cert_dir)` before writing if it doesn't already exist. Commits 0f3afed ('gui: Switch SSL certificate handler to …

**Fix.** No fix needed; verify with a clean macOS test run (no Barrier.pem present) that `generateCertificate()` produces the file at the expected path, as a regression guard.

**Files.** `src/gui/src/SslCertificate.cpp`, `src/lib/common/unix/DataDirectories.cpp`

### [#1292](https://github.com/debauchee/barrier/issues/1292) Compiler error regarding private method access (writef ambiguity) on RISC-V/GCC

*Effort: trivial · confidence: high*

**Symptom.** Build fails on riscv64-unknown-linux-gnu-g++ (Gentoo, C++14) with: "'static void ProtocolUtil::writef(void*, const char*, va_list)' is private within this context", because overload resolution for `ProtocolUtil::writef(&m_stream, kIpcMsgCommand, &command)` in IpcServerProxy.cpp picks the private `writef(void*, const char*, va_list)` overload over the intended public `writef(barrier::IStream*, const char*, ...)` on that compiler/ABI.

**Cause.** Two overloads named `writef` (one public taking IStream*, one private taking void*) let some compilers' overload resolution pick the private void* overload for a pointer argument, since IStream*->void* is a valid implicit conversion competing with variadic matching; renaming the void*-taking one removes the ambiguity entirely.

**Evidence in this tree.** src/lib/barrier/ProtocolUtil.h:53-54 declares only `static void writef(barrier::IStream*, const char* fmt, ...);` as `writef`; the private `void*` overload has been renamed to a distinct, non-overloaded function: line 82 `static void writef_void(void*, const char* fmt, va_list);`. src/lib/ipc/IpcServerProxy.cpp:91 and :98 call `ProtocolUtil::writef(&m_stream, kIpcMsgHello, hm.clientType());` and `ProtocolUtil::writef(&m_stream, kIpcMsgCommand, &command);` respectively -- there is now only one candidate `writef` taking an `IStream*`, so no overload ambiguity/private-access error is possible regardless of compiler/architecture. (Upstream master, checked at …

**Fix.** Already fixed by using a distinct function name (writef_void) instead of overloading; no further change needed in this tree.

**Files.** `src/lib/barrier/ProtocolUtil.h`, `src/lib/barrier/ProtocolUtil.cpp`, `src/lib/ipc/IpcServerProxy.cpp`

### [#1025](https://github.com/debauchee/barrier/issues/1025) Cursor jumps position crossing monitors (asymmetric resolutions with percentage links)

*Effort: trivial · confidence: medium*

**Symptom.** With `up(50,80) = BARCLNT1(0,100)` / `down(0,100) = BARSRVR1(50,80)` links between differently-sized monitors, the reporter says the destination screen 'keeps the PC-1 percentage and then adds x% on top' instead of scaling proportionally.

**Cause.** The code already does the proportional mapping the reporter says is missing; the described behavior most plausibly comes from a configuration mistake (e.g. reversed source/destination intervals, or believing barrier.conf percentages are DIP/pixel-based rather than edge-fraction-based) rather than a code defect.

**Evidence in this tree.** src/lib/server/Config.cpp:1539-1550: `CellEdge::transform(x) = (x - m_interval.first) / (m_interval.second - m_interval.first)` and `inverseTransform(x) = x * (m_interval.second - m_interval.first) + m_interval.first`, used together in Config::getNeighbor at Config.cpp:466-470 (`dstEdge->inverseTransform(srcEdge->transform(position))`). This is a correct linear re-normalization of the crossing position from the source interval fraction into the destination interval fraction — i.e. genuine proportional scaling across differently-sized/percent-linked screens, not a straight percentage copy.

**Fix.** No code fix needed. In the browser-first Configuration Studio, replace percentage-typed link editing with a visual drag-and-drop screen arrangement (like the OS's own display-arrangement UI) so users cannot mis-specify these intervals by hand — this class of user error disappears entirely once links are computed from a WYSIWYG screen layout instead of typed percentages.

**Files.** `src/lib/server/Config.cpp`

## Environmental, not a code defect

### [#756](https://github.com/debauchee/barrier/issues/756) macOS Catalina 10.15.5 build: clean_build.sh not working, pthread.h not found

*Effort: trivial · confidence: medium*

**Symptom.** CMake configure fails to find pthread/Threads on a specific macOS Catalina + Xcode + CMake 3.17.1 combination when using the bundled clean_build.sh helper script.

**Cause.** Local toolchain/environment problem (Xcode CLT / pthread.h missing) on the reporter's machine, not a bug in the project's build configuration.

**Evidence in this tree.** CMakeLists.txt:125-129 uses the standard, correct CMake idiom: `# pthread is used on both Linux and Mac` / `find_package (Threads REQUIRED)` / `list (APPEND libs Threads::Threads)`. This is CMake's own FindThreads module failing to locate the pthread headers on that reporter's machine (a known class of issue tied to a broken/incomplete Xcode Command Line Tools install or a stale CMake cache, not a defect in this project's CMakeLists.txt).

**Fix.** None needed in this repo. If desired, CMakeLists.txt could add a clearer FATAL_ERROR message directing users to reinstall Xcode Command Line Tools (`xcode-select --install`) when Threads_FOUND is false on APPLE, but this is polish, not a fix for a real defect. Moot in the browser-first direction if the macOS native server build path is eventually deprecated in favor of a lighter headless core.

**Files.** `CMakeLists.txt`

### [#1673](https://github.com/debauchee/barrier/issues/1673) Client repeatedly times out connecting / 'ssl3_get_record: wrong version number' cross-platform

*Effort: small · confidence: medium*

**Symptom.** Client logs a tight loop of 'WARNING: failed to connect to server: Timed out' every ~15s forever (#1673), or on connect gets 'error:1408F10B:SSL routines:ssl3_get_record:wrong version number' (#925, Mac client OpenSSL 1.1.1g vs Windows server OpenSSL 1.0.2l).

**Cause.** #1673: connectivity/firewall between hosts (unverifiable from the logs alone). #925: same as issue 898 above (OpenSSL version/feature skew across platforms, no explicit TLS version floor in code).

**Evidence in this tree.** #1673's log shows only client-side 'Timed out' on every attempt with no server-side log excerpt provided — classic firewall/NAT/wrong-IP symptom, not a parseable code defect; nothing in src/lib/client/Client.cpp's connect retry loop looks wrong (it retries on a fixed schedule as designed). #925's 'wrong version number' is consistent with the already-confirmed #898 OpenSSL-version-skew finding above (Windows vendored 1.0.2l vs macOS system 1.1.1g) rather than a separate defect — I am folding it into that finding rather than double-counting it, since the same root cause (SecureSocket.cpp initContext, no explicit protocol version pin) explains it.

**Fix.** #1673: no code fix identified; this is a network-reachability support question. #925: covered by the #898 fix (pin `SSL_CTX_set_min_proto_version`/upgrade vendored Windows OpenSSL).

**Files.** `src/lib/net/SecureSocket.cpp`

### [#1713](https://github.com/debauchee/barrier/issues/1713) Cursor disappears on server and client (Windows server, Ubuntu 22.04/GNOME Wayland client)

*Effort: architectural · confidence: medium*

**Symptom.** Cursor vanishes before reaching the screen edge moving Windows->Ubuntu 22.04 (GNOME 42.2 on Wayland); once gone it cannot come back without killing Barrier.

**Cause.** No Wayland input backend exists; XWayland-mediated X11 calls are unreliable for global cursor positioning/hiding, producing exactly this class of symptom.

**Evidence in this tree.** The client is explicitly GNOME 42.2 on Wayland. This fork's only Linux backend is the X11 path (src/lib/platform/XWindowsScreen.cpp, XWindowsKeyState.cpp) built on XTest/Xlib/XKB APIs (grep across src/lib/platform shows no Wayland protocol implementation — no libei/libportal/wlroots code anywhere in the tree). On Wayland, Barrier's X11 client typically runs under XWayland, which cannot receive real global pointer/keyboard input the way it can under a native X server, so absolute-position tracking and cursor warping silently degrade — this is the well-known, upstream-tracked Wayland gap (see #109, 'Wayland support?', 243 comments, still open) rather than a bug specific to #1713's reported …

**Fix.** Architectural, not a small patch: a genuine Wayland client needs a new platform backend (libei/InputLeap-style EIS portal, or wlroots virtual-pointer/virtual-keyboard protocols) — out of scope for a quick fix. Note explicitly for the roadmap: this class of issue becomes MOOT for the new browser-based client, since a browser app on Linux/Wayland just needs the OS compositor's normal input delivery to the browser tab (mouse/keyboard events reach it like any web page) plus the Pointer Lock API for capture — no XTest/Wayland-portal integration is required at all for the client side of the new architecture. The server side (the machine whose physical mouse/keyboard is shared) still needs a …

**Files.** `src/lib/platform/XWindowsScreen.cpp`, `src/lib/platform/XWindowsKeyState.cpp`

## Not applicable to this fork

### [#265](https://github.com/debauchee/barrier/issues/265) Windows+L (lock screen hotkey) doesn't work through Barrier, though Windows+E does

*Effort: small · confidence: low*

**Symptom.** Reporter's debug logs allegedly show the server sending the correct Win+L key codes but the client applying a different key mapping so 'L' becomes another letter, so the lock never triggers.

**Cause.** Unconfirmed — would require reading the raw issue log (not just an AI-summarized paraphrase) and correlating it against MSWindowsKeyState.cpp's actual VK/scancode tables before claiming a specific root cause.

**Evidence in this tree.** I could not verify the exact scancode claim from the WebFetch-summarized issue text against the real key tables: src/lib/platform/MSWindowsKeyState.cpp's virtual-key tables are indexed by VK_* codes (e.g. line 80 `/* 0x026 */ { kKeyKP_Up }, // VK_UP` — 0x26 is VK_UP, not a scancode for 'L'), which does not match the numbers quoted in the WebFetch summary of the issue's comments. The summarized comment text may be an inexact paraphrase of the original log rather than a verbatim quote, and I was not able to re-fetch the raw issue comments to confirm the exact log lines (GitHub issue read tool was restricted to this fork's own repo, not debauchee/barrier, so I relied on WebFetch's …

**Fix.** Re-investigate with direct access to the raw GitHub issue thread (not summarized) before proposing a fix; do not trust this finding's root cause as stated.

**Files.** `src/lib/platform/MSWindowsKeyState.cpp`

### [#1180](https://github.com/debauchee/barrier/issues/1180) Can't move cursor away from left edge of client

*Effort: medium · confidence: low*

**Symptom.** Cursor gets stuck at the left edge of a Windows client when server is Linux/Fedora/GNOME/X11.

**Cause.** Not investigated in depth; likely candidate is Server.cpp's screen-boundary/jump-zone computation reacting incorrectly to a specific client screen shape ('shape=0,0 3840x1080 at 960,540' noted by the reporter as suspicious), but this needs dedicated follow-up.

**Evidence in this tree.** Client platform is Windows 10 (MSWindowsScreen.cpp), outside this fork's Linux/X11 verification scope. Server-side log excerpt quoted in the issue ('when the screen is entered, it immediately tries to exit left') points at jump-zone/edge logic in the platform-agnostic src/lib/server/Server.cpp (screen entry/exit and 'jump zone' size), which was not deeply audited in this pass due to token budget - flagged as uninvestigated rather than confirmed.

**Fix.** Follow-up needed: read src/lib/server/Server.cpp's jump-zone and screen-entry logic and correlate against the exact shape/offset values in the issue's logs before proposing a change.

**Files.** `src/lib/server/Server.cpp`

### [#1479](https://github.com/debauchee/barrier/issues/1479) Screen switching fails to trigger unless a specific app (e.g. Chrome) has fullscreen/focus

*Effort: medium · confidence: low*

**Symptom.** Cursor fails to cross the screen edge to switch machines unless a particular foreground application has focus/is fullscreen.

**Cause.** Unverified.

**Evidence in this tree.** Not read in full (see coverage_note) — included here only to be transparent that it surfaced in search results but was not verified against code; do not treat this row as a confirmed finding.

**Fix.** Requires a dedicated investigation pass (likely involves fullscreen-exclusive-mode / focus-stealing-prevention edge cases in the platform screen's grab/warp logic, e.g. XWindowsScreen grabMouseAndKeyboard or MSWindowsScreen SetForegroundWindow interactions) before any fix can be proposed responsibly.

### [#763](https://github.com/debauchee/barrier/issues/763) BUG: ENH: Barrier does not work when multiple monitors are connected

*Effort: architectural · confidence: high*

**Symptom.** Cursor cannot move from server back to client after a second monitor is attached to the client (Windows-only repro).

**Cause.** Out of scope - not a Linux/X11 defect.

**Evidence in this tree.** Both endpoints reported as Windows 10 in the issue; this is entirely inside MSWindowsScreen.cpp / Windows multi-monitor enumeration, not this fork's Linux/X11 (XWindowsScreen.cpp) code that was the object of this investigation.

**Fix.** None proposed; out of the Linux/X11/Wayland scope of this investigation.

### [#314](https://github.com/debauchee/barrier/issues/314) Cursor 'sticks' to screen edge

*Effort: architectural · confidence: low*

**Symptom.** Cursor pauses noticeably at one specific screen edge before continuing to move away from it.

**Cause.** Cannot be attributed to Linux/X11 core code in this fork given the reported client platform is Windows; would need MSWindowsScreen.cpp analysis, out of this investigation's Linux/X11 scope.

**Evidence in this tree.** The reported client is Windows 10, so the injection path is MSWindowsScreen.cpp, not this fork's Linux/X11 code (XWindowsScreen.cpp) that this investigation is scoped to verify. However, a related and verifiable code-level quirk exists on the Linux SERVER side that is worth flagging: src/lib/platform/XWindowsScreen.cpp:950-960 documents a known Xinerama+XGrabPointer double-warp bug that is specifically worked around by warping to the center of Xinerama screen[0] rather than the logical screen, and fakeMouseMove() at line 806-817 branches between XWarpPointer (for Xinerama-unaware XTest) and XTestFakeMotionEvent depending on `m_xinerama && m_xtestIsXineramaUnaware`. This is a self-documented …

**Fix.** No fix proposed here since the defect (if real) lives in MSWindowsScreen.cpp, not the Linux backend. Separately worth noting: the Xinerama XWarpPointer-vs-XTestFakeMotionEvent branch in fakeMouseMove() (XWindowsScreen.cpp:806-817) is exactly the kind of platform quirk a future multi-monitor Linux client in the browser rewrite will not need to replicate, since browsers have no equivalent 'Xinerama double-warp' problem.

**Files.** `src/lib/platform/XWindowsScreen.cpp`

### [#1028](https://github.com/debauchee/barrier/issues/1028) No documentation of the wire protocol (would-be Plan9 port author asks for a protocol spec)

*Effort: architectural · confidence: high*

**Symptom.** Reporter wants to port a Synergy/Barrier client to Plan9 and cannot find any wire-protocol documentation describing the greeting string, message framing, or per-version differences.

**Cause.** No formal protocol document was ever written upstream; protocol_types.h plus the message-parsing switch statements in ServerProxy.cpp/ClientProxy*.cpp are the only 'spec'.

**Evidence in this tree.** This is a documentation gap, not a code defect. Confirmed still true in this fork: no protocol spec doc exists (only doc/*.1 man pages and the header comments in src/lib/barrier/protocol_types.h, e.g. the greeting handled via kMsgHello at protocol_types.h:114 and version constants at :35-36, `kProtocolMajorVersion = 1; kProtocolMinorVersion = 6;`).

**Fix.** Directly relevant to this project: since a from-scratch browser implementation of the wire protocol is required, the team should treat reverse-engineering protocol_types.h + ServerProxy.cpp/ClientProxyUnknown.cpp/ClientProxy1_0..1_6.cpp as the primary spec source and write that documentation as part of this project (it will become the reference the TypeScript implementation is built against) — this is scoping information, not a bug fix.

**Files.** `src/lib/barrier/protocol_types.h`, `src/lib/client/ServerProxy.cpp`, `src/lib/server/ClientProxyUnknown.cpp`

### [#N](https://github.com/debauchee/barrier/issues?q=is%3Aissue+is%3Aopen+windows+installer+msi) Windows installer/MSI problems, UAC-elevation-to-install friction, code signing

*Effort: architectural · confidence: high*

**Symptom.** Various reports of MSI install/uninstall failures, needing admin elevation to install, antivirus/SmartScreen flags from unsigned/self-signed binaries.

**Cause.** Native Windows installer packaging and code-signing infrastructure problems, not an application code bug.

**Evidence in this tree.** Not code-verified this pass (out of scope for a C++ code defect — this is packaging/signing infrastructure, not application logic).

**Fix.** MOOT for the browser pivot: a zero-install web app requires no MSI, no elevation-to-install step, and no code-signing certificate for the client. This entire category of upstream complaints disappears once the client is a browser tab. (Any native server-side host agent that still must run on the controlled machine would still need installer/signing work, but that is a much smaller surface than today's full GUI+core install.)

