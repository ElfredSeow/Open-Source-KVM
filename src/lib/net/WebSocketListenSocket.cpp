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

#include "net/WebSocketListenSocket.h"

#include "arch/Arch.h"
#include "arch/XArch.h"
#include "base/Log.h"
#include "net/WebSocketSocket.h"

WebSocketListenSocket::WebSocketListenSocket(IEventQueue* events,
                                             SocketMultiplexer* socketMultiplexer,
                                             IArchNetwork::EAddressFamily family,
                                             barrier::websocket::HandshakeConfig config) :
    TCPListenSocket(events, socketMultiplexer, family),
    config_(std::move(config))
{
    if (config_.allowed_origins.empty() && config_.auth_token.empty()) {
        // WebSocket connections are not subject to the same-origin policy, and
        // no browser prompt stands between a page the user visits and a socket
        // to this port. With neither an origin allowlist nor a token, any web
        // page the user opens can drive this server.
        LOG((CLOG_WARN "websocket listener has no origin allowlist and no token: "
                       "any web page the user visits can connect to it. Pass "
                       "--ws-allow-origin and/or --ws-token."));
    }
}

IDataSocket* WebSocketListenSocket::accept()
{
    WebSocketSocket* socket = nullptr;
    try {
        socket = new WebSocketSocket(m_events, m_socketMultiplexer,
                                     ARCH->acceptSocket(m_socket, nullptr), config_);
        setListeningJob();
        return dynamic_cast<IDataSocket*>(socket);
    }
    catch (XArchNetwork&) {
        delete socket;
        setListeningJob();
        return nullptr;
    }
    catch (std::exception&) {
        delete socket;
        setListeningJob();
        throw;
    }
}
