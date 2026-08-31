The Barrier protocol can now be carried over WebSocket, so a browser can be a
peer without anything being installed on the machine you are sitting at. Start
the server with `--ws-listen <address>` and connect the web console to it. The
listener requires a connection token by default (one is generated and printed
at startup) and can additionally be restricted to specific browser origins with
`--ws-allow-origin`.
