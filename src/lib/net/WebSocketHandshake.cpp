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

#include "net/WebSocketHandshake.h"

#include <openssl/evp.h>
#include <openssl/rand.h>

#include <algorithm>
#include <cctype>
#include <cstring>
#include <map>
#include <sstream>

namespace barrier {
namespace websocket {

namespace {

// RFC 6455 section 1.3. Not a secret; every implementation uses this value.
const char* const kGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const char* const kTokenProtocolPrefix = "barrier-token.";

std::string to_lower(const std::string& s)
{
    std::string out = s;
    std::transform(out.begin(), out.end(), out.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return out;
}

std::string trim(const std::string& s)
{
    const std::size_t first = s.find_first_not_of(" \t");
    if (first == std::string::npos) {
        return std::string();
    }
    const std::size_t last = s.find_last_not_of(" \t\r");
    return s.substr(first, last - first + 1);
}

/*!
Compares two strings without an early exit.

The token is a bearer secret, so a byte-by-byte comparison that returns on the
first mismatch would leak its prefix through timing to anyone who can make
repeated connections.
*/
bool constant_time_equals(const std::string& a, const std::string& b)
{
    if (a.size() != b.size()) {
        return false;
    }
    unsigned char diff = 0;
    for (std::size_t i = 0; i < a.size(); ++i) {
        diff |= static_cast<unsigned char>(a[i]) ^ static_cast<unsigned char>(b[i]);
    }
    return diff == 0;
}

/*!
Reverses application/x-www-form-urlencoded escaping.

The browser WebSocket API cannot set headers, so the token travels in the query
string, and URLSearchParams percent-encodes anything reserved on the way out --
'+' becomes %2B, a space becomes '+', and so on. Comparing the still-encoded
text against the configured token would reject every legitimate connection whose
token contains such a character. Generated tokens use a URL-safe alphabet and so
were unaffected, which is precisely why this was easy to miss.
*/
std::string url_decode(const std::string& text)
{
    std::string out;
    out.reserve(text.size());

    auto hex_value = [](char c) -> int {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    };

    for (std::size_t i = 0; i < text.size(); ++i) {
        if (text[i] == '+') {
            out.push_back(' ');
        } else if (text[i] == '%' && i + 2 < text.size()) {
            const int hi = hex_value(text[i + 1]);
            const int lo = hex_value(text[i + 2]);
            if (hi < 0 || lo < 0) {
                // Not a valid escape; keep it verbatim rather than guessing.
                out.push_back(text[i]);
                continue;
            }
            out.push_back(static_cast<char>((hi << 4) | lo));
            i += 2;
        } else {
            out.push_back(text[i]);
        }
    }
    return out;
}

//! Extracts the value of \p name from a URL query string, percent-decoded.
std::string query_param(const std::string& target, const std::string& name)
{
    const std::size_t q = target.find('?');
    if (q == std::string::npos) {
        return std::string();
    }
    std::string query = target.substr(q + 1);
    std::size_t pos = 0;
    while (pos <= query.size()) {
        std::size_t amp = query.find('&', pos);
        if (amp == std::string::npos) {
            amp = query.size();
        }
        const std::string pair = query.substr(pos, amp - pos);
        const std::size_t eq = pair.find('=');
        if (eq != std::string::npos && pair.substr(0, eq) == name) {
            return url_decode(pair.substr(eq + 1));
        }
        if (amp == query.size()) {
            break;
        }
        pos = amp + 1;
    }
    return std::string();
}

std::string http_error(int status, const char* reason, const std::string& detail)
{
    std::ostringstream out;
    out << "HTTP/1.1 " << status << ' ' << reason << "\r\n"
        << "Content-Type: text/plain; charset=utf-8\r\n"
        << "Content-Length: " << detail.size() << "\r\n"
        << "Connection: close\r\n"
        << "\r\n"
        << detail;
    return out.str();
}

} // namespace

std::string base64_encode(const UInt8* data, std::size_t size)
{
    static const char kAlphabet[] =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

    std::string out;
    out.reserve(((size + 2) / 3) * 4);

    std::size_t i = 0;
    while (i + 2 < size) {
        const UInt32 triple = (static_cast<UInt32>(data[i]) << 16) |
                              (static_cast<UInt32>(data[i + 1]) << 8) |
                              static_cast<UInt32>(data[i + 2]);
        out.push_back(kAlphabet[(triple >> 18) & 0x3f]);
        out.push_back(kAlphabet[(triple >> 12) & 0x3f]);
        out.push_back(kAlphabet[(triple >> 6) & 0x3f]);
        out.push_back(kAlphabet[triple & 0x3f]);
        i += 3;
    }

    const std::size_t remaining = size - i;
    if (remaining == 1) {
        const UInt32 triple = static_cast<UInt32>(data[i]) << 16;
        out.push_back(kAlphabet[(triple >> 18) & 0x3f]);
        out.push_back(kAlphabet[(triple >> 12) & 0x3f]);
        out.push_back('=');
        out.push_back('=');
    } else if (remaining == 2) {
        const UInt32 triple = (static_cast<UInt32>(data[i]) << 16) |
                              (static_cast<UInt32>(data[i + 1]) << 8);
        out.push_back(kAlphabet[(triple >> 18) & 0x3f]);
        out.push_back(kAlphabet[(triple >> 12) & 0x3f]);
        out.push_back(kAlphabet[(triple >> 6) & 0x3f]);
        out.push_back('=');
    }

    return out;
}

std::string compute_accept_key(const std::string& key)
{
    const std::string material = key + kGuid;

    unsigned char digest[EVP_MAX_MD_SIZE];
    unsigned int digest_len = 0;
    if (EVP_Digest(material.data(), material.size(), digest, &digest_len, EVP_sha1(), nullptr) != 1) {
        return std::string();
    }
    return base64_encode(digest, digest_len);
}

std::string generate_token(std::size_t bytes)
{
    std::vector<UInt8> raw(bytes);
    if (RAND_bytes(raw.data(), static_cast<int>(raw.size())) != 1) {
        return std::string();
    }
    // Base64 with the URL-safe alphabet and no padding, so the token can be
    // dropped straight into a query string without escaping.
    std::string token = base64_encode(raw.data(), raw.size());
    for (char& c : token) {
        if (c == '+') c = '-';
        else if (c == '/') c = '_';
    }
    while (!token.empty() && token.back() == '=') {
        token.pop_back();
    }
    return token;
}

bool looks_like_http_request(const UInt8* data, std::size_t size)
{
    static const char* const kVerbs[] = {"GET ", "POST", "HEAD", "PUT ", "OPTI", "DELE"};
    if (size < 4) {
        return false;
    }
    for (const char* verb : kVerbs) {
        if (std::memcmp(data, verb, 4) == 0) {
            return true;
        }
    }
    return false;
}

Handshake::Handshake(HandshakeConfig config) :
    config_(std::move(config))
{
}

HandshakeStatus Handshake::reject(int status, const char* reason, const std::string& detail)
{
    resolved_ = true;
    error_ = detail;
    response_ = http_error(status, reason, detail + "\n");
    return HandshakeStatus::Failed;
}

HandshakeStatus Handshake::append(const UInt8* data, std::size_t size)
{
    if (resolved_) {
        return response_.empty() ? HandshakeStatus::Failed : HandshakeStatus::Complete;
    }

    buffer_.append(reinterpret_cast<const char*>(data), size);

    if (buffer_.size() > config_.max_request_size) {
        return reject(431, "Request Header Fields Too Large",
                      "the upgrade request exceeded the maximum size");
    }

    const std::size_t end = buffer_.find("\r\n\r\n");
    if (end == std::string::npos) {
        // Reject early if the peer clearly is not speaking HTTP, rather than
        // waiting for a terminator that will never come.
        if (buffer_.size() >= 4 &&
            !looks_like_http_request(reinterpret_cast<const UInt8*>(buffer_.data()), buffer_.size())) {
            return reject(400, "Bad Request",
                          "expected an HTTP upgrade request; a raw Barrier client should use the "
                          "standard listen port rather than the WebSocket port");
        }
        return HandshakeStatus::NeedMoreData;
    }

    consumed_ = end + 4;
    return process(buffer_.substr(0, end + 2));
}

HandshakeStatus Handshake::process(const std::string& request)
{
    std::istringstream stream(request);
    std::string line;

    if (!std::getline(stream, line)) {
        return reject(400, "Bad Request", "empty request");
    }
    if (!line.empty() && line.back() == '\r') {
        line.pop_back();
    }

    // Request line: METHOD SP target SP HTTP/1.1
    std::istringstream request_line(line);
    std::string method, target, version;
    request_line >> method >> target >> version;
    if (method != "GET") {
        return reject(405, "Method Not Allowed", "a WebSocket upgrade must use GET");
    }
    if (version != "HTTP/1.1") {
        return reject(505, "HTTP Version Not Supported", "a WebSocket upgrade requires HTTP/1.1");
    }

    std::map<std::string, std::string> headers;
    while (std::getline(stream, line)) {
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        if (line.empty()) {
            break;
        }
        const std::size_t colon = line.find(':');
        if (colon == std::string::npos) {
            return reject(400, "Bad Request", "malformed header line");
        }
        const std::string name = to_lower(trim(line.substr(0, colon)));
        const std::string value = trim(line.substr(colon + 1));
        // Duplicate headers are joined the way RFC 7230 section 3.2.2 requires,
        // so a second Origin cannot silently shadow the first.
        auto it = headers.find(name);
        if (it == headers.end()) {
            headers.emplace(name, value);
        } else {
            it->second += ", " + value;
        }
    }

    origin_ = headers.count("origin") ? headers["origin"] : std::string();

    const std::string upgrade = to_lower(headers.count("upgrade") ? headers["upgrade"] : "");
    if (upgrade != "websocket") {
        return reject(400, "Bad Request", "missing or unexpected Upgrade header");
    }

    const std::string connection = to_lower(headers.count("connection") ? headers["connection"] : "");
    if (connection.find("upgrade") == std::string::npos) {
        return reject(400, "Bad Request", "Connection header does not request an upgrade");
    }

    const std::string ws_version = headers.count("sec-websocket-version")
                                       ? headers["sec-websocket-version"]
                                       : std::string();
    if (ws_version != "13") {
        // RFC 6455 section 4.2.2 requires advertising what we do support.
        resolved_ = true;
        error_ = "unsupported Sec-WebSocket-Version: " + ws_version;
        response_ = "HTTP/1.1 426 Upgrade Required\r\n"
                    "Sec-WebSocket-Version: 13\r\n"
                    "Content-Length: 0\r\n"
                    "Connection: close\r\n"
                    "\r\n";
        return HandshakeStatus::Failed;
    }

    const std::string key = headers.count("sec-websocket-key") ? headers["sec-websocket-key"] : "";
    if (key.empty()) {
        return reject(400, "Bad Request", "missing Sec-WebSocket-Key");
    }

    // Origin allowlist. A browser always sends Origin, so a missing one means a
    // non-browser client, which the allowlist is not designed to police -- but
    // if an allowlist is configured at all, an absent Origin is refused too,
    // since permitting it would let any non-browser attacker bypass the check.
    if (!config_.allowed_origins.empty()) {
        const bool permitted =
            std::find(config_.allowed_origins.begin(), config_.allowed_origins.end(), origin_) !=
            config_.allowed_origins.end();
        if (!permitted) {
            return reject(403, "Forbidden",
                          "origin \"" + origin_ + "\" is not in the allowed list");
        }
    }

    // Shared-secret check. Accepted either as ?token=... on the request target
    // or as a subprotocol, because the browser WebSocket API cannot set headers
    // but can set both of those.
    std::string offered_protocol;
    if (!config_.auth_token.empty()) {
        std::string presented = query_param(target, "token");
        if (presented.empty() && headers.count("sec-websocket-protocol")) {
            std::istringstream protocols(headers["sec-websocket-protocol"]);
            std::string entry;
            while (std::getline(protocols, entry, ',')) {
                const std::string candidate = trim(entry);
                if (candidate.compare(0, std::strlen(kTokenProtocolPrefix), kTokenProtocolPrefix) == 0) {
                    presented = candidate.substr(std::strlen(kTokenProtocolPrefix));
                    offered_protocol = candidate;
                    break;
                }
            }
        }
        if (!constant_time_equals(presented, config_.auth_token)) {
            return reject(401, "Unauthorized", "missing or incorrect connection token");
        }
    }

    const std::string accept = compute_accept_key(key);
    if (accept.empty()) {
        return reject(500, "Internal Server Error", "failed to compute the accept key");
    }

    std::ostringstream out;
    out << "HTTP/1.1 101 Switching Protocols\r\n"
        << "Upgrade: websocket\r\n"
        << "Connection: Upgrade\r\n"
        << "Sec-WebSocket-Accept: " << accept << "\r\n";
    if (!offered_protocol.empty()) {
        // Echoing the selected subprotocol is mandatory when we accept one.
        out << "Sec-WebSocket-Protocol: " << offered_protocol << "\r\n";
    }
    out << "\r\n";

    resolved_ = true;
    response_ = out.str();
    return HandshakeStatus::Complete;
}

} // namespace websocket
} // namespace barrier
