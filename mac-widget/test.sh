#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p .build
swiftc -parse Shared/Snapshot.swift Companion/Bridge.swift
swiftc -parse Shared/Snapshot.swift Widget/PendingWidget.swift
swiftc Shared/Snapshot.swift Tests/main.swift -o .build/check-snapshot
.build/check-snapshot
