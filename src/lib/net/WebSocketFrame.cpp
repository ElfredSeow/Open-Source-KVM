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

#include "net/WebSocketFrame.h"

#include <cstdint>
#include <cstring>

namespace barrier {
namespace websocket {

namespace {

// Frames larger than this are split. Keeping frames modest bounds the transient
// allocation in encode_frame() and keeps a single slow write from stalling a
// large clipboard transfer for long.
const std::size_t kMaxOutgoingFrame = 64u * 1024u;

bool is_control(Opcode opcode)
{
    return (static_cast<UInt8>(opcode) & 0x08u) != 0;
}

void append_u16(std::vector<UInt8>& out, UInt16 value)
{
    out.push_back(static_cast<UInt8>((value >> 8) & 0xffu));
    out.push_back(static_cast<UInt8>(value & 0xffu));
}

} // namespace

std::vector<UInt8> encode_frame(Opcode opcode, const UInt8* payload, std::size_t size, bool mask)
{
    std::vector<UInt8> out;
    out.reserve(size + MAX_HEADER_SIZE);

    // FIN is always set: callers that need to split a large payload emit
    // several complete messages rather than a fragmented one, which is legal
    // for a byte stream and keeps the peer's reassembly cheap.
    out.push_back(static_cast<UInt8>(0x80u | static_cast<UInt8>(opcode)));

    const UInt8 mask_bit = mask ? 0x80u : 0x00u;
    if (size < 126) {
        out.push_back(static_cast<UInt8>(mask_bit | static_cast<UInt8>(size)));
    } else if (size <= 0xffffu) {
        out.push_back(static_cast<UInt8>(mask_bit | 126u));
        append_u16(out, static_cast<UInt16>(size));
    } else {
        out.push_back(static_cast<UInt8>(mask_bit | 127u));
        // 64-bit big-endian length. The high word is always zero for us given
        // MAX_MESSAGE_SIZE, but the wire format demands all eight bytes.
        for (int shift = 56; shift >= 0; shift -= 8) {
            out.push_back(static_cast<UInt8>((static_cast<std::uint64_t>(size) >> shift) & 0xffu));
        }
    }

    if (mask) {
        // We never mask in practice (a server must not), so this path exists
        // only for tests and a possible future client role. A fixed key would
        // be wrong for a real client; callers that need one must supply
        // randomness of their own.
        const UInt8 key[4] = {0, 0, 0, 0};
        out.insert(out.end(), key, key + 4);
        for (std::size_t i = 0; i < size; ++i) {
            out.push_back(static_cast<UInt8>(payload[i] ^ key[i % 4]));
        }
    } else if (size > 0) {
        out.insert(out.end(), payload, payload + size);
    }

    return out;
}

std::vector<UInt8> encode_frame(Opcode opcode)
{
    return encode_frame(opcode, nullptr, 0, false);
}

std::vector<UInt8> encode_close(CloseCode code, const std::string& reason)
{
    std::vector<UInt8> payload;
    payload.reserve(2 + reason.size());
    append_u16(payload, static_cast<UInt16>(code));
    payload.insert(payload.end(), reason.begin(), reason.end());
    return encode_frame(Opcode::Close, payload.data(), payload.size(), false);
}

std::size_t max_outgoing_frame_size()
{
    return kMaxOutgoingFrame;
}

FrameParser::FrameParser(bool expect_masked, std::size_t max_message) :
    expect_masked_(expect_masked),
    max_message_(max_message)
{
}

bool FrameParser::fail(CloseCode code, const std::string& reason)
{
    has_error_ = true;
    error_ = reason;
    error_code_ = code;
    return false;
}

bool FrameParser::append(const UInt8* data, std::size_t size, std::vector<Message>& out)
{
    if (has_error_) {
        return false;
    }

    // Refuse to grow without bound while waiting for the rest of a frame. The
    // ceiling accounts for a maximum-size payload plus its header.
    if (buffer_.size() + size > max_message_ + MAX_HEADER_SIZE) {
        return fail(CloseCode::MessageTooBig, "frame exceeds the maximum message size");
    }

    buffer_.insert(buffer_.end(), data, data + size);
    return parse_available(out);
}

bool FrameParser::parse_available(std::vector<Message>& out)
{
    std::size_t offset = 0;

    for (;;) {
        const std::size_t available = buffer_.size() - offset;
        if (available < 2) {
            break;
        }

        const UInt8 b0 = buffer_[offset];
        const UInt8 b1 = buffer_[offset + 1];

        const bool fin = (b0 & 0x80u) != 0;
        const UInt8 rsv = static_cast<UInt8>(b0 & 0x70u);
        const Opcode opcode = static_cast<Opcode>(b0 & 0x0fu);
        const bool masked = (b1 & 0x80u) != 0;
        std::uint64_t payload_len = static_cast<std::uint64_t>(b1 & 0x7fu);

        if (rsv != 0) {
            // We negotiate no extensions, so any reserved bit is a violation.
            return fail(CloseCode::ProtocolError, "reserved bits set without a negotiated extension");
        }

        switch (opcode) {
            case Opcode::Continuation:
            case Opcode::Text:
            case Opcode::Binary:
            case Opcode::Close:
            case Opcode::Ping:
            case Opcode::Pong:
                break;
            default:
                return fail(CloseCode::ProtocolError, "unknown opcode");
        }

        if (is_control(opcode)) {
            // RFC 6455 section 5.5: control frames must not be fragmented and
            // carry at most 125 bytes.
            if (!fin) {
                return fail(CloseCode::ProtocolError, "fragmented control frame");
            }
            if (payload_len > 125) {
                return fail(CloseCode::ProtocolError, "oversized control frame");
            }
            // Section 5.5.1: a Close body is either empty or begins with a
            // two-byte status code. A single byte is neither.
            if (opcode == Opcode::Close && payload_len == 1) {
                return fail(CloseCode::ProtocolError, "close frame with a one-byte body");
            }
        }

        if (masked != expect_masked_) {
            return fail(CloseCode::ProtocolError,
                        expect_masked_ ? "client frame was not masked"
                                       : "server frame was masked");
        }

        std::size_t header = 2;
        if (payload_len == 126) {
            if (available < header + 2) break;
            payload_len = (static_cast<std::uint64_t>(buffer_[offset + 2]) << 8) |
                          static_cast<std::uint64_t>(buffer_[offset + 3]);
            header += 2;
        } else if (payload_len == 127) {
            if (available < header + 8) break;
            payload_len = 0;
            for (std::size_t i = 0; i < 8; ++i) {
                payload_len = (payload_len << 8) | static_cast<std::uint64_t>(buffer_[offset + 2 + i]);
            }
            // RFC 6455 section 5.2: the most significant bit of a 64-bit length
            // must be 0.
            if ((payload_len >> 63) != 0) {
                return fail(CloseCode::ProtocolError, "64-bit length has the high bit set");
            }
            header += 8;
        }

        if (payload_len > max_message_) {
            return fail(CloseCode::MessageTooBig, "frame payload exceeds the maximum message size");
        }

        if (masked) {
            if (available < header + 4) break;
            header += 4;
        }

        const std::size_t total = header + static_cast<std::size_t>(payload_len);
        if (available < total) {
            break;
        }

        const UInt8* payload = buffer_.data() + offset + header;
        std::vector<UInt8> unmasked;
        if (masked && payload_len > 0) {
            const UInt8* key = buffer_.data() + offset + header - 4;
            unmasked.resize(static_cast<std::size_t>(payload_len));
            for (std::size_t i = 0; i < unmasked.size(); ++i) {
                unmasked[i] = static_cast<UInt8>(payload[i] ^ key[i % 4]);
            }
            payload = unmasked.data();
        }

        if (is_control(opcode)) {
            if (opcode == Opcode::Close && payload_len >= 2) {
                // Section 7.4.1: these codes describe how a connection ended
                // and are never legal on the wire.
                const UInt16 status =
                    static_cast<UInt16>((static_cast<UInt16>(payload[0]) << 8) | payload[1]);
                const bool reserved = status < 1000 || status == 1004 || status == 1005 ||
                                      status == 1006 || status == 1015 ||
                                      (status >= 1016 && status <= 2999);
                if (reserved) {
                    return fail(CloseCode::ProtocolError, "close frame with a reserved status code");
                }
            }
            Message msg;
            msg.opcode = opcode;
            msg.payload.assign(payload, payload + payload_len);
            out.push_back(std::move(msg));
        } else if (opcode == Opcode::Continuation) {
            if (!in_fragment_) {
                return fail(CloseCode::ProtocolError, "continuation frame without a started message");
            }
            if (fragment_.size() + payload_len > max_message_) {
                return fail(CloseCode::MessageTooBig, "reassembled message exceeds the maximum size");
            }
            fragment_.insert(fragment_.end(), payload, payload + payload_len);
            if (fin) {
                Message msg;
                msg.opcode = fragment_opcode_;
                msg.payload = std::move(fragment_);
                fragment_.clear();
                in_fragment_ = false;
                out.push_back(std::move(msg));
            }
        } else {
            if (in_fragment_) {
                return fail(CloseCode::ProtocolError, "new data frame while a message was still fragmented");
            }
            if (fin) {
                Message msg;
                msg.opcode = opcode;
                msg.payload.assign(payload, payload + payload_len);
                out.push_back(std::move(msg));
            } else {
                fragment_opcode_ = opcode;
                fragment_.assign(payload, payload + payload_len);
                in_fragment_ = true;
            }
        }

        offset += total;
    }

    if (offset > 0) {
        buffer_.erase(buffer_.begin(), buffer_.begin() + static_cast<std::ptrdiff_t>(offset));
    }
    return true;
}

} // namespace websocket
} // namespace barrier
