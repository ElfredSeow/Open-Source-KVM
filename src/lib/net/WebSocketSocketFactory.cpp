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

#include "net/WebSocketSocketFactory.h"

#include "net/WebSocketListenSocket.h"
#include "net/XSocket.h"

WebSocketSocketFactory::WebSocketSocketFactory(IEventQueue* events,
                                               SocketMultiplexer* socketMultiplexer,
                                               barrier::websocket::HandshakeConfig config) :
    m_events(events),
    m_socketMultiplexer(socketMultiplexer),
    config_(std::move(config))
{
}

IDataSocket* WebSocketSocketFactory::create(IArchNetwork::EAddressFamily,
                                            ConnectionSecurityLevel) const
{
    // Outbound WebSocket connections have no use here: the browser is always
    // the one that dials in.
    throw XSocketConnect("outbound WebSocket connections are not supported");
}

IListenSocket* WebSocketSocketFactory::createListen(IArchNetwork::EAddressFamily family,
                                                    ConnectionSecurityLevel) const
{
    // Transport security for the WebSocket listener comes from running it
    // behind TLS (wss://), not from Barrier's own TLS layer, whose handshake
    // would collide with the HTTP upgrade.
    return new WebSocketListenSocket(m_events, m_socketMultiplexer, family, config_);
}
