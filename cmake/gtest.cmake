# barrier -- mouse and keyboard sharing utility
# Copyright (C) 2012-2016 Symless Ltd.
# Copyright (C) 2011 Nick Bolton
#
# This package is free software; you can redistribute it and/or
# modify it under the terms of the GNU General Public License
# found in the file LICENSE that should have accompanied this file.
#
# This package is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program.  If not, see <http://www.gnu.org/licenses/>.

if (BARRIER_USE_EXTERNAL_GTEST)
    include (FindPkgConfig)
    find_package(GTest REQUIRED)
    pkg_check_modules(GMOCK REQUIRED gmock)
    include_directories(
        ${GTEST_INCLUDE_DIRS}
        ${GMOCK_INCLUDE_DIRS}
    )
else()
    # ext/googletest carries Google Test and Google Mock together; they were
    # separate projects until googletest 1.8 merged them, and the googlemock
    # repository this used to point at has been archived since.
    #
    # The version matters beyond housekeeping. Built with a current compiler at
    # -O3, googletest 1.6 (2011) miscompiles: a NiceMock default action can jump
    # to a bad address, which showed up as a segfault in
    # GenericArgsParsingTests.parseGenericArgs_helpCmd_showHelp and made the
    # whole suite unusable in a release build. 1.14 is the last release that
    # still targets C++14, which is what this project compiles as.
    set(BARRIER_GTEST_ROOT ${CMAKE_SOURCE_DIR}/ext/googletest)

    if (NOT EXISTS "${BARRIER_GTEST_ROOT}/googletest/src/gtest-all.cc")
        message (FATAL_ERROR
            "ext/googletest is empty. Run 'git submodule update --init --recursive', "
            "or configure with -DBARRIER_USE_EXTERNAL_GTEST=ON to use an installed copy.")
    endif()

    include_directories(
        ${BARRIER_GTEST_ROOT}/googletest
        ${BARRIER_GTEST_ROOT}/googletest/include
        ${BARRIER_GTEST_ROOT}/googlemock
        ${BARRIER_GTEST_ROOT}/googlemock/include
    )

    add_library(gtest STATIC ${BARRIER_GTEST_ROOT}/googletest/src/gtest-all.cc)
    add_library(gmock STATIC ${BARRIER_GTEST_ROOT}/googlemock/src/gmock-all.cc)

    set(GTEST_LIBRARIES gtest)
    set(GMOCK_LIBRARIES gmock)

    find_package(Threads REQUIRED)
    target_link_libraries(gtest ${CMAKE_THREAD_LIBS_INIT})
    target_link_libraries(gmock gtest ${CMAKE_THREAD_LIBS_INIT})

    if (UNIX)
        # ignore warnings in gtest and gmock
        set_target_properties(gtest PROPERTIES COMPILE_FLAGS "-w")
        set_target_properties(gmock PROPERTIES COMPILE_FLAGS "-w")
    endif()
endif()
