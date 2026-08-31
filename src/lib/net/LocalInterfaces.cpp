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

#include "net/LocalInterfaces.h"

#include <algorithm>
#include <cstdint>
#include <cstring>

#if defined(_WIN32)
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <vector>
#else
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <arpa/inet.h>
#endif

namespace barrier {

namespace {

bool is_ipv6_link_local(const struct sockaddr_in6* addr)
{
    // fe80::/10 -- routable only with a scope id, which cannot be typed into
    // an address field in any useful way.
    const unsigned char* bytes = addr->sin6_addr.s6_addr;
    return bytes[0] == 0xfe && (bytes[1] & 0xc0) == 0x80;
}

bool is_ipv4_link_local(const struct sockaddr_in* addr)
{
    // 169.254.0.0/16 -- an APIPA address means DHCP failed; advertising it
    // sends people to an address nothing else on the network shares.
    const std::uint32_t host = ntohl(addr->sin_addr.s_addr);
    return (host & 0xffff0000u) == 0xa9fe0000u;
}

//! Convert a socket address to its numeric form, or "" if it is not usable.
std::string numeric_address(const struct sockaddr* addr, bool& is_ipv6)
{
    char buffer[INET6_ADDRSTRLEN] = {0};

    if (addr->sa_family == AF_INET) {
        const struct sockaddr_in* in = reinterpret_cast<const struct sockaddr_in*>(addr);
        if (is_ipv4_link_local(in)) {
            return std::string();
        }
        if (!inet_ntop(AF_INET, &in->sin_addr, buffer, sizeof(buffer))) {
            return std::string();
        }
        is_ipv6 = false;
        return std::string(buffer);
    }

    if (addr->sa_family == AF_INET6) {
        const struct sockaddr_in6* in6 = reinterpret_cast<const struct sockaddr_in6*>(addr);
        if (is_ipv6_link_local(in6)) {
            return std::string();
        }
        if (!inet_ntop(AF_INET6, &in6->sin6_addr, buffer, sizeof(buffer))) {
            return std::string();
        }
        is_ipv6 = true;
        return std::string(buffer);
    }

    return std::string();
}

//! Reachable addresses first, then loopback; IPv4 before IPv6 within each.
void sort_for_display(std::vector<LocalInterface>& interfaces)
{
    std::stable_sort(interfaces.begin(), interfaces.end(),
                     [](const LocalInterface& a, const LocalInterface& b) {
                         if (a.is_loopback != b.is_loopback) {
                             return !a.is_loopback;
                         }
                         return !a.is_ipv6 && b.is_ipv6;
                     });
}

} // namespace

#if defined(_WIN32)

std::vector<LocalInterface> local_network_addresses()
{
    std::vector<LocalInterface> result;

    ULONG size = 15 * 1024; // the size Microsoft's own sample starts from
    std::vector<unsigned char> buffer;
    ULONG status = ERROR_BUFFER_OVERFLOW;

    // GetAdaptersAddresses reports the needed size when the buffer is short.
    // Bound the retries so a machine whose adapter list keeps growing between
    // calls cannot spin here forever.
    for (int attempt = 0; attempt < 4 && status == ERROR_BUFFER_OVERFLOW; ++attempt) {
        buffer.assign(size, 0);
        status = GetAdaptersAddresses(
            AF_UNSPEC,
            GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
            nullptr,
            reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buffer.data()),
            &size);
    }

    if (status != NO_ERROR) {
        return result;
    }

    for (auto* adapter = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buffer.data());
         adapter != nullptr; adapter = adapter->Next) {
        if (adapter->OperStatus != IfOperStatusUp) {
            continue;
        }

        for (auto* unicast = adapter->FirstUnicastAddress; unicast != nullptr;
             unicast = unicast->Next) {
            bool is_ipv6 = false;
            std::string address = numeric_address(unicast->Address.lpSockaddr, is_ipv6);
            if (address.empty()) {
                continue;
            }

            LocalInterface iface;
            iface.address = address;
            iface.is_ipv6 = is_ipv6;
            iface.is_loopback = adapter->IfType == IF_TYPE_SOFTWARE_LOOPBACK;
            iface.name = adapter->AdapterName != nullptr ? adapter->AdapterName : "";
            result.push_back(std::move(iface));
        }
    }

    sort_for_display(result);
    return result;
}

#else

std::vector<LocalInterface> local_network_addresses()
{
    std::vector<LocalInterface> result;

    struct ifaddrs* addresses = nullptr;
    if (getifaddrs(&addresses) != 0) {
        return result;
    }

    for (struct ifaddrs* entry = addresses; entry != nullptr; entry = entry->ifa_next) {
        if (entry->ifa_addr == nullptr) {
            continue;
        }
        if ((entry->ifa_flags & IFF_UP) == 0) {
            continue;
        }

        bool is_ipv6 = false;
        std::string address = numeric_address(entry->ifa_addr, is_ipv6);
        if (address.empty()) {
            continue;
        }

        LocalInterface iface;
        iface.address = std::move(address);
        iface.is_ipv6 = is_ipv6;
        iface.is_loopback = (entry->ifa_flags & IFF_LOOPBACK) != 0;
        iface.name = entry->ifa_name != nullptr ? entry->ifa_name : "";
        result.push_back(std::move(iface));
    }

    freeifaddrs(addresses);
    sort_for_display(result);
    return result;
}

#endif

std::string format_endpoint(const LocalInterface& iface, int port)
{
    const std::string host = iface.is_ipv6 ? "[" + iface.address + "]" : iface.address;
    return host + ":" + std::to_string(port);
}

} // namespace barrier
