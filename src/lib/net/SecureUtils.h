/*
    barrier -- mouse and keyboard sharing utility
    Copyright (C) Barrier contributors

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

#ifndef BARRIER_LIB_NET_SECUREUTILS_H
#define BARRIER_LIB_NET_SECUREUTILS_H

#include "FingerprintData.h"
#include <openssl/ossl_typ.h>
#include <cstdint>
#include <string>
#include "io/filesystem.h"

#include <vector>

namespace barrier {

std::string format_ssl_fingerprint(const std::vector<std::uint8_t>& fingerprint,
                                   bool separator = true);
std::string format_ssl_fingerprint_columns(const std::vector<uint8_t>& fingerprint);

FingerprintData get_ssl_cert_fingerprint(X509* cert, FingerprintType type);

FingerprintData get_pem_file_cert_fingerprint(const std::string& path, FingerprintType type);

void generate_pem_self_signed_cert(const std::string& path);

/*!
Returns true if \p path holds a certificate this build is willing to use: a
readable PEM whose public key is RSA or DSA and at least 2048 bits.

Old Barrier installations shipped smaller keys, so an existing file is not
automatically good enough.
*/
bool is_certificate_valid(const barrier::fs::path& path);

/*!
Creates a self-signed certificate at \p path if one is missing or unusable,
creating the parent directory as needed.

This lives in the core rather than the GUI because barriers and barrierc are
routinely run with no GUI ever started -- from a systemd unit, a container, a
snap, or the browser console's host process. Until this existed, certificate
creation happened only in the Qt front end, so every such deployment failed with
"ssl certificate doesn't exist" and had no way to get one short of launching the
desktop app once.

Returns true if a usable certificate is present when it returns. Throws nothing:
failures are logged and reported through the return value, because the caller is
in the middle of accepting a connection.
*/
bool ensure_ssl_certificate(const barrier::fs::path& path);

std::string create_fingerprint_randomart(const std::vector<std::uint8_t>& dgst_raw);

} // namespace barrier

#endif // BARRIER_LIB_NET_SECUREUTILS_H
