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

#include "net/WebSocketSocket.h"

#include "arch/Arch.h"
#include "arch/XArch.h"
#include "base/IEventQueue.h"
#include "base/Log.h"
#include "mt/Lock.h"
#include "net/TSocketMultiplexerMethodJob.h"

#include <algorithm>
#include <cstring>

namespace ws = barrier::websocket;

namespace {

// Matches the ceiling TCPSocket applies to its own input buffer.
const std::size_t MAX_INPUT_BUFFER_SIZE = 1024 * 1024;

} // namespace

WebSocketSocket::WebSocketSocket(IEventQueue* events, SocketMultiplexer* socketMultiplexer,
                                 ArchSocket socket, ws::HandshakeConfig config) :
    TCPSocket(events, socketMultiplexer, socket, DeferServicing::yes),
    handshake_(std::move(config)),
    // We are always the server, so every frame the peer sends must be masked.
    parser_(true)
{
    // Only now that handshake_ and parser_ exist, and the vtable points here,
    // is it safe for the multiplexer thread to call doRead(). Registering any
    // earlier let TCPSocket::doRead() consume the HTTP upgrade request as if it
    // were Barrier protocol, which showed up as a connection that never
    // completed its handshake.
    beginServicing();
}

WebSocketSocket::~WebSocketSocket() = default;

void WebSocketSocket::queue_raw(const std::vector<UInt8>& bytes)
{
    raw_out_.insert(raw_out_.end(), bytes.begin(), bytes.end());
}

void WebSocketSocket::queue_raw(const std::string& bytes)
{
    raw_out_.insert(raw_out_.end(), bytes.begin(), bytes.end());
}

void WebSocketSocket::flush_raw()
{
    // Write errors propagate: the caller is responsible for translating them
    // into socket state, and swallowing them here would leave a dead socket
    // looking healthy.
    while (!raw_out_.empty()) {
        const int wrote = static_cast<int>(
            ARCH->writeSocket(getSocket(), raw_out_.data(), raw_out_.size()));
        if (wrote <= 0) {
            return;
        }
        raw_out_.erase(raw_out_.begin(), raw_out_.begin() + wrote);
    }
}

void WebSocketSocket::fail(ws::CloseCode code, const std::string& reason)
{
    LOG((CLOG_WARN "websocket: %s", reason.c_str()));
    if (state_ == State::Open) {
        queue_raw(ws::encode_close(code, reason));
    }
    state_ = State::Closing;
    fatal_ = true;
}

std::unique_ptr<ISocketMultiplexerJob> WebSocketSocket::newJob()
{
    // note -- must have the mutex locked on entry, same contract as the base.
    if (getSocket() == nullptr) {
        return {};
    }

    if (!m_connected) {
        // We are only ever constructed around an already-accepted socket, so
        // this is the teardown path; let the base class decide.
        return TCPSocket::newJob();
    }

    const bool app_pending = (state_ == State::Open) && (m_outputBuffer.getSize() > 0);
    const bool want_write =
        isWritable() && (!raw_out_.empty() || !pending_frame_.empty() || app_pending);

    if (!isReadable() && !want_write) {
        return {};
    }

    return std::make_unique<TSocketMultiplexerMethodJob>(
        [this](auto j, auto r, auto w, auto e) { return serviceConnected(j, r, w, e); },
        getSocket(), isReadable(), want_write);
}

