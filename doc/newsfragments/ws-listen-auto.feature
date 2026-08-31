`--ws-listen` now works with no address at all: the browser-facing listener
binds every interface on port 24801 and the server prints each address it can
actually be reached at, closest first, so there is no interface to look up
before connecting from a phone or a second computer. A bare port and
`--ws-listen auto` are accepted too. The console fills its connect form from
`?address=`, `?name=` and `?token=` in the page URL, and falls back to the host
the page was served from when that is a machine on your own network.
