/*
 * barrier -- mouse and keyboard sharing utility
 * Copyright (C) 2015-2016 Symless Ltd.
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

#include "barrier/ClipboardChunk.h"
#include "barrier/protocol_types.h"
#include "barrier/clipboard_types.h"
#include "io/IStream.h"

#include <cstring>
#include <string>

#include "test/global/gtest.h"

TEST(ClipboardChunkTests, start_formatStartChunk)
{
    ClipboardID id = 0;
    UInt32 sequence = 0;
    String mockDataSize("10");
    ClipboardChunk* chunk = ClipboardChunk::start(id, sequence, mockDataSize);

    EXPECT_EQ(id, chunk->m_chunk[0]);
    EXPECT_EQ(sequence, (UInt32)chunk->m_chunk[1]);
    EXPECT_EQ(kDataStart, chunk->m_chunk[5]);
    EXPECT_EQ('1', chunk->m_chunk[6]);
    EXPECT_EQ('0', chunk->m_chunk[7]);
    EXPECT_EQ('\0', chunk->m_chunk[8]);

    delete chunk;
}

TEST(ClipboardChunkTests, data_formatDataChunk)
{
    ClipboardID id = 0;
    UInt32 sequence = 1;
    String mockData("mock data");
    ClipboardChunk* chunk = ClipboardChunk::data(id, sequence, mockData);

    EXPECT_EQ(id, chunk->m_chunk[0]);
    EXPECT_EQ(sequence, (UInt32)chunk->m_chunk[1]);
    EXPECT_EQ(kDataChunk, chunk->m_chunk[5]);
    EXPECT_EQ('m', chunk->m_chunk[6]);
    EXPECT_EQ('o', chunk->m_chunk[7]);
    EXPECT_EQ('c', chunk->m_chunk[8]);
    EXPECT_EQ('k', chunk->m_chunk[9]);
    EXPECT_EQ(' ', chunk->m_chunk[10]);
    EXPECT_EQ('d', chunk->m_chunk[11]);
    EXPECT_EQ('a', chunk->m_chunk[12]);
    EXPECT_EQ('t', chunk->m_chunk[13]);
    EXPECT_EQ('a', chunk->m_chunk[14]);
    EXPECT_EQ('\0', chunk->m_chunk[15]);

    delete chunk;
}

TEST(ClipboardChunkTests, end_formatDataChunk)
{
    ClipboardID id = 1;
    UInt32 sequence = 1;
    ClipboardChunk* chunk = ClipboardChunk::end(id, sequence);

    EXPECT_EQ(id, chunk->m_chunk[0]);
    EXPECT_EQ(sequence, (UInt32)chunk->m_chunk[1]);
    EXPECT_EQ(kDataEnd, chunk->m_chunk[5]);
    EXPECT_EQ('\0', chunk->m_chunk[6]);

    delete chunk;
}

//
// Reassembly state.
//
// The buffers used to be a function-local static plus a class-level static, so
// every connection and both clipboard IDs shared one. On X11 the clipboard and
// the primary selection are sent as separate streams and routinely overlap,
// which corrupted both and made clipboard sync stop working until a restart.
//

namespace {

//! An IStream over a fixed byte sequence, for driving the chunk parser.
class MemoryStream : public barrier::IStream {
public:
    explicit MemoryStream(std::string data) : data_(std::move(data)) {}

    void close() override {}

    UInt32 read(void* buffer, UInt32 n) override
    {
        const size_t available = data_.size() - pos_;
        const size_t count = n < available ? n : available;
        if (buffer != nullptr && count > 0) {
            std::memcpy(buffer, data_.data() + pos_, count);
        }
        pos_ += count;
        return static_cast<UInt32>(count);
    }

    void write(const void*, UInt32) override {}
    void flush() override {}
    void shutdownInput() override {}
    void shutdownOutput() override {}
    void* getEventTarget() const override { return nullptr; }
    bool isReady() const override { return pos_ < data_.size(); }
    UInt32 getSize() const override { return static_cast<UInt32>(data_.size() - pos_); }

private:
    std::string data_;
    size_t pos_ = 0;
};

void append_u32(std::string& out, UInt32 value)
{
    out += static_cast<char>((value >> 24) & 0xff);
    out += static_cast<char>((value >> 16) & 0xff);
    out += static_cast<char>((value >>  8) & 0xff);
    out += static_cast<char>( value        & 0xff);
}

//! Encodes the body of a kMsgDClipboard message: %1i%4i%1i%s.
std::string chunk_body(ClipboardID id, UInt32 sequence, UInt8 mark, const std::string& payload)
{
    std::string out;
    out += static_cast<char>(id);
    append_u32(out, sequence);
    out += static_cast<char>(mark);
    append_u32(out, static_cast<UInt32>(payload.size()));
    out += payload;
    return out;
}

int feed(ClipboardReassembly* state, const std::string& body, ClipboardID& id, UInt32& seq)
{
    MemoryStream stream(body);
    return ClipboardChunk::assemble(&stream, state, id, seq);
}

} // namespace

TEST(ClipboardChunkTests, assemble_singleTransfer_reassembles)
{
    ClipboardReassembly state[kClipboardEnd];
    ClipboardID id = 0;
    UInt32 seq = 0;

    EXPECT_EQ(kStart, feed(state, chunk_body(0, 1, kDataStart, "5"), id, seq));
    EXPECT_EQ(kNotFinish, feed(state, chunk_body(0, 1, kDataChunk, "hello"), id, seq));
    EXPECT_EQ(kFinish, feed(state, chunk_body(0, 1, kDataEnd, ""), id, seq));

    EXPECT_EQ("hello", state[0].data);
}

TEST(ClipboardChunkTests, assemble_interleavedClipboards_doNotCorruptEachOther)
{
    // The clipboard and the primary selection, in flight at the same time.
    // With a single shared buffer, the second transfer's start would wipe the
    // first and both would fail their size check.
    ClipboardReassembly state[kClipboardEnd];
    ClipboardID id = 0;
    UInt32 seq = 0;

    EXPECT_EQ(kStart, feed(state, chunk_body(kClipboardClipboard, 1, kDataStart, "9"), id, seq));
    EXPECT_EQ(kStart, feed(state, chunk_body(kClipboardSelection, 2, kDataStart, "9"), id, seq));

    EXPECT_EQ(kNotFinish, feed(state, chunk_body(kClipboardClipboard, 1, kDataChunk, "clipboard"), id, seq));
    EXPECT_EQ(kNotFinish, feed(state, chunk_body(kClipboardSelection, 2, kDataChunk, "selection"), id, seq));

    EXPECT_EQ(kFinish, feed(state, chunk_body(kClipboardClipboard, 1, kDataEnd, ""), id, seq));
    EXPECT_EQ(kClipboardClipboard, id);
    EXPECT_EQ("clipboard", state[kClipboardClipboard].data);

    EXPECT_EQ(kFinish, feed(state, chunk_body(kClipboardSelection, 2, kDataEnd, ""), id, seq));
    EXPECT_EQ(kClipboardSelection, id);
    EXPECT_EQ("selection", state[kClipboardSelection].data);
}

TEST(ClipboardChunkTests, assemble_separateConnections_areIndependent)
{
    // Two clients on one server, each with its own state array.
    ClipboardReassembly first[kClipboardEnd];
    ClipboardReassembly second[kClipboardEnd];
    ClipboardID id = 0;
    UInt32 seq = 0;

    feed(first, chunk_body(0, 1, kDataStart, "3"), id, seq);
    feed(second, chunk_body(0, 1, kDataStart, "6"), id, seq);
    feed(first, chunk_body(0, 1, kDataChunk, "abc"), id, seq);
    feed(second, chunk_body(0, 1, kDataChunk, "uvwxyz"), id, seq);

    EXPECT_EQ(kFinish, feed(first, chunk_body(0, 1, kDataEnd, ""), id, seq));
    EXPECT_EQ(kFinish, feed(second, chunk_body(0, 1, kDataEnd, ""), id, seq));
    EXPECT_EQ("abc", first[0].data);
    EXPECT_EQ("uvwxyz", second[0].data);
}

TEST(ClipboardChunkTests, assemble_sizeMismatch_isRejected)
{
    ClipboardReassembly state[kClipboardEnd];
    ClipboardID id = 0;
    UInt32 seq = 0;

    feed(state, chunk_body(0, 1, kDataStart, "100"), id, seq);
    feed(state, chunk_body(0, 1, kDataChunk, "short"), id, seq);
    EXPECT_EQ(kError, feed(state, chunk_body(0, 1, kDataEnd, ""), id, seq));
}

TEST(ClipboardChunkTests, assemble_outOfRangeClipboardId_isRejectedBeforeIndexing)
{
    // The id comes off the network and indexes the state array, so it has to be
    // rejected on the first chunk rather than at the end of the transfer.
    ClipboardReassembly state[kClipboardEnd];
    ClipboardID id = 0;
    UInt32 seq = 0;

    EXPECT_EQ(kError, feed(state, chunk_body(200, 1, kDataStart, "5"), id, seq));
    EXPECT_EQ(kError, feed(state, chunk_body(kClipboardEnd, 1, kDataChunk, "x"), id, seq));
}