bool WebSocketSocket::dispatch(const ws::Message& message)
{
    switch (message.opcode) {
        case ws::Opcode::Binary:
            if (!message.payload.empty()) {
                m_inputBuffer.write(message.payload.data(),
                                    static_cast<UInt32>(message.payload.size()));
            }
            return true;

        case ws::Opcode::Text:
            // The Barrier protocol is binary. A Text frame means the peer is
            // confused about what it is talking to, and forwarding it would
            // desynchronise the packet parser above us.
            fail(ws::CloseCode::UnsupportedData, "received a text frame; this endpoint is binary only");
            return false;

        case ws::Opcode::Ping:
            // RFC 6455 section 5.5.3: a Pong must carry the Ping's payload.
            queue_raw(ws::encode_frame(ws::Opcode::Pong, message.payload.data(),
                                       message.payload.size(), false));
            return true;

        case ws::Opcode::Pong:
            // Unsolicited or in reply to a Ping we never send; nothing to do.
            return true;

        case ws::Opcode::Close: {
            if (state_ == State::Open) {
                queue_raw(ws::encode_close(ws::CloseCode::Normal));
            }
            state_ = State::Closing;
            // Tell the layers above that no more input is coming. The
            // connection itself is torn down once the Close frame drains.
            sendEvent(m_events->forIStream().inputShutdown());
            return true;
        }

        case ws::Opcode::Continuation:
        default:
            fail(ws::CloseCode::ProtocolError, "unexpected opcode reached dispatch");
            return false;
    }
}

bool WebSocketSocket::consume(const UInt8* data, std::size_t size)
{
    if (state_ == State::Handshaking) {
        const ws::HandshakeStatus status = handshake_.append(data, size);
        const std::size_t total_fed = handshake_bytes_fed_ + size;
        handshake_bytes_fed_ = total_fed;

        if (status == ws::HandshakeStatus::NeedMoreData) {
            return true;
        }

        queue_raw(handshake_.response());

        if (status == ws::HandshakeStatus::Failed) {
            LOG((CLOG_WARN "websocket upgrade refused: %s", handshake_.error().c_str()));
            state_ = State::Closing;
            fatal_ = true;
            return false;
        }

        origin_ = handshake_.origin();
        LOG((CLOG_DEBUG "websocket upgrade accepted%s%s",
             origin_.empty() ? "" : " from origin ", origin_.c_str()));
        state_ = State::Open;

        // Anything the client pipelined behind the request belongs to the
        // frame stream. consumed() counts from the first handshake byte ever
        // fed, so the leftover is the tail of this chunk.
        const std::size_t leftover = total_fed - handshake_.consumed();
        if (leftover == 0) {
            return true;
        }
        data = data + size - leftover;
        size = leftover;
        // fall through into the frame path below
    }

    if (state_ != State::Open) {
        // Closing: drop anything further rather than parsing it.
        return true;
    }

    std::vector<ws::Message> messages;
    if (!parser_.append(data, size, messages)) {
        fail(parser_.error_code(), parser_.error());
        return false;
    }

    for (const ws::Message& message : messages) {
        if (!dispatch(message)) {
            return false;
        }
    }
    return true;
}

TCPSocket::EJobResult WebSocketSocket::doRead()
{
    UInt8 buffer[4096];
    std::size_t bytesRead = ARCH->readSocket(getSocket(), buffer, sizeof(buffer));

    if (bytesRead == 0) {
        // Peer closed its write side.
        sendEvent(m_events->forIStream().inputShutdown());
        if (!isWritable() && m_inputBuffer.getSize() == 0) {
            sendEvent(m_events->forISocket().disconnected());
            m_connected = false;
        }
        m_readable = false;
        return kNew;
    }

    const bool wasEmpty = (m_inputBuffer.getSize() == 0);
    bool ok = true;

    do {
        ok = consume(buffer, bytesRead);
        if (!ok) {
            break;
        }
        if (m_inputBuffer.getSize() > MAX_INPUT_BUFFER_SIZE) {
            break;
        }
        bytesRead = ARCH->readSocket(getSocket(), buffer, sizeof(buffer));
    } while (bytesRead > 0);

    // Only signal readiness if application bytes actually appeared: a chunk may
    // have carried nothing but the handshake or a Ping, and waking the reader
    // for that would have it poll an empty buffer.
    if (wasEmpty && m_inputBuffer.getSize() > 0) {
        sendEvent(m_events->forIStream().inputReady());
    }

    // Push whatever is queued out now rather than waiting to be scheduled for
    // writing. See flush_raw() for why waiting is not safe, and note the
    // second reason for the application drain: the moment the upgrade
    // completes, ClientProxyUnknown's Hello is already sitting in
    // m_outputBuffer, and the browser will not send anything else until it
    // arrives. With no write interest on the job and no further inbound data,
    // both ends would wait for each other forever.
    //
    // These are the writes serviceConnected() would normally make, so a write
    // failure has to be turned into the same socket state it would produce.
    // Letting it escape into doRead()'s handler instead would treat a broken
    // pipe as a read error and leave the socket looking writable.
    try {
        flush_raw();

        if (raw_out_.empty() && fatal_) {
            // The rejection has been delivered; let the connection go.
            sendEvent(m_events->forISocket().disconnected());
            m_connected = false;
        }

        while (state_ == State::Open &&
               (m_outputBuffer.getSize() > 0 || !pending_frame_.empty())) {
            const std::size_t before = pending_frame_.size() - pending_frame_written_;
            const UInt32 buffered = m_outputBuffer.getSize();

            doWrite();

            // Stop as soon as a pass stops making progress, so a socket that
            // will not accept more data does not spin here.
            if (m_outputBuffer.getSize() == buffered &&
                pending_frame_.size() - pending_frame_written_ == before) {
                break;
            }
        }
    }
    catch (XArchNetworkShutdown&) {
        onOutputShutdown();
        sendEvent(m_events->forIStream().outputShutdown());
    }
    catch (XArchNetworkDisconnected&) {
        onDisconnected();
        sendEvent(m_events->forISocket().disconnected());
    }
    catch (XArchNetwork& e) {
        LOG((CLOG_WARN "error writing websocket: %s", e.what()));
        onDisconnected();
        sendEvent(m_events->forIStream().outputError());
        sendEvent(m_events->forISocket().disconnected());
    }

    return kNew;
}

