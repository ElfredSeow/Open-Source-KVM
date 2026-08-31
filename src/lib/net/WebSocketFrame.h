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

//! RFC 6455 section 5.2 opcodes.
enum class Opcode : UInt8 {
    Continuation = 0x0,
    Text         = 0x1,
    Binary       = 0x2,
    Close        = 0x8,
    Ping         = 0x9,
    Pong         = 0xA
};

//! RFC 6455 section 7.4.1 close codes, limited to the ones we send.
enum class CloseCode : UInt16 {
    Normal          = 1000,
    GoingAway       = 1001,
    ProtocolError   = 1002,
    UnsupportedData = 1003,
    PolicyViolation = 1008,
    MessageTooBig   = 1009,
    InternalError   = 1011
};

/*!
An assembled application message, produced once all of its fragments have
arrived. The Barrier protocol is a byte stream, so a message is simply a run of
bytes to hand to the layer above; \c opcode is retained because control frames
must be answered rather than forwarded.
*/
struct Message {
    Opcode opcode = Opcode::Binary;
    std::vector<UInt8> payload;
};

//! Largest single application message we will assemble before giving up.
/*!
The Barrier protocol never legitimately produces a message anywhere near this
size (the largest is a clipboard chunk, bounded by clipboardSharingSize), so
this exists purely to stop a hostile peer from making us buffer without bound.
*/
static const std::size_t MAX_MESSAGE_SIZE = 4u * 1024u * 1024u;

//! Largest frame header we can encounter: 2 + 8 length bytes + 4 mask bytes.
static const std::size_t MAX_HEADER_SIZE = 14;

/*!
Serialises one frame.

\p mask must be false for server-to-client frames: RFC 6455 section 5.1 requires
that a server never mask, and browsers close the connection if it does.
*/
std::vector<UInt8> encode_frame(Opcode opcode, const UInt8* payload, std::size_t size,
                                bool mask = false);

//! Convenience wrapper for an empty-payload frame.
std::vector<UInt8> encode_frame(Opcode opcode);

//! Builds a Close frame carrying \p code and an optional UTF-8 reason.
std::vector<UInt8> encode_close(CloseCode code, const std::string& reason = std::string());

//! Largest payload we place in a single outgoing frame before splitting.
std::size_t max_outgoing_frame_size();

/*!
Incremental frame parser.

Bytes are pushed in as they arrive from the socket, in arbitrary chunk sizes,
and completed application messages fall out. Fragmentation (RFC 6455 section
5.4) is handled by accumulating continuation frames until the FIN bit is seen.
Control frames may be interleaved with a fragmented message, and are surfaced
immediately without disturbing the partial message.

The parser is deliberately strict, because it sits directly on an untrusted
network: a violation sets an error rather than attempting recovery, and the
caller is expected to close the connection.
*/
class FrameParser {
public:
    explicit FrameParser(bool expect_masked = true, std::size_t max_message = MAX_MESSAGE_SIZE);

    /*!
    Feeds \p size bytes into the parser, appending every completed message to
    \p out.

    \return false if the peer violated the protocol; \c error() then describes
    what happened and the connection must be closed.
    */
    bool append(const UInt8* data, std::size_t size, std::vector<Message>& out);

    bool has_error() const { return has_error_; }
    const std::string& error() const { return error_; }
    CloseCode error_code() const { return error_code_; }

private:
    bool fail(CloseCode code, const std::string& reason);
    bool parse_available(std::vector<Message>& out);

    // Whether the peer is a client (so its frames must be masked). Always true
    // for us today, since we only ever act as the WebSocket server.
    bool expect_masked_;
    std::size_t max_message_;

    std::vector<UInt8> buffer_;

    // Partially assembled application message across continuation frames.
    std::vector<UInt8> fragment_;
    Opcode fragment_opcode_ = Opcode::Binary;
    bool in_fragment_ = false;

    bool has_error_ = false;
    std::string error_;
    CloseCode error_code_ = CloseCode::ProtocolError;
};

} // namespace websocket
} // namespace barrier
