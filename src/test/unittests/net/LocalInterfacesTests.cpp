/*
    barrier -- mouse and keyboard sharing utility
    Copyright (C) 2024 Open-Source-KVM contributors

    This package is free software; you can redistribute it and/or
    modify it under the terms of the GNU General Public License
    found in the file LICENSE that should have accompanied this file.

    This package is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

#include "net/LocalInterfaces.h"

#include "test/global/gtest.h"

namespace barrier {

TEST(LocalInterfacesTest, FormatsIpv4WithoutBrackets)
{
    LocalInterface iface;
    iface.address = "192.168.1.42";
    iface.is_ipv6 = false;
    EXPECT_EQ(format_endpoint(iface, 24801), "192.168.1.42:24801");
}

TEST(LocalInterfacesTest, BracketsIpv6SoTheUrlParses)
{
    // Unbracketed, the colons in the address are indistinguishable from the
    // port separator, and the result is not a usable authority.
    LocalInterface iface;
    iface.address = "2001:db8::1";
    iface.is_ipv6 = true;
    EXPECT_EQ(format_endpoint(iface, 24801), "[2001:db8::1]:24801");
}

TEST(LocalInterfacesTest, EveryReportedAddressIsUsable)
{
    // The addresses are printed for a person to type, so an empty or
    // placeholder entry would be worse than no entry at all.
    for (const auto& iface : local_network_addresses()) {
        EXPECT_FALSE(iface.address.empty());
        EXPECT_EQ(iface.address.find(' '), std::string::npos);
        EXPECT_NE(iface.address, "0.0.0.0");
        EXPECT_NE(iface.address, "::");
    }
}

TEST(LocalInterfacesTest, ReachableAddressesComeBeforeLoopback)
{
    // The first entry is the one worth suggesting, and a loopback address is
    // the one thing no other machine can reach.
    bool seen_loopback = false;
    for (const auto& iface : local_network_addresses()) {
        if (iface.is_loopback) {
            seen_loopback = true;
        } else {
            EXPECT_FALSE(seen_loopback)
                << "a routable address followed loopback: " << iface.address;
        }
    }
}

TEST(LocalInterfacesTest, SkipsAddressesThatCannotBeTyped)
{
    // IPv6 link-local needs a scope id ("%eth0") to be routable at all, and an
    // IPv4 link-local address means DHCP failed -- neither is worth printing.
    for (const auto& iface : local_network_addresses()) {
        EXPECT_NE(iface.address.rfind("fe80", 0), 0u) << iface.address;
        EXPECT_NE(iface.address.rfind("169.254.", 0), 0u) << iface.address;
        EXPECT_EQ(iface.address.find('%'), std::string::npos) << iface.address;
    }
}

} // namespace barrier
