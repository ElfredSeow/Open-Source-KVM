/*
 * barrier -- mouse and keyboard sharing utility
 * Copyright (C) 2014-2016 Symless Ltd.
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

#include "barrier/ArgsBase.h"

#include <string>
#include <vector>

class NetworkAddress;
class Config;

class ServerArgs : public ArgsBase {
public:
    ServerArgs();

public:
    String                m_configFile;
    Config*                m_config;
    String                m_screenChangeScript;
    bool check_client_certificates = true;

    //! Address for the browser-facing WebSocket listener; empty disables it.
    /*!
    Kept separate from m_barrierAddress because the WebSocket listener is an
    additional endpoint rather than a replacement: existing native clients keep
    connecting to the usual port and the browser console connects here.
    */
    String ws_listen_address;

    //! Origins allowed to open a WebSocket connection. Empty means any.
    std::vector<std::string> ws_allowed_origins;

    //! Shared secret a browser must present. Generated if left empty.
    std::string ws_token;

    //! True when the user asked explicitly for an unauthenticated listener.
    bool ws_allow_no_token = false;
};
