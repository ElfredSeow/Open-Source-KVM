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

#include "net/ISocketFactory.h"
#include "net/WebSocketHandshake.h"

class IEventQueue;
class SocketMultiplexer;

//! Produces listen sockets that speak the Barrier protocol over WebSocket.
/*!
Only createListen() is meaningful: the server accepts browser connections but
never dials out over WebSocket, so create() is not implemented.
*/
class WebSocketSocketFactory : public ISocketFactory {
public:
    WebSocketSocketFactory(IEventQueue* events, SocketMultiplexer* socketMultiplexer,
                           barrier::websocket::HandshakeConfig config);
    ~WebSocketSocketFactory() override = default;

    IDataSocket* create(IArchNetwork::EAddressFamily family,
                        ConnectionSecurityLevel security_level) const override;
    IListenSocket* createListen(IArchNetwork::EAddressFamily family,
                                ConnectionSecurityLevel security_level) const override;

private:
    IEventQueue* m_events;
    SocketMultiplexer* m_socketMultiplexer;
    barrier::websocket::HandshakeConfig config_;
};
