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

#include <string>
#include <vector>

namespace barrier {

//! One address a listener bound to the wildcard is reachable at.
struct LocalInterface {
    //! Interface name as the operating system reports it ("eth0", "Wi-Fi").
    std::string name;
    //! Numeric address, without a port and without brackets.
    std::string address;
    bool is_loopback = false;
    bool is_ipv6 = false;
};

//! Addresses of this host's usable network interfaces.
/*!
Only interfaces that are up and carry a numeric address are returned. IPv6
link-local addresses are skipped: they only work with a scope identifier
appended, which makes them useless in a URL a person types.

Ordered so that the addresses another machine can reach come first and
loopback comes last, because the first entry is the one worth suggesting.
Returns an empty vector if the platform cannot be queried.
*/
std::vector<LocalInterface> local_network_addresses();

//! Format one address and \p port as a URL authority.
/*!
IPv6 addresses are bracketed, so the result can be pasted straight into a URL
or into the console's address field.
*/
std::string format_endpoint(const LocalInterface& iface, int port);

} // namespace barrier
