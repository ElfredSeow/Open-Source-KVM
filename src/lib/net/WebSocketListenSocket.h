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

#include "net/TCPListenSocket.h"
#include "net/WebSocketHandshake.h"

class IEventQueue;
class SocketMultiplexer;
class IDataSocket;

/*!
Listen socket that hands back WebSocketSocket instances.

This is deliberately a *separate* listener rather than a sniffing layer over the
existing one. Barrier's handshake is server-speaks-first -- ClientProxyUnknown
writes the Hello the instant a connection is accepted, before reading a single
byte -- so a shared port cannot be disambiguated from the client's first bytes
without either delaying every legacy connection by a grace period or breaking
compatibility with existing clients. A dedicated port costs one command-line
flag and avoids both.
*/
class WebSocketListenSocket : public TCPListenSocket {
public:
    WebSocketListenSocket(IEventQueue* events, SocketMultiplexer* socketMultiplexer,
                          IArchNetwork::EAddressFamily family,
                          barrier::websocket::HandshakeConfig config);

    // IListenSocket overrides
    IDataSocket* accept() override;

private:
    barrier::websocket::HandshakeConfig config_;
};
