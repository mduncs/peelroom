// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "PeelroomKit",
    platforms: [.macOS(.v15), .iOS(.v18)],
    products: [.library(name: "PeelroomKit", targets: ["PeelroomKit"])],
    targets: [.target(name: "PeelroomKit")],
    swiftLanguageModes: [.v5]
)
