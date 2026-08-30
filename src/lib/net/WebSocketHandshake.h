/*
 * barrier -- mouse and keyboard sharing utility
 * Copyright (C) 2024 Open-Source-KVM contributors
 *
 * This package is free software; you can redistribute it and/or
 * modify it under the terms of the GNU General Public License
 * found in the file LICENSE that should have accompanied this file.
 *
 * This package is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

#pragma once

#include "common/basic_types.h"

#include <cstddef>
#include <string>
#include <vector>

namespace barrier {
namespace websocket {

/*!
Policy applied to an incoming WebSocket upgrade.

Two of these fields exist because WebSocket is *not* protected by the same
origin policy the way XMLHttpRequest and fetch are: a browser will happily let
any page open a WebSocket to any host it can reach, including 127.0.0.1, and the
browser sends the request without asking anyone's permission. The only thing
standing between a hostile web page and a Barrier server listening on loopback
is what the server itself checks. So the server checks.
*/
struct HandshakeConfig {
    /*!
    Origins permitted to connect, compared verbatim and case-sensitively against
    the request's \c Origin header (for example
    "https://elfredseow.github.io").

    An empty list disables the check, which is only safe when the listener is
    bound to loopback and a token is required.
    */
    std::vector<std::string> allowed_origins;

    /*!
    Shared secret the client must present, either as a \c token query parameter
    on the request target or as a \c Sec-WebSocket-Protocol value of the form
    "barrier-token.<token>".

    Empty disables the check. Leaving both this and \c allowed_origins empty is
    reported as a warning by the listen socket, because it means any page the
    user visits can reach the server.
    */
    std::string auth_token;

    //! Refuse a request whose headers exceed this size, in bytes.
    std::size_t max_request_size = 8192;
};

enum class HandshakeStatus {
    //! The request is incomplete; feed more bytes.
    NeedMoreData,
    //! The upgrade succeeded; write response() and switch to frame mode.
    Complete,
    //! The upgrade was rejected; write response() (an HTTP error) and close.
    Failed
};

/*!
Server side of the RFC 6455 opening handshake.

The parser accumulates an HTTP/1.1 request until the blank line that terminates
its headers, validates it, and produces the bytes of the response. It never
consumes past the end of the request, so any bytes the client pipelined behind
it remain available for the frame parser.
*/
class Handshake {
public:
    explicit Handshake(HandshakeConfig config);

    //! Feeds received bytes in. Safe to call again after NeedMoreData.
    HandshakeStatus append(const UInt8* data, std::size_t size);

    //! Response bytes to write to the peer, valid once append() has resolved.
    const std::string& response() const { return response_; }

    //! Human-readable reason for a Failed result.
    const std::string& error() const { return error_; }

    //! Number of received bytes that formed the request line and headers.
    std::size_t consumed() const { return consumed_; }

    //! The request's Origin header, for logging. Empty if none was sent.
    const std::string& origin() const { return origin_; }

private:
    HandshakeStatus reject(int status, const char* reason, const std::string& detail);
    HandshakeStatus process(const std::string& request);

    HandshakeConfig config_;
    std::string buffer_;
    std::string response_;
    std::string error_;
    std::string origin_;
    std::size_t consumed_ = 0;
    bool resolved_ = false;
};

/*!
True if \p data begins with something that could be the start of an HTTP request
line. Used to tell a browser apart from a legacy Barrier client that has
connected to the wrong port, so the mistake can be reported clearly.
*/
bool looks_like_http_request(const UInt8* data, std::size_t size);

/*!
Computes the \c Sec-WebSocket-Accept value for \p key: the base64 of the SHA-1
of the key concatenated with the fixed GUID from RFC 6455 section 1.3.

SHA-1 appears here because the RFC mandates it. It is a handshake formality with
no security role -- it proves neither identity nor integrity, and nothing about
the connection's confidentiality depends on it -- so its cryptographic weakness
is not relevant. Authentication is handled by HandshakeConfig::auth_token and
confidentiality by running the listener over TLS.
*/
std::string compute_accept_key(const std::string& key);

//! Base64 encoder, exposed for testing.
std::string base64_encode(const UInt8* data, std::size_t size);

/*!
Generates a URL-safe random connection token.

Used when the WebSocket listener is enabled without an explicit token, so the
default configuration is authenticated rather than open. Returns an empty string
if the platform's CSPRNG is unavailable, which callers must treat as fatal
rather than falling back to an unauthenticated listener.
*/
std::string generate_token(std::size_t bytes = 24);

} // namespace websocket
} // namespace barrier