TCPSocket::EJobResult WebSocketSocket::doWrite()
{
    // Control bytes and the handshake response jump the queue: they are already
    // framed (or must not be framed at all) and are small.
    if (!raw_out_.empty()) {
        flush_raw();
        if (raw_out_.empty() && fatal_) {
            // The rejection has been delivered; let the connection go.
            sendEvent(m_events->forISocket().disconnected());
            m_connected = false;
        }
        return kNew;
    }

    if (state_ != State::Open) {
        return kRetry;
    }

    // Finish a frame that a previous partial write left incomplete.
    if (!pending_frame_.empty()) {
        const std::size_t remaining = pending_frame_.size() - pending_frame_written_;
        const int wrote = static_cast<int>(ARCH->writeSocket(
            getSocket(), pending_frame_.data() + pending_frame_written_, remaining));
        if (wrote > 0) {
            pending_frame_written_ += static_cast<std::size_t>(wrote);
        }
        if (pending_frame_written_ < pending_frame_.size()) {
            return kRetry;
        }
        // The whole frame is out, so the application bytes it carried are now
        // genuinely delivered and may be dropped from the output buffer.
        discardWrittenData(static_cast<int>(pending_frame_app_bytes_));
        pending_frame_.clear();
        pending_frame_written_ = 0;
        pending_frame_app_bytes_ = 0;
        return kNew;
    }

    UInt32 bufferSize = m_outputBuffer.getSize();
    if (bufferSize == 0) {
        return kRetry;
    }

    const UInt32 chunk = static_cast<UInt32>(
        std::min<std::size_t>(bufferSize, ws::max_outgoing_frame_size()));
    const void* payload = m_outputBuffer.peek(chunk);

    pending_frame_ = ws::encode_frame(ws::Opcode::Binary,
                                      static_cast<const UInt8*>(payload), chunk, false);
    pending_frame_written_ = 0;
    pending_frame_app_bytes_ = chunk;

    const int wrote = static_cast<int>(
        ARCH->writeSocket(getSocket(), pending_frame_.data(), pending_frame_.size()));
    if (wrote > 0) {
        pending_frame_written_ = static_cast<std::size_t>(wrote);
    }
    if (pending_frame_written_ < pending_frame_.size()) {
        return kRetry;
    }

    discardWrittenData(static_cast<int>(pending_frame_app_bytes_));
    pending_frame_.clear();
    pending_frame_written_ = 0;
    pending_frame_app_bytes_ = 0;
    return kNew;
}
