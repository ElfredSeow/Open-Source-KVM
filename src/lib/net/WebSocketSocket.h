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

#include "net/TCPSocket.h"
#include "net/WebSocketFrame.h"
#include "net/WebSocketHandshake.h"

#include <memory>
#include <vector>

class IEventQueue;
class SocketMultiplexer;

/*!
A data socket that tunnels the Barrier protocol inside RFC 6455 WebSocket
frames.

This exists so a browser can be a first-class Barrier peer. A browser cannot
open a raw TCP socket, so without this the web console could only talk to the
server through some external relay -- which would mean the user installing
something, which is exactly what the browser console is meant to avoid.

Layering mirrors SecureSocket: the class derives from TCPSocket and overrides
only doRead() and doWrite(), translating between raw socket bytes and the
plaintext byte stream held in TCPSocket's m_inputBuffer / m_outputBuffer.
Everything above -- PacketStreamFilter, ClientProxy, the event machinery --
is unchanged and unaware that a WebSocket is involved.

The one structural difference from SecureSocket is that the HTTP upgrade is
driven from inside doRead() rather than by a separate handshake job, because the
client always speaks first on a WebSocket: there is nothing for the server to do
until the request arrives. newJob() is overridden so that, until the upgrade
completes, the socket registers read interest only. Without that, the Hello that
ClientProxyUnknown queues the moment the connection is accepted would leave a
writable socket permanently ready, and the multiplexer would spin on a peer that
connects and then says nothing.
*/
class WebSocketSocket : public TCPSocket {
public:
    WebSocketSocket(IEventQueue* events, SocketMultiplexer* socketMultiplexer, ArchSocket socket,
                    barrier::websocket::HandshakeConfig config);
    ~WebSocketSocket() override;

    bool isFatal() const override { return fatal_; }

    std::unique_ptr<ISocketMultiplexerJob> newJob() override;

    //! Origin the peer presented during the upgrade; empty before it completes.
    const std::string& peer_origin() const { return origin_; }

protected:
    EJobResult doRead() override;
    EJobResult doWrite() override;

private:
    enum class State {
        //! Reading the HTTP request; no application bytes flow yet.
        Handshaking,
        //! Upgrade accepted; frames carry the Barrier protocol.
        Open,
        //! A Close frame was sent or received; drain and finish.
        Closing
    };

    //! Routes freshly-read raw bytes through the handshake or the frame parser.
    bool consume(const UInt8* data, std::size_t size);

    //! Handles one decoded WebSocket message.
    bool dispatch(const barrier::websocket::Message& message);

    //! Queues bytes to be written to the peer verbatim, ahead of framed data.
    void queue_raw(const std::vector<UInt8>& bytes);
    void queue_raw(const std::string& bytes);

    //! Writes as much of raw_out_ as the socket will take, right now.
    /*!
    Called at the end of doRead() rather than left to doWrite(), because write
    interest is not reliable enough to carry the handshake response.
    TCPSocket::write() calls newJob() outside the mutex, so a Hello queued by
    ClientProxyUnknown on the main thread can install a read-only job that
    overwrites the write-interested one this class just asked for. For ordinary
    output that is harmless -- the next write re-arms it -- but nothing writes
    again after the 101, so the response would sit in the buffer and the browser
    would wait at CONNECTING until it gave up.
    */
    void flush_raw();

    void fail(barrier::websocket::CloseCode code, const std::string& reason);

    State state_ = State::Handshaking;
    bool fatal_ = false;
    std::string origin_;

    barrier::websocket::Handshake handshake_;
    barrier::websocket::FrameParser parser_;
    std::size_t handshake_bytes_fed_ = 0;

    // Bytes written to the peer without WebSocket framing: the handshake
    // response and any control frames we generate. Always flushed before
    // application data, so a Pong cannot end up inside a data frame.
    std::vector<UInt8> raw_out_;

    // A frame built from m_outputBuffer that has not been fully written yet,
    // together with the number of application bytes it represents. The
    // application bytes are only discarded once the whole frame has reached the
    // socket, otherwise a partial write would drop data the peer never saw.
    std::vector<UInt8> pending_frame_;
    std::size_t pending_frame_written_ = 0;
    UInt32 pending_frame_app_bytes_ = 0;
};
